"use client";

import { useEffect, useId, useRef, useState } from "react";
import { adminDate } from "@/lib/admin-date";
import { SalePromissoryPayment } from "./SalePromissoryPayment";
import { SearchSelect } from "@/components/admin/SearchSelect";
import { AdminPageHeader, btn, inputClass } from "@/components/admin/ui";
import { formatAdminMoney, parseMoneyBR } from "@/lib/admin-money";
import {
  formatCartaCreditoPhrase,
  type ContractPaymentItem,
  type ContractPaymentMethod,
} from "@/lib/admin-commercial";
import {
  formatCpfBR,
  formatPhoneBR,
  formatPlateDisplay,
  formatPlateInput,
} from "@/lib/format";
import {
  computeRemainingForPayment,
  duplicateCustomerQueries,
  findDuplicateCustomer,
  hasReservationCustomerMismatch,
  lastMethodEligibleForRemaining,
  mergeCustomerCandidates,
  missingContractFields,
  resolveHeldDeposit,
  SALE_STAGE,
  type MissingContractField,
} from "@/lib/sale-flow-validation";

export type Vehicle = {
  id: string;
  label: string;
  price: number;
  status: string;
  plate: string | null;
  chassis: string | null;
  renavam: string | null;
  reservation: { customerId: string; customerName: string; deposit: number } | null;
};
export type Customer = {
  id: string;
  label: string;
  name: string;
  phone: string;
  cpf: string;
  rg: string;
  address: string;
};
export type VehicleOption = Vehicle & { reservedCustomer?: Customer };
export type SaleIds = { plate: string; chassis: string; renavam: string; rg: string };
export type SaleResultData = {
  saleId: string;
  vehicleId: string;
  contractId: string;
  receiptId?: string;
  proposalId?: string;
};
export type DuplicateCheckOutcome = {
  duplicate: Customer | null;
  aborted: boolean;
};
type MoneyField = {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onBlur: () => void;
};
type MoneyFieldFactory = (
  key: string,
  value: number,
  update: (amount: number) => void,
) => MoneyField;

export const stages = [
  "Carro e comprador",
  "Pagamento",
  "Revisar e gerar contrato",
] as const;

type ControlProps = {
  label: string;
  value: string | number;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLInputElement>) => void;
  type?: string;
  min?: string;
  max?: string;
  step?: string;
  maxLength?: number;
  placeholder?: string;
  inputMode?: "numeric" | "decimal" | "tel";
  hint?: string;
  fieldKey?: string;
  describedBy?: string;
  className?: string;
};

function Control({
  label,
  value,
  onChange,
  onBlur,
  type = "text",
  min,
  max,
  step,
  maxLength,
  placeholder,
  inputMode,
  hint,
  fieldKey,
  describedBy,
  className,
}: ControlProps) {
  return (
    <div className={className}>
      <label className="block text-xs font-medium text-muted">
        {label}
        <input
          type={type}
          min={min}
          max={max}
          step={step}
          maxLength={maxLength}
          placeholder={placeholder}
          inputMode={inputMode}
          autoComplete="off"
          data-sale-field={fieldKey}
          aria-describedby={describedBy}
          className={`${inputClass} mt-1.5`}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
        />
      </label>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export async function searchVehicles(
  q: string,
  signal?: AbortSignal,
): Promise<VehicleOption[]> {
  const response = await fetch(
    `/api/admin/vendas/veiculos?q=${encodeURIComponent(q)}&take=20`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "Sessão expirada. Entre novamente."
        : "Não foi possível buscar. Tente novamente.",
    );
  }
  const data = await response.json();
  type ApiVehicle = Vehicle & {
    brand: string;
    model: string;
    yearModel: number;
    reservation: {
      customerId: string;
      customer: Omit<Customer, "label">;
      deposit: number;
    } | null;
  };
  return (data.vehicles ?? []).map((item: ApiVehicle) => {
    const held = item.reservation;
    return {
      ...item,
      label: `${item.brand} ${item.model} ${item.yearModel} · ${formatAdminMoney(item.price)}`,
      reservation: held
        ? {
            customerId: held.customerId,
            customerName: held.customer.name,
            deposit: held.deposit,
          }
        : null,
      reservedCustomer: held
        ? {
            ...held.customer,
            label: `${held.customer.name} · ${held.customer.phone}`,
            cpf: held.customer.cpf ?? "",
            rg: held.customer.rg ?? "",
            address: held.customer.address ?? "",
          }
        : undefined,
    };
  });
}

export async function searchCustomers(
  q: string,
  signal?: AbortSignal,
): Promise<Customer[]> {
  const response = await fetch(
    `/api/admin/clientes?q=${encodeURIComponent(q)}&take=20`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "Sessão expirada. Entre novamente."
        : "Não foi possível buscar. Tente novamente.",
    );
  }
  const data = await response.json();
  return (data.customers ?? []).map((item: Customer) => ({
    ...item,
    phone: item.phone ?? "",
    cpf: item.cpf ?? "",
    rg: item.rg ?? "",
    address: item.address ?? "",
    label: `${item.name} · ${item.phone ?? ""}`,
  }));
}

