"use client";

import { useState } from "react";
import { inputClass } from "@/components/admin/ui";
import {
  defaultEarlyReleasePaidAmount,
  formatIsoCivilDateBR,
  type ContractPaymentItem,
  type EarlyReleaseConditions,
} from "@/lib/admin-commercial";
import { formatAdminMoney, moneyInput, moneyTyping, parseMoneyBR } from "@/lib/admin-money";
import { localDateInput } from "@/lib/admin-date";

export type EarlyReleaseDraft = {
  enabled: boolean;
  releaseDate: string;
  paidAmountText: string;
  retainCrvUntilSettlement: boolean;
  fallbackDaysText: string;
};

export function createInitialEarlyReleaseDraft(
  existing?: EarlyReleaseConditions | null,
  defaultDate?: string,
): EarlyReleaseDraft {
  if (existing) {
    return {
      enabled: true,
      releaseDate: existing.releaseDate || defaultDate || localDateInput(),
      paidAmountText: moneyInput(existing.paidAmount),
      retainCrvUntilSettlement: existing.retainCrvUntilSettlement ?? true,
      fallbackDaysText:
        existing.fallbackDays !== undefined ? String(existing.fallbackDays) : "",
    };
  }
  return {
    enabled: false,
    releaseDate: defaultDate || localDateInput(),
    paidAmountText: "",
    retainCrvUntilSettlement: true,
    fallbackDaysText: "",
  };
}

export function buildEarlyReleasePayload(
  draft: EarlyReleaseDraft,
  total: number,
  payments: ContractPaymentItem[],
): Record<string, unknown> | null {
  if (!draft.enabled) return null;
  const paidNum = parseMoneyBR(draft.paidAmountText) ?? 0;
  const remainingAmount = Math.max(0, Math.round((total - paidNum) * 100) / 100);
  const carta = payments.find((item) => item.method === "carta_credito");
  return {
    enabled: true,
    releaseDate: draft.releaseDate.trim(),
    paidAmount: paidNum,
    remainingAmount,
    retainCrvUntilSettlement: draft.retainCrvUntilSettlement,
    fallbackDays: draft.fallbackDaysText.trim()
      ? Number(draft.fallbackDaysText.trim())
      : undefined,
    ...(carta
      ? {
          creditLetter: {
            ...(carta.totalLetterAmount !== undefined
              ? { totalAmount: carta.totalLetterAmount }
              : {}),
            usedAmount: carta.amount,
            administrator: carta.administrator,
            expectedDate: carta.expectedDate,
          },
        }
      : {}),
  };
}

