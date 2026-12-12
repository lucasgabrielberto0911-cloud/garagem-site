"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCommercial } from "@/app/admin/veiculos/commercial-actions";
import {
  getSaleContractContext,
  type SaleContractContext,
} from "@/app/admin/vendas/actions";
import { CustomerSelect } from "@/components/admin/CommercialPanel";
import { btn, inputClass } from "@/components/admin/ui";
import {
  hasFinancingDetails,
  hasFinancingInstallments,
  sanitizeContractPaymentText,
  validateReissueFinancingPayment,
  type ContractPaymentItem,
} from "@/lib/admin-commercial";
import {
  formatAdminMoney as brl,
  moneyInput,
  parseMoneyBR,
} from "@/lib/admin-money";
import { formatCivilDate } from "@/lib/promissory-notes";
import {
  formatPlateInput,
  isValidPlate,
  normalizePlate,
} from "@/lib/format";
import {
  buildReissuePaymentsPayload,
  commercialDocumentKindLabel,
} from "@/lib/sold-vehicle-view";
import { mergeContractConditions } from "@/lib/sales-goals";
import {
  buildEarlyReleasePayload,
  createInitialEarlyReleaseDraft,
  SaleEarlyReleaseSection,
  type EarlyReleaseDraft,
} from "@/components/admin/SaleEarlyReleaseSection";
import { localDateInput } from "@/lib/admin-date";

const CONTRACT_METHODS = [
  { id: "pix", label: "À vista/PIX" },
  { id: "financiamento", label: "Financiamento" },
  { id: "carta_credito", label: "Carta de crédito" },
  { id: "troca", label: "Troca" },
  { id: "cartao", label: "Cartão" },
] as const;

function Field({
  label,
  name,
  value,
  type = "text",
  required = false,
  maxLength,
}: {
  label: string;
  name: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        maxLength={maxLength ?? (type === "text" ? 200 : undefined)}
        className={inputClass}
      />
    </label>
  );
}