function methodLabel(method: ContractPaymentMethod) {
  switch (method) {
    case "pix":
      return "À vista/PIX";
    case "cartao":
      return "Cartão";
    case "promissoria":
      return "Promissória";
    case "carta_credito":
      return "Carta de crédito";
    case "financiamento":
      return "Financiamento";
    case "troca":
      return "Troca";
    case "sinal":
      return "Sinal";
  }
}

function describePayment(p: ContractPaymentItem, hasReservedSignal: boolean) {
  if (p.method === "promissoria") {
    return `Promissórias: ${formatAdminMoney(p.amount)} · ${(p.notes ?? [])
      .map(
        (note) =>
          `nº ${note.number}, vence ${note.dueDate.split("-").reverse().join("/")}`,
      )
      .join("; ")}`;
  }
  if (p.method === "pix") return `À vista/PIX ${formatAdminMoney(p.amount)}`;
  if (p.method === "financiamento") {
    const parts = [
      p.bank?.trim() ? `banco ${p.bank.trim()}` : "",
      p.downPayment && p.downPayment > 0
        ? `entrada adicional ${formatAdminMoney(p.downPayment)}`
        : "",
      `financiado ${formatAdminMoney(p.amount)}`,
      p.installments
        ? `${p.installments}x${p.installmentAmount ? ` de ${formatAdminMoney(p.installmentAmount)}` : ""}`
        : "",
    ].filter(Boolean);
    return `Financiamento: ${parts.join(" · ")}`;
  }
  if (p.method === "carta_credito") {
    return `Carta de crédito: ${formatCartaCreditoPhrase(p)}`;
  }
  if (p.method === "troca") {
    return `Troca: ${p.tradeVehicle ?? ""} · ${p.tradePlate ?? ""} · ${formatAdminMoney(p.amount)}`;
  }
  if (p.method === "cartao") {
    return `Cartão: ${formatAdminMoney(p.amount)} · ${p.installments ?? 0} parcelas`;
  }
  return `Sinal: ${formatAdminMoney(p.amount)}${hasReservedSignal ? " (reserva)" : ""}`;
}

