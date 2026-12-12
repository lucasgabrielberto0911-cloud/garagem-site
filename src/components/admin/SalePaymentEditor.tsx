"use client";

import { useId } from "react";
import { btn, inputClass } from "@/components/admin/ui";
import { formatAdminMoney } from "@/lib/admin-money";
import type {
  ContractPaymentItem,
  ContractPaymentMethod,
} from "@/lib/admin-commercial";
import { formatCivilDate } from "@/lib/promissory-notes";
import {
  computeRemainingForPayment,
  lastMethodEligibleForRemaining,
} from "@/lib/sale-flow-validation";

export type MoneyFieldProps = {
  value: string;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onBlur: () => void;
};

export type MoneyFieldFactory = (
  key: string,
  value: number | undefined,
  update: (amount: number) => void,
) => MoneyFieldProps;

export type LockedSignalInfo =
  | { status: "locked"; amount: number; reason: string }
  | { status: "conflict"; reason: string };

export type LockedPromissoryInfo =
  | { status: "preserved"; payment: ContractPaymentItem; reason: string }
  | { status: "blocked"; amount: number; reason: string }
  | { status: "unavailable"; reason: string };

export function salePaymentMethodLabel(method: ContractPaymentMethod): string {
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

type FieldControlProps = {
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
  className?: string;
};

function PaymentControl({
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
  className,
}: FieldControlProps) {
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

export function SalePaymentCard({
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
    <PaymentControl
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
        <strong>{salePaymentMethodLabel(p.method)}</strong>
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
        <PaymentControl
          label="Valor"
          inputMode="decimal"
          {...moneyField(p.method, p.amount, (amount) =>
            updatePayment(p.method, { amount }),
          )}
        />
      )}
      {p.method === "financiamento" && (
        <>
          <PaymentControl
            label="Banco"
            maxLength={120}
            placeholder="Ex.: Santander, BV, Itaú"
            value={p.bank ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { bank: e.target.value })
            }
          />
          <PaymentControl
            label="Entrada adicional"
            inputMode="decimal"
            {...moneyField("entrada", p.downPayment ?? 0, (amount) =>
              updatePayment(p.method, { downPayment: amount }),
            )}
          />
          <PaymentControl
            label="Valor financiado"
            inputMode="decimal"
            {...moneyField("financiado", p.amount, (amount) =>
              updatePayment(p.method, { amount }),
            )}
          />
          {installments("Número de parcelas")}
          <PaymentControl
            label="Valor da parcela"
            inputMode="decimal"
            {...moneyField(
              "parcela",
              p.installmentAmount ?? 0,
              (installmentAmount) =>
                updatePayment(p.method, { installmentAmount }),
            )}
          />
        </>
      )}
      {p.method === "carta_credito" && (
        <>
          <PaymentControl
            label="Valor total da carta (opcional)"
            inputMode="decimal"
            placeholder="Ex.: 70.000,00"
            hint="Se a carta for maior que o valor usado na venda."
            {...moneyField(
              "carta_credito_total",
              p.totalLetterAmount,
              (totalLetterAmount) =>
                updatePayment(p.method, {
                  totalLetterAmount: totalLetterAmount > 0 ? totalLetterAmount : undefined,
                }),
            )}
          />
          <PaymentControl
            label="Administradora"
            maxLength={120}
            placeholder="Ex.: Porto Seguro Consórcios"
            value={p.administrator ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { administrator: e.target.value })
            }
          />
          <PaymentControl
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
          <PaymentControl
            label="Veículo/descrição"
            value={p.tradeVehicle ?? ""}
            onChange={(e) =>
              updatePayment(p.method, { tradeVehicle: e.target.value })
            }
          />
          <PaymentControl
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

const SELECTABLE_METHODS: ContractPaymentMethod[] = [
  "pix",
  "financiamento",
  "carta_credito",
  "troca",
  "cartao",
  "promissoria",
];

export function SalePaymentEditor({
  payments,
  selectedPayments,
  signal,
  paymentTotal,
  totalNumber,
  hasReservedSignal,
  lockedSignal = null,
  lockedPromissory = null,
  disabled = false,
  legacyNotice = null,
  moneyField,
  onToggle,
  updatePayment,
  onUseRemaining,
  renderPromissorySlot,
}: {
  payments: ContractPaymentItem[];
  selectedPayments: ContractPaymentItem[];
  signal: boolean;
  paymentTotal: number;
  totalNumber: number;
  hasReservedSignal: boolean;
  lockedSignal?: LockedSignalInfo | null;
  lockedPromissory?: LockedPromissoryInfo | null;
  disabled?: boolean;
  legacyNotice?: string | null;
  moneyField: MoneyFieldFactory;
  onToggle: (method: ContractPaymentMethod) => void;
  updatePayment: (
    method: ContractPaymentMethod,
    patch: Partial<ContractPaymentItem>,
  ) => void;
  onUseRemaining: (method: ContractPaymentMethod, amount: number) => void;
  renderPromissorySlot?: (payment: ContractPaymentItem) => React.ReactNode;
}) {
  const baseId = useId();
  const signalReasonId = `${baseId}-signal-lock-reason`;
  const promissoryReasonId = `${baseId}-promissory-lock-reason`;
  const editablePayments = payments.filter(
    (p) => p.method !== "sinal" && p.method !== "promissoria",
  );
  const lastEligibleMethod = lastMethodEligibleForRemaining(
    lockedPromissory?.status === "preserved"
      ? [...editablePayments]
      : payments,
  );
  const promissoryLocked = lockedPromissory !== null;
  const signalLocked = lockedSignal !== null;
  const signalHasLockedAmount = lockedSignal?.status === "locked";
  const signalHasConflict = lockedSignal?.status === "conflict";

  return (
    <div className="space-y-3" data-testid="sale-payment-editor">
      {legacyNotice ? (
        <p
          role="status"
          className="border border-white/15 bg-asphalt/40 p-3 text-xs text-cream/85"
        >
          {legacyNotice}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {SELECTABLE_METHODS.map((m) => {
          const isPromissory = m === "promissoria";
          const pressed = isPromissory && lockedPromissory?.status === "preserved"
            ? true
            : payments.some((p) => p.method === m);
          const isDisabled = disabled || (isPromissory && promissoryLocked);
          return (
            <button
              type="button"
              key={m}
              className={btn.outline}
              disabled={isDisabled}
              aria-pressed={pressed}
              aria-describedby={
                isPromissory && lockedPromissory
                  ? promissoryReasonId
                  : undefined
              }
              title={
                isPromissory && lockedPromissory
                  ? lockedPromissory.reason
                  : undefined
              }
              onClick={() => onToggle(m)}
            >
              {pressed ? "✓ " : "+ "}
              {salePaymentMethodLabel(m)}
              {isPromissory && lockedPromissory?.status === "preserved"
                ? " (bloqueada)"
                : ""}
            </button>
          );
        })}
        <button
          type="button"
          className={btn.outline}
          disabled={disabled || signalLocked}
          aria-pressed={signalHasConflict ? false : signal || signalHasLockedAmount}
          aria-describedby={lockedSignal ? signalReasonId : undefined}
          title={lockedSignal?.reason}
          onClick={() => onToggle("sinal")}
        >
          {signalHasConflict
            ? "Sinal (conflito)"
            : signal || signalHasLockedAmount
              ? signalHasLockedAmount
                ? "✓ Sinal (bloqueado)"
                : "✓ Houve sinal"
              : "Houve sinal"}
        </button>
      </div>

      {lockedSignal?.status === "conflict" ? (
        <p
          id={signalReasonId}
          role="alert"
          data-testid="edit-signal-conflict"
          className="rounded border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-300"
        >
          {lockedSignal.reason}
        </p>
      ) : lockedSignal?.status === "locked" ? (
        <div
          data-sale-payment="sinal"
          className="space-y-1 rounded border border-white/15 bg-asphalt/40 p-3 text-sm"
        >
          <p className="font-medium text-cream">
            Sinal já recebido (bloqueado): {formatAdminMoney(lockedSignal.amount)}
          </p>
          <p id={signalReasonId} className="text-xs text-muted">
            {lockedSignal.reason}
          </p>
        </div>
      ) : signal && !hasReservedSignal ? (
        <PaymentControl
          label="Valor do sinal"
          inputMode="decimal"
          {...moneyField(
            "signal",
            payments.find((p) => p.method === "sinal")?.amount ?? 0,
            (amount) => updatePayment("sinal", { amount }),
          )}
        />
      ) : null}

      {editablePayments.map((p) => {
        const isLast = p.method === lastEligibleMethod;
        const remainingForMethod = isLast
          ? computeRemainingForPayment(totalNumber, selectedPayments, p.method)
          : undefined;
        return (
          <SalePaymentCard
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

      {lockedPromissory?.status === "preserved" ? (
        <div
          data-sale-payment="promissoria"
          data-testid="edit-locked-promissory"
          className="space-y-1.5 rounded border border-white/15 bg-asphalt/40 p-3 text-sm"
        >
          <p className="font-medium text-cream">
            Promissória vinculada (bloqueada):{" "}
            {formatAdminMoney(lockedPromissory.payment.amount)}
          </p>
          <ul className="space-y-0.5 text-xs text-cream/80">
            {(lockedPromissory.payment.notes ?? []).map((note) => (
              <li key={note.id}>
                Nota nº {note.number} · {formatAdminMoney(note.amount)} · vence{" "}
                {formatCivilDate(note.dueDate)}
              </li>
            ))}
          </ul>
          <p id={promissoryReasonId} className="text-xs text-muted">
            {lockedPromissory.reason}
          </p>
        </div>
      ) : lockedPromissory?.status === "blocked" ? (
        <p
          id={promissoryReasonId}
          role="alert"
          data-testid="edit-blocked-promissory"
          className="rounded border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-300"
        >
          {lockedPromissory.reason}
        </p>
      ) : lockedPromissory?.status === "unavailable" ? (
        <p id={promissoryReasonId} className="text-xs text-muted">
          {lockedPromissory.reason}
        </p>
      ) : renderPromissorySlot ? (
        payments
          .filter((p) => p.method === "promissoria")
          .map((p) => renderPromissorySlot(p))
      ) : null}

      {(!legacyNotice || selectedPayments.length > 0) ? (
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
      ) : null}
    </div>
  );
}
