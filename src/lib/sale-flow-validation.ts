import { normalizeAdminPhone } from "@/lib/admin-phone";
import { formatAdminMoney, moneyDifference, parseMoneyBR } from "./admin-money";
import type { ContractPaymentItem, ContractPaymentMethod } from "./admin-commercial";
import {
  isValidIsoCivilDate,
  parseAndValidateEarlyRelease,
  sanitizeContractPaymentText,
  sumContractPayments,
  validateCartaCreditoTotalAmount,
  validateNewFinancingPayment,
} from "./admin-commercial";
import { isValidCpf, isValidPlate } from "./format";
import { localDateInput } from "./admin-date";

/** Etapas do assistente de venda, na ordem em que aparecem (3 etapas). */
export const SALE_STAGE = {
  vehicleCustomer: 0,
  payment: 1,
  review: 2,
} as const;

export type SaleDraft = {
  vehicleId: string;
  vehicleHasPlate?: boolean;
  plate?: string;
  customer: { name: string; phone: string; cpf: string } | null;
  total: number;
  payments: ContractPaymentItem[];
  commission: string;
  saleDate?: string;
  earlyRelease?: unknown;
  hasReservationMismatch?: boolean;
};

export type StageProblem = { stage: number; message: string };

export type MissingContractField = {
  key: "rg" | "address" | "cpf" | "chassis" | "renavam";
  label: string;
  section: "vehicle" | "customer";
};

const digits = (value: string) => value.replace(/\D/g, "");

/** Primeiro problema da etapa, com mensagem que diz o que fazer. Pura: roda no navegador antes de avançar. */
export function validateSaleStage(stage: number, draft: SaleDraft): string | null {
  if (stage === SALE_STAGE.vehicleCustomer) {
    if (!draft.vehicleId) return "Escolha o veículo vendido na busca.";
    if (draft.vehicleHasPlate === false) {
      const plate = (draft.plate ?? "").trim();
      if (!plate) return "Informe a placa do veículo vendido (ABC1D23 ou ABC-1234).";
      if (!isValidPlate(plate)) {
        return "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).";
      }
    }
    if (!draft.customer) return "Busque um cliente já cadastrado ou marque “Cadastrar cliente nesta venda”.";
    if (!draft.customer.name.trim()) return "Informe o nome do comprador.";
    if (!normalizeAdminPhone(draft.customer.phone)) return "Informe o telefone do comprador com DDD (10 ou 11 dígitos).";
    const cpf = digits(draft.customer.cpf);
    if (cpf && !isValidCpf(cpf)) return "CPF inválido. Confira os 11 dígitos ou deixe em branco.";
    if (draft.hasReservationMismatch) {
      return "A reserva ativa pertence a outro comprador. Cancele a reserva ou selecione o titular antes de continuar.";
    }
    return null;
  }
  if (stage === SALE_STAGE.payment) {
    const payErr = paymentProblem(draft.total, draft.payments);
    if (payErr) return payErr;
    if (draft.earlyRelease) {
      const earlyCheck = parseAndValidateEarlyRelease(
        draft.earlyRelease,
        draft.total,
        draft.payments,
      );
      if (!earlyCheck.ok) return earlyCheck.message;
    }
    return null;
  }
  if (stage === SALE_STAGE.review) {
    if (draft.saleDate !== undefined) {
      const dateStr = draft.saleDate.trim();
      if (!dateStr) return "Informe a data da venda.";
      if (!isValidIsoCivilDate(dateStr)) return "Data da venda inválida.";
      if (dateStr < "1990-01-01") return "Data da venda muito antiga. Confira o ano informado.";
      if (dateStr > localDateInput()) return "A data da venda não pode ser futura.";
    }
    const commission = draft.commission.trim();
    if (!commission) return null;
    const value = parseMoneyBR(commission);
    return value !== null && value >= 0 ? null : "Comissão inválida. Use um valor em reais, por exemplo 1.500,00.";
  }
  return null;
}

/** Primeira etapa com problema, para o botão final levar a pessoa até o campo que falta. */
export function firstSaleProblem(draft: SaleDraft): StageProblem | null {
  for (let stage = SALE_STAGE.vehicleCustomer; stage <= SALE_STAGE.review; stage += 1) {
    const message = validateSaleStage(stage, draft);
    if (message) return { stage, message };
  }
  return null;
}