export function StageProgress({ stage }: { stage: number }) {
  const percent = Math.round(((stage + 1) / stages.length) * 100);
  return (
    <nav aria-label="Etapas da venda" className="space-y-2">
      <div
        className="space-y-1.5 sm:hidden"
        data-testid="sale-mobile-stepper"
        aria-hidden="true"
      >
        <p className="font-display text-xs font-semibold uppercase tracking-wide text-cream">
          Etapa {stage + 1} de {stages.length} · {stages[stage]}
        </p>
        <div className="h-1.5 w-full overflow-hidden bg-white/15">
          <div
            className="h-full bg-brand transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <ol
        className="sr-only sm:not-sr-only sm:grid sm:grid-cols-3 sm:gap-2"
        aria-label="Etapas"
      >
        {stages.map((name, i) => (
          <li
            key={name}
            aria-current={i === stage ? "step" : undefined}
            className={`min-w-0 break-words border-b-2 py-2 text-xs ${
              i === stage
                ? "border-brand font-semibold text-cream"
                : i < stage
                  ? "border-white/40 text-cream/80"
                  : "border-line text-muted"
            }`}
          >
            <span className="mr-1 font-display">{i + 1}.</span>
            {name}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function VehicleCustomerStage({
  vehicle,
  customer,
  newCustomer,
  ids,
  duplicateCheckRef,
  onVehicleChange,
  onNewCustomerToggle,
  onCustomerPick,
  onCustomerEdit,
  onUseExistingCustomer,
  onIdsChange,
  onCheckingDuplicateChange,
}: {
  vehicle: Vehicle | null;
  customer: Customer | null;
  newCustomer: boolean;
  ids: SaleIds;
  duplicateCheckRef: React.MutableRefObject<
    (() => Promise<DuplicateCheckOutcome>) | null
  >;
  onVehicleChange: (item: VehicleOption | null) => void;
  onNewCustomerToggle: (checked: boolean) => void;
  onCustomerPick: (customer: Customer | null) => void;
  onCustomerEdit: (customer: Customer) => void;
  onUseExistingCustomer: (customer: Customer) => void;
  onIdsChange: (ids: SaleIds) => void;
  onCheckingDuplicateChange?: (checking: boolean) => void;
}) {
  const duplicateAlertId = useId();
  const [duplicate, setDuplicate] = useState<Customer | null>(null);
  const checkAbort = useRef<AbortController | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<DuplicateCheckOutcome>;
  } | null>(null);
  const lastResultRef = useRef<{ key: string; found: Customer | null } | null>(
    null,
  );
  const useExistingBtnRef = useRef<HTMLButtonElement | null>(null);
  const customerRef = useRef(customer);
  customerRef.current = customer;
  const newCustomerRef = useRef(newCustomer);
  newCustomerRef.current = newCustomer;
  const reservationMismatch = hasReservationCustomerMismatch(vehicle, customer);

  function cancelDuplicateCheck() {
    checkAbort.current?.abort();
    checkAbort.current = null;
    inFlightRef.current = null;
    lastResultRef.current = null;
    setDuplicate(null);
    onCheckingDuplicateChange?.(false);
  }

  useEffect(() => {
    return () => {
      checkAbort.current?.abort();
      onCheckingDuplicateChange?.(false);
    };
  }, [onCheckingDuplicateChange]);

  function checkDuplicateCustomer(
    phoneValue: string,
    cpfValue: string,
  ): Promise<DuplicateCheckOutcome> {
    if (!newCustomerRef.current) {
      return Promise.resolve({ duplicate: null, aborted: false });
    }
    const queries = duplicateCustomerQueries({
      phone: phoneValue,
      cpf: cpfValue,
    });
    const key = queries.join("|");
    if (!key) {
      cancelDuplicateCheck();
      lastResultRef.current = { key: "", found: null };
      return Promise.resolve({ duplicate: null, aborted: false });
    }
    if (inFlightRef.current?.key === key) {
      return inFlightRef.current.promise;
    }
    if (lastResultRef.current?.key === key) {
      return Promise.resolve({
        duplicate: lastResultRef.current.found,
        aborted: false,
      });
    }

    checkAbort.current?.abort();
    const controller = new AbortController();
    checkAbort.current = controller;
    onCheckingDuplicateChange?.(true);

    const promise: Promise<DuplicateCheckOutcome> = Promise.all(
      queries.map((query) => searchCustomers(query, controller.signal)),
    )
      .then((lists) => {
        if (controller.signal.aborted) {
          return { duplicate: null, aborted: true };
        }
        const candidates = mergeCustomerCandidates(lists);
        const found = findDuplicateCustomer(candidates, {
          phone: phoneValue,
          cpf: cpfValue,
        });
        lastResultRef.current = { key, found };
        setDuplicate(found);
        return { duplicate: found, aborted: false };
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return { duplicate: null, aborted: true };
        }
        // Erro transitório na busca de duplicidade não bloqueia o preenchimento.
        return { duplicate: null, aborted: false };
      })
      .finally(() => {
        if (inFlightRef.current?.key === key) {
          inFlightRef.current = null;
        }
        if (!controller.signal.aborted) {
          onCheckingDuplicateChange?.(false);
        }
      });

    inFlightRef.current = { key, promise };
    return promise;
  }

  const runDuplicateCheckRef = useRef<() => Promise<DuplicateCheckOutcome>>(
    async () => ({ duplicate: null, aborted: false }),
  );
  runDuplicateCheckRef.current = async () => {
    const currentCustomer = customerRef.current;
    if (!newCustomerRef.current || !currentCustomer) {
      return { duplicate: null, aborted: false };
    }
    const outcome = await checkDuplicateCustomer(
      currentCustomer.phone,
      currentCustomer.cpf,
    );
    if (!outcome.aborted && outcome.duplicate) {
      requestAnimationFrame(() => useExistingBtnRef.current?.focus());
    }
    return outcome;
  };

  useEffect(() => {
    duplicateCheckRef.current = () => runDuplicateCheckRef.current();
    return () => {
      duplicateCheckRef.current = null;
    };
  }, [duplicateCheckRef]);

  return (
    <>
      <h2 tabIndex={-1} className="text-lg font-semibold outline-none">
        Carro e comprador
      </h2>

      <div data-sale-section="vehicle" className="space-y-3">
        <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-cream/80">
          Carro
        </h3>
        <SearchSelect<VehicleOption>
          name="vehicle"
          aria-label="Buscar veículo"
          value={vehicle?.id ?? ""}
          selectedLabel={vehicle?.label ?? ""}
          onChange={(_, item) => {
            cancelDuplicateCheck();
            onVehicleChange(item);
          }}
          loadOptions={searchVehicles}
          placeholder="Buscar veículo"
        />
        <p className="text-sm text-muted">
          Preço anunciado: {vehicle ? formatAdminMoney(vehicle.price) : "—"}. O
          valor negociado pode ser diferente.
        </p>
        {vehicle?.reservation && (
          <p role="status" className="text-sm text-cream">
            Reserva ativa de {vehicle.reservation.customerName}; sinal de{" "}
            {formatAdminMoney(vehicle.reservation.deposit)}.
          </p>
        )}
        {reservationMismatch && vehicle?.reservation ? (
          <p
            role="alert"
            className="border border-brand/50 bg-brand/10 p-3 text-sm text-cream"
          >
            A reserva ativa pertence a{" "}
            <strong>{vehicle.reservation.customerName}</strong>. Cancele a
            reserva ou selecione o titular antes de continuar.
          </p>
        ) : null}
        <div
          className={
            vehicle && !vehicle.plate?.trim()
              ? "grid gap-3 sm:grid-cols-3"
              : "grid gap-3 sm:grid-cols-2"
          }
        >
          {vehicle && !vehicle.plate?.trim() ? (
            <Control
              label="Placa"
              fieldKey="plate"
              maxLength={8}
              placeholder="ABC1D23 ou ABC-1234"
              hint="Obrigatória neste carro sem placa cadastrada. Também será salva no cadastro."
              value={formatPlateInput(ids.plate)}
              onChange={(e) =>
                onIdsChange({ ...ids, plate: formatPlateInput(e.target.value) })
              }
            />
          ) : null}
          <Control
            label="Chassi"
            fieldKey="chassis"
            value={ids.chassis}
            onChange={(e) => onIdsChange({ ...ids, chassis: e.target.value })}
          />
          <Control
            label="RENAVAM"
            fieldKey="renavam"
            value={ids.renavam}
            onChange={(e) => onIdsChange({ ...ids, renavam: e.target.value })}
          />
        </div>
      </div>

      <div
        data-sale-section="customer"
        className="space-y-3 border-t border-white/10 pt-4"
      >
        <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-cream/80">
          Comprador
        </h3>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={newCustomer}
            onChange={(e) => {
              cancelDuplicateCheck();
              onNewCustomerToggle(e.target.checked);
            }}
          />
          Cadastrar cliente nesta venda
        </label>
        {!newCustomer && (
          <SearchSelect<Customer>
            name="customer"
            aria-label="Buscar cliente"
            value={customer?.id ?? ""}
            selectedLabel={customer?.label ?? ""}
            onChange={(_, item) => {
              cancelDuplicateCheck();
              onCustomerPick(item);
            }}
            loadOptions={searchCustomers}
            placeholder="Buscar cliente"
          />
        )}
        {customer && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Control
              label="Nome"
              fieldKey="name"
              hint="Obrigatório."
              value={customer.name}
              onChange={(e) =>
                onCustomerEdit({ ...customer, name: e.target.value })
              }
            />
            <Control
              label="Telefone"
              fieldKey="phone"
              inputMode="tel"
              hint="Obrigatório, com DDD."
              describedBy={newCustomer && duplicate ? duplicateAlertId : undefined}
              value={formatPhoneBR(customer.phone)}
              onChange={(e) => {
                const nextPhone = formatPhoneBR(e.target.value);
                cancelDuplicateCheck();
                onCustomerEdit({ ...customer, phone: nextPhone });
              }}
              onBlur={(e) =>
                void checkDuplicateCustomer(e.target.value, customer.cpf)
              }
            />
            <Control
              label="CPF"
              fieldKey="cpf"
              inputMode="numeric"
              hint="Opcional, mas entra no contrato."
              describedBy={newCustomer && duplicate ? duplicateAlertId : undefined}
              value={formatCpfBR(customer.cpf)}
              onChange={(e) => {
                const nextCpf = formatCpfBR(e.target.value);
                cancelDuplicateCheck();
                onCustomerEdit({ ...customer, cpf: nextCpf });
              }}
              onBlur={(e) =>
                void checkDuplicateCustomer(customer.phone, e.target.value)
              }
            />
            <Control
              label="RG"
              fieldKey="rg"
              value={ids.rg}
              onChange={(e) => onIdsChange({ ...ids, rg: e.target.value })}
            />
            <Control
              label="Endereço"
              fieldKey="address"
              className="sm:col-span-2"
              value={customer.address}
              onChange={(e) =>
                onCustomerEdit({ ...customer, address: e.target.value })
              }
            />
          </div>
        )}
        {newCustomer && duplicate ? (
          <div
            id={duplicateAlertId}
            role="alert"
            aria-live="polite"
            className="flex flex-col gap-2 border border-brand/50 bg-brand/10 p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-cream">
              Já existe cliente cadastrado com este telefone ou CPF:{" "}
              <strong>{duplicate.name}</strong>
              {duplicate.phone ? ` · ${formatPhoneBR(duplicate.phone)}` : ""}
              {duplicate.cpf ? ` · CPF ${formatCpfBR(duplicate.cpf)}` : ""}.
            </p>
            <button
              ref={useExistingBtnRef}
              type="button"
              className={`${btn.outline} shrink-0`}
              onClick={() => {
                const match = duplicate;
                cancelDuplicateCheck();
                onUseExistingCustomer(match);
              }}
            >
              Usar este cadastro
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}

function PaymentCard({
  p,
  moneyField,
  updatePayment,
  remaining,
  onUseRemaining,
}: {
  p: ContractPaymentItem;
  moneyField: MoneyFieldFactory;
  updatePayment: (
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) => void;
  remaining?: number;
  onUseRemaining?: () => void;
}) {
  const installments = (label: string) => (
    <Control
      label={label}
      type="number"
      inputMode="numeric"
      min="1"
      max="120"
      step="1"
      value={p.installments ?? ""}
      onChange={(e) =>
        updatePayment(p.method, { installments: Number(e.target.value) })
      }
    />
  );
  return (
    <div
      data-sale-payment={p.method}
      className="grid gap-3 rounded border border-white/15 p-3 sm:grid-cols-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        <strong>{methodLabel(p.method)}</strong>
        {onUseRemaining ? (
          <button
            type="button"
            className={btn.outline}
            disabled={!remaining || remaining <= 0}
            onClick={onUseRemaining}
          >
            {remaining && remaining > 0
              ? `Usar o restante (${formatAdminMoney(remaining)})`
              : "Usar o restante"}
          </button>
        ) : null}
      </div>
      {p.method !== "financiamento" && (
        <Control
          label="Valor"
          inputMode="decimal"
          {...moneyField(p.method, p.amount, (amount) =>
            updatePayment(p.method, { amount }),
          )}
        />
      )}
      {p.method === "financiamento" && (
        <>
          <Control
            label="Banco"
            maxLength={120}
            placeholder="Ex.: Santander, BV, Itaú"
            value={p.bank ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { bank: e.target.value })
            }
          />
          <Control
            label="Entrada adicional"
            inputMode="decimal"
            {...moneyField("entrada", p.downPayment ?? 0, (amount) =>
              updatePayment(p.method, { downPayment: amount }),
            )}
          />
          <Control
            label="Valor financiado"
            inputMode="decimal"
            {...moneyField("financiado", p.amount, (amount) =>
              updatePayment(p.method, { amount }),
            )}
          />
          {installments("Número de parcelas")}
          <Control
            label="Valor da parcela"
            inputMode="decimal"
            {...moneyField("parcela", p.installmentAmount ?? 0, (installmentAmount) =>
              updatePayment(p.method, { installmentAmount }),
            )}
          />
        </>
      )}
      {p.method === "carta_credito" && (
        <>
          <Control
            label="Administradora"
            maxLength={120}
            placeholder="Ex.: Porto Seguro Consórcios"
            value={p.administrator ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { administrator: e.target.value })
            }
          />
          <Control
            label="Data prevista de liberação"
            type="date"
            hint="Opcional. Valor a receber após liberação da administradora."
            value={p.expectedDate ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { expectedDate: e.target.value })
            }
          />
        </>
      )}
      {p.method === "troca" && (
        <>
          <Control
            label="Veículo/descrição"
            value={p.tradeVehicle ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { tradeVehicle: e.target.value })
            }
          />
          <Control
            label="Placa"
            value={p.tradePlate ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { tradePlate: e.target.value })
            }
          />
        </>
      )}
      {p.method === "cartao" && installments("Parcelas")}
    </div>
  );
}

