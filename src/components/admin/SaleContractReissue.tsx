"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCommercial } from "@/app/admin/veiculos/commercial-actions";
import {
  getSaleContractContext,
  type SaleContractContext,
} from "@/app/admin/vendas/actions";
import { CustomerSelect } from "@/components/admin/CommercialPanel";
import { btn, inputClass } from "@/components/admin/ui";
import {
  formatAdminMoney as brl,
  moneyInput,
  parseMoneyBR,
} from "@/lib/admin-money";
import { commercialDocumentKindLabel } from "@/lib/sold-vehicle-view";

const CONTRACT_METHODS = [
  { id: "pix", label: "À vista/PIX" },
  { id: "financiamento", label: "Financiamento" },
  { id: "troca", label: "Troca" },
  { id: "cartao", label: "Cartão" },
] as const;

function Field({
  label,
  name,
  value,
  type = "text",
  required = false,
}: {
  label: string;
  name: string;
  value?: string | number;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        maxLength={type === "text" ? 200 : undefined}
        className={inputClass}
      />
    </label>
  );
}

export function SaleContractReissue({
  saleId,
  defaultOpen = false,
  hasUnsavedSaleChanges = false,
}: {
  saleId: string;
  defaultOpen?: boolean;
  hasUnsavedSaleChanges?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [ctx, setCtx] = useState<SaleContractContext | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    getSaleContractContext(saleId)
      .then((data) => {
        if (!active) return;
        setCtx(data);
        setSelectedCustomerId(data?.sale.customerId ?? "");
      })
      .catch(() => {
        if (active) setLoadError("Não foi possível carregar os dados do contrato.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, saleId]);

  const sale = ctx?.sale;
  const reservation = ctx?.reservation ?? null;
  const documents = ctx?.documents ?? [];
  const selectedReservation =
    reservation?.customerId === selectedCustomerId ? reservation : null;
  const legacyCpf = (value?: string | null) => value?.replace(/\D/g, "");
  const previousContract = sale?.customerId
    ? documents.find(
        (doc) =>
          doc.kind === "contrato" &&
          doc.saleId === sale.id &&
          (doc.customerId === sale.customerId ||
            (!doc.customerId &&
              Boolean(
                sale.customer?.cpf &&
                  legacyCpf(doc.cpf) === legacyCpf(sale.customer.cpf),
              ))),
      )
    : undefined;
  const hasSaleContract = Boolean(
    sale &&
      documents.some(
        (doc) => doc.kind === "contrato" && doc.saleId === sale.id,
      ),
  );
  const previousSignal = previousContract?.signal;
  const previousPayments = previousContract?.payments ?? [];
  const previousPayment = (method: string) =>
    previousPayments.find((payment) => payment.method === method);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ctx) return;
    const form = new FormData(event.currentTarget);
    if (!String(form.get("rg") ?? "").trim()) form.delete("rg");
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
    form.set(
      "payments",
      JSON.stringify([
        ...(signalAmount > 0
          ? [{ method: "sinal", amount: signalAmount, signalDate: previousSignal?.date }]
          : []),
        ...CONTRACT_METHODS.filter(({ id }) => selectedMethods.has(id)).map(
          ({ id }) => ({
            method: id,
            amount: parseMoneyBR(form.get(`legacyPaymentAmount_${id}`)) ?? 0,
            ...(id === "troca"
              ? {
                  tradeVehicle: form.get("legacyTradeVehicle"),
                  tradePlate: form.get("legacyTradePlate"),
                }
              : {}),
            ...(id === "cartao"
              ? { installments: Number(form.get("legacyInstallments_cartao")) }
              : {}),
            ...(id === "financiamento"
              ? {
                  bank: form.get("legacyBank"),
                  downPayment: parseMoneyBR(form.get("legacyDownPayment")) ?? 0,
                  installments: Number(
                    form.get("legacyInstallments_financiamento"),
                  ),
                  installmentAmount:
                    parseMoneyBR(form.get("legacyInstallmentAmount")) ?? 0,
                }
              : {}),
          }),
        ),
      ]),
    );
    start(async () => {
      try {
        const result = await saveCommercial(ctx.vehicle.id, form);
        setMessage(result.message);
        if (result.ok) {
          const refreshed = await getSaleContractContext(saleId);
          setCtx(refreshed);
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
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="mt-5 border border-white/15 bg-asphalt/40"
    >
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 font-display text-sm font-semibold uppercase tracking-wider text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
        <span>Emitir / gerar nova versão do contrato</span>
        <span className="text-xs font-normal normal-case text-cream/75">
          {open ? "Ocultar" : "Abrir"}
        </span>
      </summary>
      <div className="space-y-4 border-t border-white/15 p-4">
        <p className="text-xs text-cream/80">
          Gerar uma nova versão cria um novo PDF sem apagar versões anteriores.
          {hasUnsavedSaleChanges
            ? " Salve as alterações da venda acima antes de emitir um contrato com novos dados."
            : ""}
        </p>

        {loading ? (
          <p role="status" className="text-sm text-cream/80">
            Carregando dados do contrato…
          </p>
        ) : loadError ? (
          <p role="alert" className="text-sm text-red-400">
            {loadError}
          </p>
        ) : ctx && sale ? (
          <>
            <form onSubmit={handleSubmit} className="space-y-3">
              <fieldset disabled={pending} className="min-w-0 space-y-3">
                <input type="hidden" name="operation" value="document" />
                <input type="hidden" name="kind" value="contrato" />
                <input
                  type="hidden"
                  name="amount"
                  value={moneyInput(sale.salePrice)}
                />
                <Field
                  key={`signal-${selectedCustomerId}`}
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
                    onChange={(id) => setSelectedCustomerId(id)}
                  />
                )}
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-cream">
                    Pagamentos reais do saldo
                  </legend>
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
                          key={`${id}-${selectedCustomerId}-${sale.salePrice}`}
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
                <div className="grid gap-3 sm:grid-cols-3">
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
                <label className="block text-sm">
                  <span>Condições adicionais</span>
                  <textarea
                    name="conditions"
                    maxLength={3000}
                    defaultValue={previousContract?.conditions ?? ""}
                    className={`${inputClass} mt-1`}
                  />
                </label>
                {message ? (
                  <p role="status" aria-live="polite" className="text-sm text-cream">
                    {message}
                  </p>
                ) : null}
                <button type="submit" className={btn.primary} disabled={pending}>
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
                  Documentos emitidos
                </p>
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