/** Interpreta valor monetário mesmo durante digitação parcial (ex.: "10.000," antes dos centavos). */
export function parseMoneyDraftBR(raw: string): number | null {
  const exact = parseMoneyBR(raw);
  if (exact !== null) return exact;
  const trimmed = raw.trim().replace(/[.,]+$/, "");
  return trimmed ? parseMoneyBR(trimmed) : null;
}

/** Aplica rascunhos de digitação ainda sem blur nos itens de pagamento para cálculos ao vivo. */
export function applyMoneyDraftsToPayments(
  payments: ContractPaymentItem[],
  drafts: Record<string, string>,
): ContractPaymentItem[] {
  return payments.map((item) => {
    if (item.method === "sinal") {
      if (drafts.signal === undefined) return item;
      return { ...item, amount: parseMoneyDraftBR(drafts.signal) ?? 0 };
    }
    if (item.method === "financiamento") {
      const next = { ...item };
      if (drafts.financiado !== undefined) {
        next.amount = parseMoneyDraftBR(drafts.financiado) ?? 0;
      }
      if (drafts.entrada !== undefined) {
        next.downPayment = parseMoneyDraftBR(drafts.entrada) ?? 0;
      }
      if (drafts.parcela !== undefined) {
        next.installmentAmount = parseMoneyDraftBR(drafts.parcela) ?? 0;
      }
      return next;
    }
    if (item.method === "promissoria") return item;
    if (item.method === "carta_credito") {
      const next = { ...item };
      if (drafts.carta_credito !== undefined) {
        next.amount = parseMoneyDraftBR(drafts.carta_credito) ?? 0;
      }
      if (drafts.carta_credito_total !== undefined) {
        const parsed = parseMoneyDraftBR(drafts.carta_credito_total);
        next.totalLetterAmount = parsed && parsed > 0 ? parsed : undefined;
      }
      return next;
    }
    const draft = drafts[item.method];
    if (draft === undefined) return item;
    return { ...item, amount: parseMoneyDraftBR(draft) ?? 0 };
  });
}

/**
 * Define a última forma realmente escolhida elegível para "Usar o restante".
 * Considera todas as formas exceto sinal (inclusive promissória):
 * se a última forma escolhida for promissória, retorna null para não sugerir no card anterior.
 */
export function lastMethodEligibleForRemaining(
  payments: ContractPaymentItem[],
): ContractPaymentMethod | null {
  const chosen = payments.filter((item) => item.method !== "sinal");
  const last = chosen[chosen.length - 1];
  if (!last || last.method === "promissoria") return null;
  return last.method;
}

/** Valor restante para fechar o total negociado na forma alvo (descontando demais formas e entrada adicional). */
export function computeRemainingForPayment(
  total: number,
  selectedPayments: ContractPaymentItem[],
  targetMethod: ContractPaymentMethod,
): number {
  if (!(total > 0)) return 0;
  const otherTotal = sumContractPayments(
    selectedPayments.map((item) =>
      item.method === targetMethod ? { ...item, amount: 0 } : item,
    ),
  );
  const diff = moneyDifference(total, otherTotal);
  return diff > 0 ? Math.round(diff * 100) / 100 : 0;
}

/** Retorna o sinal retido da reserva somente se o comprador atual for o titular da reserva. */
export function resolveHeldDeposit(
  vehicle: {
    reservation?: { customerId: string; deposit: number } | null;
  } | null,
  customer: { id?: string | null } | null,
): number | null {
  if (!vehicle?.reservation || !(vehicle.reservation.deposit > 0)) return null;
  if (!customer?.id || vehicle.reservation.customerId !== customer.id) {
    return null;
  }
  return vehicle.reservation.deposit;
}

/** Indica divergência quando há reserva ativa no carro mas o comprador selecionado/digitado é outra pessoa. */
export function hasReservationCustomerMismatch(
  vehicle: {
    reservation?: { customerId: string } | null;
  } | null,
  customer: { id?: string | null; name?: string | null; phone?: string | null } | null,
): boolean {
  if (!vehicle?.reservation || !customer) return false;
  const hasAnyCustomer = Boolean(
    customer.id || customer.name?.trim() || customer.phone?.trim(),
  );
  if (!hasAnyCustomer) return false;
  return customer.id !== vehicle.reservation.customerId;
}

