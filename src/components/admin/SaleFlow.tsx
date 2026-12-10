"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { restoreSaleDraftState, saleDraftFields } from "@/lib/sale-draft";
import { useSaleDraft } from "./useSaleDraft";
import { stages } from "./SaleFlowStages";
import { useRouter } from "next/navigation";
import {
  finalizeSaleFlow,
  resolveSaleDraftEntities,
} from "@/app/admin/vendas/actions";
import { AdminPageHeader, btn } from "@/components/admin/ui";
import { useConfirmDialog } from "@/components/admin/useConfirmDialog";
import {
  PaymentStage,
  ReviewStage,
  SaleResult,
  StageProgress,
  VehicleCustomerStage,
} from "@/components/admin/SaleFlowStages";
import type {
  Customer,
  DuplicateCheckOutcome,
  SaleIds,
  SaleResultData,
  Vehicle,
  VehicleOption,
} from "@/components/admin/SaleFlowStages";
import { adminMutation } from "@/lib/admin-mutation";
import { moneyInput, parseMoneyBR } from "@/lib/admin-money";
import {
  applyMoneyDraftsToPayments,
  firstSaleProblem,
  hasReservationCustomerMismatch,
  parseMoneyDraftBR,
  resolveHeldDeposit,
  SALE_STAGE,
  validateSaleStage,
  type MissingContractField,
  type SaleDraft,
} from "@/lib/sale-flow-validation";
import {
  sumContractPayments,
  type ContractPaymentItem,
  type ContractPaymentMethod,
} from "@/lib/admin-commercial";

