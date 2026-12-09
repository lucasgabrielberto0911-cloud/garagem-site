import { normalizeAdminPhone } from "@/lib/admin-phone";
import { formatAdminMoney, moneyDifference, parseMoneyBR } from "./admin-money";
import type { ContractPaymentItem, ContractPaymentMethod } from "./admin-commercial";
import { sumContractPayments } from "./admin-commercial";
import { isValidCpf } from "./format";

/** Etapas do assistente de venda, na ordem em que aparecem (3 etapas). */
export const SALE_STAGE = {
  vehicleCustomer: 0,
  payment: 1,
  review: 2,
} as const;

export type SaleDraft = {
  vehicleId: string;
  customer: { name: string; phone: string; cpf: string } | null;
  total: number;
  payments: ContractPaymentItem[];
  commission: string;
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
    if (!draft.customer) return "Busque um cliente já cadastrado ou marque “Cadastrar cliente nesta venda”.";
    if (!draft.customer.name.trim()) return "Informe o nome do comprador.";
    if (!normalizeAdminPhone(draft.customer.phone)) return "Informe o telefone do comprador com DDD (10 ou 11 dígitos).";
    const cpf = digits(draft.customer.cpf);
    if (cpf && !isValidCpf(cpf)) return "CPF inválido. Confira os 11 dígitos ou deixe em branco.";
    return null;
  }
  if (stage === SALE_STAGE.payment) return paymentProblem(draft.total, draft.payments);
  if (stage === SALE_STAGE.review) {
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

function paymentProblem(total: number, payments: ContractPaymentItem[]): string | null {
  if (!(total > 0)) return "Informe o valor total negociado.";
  if (!payments.length) return "Escolha pelo menos uma forma de pagamento.";
  for (const payment of payments) {
    if (payment.method === "financiamento" && !payment.installments) return "Financiamento: informe o número de parcelas.";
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
