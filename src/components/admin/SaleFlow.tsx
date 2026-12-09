"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { resolveRestoredSaleStage, saleDraftFields } from "@/lib/sale-draft";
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
  SaleIds,
  SaleResultData,
  Vehicle,
  VehicleOption,
} from "@/components/admin/SaleFlowStages";
import { adminMutation } from "@/lib/admin-mutation";
import { moneyInput, parseMoneyBR } from "@/lib/admin-money";
import {
  firstSaleProblem,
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
    Boolean(initialVehicle?.reservation && initialVehicle.reservation.deposit > 0),
  );
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [seller, setSeller] = useState("");
  const [commission, setCommission] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SaleResultData | null>(null);
  const [conditions, setConditions] = useState("");
  const [includeProposal, setIncludeProposal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issuingNotes, setIssuingNotes] = useState(false);
  const [newCustomer, setNewCustomer] = useState(false);
  const [ids, setIds] = useState<SaleIds>({
    chassis: initialVehicle?.chassis ?? "",
    renavam: initialVehicle?.renavam ?? "",
    rg: initialCustomer?.rg ?? "",
  });
  const section = useRef<HTMLElement>(null);
  const pendingFocus = useRef<{
    section?: "vehicle" | "customer" | "payment";
    fieldKey?: MissingContractField["key"];
  } | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();

  const restoreDraft = useCallback(
    async (saved: ReturnType<typeof saleDraftFields>) => {
      let restoredVehicle: Vehicle | null =
        saved.vehicleId && initialVehicle?.id === saved.vehicleId
          ? initialVehicle
          : null;
      let restoredCustomer: Customer | null =
        saved.customerId && initialCustomer?.id === saved.customerId
          ? initialCustomer
          : null;

      const needVehicleId =
        saved.vehicleId && !restoredVehicle ? saved.vehicleId : null;
      const needCustomerId =
        saved.customerId && !restoredCustomer ? saved.customerId : null;

      if (needVehicleId || needCustomerId) {
        try {
          const resolved = await resolveSaleDraftEntities({
            vehicleId: needVehicleId,
            customerId: needCustomerId,
          });
          if (needVehicleId) restoredVehicle = resolved.vehicle;
          if (needCustomerId) restoredCustomer = resolved.customer;
        } catch {
          // Falha de rede ao recuperar entidades: mantém seleção manual na etapa 0.
        }
      }

      setVehicle(restoredVehicle);
      setCustomer(restoredCustomer);
      setNewCustomer(false);
      setIds({
        chassis: restoredVehicle?.chassis ?? "",
        renavam: restoredVehicle?.renavam ?? "",
        rg: restoredCustomer?.rg ?? "",
      });
      setStage(
        resolveRestoredSaleStage(
          saved.stage,
          Boolean(restoredVehicle),
          Boolean(restoredCustomer),
        ),
      );
      setTotal(saved.total);
      setPayments(saved.payments);
      setSignal(saved.signal);
      setSeller(saved.seller);
      setCommission(saved.commission);
      setIncludeProposal(saved.includeProposal);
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
    }),
    restoreDraft,
  );

  useEffect(() => {
    if (!recovery.ready) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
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

  const totalNumber = parseMoneyBR(total) ?? 0;
  const heldDeposit =
    vehicle?.reservation && vehicle.reservation.deposit > 0
      ? vehicle.reservation.deposit
      : null;
  const selectedPayments = signal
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
  const paymentTotal = sumContractPayments(selectedPayments);

  const draft: SaleDraft = {
    vehicleId: vehicle?.id ?? "",
    customer,
    total: totalNumber,
    payments: selectedPayments,
    commission,
  };

  function goTo(next: number) {
    setError("");
    setStage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editSection(
    targetStage: number,
    sectionName: "vehicle" | "customer" | "payment",
    fieldKey?: MissingContractField["key"],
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
      if (message.startsWith("Busque um cliente")) {
        section.current
          ?.querySelector<HTMLElement>(
            '[data-sale-section="customer"] [role="combobox"]',
          )
          ?.focus();
        return;
      }
      if (/comissão/i.test(message)) {
        const sellerDetails = section.current?.querySelector<HTMLDetailsElement>(
          "[data-sale-seller-details]",
        );
        if (sellerDetails) sellerDetails.open = true;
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
      if (message.startsWith("Financiamento:")) label = "Número de parcelas";
      else if (message.startsWith("Cartão:")) label = "Parcelas";
      else if (message.startsWith("Troca:")) {
        label = payments.find((p) => p.method === "troca")?.tradeVehicle?.trim()
          ? "Placa"
          : "Veículo/descrição";
      } else if (message.startsWith("Informe o valor de cada")) {
        const payment = selectedPayments.find((p) => p.amount <= 0);
        if (payment?.method === "sinal") label = "Valor do sinal";
        else if (payment) {
          scope = section.current?.querySelector<HTMLElement>(
            `[data-sale-payment="${payment.method}"]`,
          );
          label =
            payment.method === "financiamento" ? "Valor financiado" : "Valor";
        }
      } else if (/valor total|Faltam |pagamentos passam/.test(message)) {
        label = "Valor total negociado";
      }
      const field = Array.from(scope?.querySelectorAll("label") ?? [])
        .find((item) => label && item.textContent?.trim().startsWith(label))
        ?.querySelector<HTMLElement>("input");
      const fallback = section.current?.querySelector<HTMLElement>(
        message.startsWith("Escolha pelo menos")
          ? "button[aria-pressed]"
          : "input:not([type=hidden]):not([type=checkbox]),button",
      );
      (field ?? fallback)?.focus();
    });
  }

  function advance() {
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
        update(parseMoneyBR(value) ?? 0);
      },
      onBlur: () => {
        const parsed = parseMoneyBR(moneyDrafts[key] ?? moneyInput(value));
        if (parsed !== null) update(parsed);
        dropDraft();
      },
    };
  }

  function toggle(method: ContractPaymentMethod) {
    if (method === "sinal") {
      setSignal(!signal);
      setPayments((rows) =>
        !signal
          ? [...rows.filter((p) => p.method !== "sinal"), { method, amount: 0 }]
          : rows.filter((p) => p.method !== "sinal"),
      );
      return;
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
    const draftKey = method === "financiamento" ? "financiado" : method;
    setMoneyDrafts((drafts) => {
      const next = { ...drafts };
      delete next[draftKey];
      return next;
    });
    updatePayment(method, { amount });
  }

  function changeVehicle(item: VehicleOption | null) {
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
    setVehicle(v);
    setTotal(v ? moneyInput(v.price) : "");
    setPayments([]);
    setSignal(Boolean(v?.reservation && v.reservation.deposit > 0));
    setMoneyDrafts({});
    setCustomer(item?.reservedCustomer ?? (item?.reservation ? null : customer));
    setNewCustomer(false);
    setIds({
      chassis: v?.chassis ?? "",
      renavam: v?.renavam ?? "",
      rg: item?.reservedCustomer?.rg ?? customer?.rg ?? "",
    });
  }

  function toggleNewCustomer(checked: boolean) {
    setPayments((rows) =>
      rows.filter((payment) => payment.method !== "promissoria"),
    );
    setNewCustomer(checked);
    if (checked) {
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
      setStage(SALE_STAGE.payment);
      setError(notes);
      focusProblem(notes);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (problem) {
      setStage(problem.stage);
      setError(problem.message);
      focusProblem(problem.message);
      window.scrollTo({ top: 0, behavior: "smooth" });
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
      setError(response.message);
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
      <p className="text-sm text-muted">
        Dados pessoais e textos livres digitados não ficam guardados no
        rascunho.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn.outline} onClick={recovery.retry}>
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
              onVehicleChange={changeVehicle}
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
              moneyField={moneyField}
              onTotalChange={setTotal}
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
              includeProposal={includeProposal}
              conditions={conditions}
              onSellerChange={setSeller}
              onCommissionChange={setCommission}
              onIncludeProposalChange={setIncludeProposal}
              onConditionsChange={setConditions}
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
                disabled={issuingNotes}
                onClick={advance}
              >
                Continuar
              </button>
            )}
          </div>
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