export function SaleFlow({
  initialVehicle,
  initialCustomer,
}: {
  initialVehicle: Vehicle | null;
  initialCustomer: Customer | null;
}) {
  const router = useRouter();
  const [stage, setStage] = useState(0);
  const [vehicle, setVehicle] = useState<Vehicle | null>(initialVehicle);
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [total, setTotal] = useState(
    initialVehicle ? moneyInput(initialVehicle.price) : "",
  );
  const [payments, setPayments] = useState<ContractPaymentItem[]>([]);
  const [signal, setSignal] = useState(
    resolveHeldDeposit(initialVehicle, initialCustomer) !== null,
  );
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [seller, setSeller] = useState("");
  const [commission, setCommission] = useState("");
  const [sellerOpenSignal, setSellerOpenSignal] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SaleResultData | null>(null);
  const [conditions, setConditions] = useState("");
  const [includeProposal, setIncludeProposal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issuingNotes, setIssuingNotes] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [newCustomer, setNewCustomer] = useState(false);
  const [ids, setIds] = useState<SaleIds>({
    chassis: initialVehicle?.chassis ?? "",
    renavam: initialVehicle?.renavam ?? "",
    rg: initialCustomer?.rg ?? "",
  });
  const section = useRef<HTMLElement>(null);
  const advancingRef = useRef(false);
  const duplicateCheckRef = useRef<
    (() => Promise<DuplicateCheckOutcome>) | null
  >(null);
  const pendingFocus = useRef<{
    section?: "vehicle" | "customer" | "payment";
    fieldKey?: MissingContractField["key"] | "conditions";
    problemMessage?: string;
  } | null>(null);
  const focusProblemRef = useRef<(message: string) => void>(() => {});
  const [confirm, confirmDialog] = useConfirmDialog();

  const restoreDraft = useCallback(
    async (saved: ReturnType<typeof saleDraftFields>) => {
      const restored = await restoreSaleDraftState(saved, {
        initialVehicle,
        initialCustomer,
        resolveEntities: resolveSaleDraftEntities,
      });

      setVehicle(restored.vehicle);
      setCustomer(restored.customer);
      setNewCustomer(false);
      setIds(restored.ids);
      setStage(restored.stage);
      setTotal(restored.total);
      setPayments(restored.payments);
      setSignal(restored.signal);
      setSeller(restored.seller);
      setCommission(restored.commission);
      if (restored.seller.trim() || restored.commission.trim()) {
        setSellerOpenSignal((value) => value + 1);
      }
      setIncludeProposal(restored.includeProposal);
      setConditions(restored.conditions);
    },
    [initialVehicle, initialCustomer],
  );

  const recovery = useSaleDraft(
    `sale:${initialVehicle?.id ?? "new"}:${initialCustomer?.id ?? "any"}`,
    saleDraftFields({
      stage,
      vehicleId: vehicle?.id,
      customerId: customer?.id,
      total,
      payments,
      signal,
      seller,
      commission,
      includeProposal,
      conditions,
    }),
    restoreDraft,
  );

  useEffect(() => {
    if (!recovery.ready) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target?.problemMessage) {
      focusProblemRef.current(target.problemMessage);
      return;
    }
    if (target?.fieldKey) {
      const input = section.current?.querySelector<HTMLElement>(
        `[data-sale-field="${target.fieldKey}"]`,
      );
      if (input) {
        input.focus();
        return;
      }
    }
    if (target?.section === "vehicle" || target?.section === "customer") {
      const scope = section.current?.querySelector<HTMLElement>(
        `[data-sale-section="${target.section}"]`,
      );
      const focusable = scope?.querySelector<HTMLElement>(
        "input:not([type=hidden]),button",
      );
      if (focusable) {
        focusable.focus();
        return;
      }
    }
    section.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [stage, recovery.ready]);

  const totalNumber = parseMoneyDraftBR(total) ?? 0;
  const heldDeposit = resolveHeldDeposit(vehicle, customer);
  const baseSelectedPayments = signal
    ? [
        ...payments.filter((p) => p.method !== "sinal"),
        {
          method: "sinal" as const,
          amount:
            heldDeposit ??
            payments.find((p) => p.method === "sinal")?.amount ??
            0,
        },
      ]
    : payments;
  const selectedPayments = applyMoneyDraftsToPayments(
    baseSelectedPayments,
    moneyDrafts,
  );
  const paymentTotal = sumContractPayments(selectedPayments);

  const draft: SaleDraft = {
    vehicleId: vehicle?.id ?? "",
    customer,
    total: totalNumber,
    payments: selectedPayments,
    commission,
    hasReservationMismatch: hasReservationCustomerMismatch(vehicle, customer),
  };

  function goTo(next: number) {
    setError("");
    setCheckingDuplicate(false);
    setStage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editSection(
    targetStage: number,
    sectionName: "vehicle" | "customer" | "payment",
    fieldKey?: MissingContractField["key"] | "conditions",
  ) {
    pendingFocus.current = { section: sectionName, fieldKey };
    goTo(targetStage);
  }

  function notesProblem(forStage: number) {
    if (
      forStage !== SALE_STAGE.payment ||
      !payments.some((p) => p.method === "promissoria" && !p.noteIds?.length)
    ) {
      return null;
    }
    return "Promissória: emita as notas antes de continuar.";
  }

  function focusProblem(message: string) {
    requestAnimationFrame(() => {
      if (message.startsWith("Escolha o veículo")) {
        section.current
          ?.querySelector<HTMLElement>(
            '[data-sale-section="vehicle"] [role="combobox"]',
          )
          ?.focus();
        return;
      }
      if (
        message.startsWith("Busque um cliente") ||
        message.startsWith("A reserva ativa")
      ) {
        const customerTarget =
          section.current?.querySelector<HTMLElement>(
            '[data-sale-section="customer"] [role="combobox"]',
          ) ??
          section.current?.querySelector<HTMLElement>(
            '[data-sale-section="customer"] input:not([type=hidden])',
          );
        customerTarget?.focus();
        return;
      }
      if (/comissão/i.test(message)) {
        setSellerOpenSignal((value) => value + 1);
      }
      let label = /nome/i.test(message)
        ? "Nome"
        : /telefone/i.test(message)
          ? "Telefone"
          : /CPF/.test(message)
            ? "CPF"
            : /comissão/i.test(message)
              ? "Comissão"
              : "";
      let scope: HTMLElement | null | undefined = section.current;
      if (message.startsWith("Financiamento:")) {
        scope =
          section.current?.querySelector<HTMLElement>(
            '[data-sale-payment="financiamento"]',
          ) ?? section.current;
        if (/banco/i.test(message)) label = "Banco";
        else if (/valor da parcela/i.test(message)) label = "Valor da parcela";
        else if (/valor financiado/i.test(message)) label = "Valor financiado";
        else label = "Número de parcelas";
      } else if (message.startsWith("Carta de crédito:")) {
        scope =
          section.current?.querySelector<HTMLElement>(
            '[data-sale-payment="carta_credito"]',
          ) ?? section.current;
        if (/data/i.test(message)) label = "Data prevista de liberação";
        else if (/valor/i.test(message)) label = "Valor";
        else label = "Administradora";
      } else if (message.startsWith("Cartão:")) label = "Parcelas";
      else if (message.startsWith("Troca:")) {
        label = payments.find((p) => p.method === "troca")?.tradeVehicle?.trim()
          ? "Placa"
          : "Veículo/descrição";
      } else if (message.startsWith("Informe o valor de cada")) {
        const payment = selectedPayments.find((p) => p.amount <= 0);
        if (payment?.method === "sinal") label = "Valor do sinal";
        else if (payment) {
          scope =
            section.current?.querySelector<HTMLElement>(
              `[data-sale-payment="${payment.method}"]`,
            ) ?? section.current;
          label =
            payment.method === "financiamento" ? "Valor financiado" : "Valor";
        }
      } else if (/valor total|Faltam |pagamentos passam/.test(message)) {
        label = "Valor total negociado";
      }
      const field = Array.from(scope?.querySelectorAll("label") ?? [])
        .find((item) => label && item.textContent?.trim().startsWith(label))
        ?.querySelector<HTMLElement>("input,textarea,select");
      const fallback =
        scope?.querySelector<HTMLElement>(
          message.startsWith("Escolha pelo menos")
            ? "button[aria-pressed]"
            : "input:not([type=hidden]):not([type=checkbox]),textarea,button",
        ) ??
        section.current?.querySelector<HTMLElement>(
          message.startsWith("Escolha pelo menos")
            ? "button[aria-pressed]"
            : "input:not([type=hidden]):not([type=checkbox]),textarea,button",
        ) ??
        section.current?.querySelector<HTMLElement>("h2");
      if (typeof (field ?? fallback)?.focus === "function") {
        (field ?? fallback)?.focus();
      }
    });
  }
  focusProblemRef.current = focusProblem;

  function isPaymentProblemMessage(message: string): boolean {
    return /^(Financiamento:|Carta de crédito:|Cartão:|Troca:|Informe o valor|Escolha pelo menos|A soma dos pagamentos|Selecione cada forma|Complete os campos|Faltam |Os pagamentos passam)/i.test(
      message,
    );
  }

  function showStageProblem(targetStage: number, message: string) {
    setError(message);
    if (stage !== targetStage) {
      pendingFocus.current = { problemMessage: message };
      setStage(targetStage);
    } else {
      focusProblem(message);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function advance() {
    if (advancingRef.current) return;
    if (stage === SALE_STAGE.vehicleCustomer && newCustomer) {
      advancingRef.current = true;
      setAdvancing(true);
      try {
        const outcome = await duplicateCheckRef.current?.();
        if (outcome?.aborted) return;
        if (outcome?.duplicate) {
          // O banner role="alert" em VehicleCustomerStage já anuncia a duplicidade e foca "Usar este cadastro".
          setError("");
          return;
        }
      } finally {
        advancingRef.current = false;
        setAdvancing(false);
      }
    }
    const message = validateSaleStage(stage, draft) ?? notesProblem(stage);
    if (message) {
      setError(message);
      focusProblem(message);
      return;
    }
    goTo(stage + 1);
  }

  function moneyField(
    key: string,
    value: number,
    update: (amount: number) => void,
  ) {
    const dropDraft = () =>
      setMoneyDrafts((drafts) => {
        const next = { ...drafts };
        delete next[key];
        return next;
      });
    return {
      value: moneyDrafts[key] ?? moneyInput(value),
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value;
        setMoneyDrafts((drafts) => ({ ...drafts, [key]: value }));
        update(parseMoneyDraftBR(value) ?? 0);
      },
      onBlur: () => {
        const parsed = parseMoneyDraftBR(moneyDrafts[key] ?? moneyInput(value));
        if (parsed !== null) update(parsed);
        dropDraft();
      },
    };
  }

  function toggle(method: ContractPaymentMethod) {
    if (method === "sinal") {
      setSignal(!signal);
      if (signal) {
        setMoneyDrafts((drafts) => {
          const next = { ...drafts };
          delete next.signal;
          return next;
        });
      }
      setPayments((rows) =>
        !signal
          ? [...rows.filter((p) => p.method !== "sinal"), { method, amount: 0 }]
          : rows.filter((p) => p.method !== "sinal"),
      );
      return;
    }
    const removing = payments.some((p) => p.method === method);
    if (removing) {
      setMoneyDrafts((drafts) => {
        const next = { ...drafts };
        if (method === "financiamento") {
          delete next.financiado;
          delete next.entrada;
          delete next.parcela;
        } else {
          delete next[method];
        }
        return next;
      });
    }
    setPayments((rows) =>
      rows.some((p) => p.method === method)
        ? rows.filter((p) => p.method !== method)
        : [...rows, { method, amount: 0 }],
    );
  }

  function updatePayment(
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) {
    setPayments((rows) =>
      rows.map((p) => (p.method === method ? { ...p, ...patch } : p)),
    );
  }

  function useRemainingForPayment(
    method: ContractPaymentMethod,
    amount: number,
  ) {
    const committed = applyMoneyDraftsToPayments(payments, moneyDrafts);
    const nextPayments = committed.map((p) =>
      p.method === method ? { ...p, amount } : p,
    );
    setMoneyDrafts({});
    setPayments(nextPayments);
  }

  async function changeVehicle(item: VehicleOption | null) {
    const v = item
      ? {
          id: item.id,
          label: item.label,
          price: item.price,
          status: item.status,
          reservation: item.reservation,
          chassis: item.chassis,
          renavam: item.renavam,
        }
      : null;

    let nextCustomer = customer;
    let nextNewCustomer = newCustomer;

    if (item?.reservedCustomer) {
      const hasCurrentBuyer = Boolean(
        customer &&
          (customer.id || customer.name.trim() || customer.phone.trim()),
      );
      if (!hasCurrentBuyer) {
        nextCustomer = item.reservedCustomer;
        nextNewCustomer = false;
      } else if (customer?.id !== item.reservedCustomer.id) {
        const switchToHolder = await confirm({
          title: "Usar titular da reserva?",
          description: `Este carro tem reserva ativa de ${item.reservedCustomer.name}. Deseja trocar o comprador atual pelo titular da reserva?`,
          confirmLabel: "Usar titular da reserva",
          cancelLabel: "Manter comprador atual",
          danger: false,
        });
        if (switchToHolder) {
          nextCustomer = item.reservedCustomer;
          nextNewCustomer = false;
        }
      }
    }

    setVehicle(v);
    setTotal(v ? moneyInput(v.price) : "");
    setPayments([]);
    setSignal(resolveHeldDeposit(v, nextCustomer) !== null);
    setMoneyDrafts({});
    setCustomer(nextCustomer);
    setNewCustomer(nextNewCustomer);
    setIds({
      chassis: v?.chassis ?? "",
      renavam: v?.renavam ?? "",
      rg:
        nextCustomer?.id && nextCustomer.id !== customer?.id
          ? nextCustomer.rg
          : ids.rg,
    });
  }

  function toggleNewCustomer(checked: boolean) {
    setPayments((rows) =>
      rows.filter((payment) => payment.method !== "promissoria"),
    );
    setNewCustomer(checked);
    if (checked) {
      if (!payments.some((payment) => payment.method === "sinal")) {
        setSignal(false);
      }
      setCustomer({
        id: "",
        label: "Novo cliente",
        name: "",
        phone: "",
        cpf: "",
        rg: "",
        address: "",
      });
      setIds({ ...ids, rg: "" });
    } else {
      setCustomer(null);
    }
  }

  function pickCustomer(item: Customer | null) {
    setPayments((rows) =>
      rows.filter((payment) => payment.method !== "promissoria"),
    );
    setCustomer(item);
    if (resolveHeldDeposit(vehicle, item) !== null) {
      setSignal(true);
    } else if (!payments.some((payment) => payment.method === "sinal")) {
      setSignal(false);
    }
    setIds({ ...ids, rg: item?.rg ?? "" });
  }

  function useExistingCustomer(item: Customer) {
    setNewCustomer(false);
    pickCustomer(item);
  }

  async function submit() {
    const problem = firstSaleProblem(draft);
    const notes = notesProblem(SALE_STAGE.payment);
    if (!problem && notes) {
      showStageProblem(SALE_STAGE.payment, notes);
      return;
    }
    if (problem) {
      showStageProblem(problem.stage, problem.message);
      return;
    }
    setBusy(true);
    setError("");
    const response = await adminMutation(() =>
      finalizeSaleFlow(
        JSON.stringify({
          vehicleId: vehicle?.id,
          customerId: newCustomer ? "novo" : customer?.id,
          customerName: customer?.name,
          customerPhone: customer?.phone,
          cpf: customer?.cpf,
          address: customer?.address,
          total: totalNumber,
          payments: selectedPayments,
          signal,
          seller,
          commission: commission ? parseMoneyBR(commission) : null,
          conditions,
          includeProposal,
          ...ids,
        }),
      ),
    );
    setBusy(false);
    if (!response.ok) {
      if (isPaymentProblemMessage(response.message)) {
        showStageProblem(SALE_STAGE.payment, response.message);
      } else {
        setError(response.message);
      }
      return;
    }
    try {
      await recovery.clear();
    } catch {
      /* A venda já foi registrada; uma recuperação antiga será conferida pelo servidor. */
      recovery.release();
    }
    setResult({
      saleId: response.saleId!,
      vehicleId: vehicle!.id,
      contractId: response.contractId!,
      receiptId: response.receiptId,
      proposalId: response.proposalId,
    });
    router.refresh();
  }

  if (result) return <SaleResult result={result} />;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <AdminPageHeader
        title="Iniciar venda"
        subtitle="Registre os dados do negócio e gere o contrato em 3 etapas."
      />
      <p role="status" className="text-sm text-muted">
        {recovery.status}
      </p>
      {recovery.restoreFailed ? (
        <div
          role="alert"
          className="flex flex-col gap-2 border border-red-500/40 bg-red-500/10 p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-red-300">
            Falha ao restaurar o rascunho. Os dados salvos não foram
            sobrescritos.
          </p>
          <button
            type="button"
            className={`${btn.outline} shrink-0`}
            onClick={recovery.retryRestore}
          >
            Tentar de novo
          </button>
        </div>
      ) : null}
      <p className="text-sm text-muted">
        Dados pessoais do comprador (CPF, RG, telefone e endereço) não ficam
        guardados no rascunho.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={btn.outline}
          disabled={!recovery.ready || recovery.restoreFailed || busy || issuingNotes}
          onClick={recovery.retry}
        >
          Guardar rascunho agora
        </button>
        <button
          type="button"
          className={btn.ghost}
          disabled={busy || issuingNotes || !recovery.ready}
          onClick={async () => {
            if (
              !(await confirm({
                title: "Descartar o rascunho desta venda?",
                description: "Notas já emitidas continuam no histórico.",
                confirmLabel: "Descartar rascunho",
              }))
            )
              return;
            try {
              await recovery.clear();
              window.location.reload();
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : "Não foi possível descartar.",
              );
            }
          }}
        >
          Descartar rascunho
        </button>
      </div>
      <StageProgress stage={stage} />
      <section
        ref={section}
        aria-label={stages[stage]}
        className="space-y-4 rounded-xl border border-line p-4 sm:p-6"
      >
        <fieldset disabled={!recovery.ready || busy} className="contents">
          {stage === SALE_STAGE.vehicleCustomer && (
            <VehicleCustomerStage
              vehicle={vehicle}
              customer={customer}
              newCustomer={newCustomer}
              ids={ids}
              duplicateCheckRef={duplicateCheckRef}
              onVehicleChange={(item) => void changeVehicle(item)}
              onNewCustomerToggle={toggleNewCustomer}
              onCustomerPick={pickCustomer}
              onCustomerEdit={(item) => {
                if (item.cpf !== customer?.cpf) {
                  setPayments((rows) =>
                    rows.filter((payment) => payment.method !== "promissoria"),
                  );
                }
                setCustomer(item);
              }}
              onUseExistingCustomer={useExistingCustomer}
              onIdsChange={setIds}
              onCheckingDuplicateChange={setCheckingDuplicate}
            />
          )}
          {stage === SALE_STAGE.payment && (
            <PaymentStage
              customer={customer ? { ...customer, rg: ids.rg } : null}
              notesBusy={issuingNotes}
              onBusyChange={setIssuingNotes}
              vehicle={vehicle}
              total={total}
              payments={payments}
              selectedPayments={selectedPayments}
              signal={signal}
              paymentTotal={paymentTotal}
              totalNumber={totalNumber}
              conditions={conditions}
              moneyField={moneyField}
              onTotalChange={setTotal}
              onConditionsChange={setConditions}
              onToggle={toggle}
              updatePayment={updatePayment}
              onUseRemaining={useRemainingForPayment}
            />
          )}
          {stage === SALE_STAGE.review && (
            <ReviewStage
              vehicle={vehicle}
              customer={customer}
              ids={ids}
              totalNumber={totalNumber}
              selectedPayments={selectedPayments}
              seller={seller}
              commission={commission}
              sellerOpenSignal={sellerOpenSignal}
              includeProposal={includeProposal}
              conditions={conditions}
              onSellerChange={setSeller}
              onCommissionChange={setCommission}
              onIncludeProposalChange={setIncludeProposal}
              onEditSection={editSection}
            />
          )}
          {error && (
            <p
              role="alert"
              className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400"
            >
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <button
              type="button"
              className={`${btn.outline} w-full sm:w-auto`}
              disabled={stage === 0 || busy || issuingNotes}
              onClick={() => goTo(stage - 1)}
            >
              Voltar
            </button>
            {stage < SALE_STAGE.review && (
              <button
                type="button"
                className={`${btn.primary} w-full sm:w-auto`}
                disabled={issuingNotes || advancing}
                onClick={() => void advance()}
              >
                {advancing ? "Verificando cadastro…" : "Continuar"}
              </button>
            )}
          </div>
          {stage === SALE_STAGE.vehicleCustomer &&
          newCustomer &&
          checkingDuplicate ? (
            <p role="status" aria-live="polite" className="text-xs text-muted">
              Verificando se já existe cliente com este telefone ou CPF…
            </p>
          ) : null}
        </fieldset>
      </section>
      {stage === SALE_STAGE.review && (
        <button
          type="button"
          className={`${btn.primary} w-full sm:w-auto`}
          disabled={busy || issuingNotes}
          onClick={submit}
        >
          {busy ? "Registrando…" : "Gerar contrato e registrar venda"}
        </button>
      )}
      {confirmDialog}
    </div>
  );
}