/** Monta todas as consultas independentes (telefone e CPF) para detecção completa de duplicidade. */
export function duplicateCustomerQueries(input: {
  phone?: string;
  cpf?: string;
}): string[] {
  const phoneDigits = normalizeAdminPhone(input.phone ?? "") ?? "";
  const cpfDigits = digits(input.cpf ?? "");
  const queries: string[] = [];
  if (phoneDigits) queries.push(phoneDigits);
  if (cpfDigits.length === 11 && !queries.includes(cpfDigits)) {
    queries.push(cpfDigits);
  }
  return queries;
}

/** Mescla resultados de múltiplas buscas de clientes sem duplicar por ID. */
export function mergeCustomerCandidates<T extends { id: string }>(
  lists: T[][],
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

/** Campos opcionais que saem como linha em branco no PDF do contrato quando não preenchidos. */
export function missingContractFields(input: {
  customer: { cpf?: string | null; address?: string | null } | null;
  ids: { chassis?: string | null; renavam?: string | null; rg?: string | null };
}): MissingContractField[] {
  const missing: MissingContractField[] = [];
  if (!input.ids.rg?.trim()) missing.push({ key: "rg", label: "RG", section: "customer" });
  if (!input.customer?.address?.trim()) missing.push({ key: "address", label: "endereço", section: "customer" });
  if (!digits(input.customer?.cpf ?? "")) missing.push({ key: "cpf", label: "CPF", section: "customer" });
  if (!input.ids.chassis?.trim()) missing.push({ key: "chassis", label: "chassi", section: "vehicle" });
  if (!input.ids.renavam?.trim()) missing.push({ key: "renavam", label: "RENAVAM", section: "vehicle" });
  return missing;
}

/** Identifica cliente já cadastrado pelo telefone normalizado ou CPF exato antes de concluir a venda. */
export function findDuplicateCustomer<
  T extends { id: string; phone?: string | null; cpf?: string | null },
>(candidates: T[], input: { phone?: string; cpf?: string }): T | null {
  const phoneDigits = normalizeAdminPhone(input.phone ?? "") ?? "";
  const cpfDigits = digits(input.cpf ?? "");
  if (!phoneDigits && cpfDigits.length !== 11) return null;
  return (
    candidates.find((candidate) => {
      const candidatePhone =
        normalizeAdminPhone(candidate.phone ?? "") ?? digits(candidate.phone ?? "");
      const candidateCpf = digits(candidate.cpf ?? "");
      return (
        (Boolean(phoneDigits) && candidatePhone === phoneDigits) ||
        (cpfDigits.length === 11 && candidateCpf === cpfDigits)
      );
    }) ?? null
  );
}

export function paymentProblem(total: number, payments: ContractPaymentItem[]): string | null {
  if (!(total > 0)) return "Informe o valor total negociado.";
  if (!payments.length) return "Escolha pelo menos uma forma de pagamento.";
  for (const payment of payments) {
    if (payment.method === "financiamento") {
      const finError = validateNewFinancingPayment(payment);
      if (finError) return finError;
    }
    if (payment.method === "carta_credito") {
      if (sanitizeContractPaymentText(payment.administrator, 120).length < 2) {
        return "Carta de crédito: informe a administradora (mínimo 2 caracteres).";
      }
      const expectedDate = payment.expectedDate?.trim() ?? "";
      if (expectedDate && !isValidIsoCivilDate(expectedDate)) {
        return "Carta de crédito: informe uma data prevista de liberação válida.";
      }
      const totalLetterErr = validateCartaCreditoTotalAmount(payment);
      if (totalLetterErr) return totalLetterErr;
    }
    if (payment.method === "cartao" && !payment.installments) return "Cartão: informe o número de parcelas.";
    if (payment.method === "troca" && (!payment.tradeVehicle?.trim() || !payment.tradePlate?.trim())) return "Troca: informe o veículo e a placa.";
    if (payment.amount <= 0) return "Informe o valor de cada forma de pagamento escolhida.";
  }
  const diff = moneyDifference(total, sumContractPayments(payments));
  if (Math.abs(diff) > 0.001) {
    return diff > 0
      ? `Faltam ${formatAdminMoney(diff)} para fechar o total de ${formatAdminMoney(total)}.`
      : `Os pagamentos passam ${formatAdminMoney(-diff)} do total de ${formatAdminMoney(total)}.`;
  }
  return null;
}