export function SaleEarlyReleaseSection({
  draft,
  totalNumber,
  selectedPayments,
  defaultReleaseDate,
  disabled = false,
  onChange,
  onUpdateCreditLetterTotal,
}: {
  draft: EarlyReleaseDraft;
  totalNumber: number;
  selectedPayments: ContractPaymentItem[];
  defaultReleaseDate?: string;
  disabled?: boolean;
  onChange: (next: EarlyReleaseDraft) => void;
  onUpdateCreditLetterTotal?: (totalLetterAmount: number | undefined) => void;
}) {
  const carta = selectedPayments.find((p) => p.method === "carta_credito");
  const [letterTotalDraft, setLetterTotalDraft] = useState<string | null>(null);
  const paidNum = parseMoneyBR(draft.paidAmountText) ?? 0;
  const remainingNum = Math.max(0, Math.round((totalNumber - paidNum) * 100) / 100);

  function handleToggle(checked: boolean) {
    setLetterTotalDraft(null);
    if (checked) {
      const suggestedPaid = defaultEarlyReleasePaidAmount(selectedPayments);
      onChange({
        ...draft,
        enabled: true,
        releaseDate: draft.releaseDate || defaultReleaseDate || localDateInput(),
        paidAmountText:
          draft.paidAmountText.trim() !== ""
            ? draft.paidAmountText
            : moneyInput(suggestedPaid),
        retainCrvUntilSettlement: true,
      });
    } else {
      onChange({ ...draft, enabled: false });
    }
  }

  return (
    <div
      data-sale-section="early-release"
      className="space-y-3 rounded border border-white/15 bg-asphalt/30 p-3"
    >
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-cream">
        <input
          type="checkbox"
          data-sale-field="earlyReleaseEnabled"
          checked={draft.enabled}
          disabled={disabled}
          onChange={(event) => handleToggle(event.target.checked)}
        />
        Veículo liberado antes da quitação
      </label>
      <p className="text-xs text-muted">
        Adiciona a cláusula de entrega antecipada e retenção de documentação no
        contrato.
      </p>

      {draft.enabled ? (
        <div className="space-y-3 border-t border-white/10 pt-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-muted">
              Data da liberação do veículo
              <input
                type="date"
                data-sale-field="earlyReleaseDate"
                disabled={disabled}
                value={draft.releaseDate}
                onChange={(e) =>
                  onChange({ ...draft, releaseDate: e.target.value })
                }
                className={`${inputClass} mt-1.5`}
              />
            </label>
            <label className="block text-xs font-medium text-muted">
              Valor já pago (R$)
              <input
                type="text"
                inputMode="decimal"
                data-sale-field="earlyReleasePaid"
                disabled={disabled}
                value={draft.paidAmountText}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    paidAmountText: moneyTyping(e.target.value),
                  })
                }
                className={`${inputClass} mt-1.5`}
              />
              <span className="mt-1 block text-[11px] text-muted">
                Pré-preenchido com PIX/sinal/entrada já pagos.
              </span>
            </label>
            <div className="text-xs font-medium text-muted">
              <span>Saldo restante a quitar</span>
              <p
                data-testid="early-release-remaining"
                className="mt-1.5 flex min-h-11 items-center border border-white/10 bg-ink/40 px-3 text-sm font-semibold tabular-nums text-cream"
              >
                {formatAdminMoney(remainingNum)}
              </p>
              <span className="mt-1 block text-[11px] text-muted">
                Calculado: total − já pago.
              </span>
            </div>
          </div>

          {carta ? (
            <div className="space-y-2 rounded border border-white/10 bg-ink/30 p-3 text-xs">
              <p className="font-display text-xs font-semibold uppercase tracking-wider text-cream/85">
                Carta de crédito vinculada ao saldo
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {onUpdateCreditLetterTotal ? (
                  <label className="block text-xs font-medium text-muted">
                    Valor total da carta de crédito (R$)
                    <input
                      type="text"
                      inputMode="decimal"
                      data-sale-field="earlyReleaseLetterTotal"
                      disabled={disabled}
                      placeholder="Ex.: 70.000,00"
                      value={
                        letterTotalDraft ??
                        (carta.totalLetterAmount !== undefined
                          ? moneyInput(carta.totalLetterAmount)
                          : "")
                      }
                      onChange={(e) => {
                        const typed = moneyTyping(e.target.value);
                        setLetterTotalDraft(typed);
                        const trimmed = typed.trim();
                        if (!trimmed) {
                          onUpdateCreditLetterTotal(undefined);
                          return;
                        }
                        const parsed = parseMoneyBR(trimmed);
                        if (parsed !== null && parsed > 0) {
                          onUpdateCreditLetterTotal(parsed);
                        }
                      }}
                      onBlur={() => setLetterTotalDraft(null)}
                      className={`${inputClass} mt-1.5`}
                    />
                  </label>
                ) : null}
                <div className="space-y-1 text-cream/90">
                  <p>
                    <span className="text-muted">Valor usado na quitação:</span>{" "}
                    <strong>{formatAdminMoney(carta.amount)}</strong>
                  </p>
                  <p>
                    <span className="text-muted">Administradora:</span>{" "}
                    <strong>{carta.administrator || "Não informada"}</strong>
                  </p>
                  <p>
                    <span className="text-muted">Previsão de liberação:</span>{" "}
                    <strong>
                      {carta.expectedDate
                        ? formatIsoCivilDateBR(carta.expectedDate)
                        : "Não informada"}
                    </strong>
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-cream">
            <input
              type="checkbox"
              data-sale-field="earlyReleaseRetainCrv"
              disabled={disabled}
              checked={draft.retainCrvUntilSettlement}
              onChange={(e) =>
                onChange({
                  ...draft,
                  retainCrvUntilSettlement: e.target.checked,
                })
              }
            />
            CRV/documentação retidos até a quitação integral
          </label>

          <label className="block text-xs font-medium text-muted">
            Prazo em dias para quitar de outra forma ou devolver o veículo se o
            complemento não liberar na data prevista (opcional)
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="365"
              step="1"
              data-sale-field="earlyReleaseFallbackDays"
              disabled={disabled}
              placeholder="Deixe em branco para não fixar prazo em dias"
              value={draft.fallbackDaysText}
              onChange={(e) =>
                onChange({ ...draft, fallbackDaysText: e.target.value })
              }
              className={`${inputClass} mt-1.5 max-w-xs`}
            />
            <span className="mt-1 block text-[11px] text-muted">
              Sem valor padrão inventado: se deixar em branco, o contrato pede
              ajuste imediato de outra forma de pagamento ou devolução do
              veículo.
            </span>
          </label>
        </div>
      ) : null}
    </div>
  );
}