export function SaleContractReissue({
  saleId,
  saleUpdatedAt,
  defaultOpen = false,
  autoFocusSummary = false,
  hasUnsavedSaleChanges = false,
  onConsumeAutoOpen,
  onOpenChange,
}: {
  saleId: string;
  saleUpdatedAt?: string;
  defaultOpen?: boolean;
  autoFocusSummary?: boolean;
  hasUnsavedSaleChanges?: boolean;
  onConsumeAutoOpen?: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const unsavedNoteId = useId();
  const promissoryBlockId = useId();
  const summaryRef = useRef<HTMLElement | null>(null);
  const loadedVersionRef = useRef<string | null>(null);
  const autoFocusedRef = useRef(false);
  const dirtyFieldsRef = useRef<Set<string>>(new Set());
  const onConsumeAutoOpenRef = useRef(onConsumeAutoOpen);
  onConsumeAutoOpenRef.current = onConsumeAutoOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const [open, setOpen] = useState(defaultOpen);
  const [ctx, setCtx] = useState<SaleContractContext | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [signalResetKey, setSignalResetKey] = useState(0);
  const [pixResetKey, setPixResetKey] = useState(0);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  const [plateInput, setPlateInput] = useState("");
  const [earlyReleaseDraft, setEarlyReleaseDraft] = useState<EarlyReleaseDraft>(
    () => createInitialEarlyReleaseDraft(null, localDateInput()),
  );

  useEffect(() => {
    setPlateInput("");
  }, [saleId]);

  useEffect(() => {
    if (defaultOpen) {
      setOpen(true);
      onOpenChangeRef.current?.(true);
    }
  }, [defaultOpen]);

  useEffect(() => {
    if (!autoFocusSummary || !open || autoFocusedRef.current) return;
    const target = summaryRef.current;
    if (!target) return;
    autoFocusedRef.current = true;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.focus();
    onConsumeAutoOpenRef.current?.();
  }, [autoFocusSummary, open]);

  useEffect(() => {
    const versionKey = `${saleId}:${saleUpdatedAt ?? ""}`;
    if (!open || loadedVersionRef.current === versionKey) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    getSaleContractContext(saleId)
      .then((data) => {
        if (!active) return;
        loadedVersionRef.current = versionKey;
        setCtx(data);
        if (data?.vehicle.plate?.trim()) {
          setPlateInput("");
        }
        setEarlyReleaseDraft(
          createInitialEarlyReleaseDraft(
            data?.previousContract?.earlyRelease ?? null,
            data?.sale.saleDate ? localDateInput(new Date(data.sale.saleDate)) : localDateInput(),
          ),
        );
        const nextCustomerId = data?.sale.customerId ?? "";
        if (nextCustomerId || !dirtyFieldsRef.current.has("customerId")) {
          setSelectedCustomerId(nextCustomerId);
        }
        if (!dirtyFieldsRef.current.has("legacySignalAmount")) {
          setSignalResetKey((n) => n + 1);
        }
        if (
          !data?.previousContract &&
          !data?.hasSaleContract &&
          !dirtyFieldsRef.current.has("legacyPaymentAmount_pix")
        ) {
          setPixResetKey((n) => n + 1);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError("Não foi possível carregar os dados do contrato.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, saleId, saleUpdatedAt]);

  const sale = ctx?.sale;
  const missingVehiclePlate = Boolean(ctx && !ctx.vehicle.plate?.trim());
  const reservation = ctx?.reservation ?? null;
  const documents = ctx?.documents ?? [];
  const documentsTotal = ctx?.documentsTotal ?? documents.length;
  const pinnedOlderContract = Boolean(ctx?.pinnedOlderContract);
  const selectedReservation =
    reservation?.customerId === selectedCustomerId ? reservation : null;
  const previousContract = ctx?.previousContract ?? null;
  const hasSaleContract = Boolean(ctx?.hasSaleContract);
  const preservedPromissory = ctx?.preservedPromissory ?? null;
  const isPromissoryBlocked = preservedPromissory?.status === "blocked";
  const previousSignal = previousContract?.signal;
  const previousPayments = previousContract?.payments ?? [];
  const previousPayment = (method: string) =>
    previousPayments.find((payment) => payment.method === method);

  const describedByIds = [
    hasUnsavedSaleChanges ? unsavedNoteId : null,
    isPromissoryBlocked ? promissoryBlockId : null,
  ]
    .filter(Boolean)
    .join(" ");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ctx || hasUnsavedSaleChanges || isPromissoryBlocked) return;
    const form = new FormData(event.currentTarget);
    if (!String(form.get("rg") ?? "").trim()) form.delete("rg");
    if (missingVehiclePlate) {
      const trimmedPlate = plateInput.trim();
      if (!trimmedPlate) {
        setMessage("Informe a placa do veículo vendido (ABC1D23 ou ABC-1234).");
        return;
      }
      if (!isValidPlate(trimmedPlate)) {
        setMessage(
          "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).",
        );
        return;
      }
      form.set("plate", normalizePlate(trimmedPlate));
    } else {
      form.delete("plate");
    }
    const customerId = String(form.get("customerId") ?? "");
    const signalAmount =
      (reservation?.customerId === customerId ? reservation.deposit : 0) ||
      parseMoneyBR(form.get("legacySignalAmount")) ||
      0;
    if (signalAmount > 0) form.set("signalEnabled", "on");
    else form.delete("signalEnabled");
    const selectedMethods = new Set(
      form.getAll("legacyPaymentMethod").map(String),
    );
    if (selectedMethods.has("financiamento")) {
      const rawInstAmount = String(form.get("legacyInstallmentAmount") ?? "");
      const parsedInstAmount = parseMoneyBR(rawInstAmount);
      const rawInstCount = String(
        form.get("legacyInstallments_financiamento") ?? "",
      );
      const parsedInstCount = rawInstCount.trim()
        ? Number(rawInstCount)
        : undefined;
      const finError = validateReissueFinancingPayment(
        {
          bank: form.get("legacyBank"),
          rawInstallmentAmount: rawInstAmount,
          installmentAmount: parsedInstAmount ?? undefined,
          rawInstallments: rawInstCount,
          installments: parsedInstCount,
        },
        {
          hasPreviousContract: Boolean(previousContract || hasSaleContract),
          hadDetails: hasFinancingDetails(previousPayments),
          hadInstallments: hasFinancingInstallments(previousPayments),
        },
      );
      if (finError) {
        setMessage(finError);
        return;
      }
    }
    const manualPayments: ContractPaymentItem[] = CONTRACT_METHODS.filter(
      ({ id }) => selectedMethods.has(id),
    ).map(({ id }) => ({
      method: id,
      amount: parseMoneyBR(form.get(`legacyPaymentAmount_${id}`)) ?? 0,
      ...(id === "troca"
        ? {
            tradeVehicle: sanitizeContractPaymentText(
              form.get("legacyTradeVehicle"),
              120,
            ),
            tradePlate: sanitizeContractPaymentText(
              form.get("legacyTradePlate"),
              16,
            ),
          }
        : {}),
      ...(id === "cartao"
        ? { installments: Number(form.get("legacyInstallments_cartao")) }
        : {}),
      ...(id === "financiamento"
        ? {
            bank: sanitizeContractPaymentText(form.get("legacyBank"), 160),
            downPayment: parseMoneyBR(form.get("legacyDownPayment")) ?? 0,
            installments: String(
              form.get("legacyInstallments_financiamento") ?? "",
            ).trim()
              ? Number(form.get("legacyInstallments_financiamento"))
              : undefined,
            installmentAmount:
              parseMoneyBR(form.get("legacyInstallmentAmount")) ?? undefined,
          }
        : {}),
      ...(id === "carta_credito"
        ? {
            administrator: sanitizeContractPaymentText(
              form.get("legacyAdministrator"),
              120,
            ),
            expectedDate:
              String(form.get("legacyExpectedDate") ?? "").trim() || undefined,
            totalLetterAmount:
              parseMoneyBR(form.get("legacyTotalLetterAmount")) ?? undefined,
          }
        : {}),
    }));

    const payload = buildReissuePaymentsPayload({
      signalAmount,
      previousSignalDate: previousSignal?.date,
      manualPayments,
      preservedPromissory,
    });
    if (!payload.ok) {
      setMessage(payload.message);
      return;
    }

    form.set("payments", JSON.stringify(payload.payments));
    const earlyPayload = buildEarlyReleasePayload(
      earlyReleaseDraft,
      ctx.sale.salePrice,
      payload.payments,
    );
    if (earlyPayload) {
      form.set("earlyRelease", JSON.stringify(earlyPayload));
    } else {
      form.delete("earlyRelease");
    }
    start(async () => {
      try {
        const result = await saveCommercial(ctx.vehicle.id, form);
        setMessage(result.message);
        if (result.ok) {
          dirtyFieldsRef.current.clear();
          setPlateInput("");
          const refreshed = await getSaleContractContext(saleId);
          setCtx(refreshed);
          setSignalResetKey((n) => n + 1);
          setPixResetKey((n) => n + 1);
          onConsumeAutoOpenRef.current?.();
          router.refresh();
        }
      } catch {
        setMessage(
          "Falha de conexão. Confira o registro antes de tentar novamente.",
        );
      }
    });
  }

  return (
    <details
      id="contrato"
      open={open}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        setOpen(nextOpen);
        onOpenChangeRef.current?.(nextOpen);
      }}
      className="mt-5 border border-white/15 bg-asphalt/40"
    >
      <summary
        ref={summaryRef}
        className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 font-display text-sm font-semibold uppercase tracking-wider text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span>Emitir / gerar nova versão do contrato</span>
        <span className="text-xs font-normal normal-case text-cream/75">
          {open ? "Ocultar" : "Abrir"}
        </span>
      </summary>
      <div className="space-y-4 border-t border-white/15 p-4">
        <p className="text-xs text-cream/80">
          Gerar uma nova versão cria um novo PDF sem apagar versões anteriores.
        </p>

        {hasUnsavedSaleChanges ? (
          <p
            id={unsavedNoteId}
            role="status"
            className="border border-brand/50 bg-brand/10 p-3 text-xs text-cream"
          >
            Há alterações não salvas na venda acima. Salve a venda primeiro para
            habilitar a emissão do contrato com os dados atualizados.
          </p>
        ) : null}

        {loading && !ctx ? (
          <p role="status" className="text-sm text-cream/80">
            Carregando dados do contrato…
          </p>
        ) : loadError && !ctx ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-red-400">
              {loadError}
            </p>
            <button
              type="button"
              className={btn.outline}
              onClick={() => {
                loadedVersionRef.current = null;
                setLoadError("");
                setLoading(true);
                getSaleContractContext(saleId)
                  .then((data) => {
                    loadedVersionRef.current = `${saleId}:${saleUpdatedAt ?? ""}`;
                    setCtx(data);
                    setSelectedCustomerId(data?.sale.customerId ?? "");
                  })
                  .catch(() => {
                    setLoadError(
                      "Não foi possível carregar os dados do contrato.",
                    );
                  })
                  .finally(() => setLoading(false));
              }}
            >
              Tentar carregar novamente
            </button>
          </div>
        ) : ctx && sale ? (
          <>
            {preservedPromissory?.status === "blocked" ? (
              <p
                id={promissoryBlockId}
                role="alert"
                className="border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-300"
              >
                {preservedPromissory.reason}
              </p>
            ) : null}

            <form
              onSubmit={handleSubmit}
              onChange={(event) => {
                const target = event.target as EventTarget | null;
                if (
                  target &&
                  "name" in target &&
                  typeof target.name === "string" &&
                  target.name
                ) {
                  dirtyFieldsRef.current.add(target.name);
                }
              }}
              className="space-y-3"
            >
              <fieldset disabled={pending} className="min-w-0 space-y-3">
                <input type="hidden" name="operation" value="document" />
                <input type="hidden" name="kind" value="contrato" />
                <input
                  type="hidden"
                  name="amount"
                  value={moneyInput(sale.salePrice)}
                />
                <Field
                  key={`signal-${signalResetKey}`}
                  label="Sinal já recebido (R$)"
                  name="legacySignalAmount"
                  value={moneyInput(
                    selectedReservation?.deposit || previousSignal?.amount || 0,
                  )}
                />
                {previousSignal?.receiptId ? (
                  <input
                    type="hidden"
                    name="legacySignalReceiptId"
                    value={previousSignal.receiptId}
                  />
                ) : null}
                {sale.customerId ? (
                  <>
                    <input
                      type="hidden"
                      name="customerId"
                      value={sale.customerId}
                    />
                    <p className="text-sm text-cream/80">
                      Comprador da venda:{" "}
                      <span className="font-medium text-cream">
                        {sale.customer?.name ?? "Vinculado"}
                      </span>
                    </p>
                  </>
                ) : (
                  <CustomerSelect
                    ariaLabel="Buscar cliente do contrato"
                    onChange={(id) => {
                      dirtyFieldsRef.current.add("customerId");
                      setSelectedCustomerId(id);
                      if (!dirtyFieldsRef.current.has("legacySignalAmount")) {
                        setSignalResetKey((n) => n + 1);
                      }
                      if (
                        !previousContract &&
                        !hasSaleContract &&
                        !dirtyFieldsRef.current.has("legacyPaymentAmount_pix")
                      ) {
                        setPixResetKey((n) => n + 1);
                      }
                    }}
                  />
                )}
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-cream">
                    Pagamentos reais do saldo
                  </legend>
                  {preservedPromissory?.status === "preserved" ? (
                    <div
                      data-testid="preserved-promissory-summary"
                      className="space-y-1.5 border border-white/15 bg-ink/50 p-3 text-sm"
                    >
                      <p className="font-medium text-cream">
                        Promissória vinculada (preservada na reemissão):{" "}
                        {brl(preservedPromissory.payment.amount)}
                      </p>
                      <ul className="space-y-0.5 text-xs text-cream/80">
                        {(preservedPromissory.payment.notes ?? []).map(
                          (note) => (
                            <li key={note.id}>
                              Nota nº {note.number} · {brl(note.amount)} · vence{" "}
                              {formatCivilDate(note.dueDate)}
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  ) : null}
                  {CONTRACT_METHODS.map(({ id, label }, index) => {
                    const payment = previousPayment(id);
                    return (
                      <div
                        key={id}
                        className="grid gap-2 border border-white/10 p-3 sm:grid-cols-2"
                      >
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            name="legacyPaymentMethod"
                            value={id}
                            defaultChecked={
                              previousContract
                                ? Boolean(payment)
                                : !hasSaleContract && index === 0
                            }
                          />
                          {label}
                        </label>
                        <Field
                          key={id === "pix" ? `pix-${pixResetKey}` : id}
                          label={`Valor · ${label}`}
                          name={`legacyPaymentAmount_${id}`}
                          value={
                            payment
                              ? moneyInput(payment.amount)
                              : !previousContract &&
                                  !hasSaleContract &&
                                  index === 0
                                ? moneyInput(
                                    sale.salePrice -
                                      (selectedReservation?.deposit ||
                                        previousSignal?.amount ||
                                        0),
                                  )
                                : ""
                          }
                        />
                        {id === "troca" ? (
                          <>
                            <Field
                              label="Veículo/descrição da troca"
                              name="legacyTradeVehicle"
                              value={payment?.tradeVehicle}
                            />
                            <Field
                              label="Placa da troca"
                              name="legacyTradePlate"
                              value={payment?.tradePlate}
                            />
                          </>
                        ) : null}
                        {id === "cartao" ? (
                          <Field
                            label="Parcelas no cartão"
                            name="legacyInstallments_cartao"
                            type="number"
                            value={payment?.installments}
                          />
                        ) : null}
                        {id === "financiamento" ? (
                          <>
                            <Field
                              label="Banco do financiamento"
                              name="legacyBank"
                              value={payment?.bank}
                              maxLength={120}
                            />
                            <Field
                              label="Valor da parcela (R$)"
                              name="legacyInstallmentAmount"
                              value={moneyInput(payment?.installmentAmount)}
                            />
                            <Field
                              label="Entrada do financiamento (R$)"
                              name="legacyDownPayment"
                              value={moneyInput(payment?.downPayment)}
                            />
                            <Field
                              label="Parcelas do financiamento"
                              name="legacyInstallments_financiamento"
                              type="number"
                              value={payment?.installments}
                            />
                          </>
                        ) : null}
                        {id === "carta_credito" ? (
                          <>
                            <Field
                              label="Valor total da carta (R$, opcional)"
                              name="legacyTotalLetterAmount"
                              value={moneyInput(payment?.totalLetterAmount)}
                            />
                            <Field
                              label="Administradora da carta de crédito"
                              name="legacyAdministrator"
                              value={payment?.administrator}
                              maxLength={120}
                            />
                            <Field
                              label="Data prevista de liberação"
                              name="legacyExpectedDate"
                              type="date"
                              value={payment?.expectedDate}
                            />
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                </fieldset>
                <p className="text-xs text-cream/80">
                  {selectedReservation && selectedReservation.deposit > 0
                    ? `Sinal da reserva: ${brl(selectedReservation.deposit)}. `
                    : ""}
                  Total da venda: {brl(sale.salePrice)}. A soma das formas deve
                  fechar este valor.
                </p>
                <div
                  className={
                    missingVehiclePlate
                      ? "grid gap-3 sm:grid-cols-2"
                      : "grid gap-3 sm:grid-cols-3"
                  }
                >
                  {missingVehiclePlate ? (
                    <label className="block space-y-1 text-sm">
                      <span>Placa do veículo</span>
                      <input
                        name="plate"
                        type="text"
                        value={plateInput}
                        onChange={(event) =>
                          setPlateInput(formatPlateInput(event.target.value))
                        }
                        maxLength={8}
                        placeholder="ABC1D23 ou ABC-1234"
                        required
                        className={inputClass}
                      />
                      <span className="block text-xs text-cream/75">
                        Veículo sem placa cadastrada. Será salva no cadastro e
                        no contrato.
                      </span>
                    </label>
                  ) : null}
                  <Field
                    label="Chassi"
                    name="chassis"
                    value={ctx.vehicle.chassis ?? ""}
                  />
                  <Field
                    label="RENAVAM"
                    name="renavam"
                    value={ctx.vehicle.renavam ?? ""}
                  />
                  <Field label="RG do cliente" name="rg" />
                </div>
                <SaleEarlyReleaseSection
                  draft={earlyReleaseDraft}
                  totalNumber={sale.salePrice}
                  selectedPayments={previousPayments}
                  defaultReleaseDate={localDateInput(new Date(sale.saleDate))}
                  disabled={pending}
                  onChange={setEarlyReleaseDraft}
                />
                <label className="block text-sm">
                  <span>Observações / condições adicionais</span>
                  <textarea
                    key={`conditions-${saleUpdatedAt ?? ""}-${previousContract?.conditions ?? ""}-${sale.publicNotes}`}
                    name="conditions"
                    maxLength={3000}
                    defaultValue={mergeContractConditions(
                      sale.publicNotes,
                      previousContract?.conditions,
                    )}
                    className={`${inputClass} mt-1`}
                  />
                </label>
                {message ? (
                  <p role="status" aria-live="polite" className="text-sm text-cream">
                    {message}
                  </p>
                ) : null}
                <button
                  type="submit"
                  className={btn.primary}
                  disabled={
                    pending || hasUnsavedSaleChanges || isPromissoryBlocked
                  }
                  aria-describedby={describedByIds || undefined}
                >
                  {pending
                    ? "Emitindo…"
                    : hasSaleContract
                      ? "Emitir nova versão do contrato"
                      : "Emitir contrato desta venda"}
                </button>
              </fieldset>
            </form>

            {documents.length > 0 ? (
              <div className="border-t border-white/15 pt-3">
                <p className="mb-2 text-xs uppercase tracking-wider text-cream/70">
                  Documentos emitidos ({documentsTotal})
                </p>
                {documentsTotal > documents.length ? (
                  <p className="mb-2 text-xs text-cream/80">
                    {pinnedOlderContract
                      ? `Exibindo os ${documents.length - 1} documentos mais recentes e o último contrato desta venda (${documents.length} de ${documentsTotal}).`
                      : `Exibindo os ${documents.length} documentos mais recentes de ${documentsTotal}.`}
                  </p>
                ) : null}
                <ul className="divide-y divide-white/10">
                  {documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <span className="text-sm text-cream">
                        {commercialDocumentKindLabel(doc.kind)}
                        {doc.number ? ` nº ${doc.number}` : ""} · {doc.date}
                      </span>
                      <span className="flex flex-wrap gap-2">
                        <a
                          href={`/api/admin/documentos/${doc.id}?inline`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={btn.outline}
                        >
                          Abrir/Imprimir
                        </a>
                        <a
                          href={`/api/admin/documentos/${doc.id}`}
                          download
                          className={btn.ghost}
                        >
                          Baixar
                        </a>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-cream/80">
            Dados da venda não encontrados.
          </p>
        )}
      </div>
    </details>
  );
}
