"use client";

import { useEffect, useId, useRef, useState } from "react";
import { adminDate } from "@/lib/admin-date";
import { SalePromissoryPayment } from "./SalePromissoryPayment";
import { SearchSelect } from "@/components/admin/SearchSelect";
import { AdminPageHeader, btn, inputClass } from "@/components/admin/ui";
import { formatAdminMoney, parseMoneyBR } from "@/lib/admin-money";
import type { ContractPaymentItem, ContractPaymentMethod } from "@/lib/admin-commercial";
import { formatCpfBR, formatPhoneBR } from "@/lib/format";
import {
  computeRemainingForPayment,
  duplicateCustomerQueries,
  findDuplicateCustomer,
  hasReservationCustomerMismatch,
  lastMethodEligibleForRemaining,
  mergeCustomerCandidates,
  missingContractFields,
  resolveHeldDeposit,
  type MissingContractField,
} from "@/lib/sale-flow-validation";

export type Vehicle = {
  id: string;
  label: string;
  price: number;
  status: string;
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
export type SaleIds = { chassis: string; renavam: string; rg: string };
export type SaleResultData = {
  saleId: string;
  vehicleId: string;
  contractId: string;
  receiptId?: string;
  proposalId?: string;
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
  return method === "pix"
    ? "À vista/PIX"
    : method === "cartao"
      ? "Cartão"
      : method === "promissoria"
        ? "Promissória"
        : method[0].toUpperCase() + method.slice(1);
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
    return `Financiamento: entrada adicional ${formatAdminMoney(p.downPayment ?? 0)}, financiado ${formatAdminMoney(p.amount)}, ${p.installments ?? 0} parcelas`;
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
  onCheckingDuplicateChange,
  onVehicleChange,
  onNewCustomerToggle,
  onCustomerPick,
  onCustomerEdit,
  onUseExistingCustomer,
  onIdsChange,
}: {
  vehicle: Vehicle | null;
  customer: Customer | null;
  newCustomer: boolean;
  ids: SaleIds;
  duplicateCheckRef: React.MutableRefObject<(() => Promise<Customer | null>) | null>;
  onCheckingDuplicateChange: (checking: boolean) => void;
  onVehicleChange: (item: VehicleOption | null) => void;
  onNewCustomerToggle: (checked: boolean) => void;
  onCustomerPick: (customer: Customer | null) => void;
  onCustomerEdit: (customer: Customer) => void;
  onUseExistingCustomer: (customer: Customer) => void;
  onIdsChange: (ids: SaleIds) => void;
}) {
  const duplicateAlertId = useId();
  const [duplicate, setDuplicate] = useState<Customer | null>(null);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const checkAbort = useRef<AbortController | null>(null);
  const inFlightRef = useRef<{ key: string; promise: Promise<Customer | null> } | null>(
    null,
  );
  const lastResultRef = useRef<{ key: string; found: Customer | null } | null>(null);
  const useExistingBtnRef = useRef<HTMLButtonElement | null>(null);
  const reservationMismatch = hasReservationCustomerMismatch(vehicle, customer);

  useEffect(() => {
    return () => {
      checkAbort.current?.abort();
      onCheckingDuplicateChange(false);
    };
  }, [onCheckingDuplicateChange]);

  function checkDuplicateCustomer(
    phoneValue: string,
    cpfValue: string,
  ): Promise<Customer | null> {
    if (!newCustomer) return Promise.resolve(null);
    const queries = duplicateCustomerQueries({
      phone: phoneValue,
      cpf: cpfValue,
    });
    const key = queries.join("|");
    if (!key) {
      checkAbort.current?.abort();
      inFlightRef.current = null;
      lastResultRef.current = { key: "", found: null };
      setDuplicate(null);
      setCheckingDuplicate(false);
      onCheckingDuplicateChange(false);
      return Promise.resolve(null);
    }
    if (inFlightRef.current?.key === key) {
      return inFlightRef.current.promise;
    }
    if (lastResultRef.current?.key === key) {
      return Promise.resolve(lastResultRef.current.found);
    }

    checkAbort.current?.abort();
    const controller = new AbortController();
    checkAbort.current = controller;
    setCheckingDuplicate(true);
    onCheckingDuplicateChange(true);

    const promise = Promise.all(
      queries.map((query) => searchCustomers(query, controller.signal)),
    )
      .then((lists) => {
        if (controller.signal.aborted) return null;
        const candidates = mergeCustomerCandidates(lists);
        const found = findDuplicateCustomer(candidates, {
          phone: phoneValue,
          cpf: cpfValue,
        });
        lastResultRef.current = { key, found };
        setDuplicate(found);
        return found;
      })
      .catch(() => {
        // Erro transitório na busca de duplicidade não bloqueia o preenchimento.
        return null;
      })
      .finally(() => {
        if (inFlightRef.current?.key === key) {
          inFlightRef.current = null;
        }
        if (!controller.signal.aborted) {
          setCheckingDuplicate(false);
          onCheckingDuplicateChange(false);
        }
      });

    inFlightRef.current = { key, promise };
    return promise;
  }

  useEffect(() => {
    duplicateCheckRef.current = async () => {
      if (!newCustomer || !customer) return null;
      const found = await checkDuplicateCustomer(customer.phone, customer.cpf);
      if (found) {
        requestAnimationFrame(() => useExistingBtnRef.current?.focus());
      }
      return found;
    };
    return () => {
      duplicateCheckRef.current = null;
    };
  });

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
            setDuplicate(null);
            lastResultRef.current = null;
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
            <strong>{vehicle.reservation.customerName}</strong>. O sinal da
            reserva não será creditado a outro comprador; cancele a reserva ou
            selecione o titular antes de concluir.
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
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
              setDuplicate(null);
              lastResultRef.current = null;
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
              setDuplicate(null);
              lastResultRef.current = null;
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
                setDuplicate(null);
                lastResultRef.current = null;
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
                setDuplicate(null);
                lastResultRef.current = null;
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
        {newCustomer && checkingDuplicate ? (
          <p role="status" className="text-xs text-muted">
            Verificando se já existe cliente com este telefone ou CPF…
          </p>
        ) : null}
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
                setDuplicate(null);
                lastResultRef.current = null;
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
  moneyField,
  onTotalChange,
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
  moneyField: MoneyFieldFactory;
  onTotalChange: (value: string) => void;
  onToggle: (method: ContractPaymentMethod) => void;
  updatePayment: (
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) => void;
  onUseRemaining: (method: ContractPaymentMethod, amount: number) => void;
}) {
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
          <strong>{vehicle.reservation.customerName}</strong>. O sinal da
          reserva não é aplicado automaticamente a outro comprador; se houver
          sinal deste cliente, informe o valor manualmente.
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
  onConditionsChange,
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
  onConditionsChange: (value: string) => void;
  onEditSection: (
    targetStage: number,
    section: "vehicle" | "customer" | "payment",
    fieldKey?: MissingContractField["key"],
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
      <label className="block text-xs font-medium text-muted">
        Condições
        <textarea
          className={`${inputClass} mt-1.5`}
          maxLength={3000}
          value={conditions}
          onChange={(e) => onConditionsChange(e.target.value)}
        />
      </label>
    </>
  );
}