export function PaymentStage({
  customer,
  notesBusy,
  onBusyChange,
  vehicle,
  total,
  payments,
  selectedPayments,
  signal,
  paymentTotal,
  totalNumber,
  conditions,
  moneyField,
  onTotalChange,
  onConditionsChange,
  onToggle,
  updatePayment,
  onUseRemaining,
}: {
  customer: Customer | null;
  notesBusy: boolean;
  onBusyChange: (busy: boolean) => void;
  vehicle: Vehicle | null;
  total: string;
  payments: ContractPaymentItem[];
  selectedPayments: ContractPaymentItem[];
  signal: boolean;
  paymentTotal: number;
  totalNumber: number;
  conditions: string;
  moneyField: MoneyFieldFactory;
  onTotalChange: (value: string) => void;
  onConditionsChange: (value: string) => void;
  onToggle: (method: ContractPaymentMethod) => void;
  updatePayment: (
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) => void;
  onUseRemaining: (method: ContractPaymentMethod, amount: number) => void;
}) {
  const conditionsId = useId();
  const conditionsHintId = useId();
  const conditionsCountId = useId();
  const hasReservedSignal = resolveHeldDeposit(vehicle, customer) !== null;
  const reservationMismatch = hasReservationCustomerMismatch(vehicle, customer);
  const editablePayments = payments.filter(
    (p) => p.method !== "sinal" && p.method !== "promissoria",
  );
  const lastEligibleMethod = lastMethodEligibleForRemaining(payments);

  return (
    <>
      <h2 tabIndex={-1} className="text-lg font-semibold outline-none">
        Pagamento
      </h2>
      {reservationMismatch && vehicle?.reservation ? (
        <p
          role="alert"
          className="border border-brand/50 bg-brand/10 p-3 text-sm text-cream"
        >
          A reserva ativa pertence a{" "}
          <strong>{vehicle.reservation.customerName}</strong>. Volte à etapa 1
          para selecionar o titular ou cancele a reserva antes de concluir.
        </p>
      ) : null}
      <Control
        label="Valor total negociado"
        inputMode="decimal"
        value={total}
        onChange={(e) => onTotalChange(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {(
          [
            "pix",
            "financiamento",
            "carta_credito",
            "troca",
            "cartao",
            "promissoria",
          ] as ContractPaymentMethod[]
        ).map((m) => (
          <button
            type="button"
            key={m}
            className={btn.outline}
            disabled={notesBusy}
            aria-pressed={payments.some((p) => p.method === m)}
            onClick={() => onToggle(m)}
          >
            {payments.some((p) => p.method === m) ? "✓ " : "+ "}
            {methodLabel(m)}
          </button>
        ))}
        <button
          type="button"
          className={btn.outline}
          disabled={notesBusy}
          aria-pressed={signal}
          onClick={() => onToggle("sinal")}
        >
          {signal ? "✓ Houve sinal" : "Houve sinal"}
        </button>
      </div>
      {signal && !hasReservedSignal && (
        <Control
          label="Valor do sinal"
          inputMode="decimal"
          {...moneyField(
            "signal",
            payments.find((p) => p.method === "sinal")?.amount ?? 0,
            (amount) => updatePayment("sinal", { amount }),
          )}
        />
      )}
      {editablePayments.map((p) => {
        const isLast = p.method === lastEligibleMethod;
        const remainingForMethod = isLast
          ? computeRemainingForPayment(totalNumber, selectedPayments, p.method)
          : undefined;
        return (
          <PaymentCard
            key={p.method}
            p={p}
            moneyField={moneyField}
            updatePayment={updatePayment}
            remaining={remainingForMethod}
            onUseRemaining={
              isLast
                ? () => onUseRemaining(p.method, remainingForMethod ?? 0)
                : undefined
            }
          />
        );
      })}
      {payments
        .filter((p) => p.method === "promissoria")
        .map((p) => (
          <SalePromissoryPayment
            key={(customer?.id ?? "") + (customer?.cpf ?? "")}
            payment={p}
            customer={customer}
            remaining={Math.round((totalNumber - paymentTotal) * 100) / 100}
            onChange={(patch) => updatePayment("promissoria", patch)}
            onBusyChange={onBusyChange}
          />
        ))}
      <p
        role="status"
        aria-live="polite"
        className={
          Math.abs(totalNumber - paymentTotal) <= 0.01 && totalNumber > 0
            ? "text-sm text-emerald-400"
            : "text-sm"
        }
      >
        Soma informada: {formatAdminMoney(paymentTotal)} · Total:{" "}
        {formatAdminMoney(totalNumber)}
        {totalNumber > 0 && Math.abs(totalNumber - paymentTotal) > 0.01
          ? ` · ${totalNumber > paymentTotal ? "faltam" : "sobram"} ${formatAdminMoney(Math.abs(totalNumber - paymentTotal))}`
          : totalNumber > 0
            ? " · fechou"
            : ""}
      </p>
      <div
        data-sale-section="conditions"
        className="border-t border-white/10 pt-4"
      >
        <label
          htmlFor={conditionsId}
          className="block text-xs font-medium text-muted"
        >
          Condições da negociação
        </label>
        <p id={conditionsHintId} className="mt-1 text-xs text-muted">
          Combinados que ficam no contrato: carta de crédito, prazos, o que o
          cliente leva. Não digite CPF, RG, telefone ou endereço do cliente aqui.
        </p>
        <textarea
          id={conditionsId}
          data-sale-field="conditions"
          aria-describedby={`${conditionsHintId} ${conditionsCountId}`}
          rows={4}
          maxLength={3000}
          className={`${inputClass} mt-1.5`}
          value={conditions}
          onChange={(e) => onConditionsChange(e.target.value)}
        />
        <p
          id={conditionsCountId}
          className="mt-1 text-right text-xs tabular-nums text-muted"
        >
          {conditions.length}/3000
        </p>
      </div>
    </>
  );
}

export function ReviewStage({
  vehicle,
  customer,
  ids,
  totalNumber,
  selectedPayments,
  seller,
  commission,
  sellerOpenSignal = 0,
  includeProposal,
  conditions,
  onSellerChange,
  onCommissionChange,
  onIncludeProposalChange,
  onEditSection,
}: {
  vehicle: Vehicle | null;
  customer: Customer | null;
  ids: SaleIds;
  totalNumber: number;
  selectedPayments: ContractPaymentItem[];
  seller: string;
  commission: string;
  sellerOpenSignal?: number;
  includeProposal: boolean;
  conditions: string;
  onSellerChange: (value: string) => void;
  onCommissionChange: (value: string) => void;
  onIncludeProposalChange: (value: boolean) => void;
  onEditSection: (
    targetStage: number,
    section: "vehicle" | "customer" | "payment",
    fieldKey?: MissingContractField["key"] | "conditions",
  ) => void;
}) {
  const hasReservedSignal = resolveHeldDeposit(vehicle, customer) !== null;
  const missing = missingContractFields({ customer, ids });
  const missingVehicle = missing.filter((item) => item.section === "vehicle");
  const missingCustomer = missing.filter((item) => item.section === "customer");
  const [sellerOpen, setSellerOpen] = useState(() =>
    Boolean(seller.trim() || commission.trim()),
  );

  useEffect(() => {
    if (sellerOpenSignal > 0) {
      setSellerOpen(true);
    }
  }, [sellerOpenSignal]);

  return (
    <>
      <h2 tabIndex={-1} className="text-lg font-semibold outline-none">
        Revisar e gerar contrato
      </h2>

      {missing.length > 0 ? (
        <div
          role="status"
          className="space-y-2 border border-brand/50 bg-brand/10 p-3 text-sm"
        >
          <p className="text-cream">
            No contrato vai sair em branco:{" "}
            <strong>{missing.map((item) => item.label).join(", ")}</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            {missingCustomer.length > 0 ? (
              <button
                type="button"
                className={btn.outline}
                onClick={() =>
                  onEditSection(0, "customer", missingCustomer[0].key)
                }
              >
                Completar dados do comprador
              </button>
            ) : null}
            {missingVehicle.length > 0 ? (
              <button
                type="button"
                className={btn.outline}
                onClick={() =>
                  onEditSection(0, "vehicle", missingVehicle[0].key)
                }
              >
                Completar dados do carro
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2 border border-white/15 p-3">
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-display text-xs font-semibold uppercase tracking-wider text-cream/75">
              Carro
            </p>
            <p className="font-medium text-cream">{vehicle?.label ?? "—"}</p>
            <p className="text-xs text-muted">
              {!vehicle?.plate?.trim() && ids.plate.trim()
                ? `Placa: ${formatPlateDisplay(ids.plate)} · `
                : ""}
              Chassi: {ids.chassis || "em branco"} · RENAVAM:{" "}
              {ids.renavam || "em branco"}
            </p>
          </div>
          <button
            type="button"
            className={btn.ghost}
            aria-label="Editar carro"
            onClick={() => onEditSection(0, "vehicle")}
          >
            Editar
          </button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-2 border border-white/15 p-3">
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-display text-xs font-semibold uppercase tracking-wider text-cream/75">
              Comprador
            </p>
            <p className="font-medium text-cream">
              {customer?.name ?? "—"}
              {customer?.phone ? ` · ${customer.phone}` : ""}
            </p>
            <p className="text-xs text-muted">
              CPF: {customer?.cpf || "em branco"} · RG:{" "}
              {ids.rg || "em branco"} · Endereço:{" "}
              {customer?.address || "em branco"}
            </p>
          </div>
          <button
            type="button"
            className={btn.ghost}
            aria-label="Editar comprador"
            onClick={() => onEditSection(0, "customer")}
          >
            Editar
          </button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-2 border border-white/15 p-3">
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-display text-xs font-semibold uppercase tracking-wider text-cream/75">
              Pagamento
            </p>
            <p className="font-medium text-cream">
              Total negociado: {formatAdminMoney(totalNumber)}
            </p>
            <ul className="list-inside list-disc text-sm text-cream/90">
              {selectedPayments.map((p) => (
                <li key={p.method}>{describePayment(p, hasReservedSignal)}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className={btn.ghost}
            aria-label="Editar pagamento"
            onClick={() => onEditSection(1, "payment")}
          >
            Editar
          </button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-2 border border-white/15 p-3">
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-display text-xs font-semibold uppercase tracking-wider text-cream/75">
              Condições da negociação
            </p>
            {conditions.trim() ? (
              <p className="whitespace-pre-line break-words text-sm text-cream/90">
                {conditions}
              </p>
            ) : (
              <p className="text-sm text-muted">Sem condições adicionais</p>
            )}
          </div>
          <button
            type="button"
            className={btn.ghost}
            onClick={() =>
              onEditSection(SALE_STAGE.payment, "payment", "conditions")
            }
          >
            Editar condições
          </button>
        </div>
      </div>

      <details
        data-sale-seller-details
        open={sellerOpen}
        onToggle={(event) => setSellerOpen(event.currentTarget.open)}
        className="border border-white/15 bg-asphalt/30"
      >
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-3 py-2 font-display text-sm font-semibold text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
          <span>Vendedor (opcional)</span>
          <span className="text-xs font-normal text-muted">
            {seller.trim()
              ? `${seller.trim()}${commission.trim() ? ` · ${formatAdminMoney(parseMoneyBR(commission) ?? 0)}` : ""}`
              : "Informar responsável e comissão"}
          </span>
        </summary>
        <div className="grid gap-3 border-t border-white/15 p-3 sm:grid-cols-2">
          <Control
            label="Responsável comercial"
            value={seller}
            onChange={(e) => onSellerChange(e.target.value)}
          />
          <Control
            label="Comissão (R$)"
            inputMode="decimal"
            value={commission}
            onChange={(e) => onCommissionChange(e.target.value)}
          />
        </div>
      </details>

      <p className="text-xs text-muted">
        Registro efetivo na conclusão, no horário de Brasília. Data de
        referência: {adminDate(new Date())} · Vendedor: {seller || "—"} ·
        Comissão: {formatAdminMoney(parseMoneyBR(commission) ?? 0)}
      </p>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={includeProposal}
          onChange={(event) => onIncludeProposalChange(event.target.checked)}
        />
        Gerar proposta junto com o contrato
      </label>
    </>
  );
}

export function SaleResult({ result }: { result: SaleResultData }) {
  const [canShareFile, setCanShareFile] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const pdfInline = (id: string) => `/api/admin/documentos/${id}?inline`;
  const pdfDownload = (id: string) => `/api/admin/documentos/${id}`;

  useEffect(() => {
    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function"
      ) {
        const probe = new File([], "contrato-garagem.pdf", {
          type: "application/pdf",
        });
        setCanShareFile(navigator.canShare({ files: [probe] }));
      }
    } catch {
      setCanShareFile(false);
    }
  }, []);

  function handlePrint() {
    const url = pdfInline(result.contractId);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (opened) {
      setActionNote(
        "Contrato aberto em nova aba. Use Ctrl+P ou o botão Imprimir do leitor de PDF.",
      );
    } else {
      setActionNote(
        "O navegador bloqueou a nova aba. Clique em “Abrir contrato (PDF)” e use o botão Imprimir do leitor.",
      );
    }
  }

  async function handleSharePdf() {
    if (!canShareFile || sharing) return;
    setSharing(true);
    setActionNote("");
    try {
      const response = await fetch(pdfDownload(result.contractId));
      if (!response.ok) throw new Error("Não foi possível baixar o contrato.");
      const blob = await response.blob();
      const file = new File([blob], "contrato-garagem.pdf", {
        type: "application/pdf",
      });
      await navigator.share({
        title: "Contrato de venda — Garagem",
        files: [file],
      });
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        setActionNote("Não foi possível compartilhar o arquivo neste navegador.");
      }
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <AdminPageHeader
        title="Venda registrada"
        subtitle={`Venda ${result.saleId}`}
      />
      <p>Contrato e venda foram gravados juntos.</p>
      <div className="flex flex-wrap gap-3">
        <a
          className={btn.primary}
          href={pdfInline(result.contractId)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir contrato (PDF)
        </a>
        <button type="button" className={btn.outline} onClick={handlePrint}>
          Imprimir
        </button>
        {canShareFile ? (
          <button
            type="button"
            className={btn.outline}
            disabled={sharing}
            title="Abre o menu de compartilhamento do aparelho para escolher o aplicativo ou destinatário"
            onClick={() => void handleSharePdf()}
          >
            {sharing ? "Preparando PDF…" : "Compartilhar PDF"}
          </button>
        ) : null}
        {result.receiptId && (
          <a
            className={btn.outline}
            href={pdfInline(result.receiptId)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir recibo (PDF)
          </a>
        )}
        {result.proposalId && (
          <a
            className={btn.outline}
            href={pdfInline(result.proposalId)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir proposta (PDF)
          </a>
        )}
        <a
          className={btn.outline}
          href={`/admin/veiculos/${result.vehicleId}?view=operacao`}
        >
          Ver carro vendido
        </a>
        <a className={btn.ghost} href={`/admin/vendas?venda=${result.saleId}`}>
          Ver venda
        </a>
      </div>
      {actionNote ? (
        <p role="status" aria-live="polite" className="text-sm text-muted">
          {actionNote}
        </p>
      ) : null}
    </div>
  );
}