export function SaleResult({ result }: { result: SaleResultData }) {
  const [canShareFile, setCanShareFile] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const printTimerRef = useRef<number | null>(null);
  const pdfInline = (id: string) => `/api/admin/documentos/${id}?inline`;
  const pdfDownload = (id: string) => `/api/admin/documentos/${id}`;

  function cleanupPrintFrame() {
    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
    if (printFrameRef.current) {
      printFrameRef.current.remove();
      printFrameRef.current = null;
    }
  }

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
    return () => {
      cleanupPrintFrame();
    };
  }, []);

  function handlePrint() {
    cleanupPrintFrame();
    const url = pdfInline(result.contractId);
    const frame = document.createElement("iframe");
    frame.title = "Impressão do contrato";
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    frame.src = url;
    frame.onerror = () => {
      cleanupPrintFrame();
      window.open(url, "_blank", "noopener,noreferrer");
    };
    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error("no-window");
        win.addEventListener("afterprint", () => cleanupPrintFrame(), {
          once: true,
        });
        win.focus();
        win.print();
        printTimerRef.current = window.setTimeout(cleanupPrintFrame, 15_000);
      } catch {
        cleanupPrintFrame();
        window.open(url, "_blank", "noopener,noreferrer");
      }
    };
    printFrameRef.current = frame;
    document.body.appendChild(frame);
  }

  async function handleShareWhatsApp() {
    if (!canShareFile || sharing) return;
    setSharing(true);
    setShareNote("");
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
        setShareNote("Não foi possível compartilhar o arquivo neste navegador.");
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
            title="Abre o menu de compartilhamento do aparelho para escolher o destinatário"
            onClick={() => void handleShareWhatsApp()}
          >
            {sharing ? "Preparando PDF…" : "Compartilhar PDF (WhatsApp)"}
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
      {shareNote ? (
        <p role="status" className="text-sm text-muted">
          {shareNote}
        </p>
      ) : null}
    </div>
  );
}
