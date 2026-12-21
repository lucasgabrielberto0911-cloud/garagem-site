import { businessDay, localDateInput } from "@/lib/admin-date";
import { normalizeAdminPhone } from "@/lib/admin-phone";
import type { Customer, Prisma } from "@prisma/client";
import { lockCustomerIdentity } from "@/lib/admin-customer-lock";
import {
  type ContractPaymentItem,
  type EarlyReleaseConditions,
  hasInvalidCartaCreditoDate,
  isValidIsoCivilDate,
  parseAndValidateEarlyRelease,
  parseContractPaymentsJson,
  parseVehicleCustomerIds,
  signalExceedsTotal,
  signalMismatch,
  sumContractPayments,
  validateCartaCreditoTotalAmount,
  validateNewFinancingPayment,
} from "@/lib/admin-commercial";
import { isValidCpf, isValidPlate, normalizePlate } from "@/lib/format";
import { extractPublicSaleNotes } from "@/lib/sales-goals";

export const MAX_PUBLIC_SALE_NOTES_LENGTH = 3000;

export type SaleFlowPayload = { vehicleId?: string; total?: number; payments?: unknown; customerId?: string; customerName?: string; customerPhone?: string; seller?: string; commission?: number | null; signal?: boolean; signalAmount?: number; plate?: string; chassis?: string; renavam?: string; cpf?: string; rg?: string; address?: string; conditions?: string; includeProposal?: boolean; saleDate?: string; earlyRelease?: unknown };

export type ParsedSaleFlow = {
  input: SaleFlowPayload;
  vehicleId: string;
  total: number;
  payments: ContractPaymentItem[];
  customerId: string;
  customerName: string;
  customerPhone: string;
  sellerName: string;
  commission: number | null;
  cpf: string;
  plate: string;
  saleDateIso: string;
  saleDate: Date;
  publicConditions: string;
  earlyRelease: EarlyReleaseConditions | undefined;
  identifiers: { chassis: string; renavam: string; rg: string };
};

export type SaleFlowParseResult =
  | { ok: true; value: ParsedSaleFlow }
  | { ok: false; message: string; field?: string };

export function digitsOnly(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

const fail = (message: string, field?: string): { ok: false; message: string; field?: string } =>
  field ? { ok: false, message, field } : { ok: false, message };

/**
 * Valida a data civil da venda (AAAA-MM-DD) no fuso America/Sao_Paulo:
 * - Vazia -> padrão hoje (preserva hora atual quando é hoje).
 * - Data passada (>= 1990-01-01) -> aceita com `businessDay` (12:00-03:00, sem deslocar dia por UTC).
 * - Data futura (> hoje em SP) -> recusada.
 */
export function parseSaleDateInput(
  raw: unknown,
  now = new Date(),
): { ok: true; isoDate: string; date: Date } | { ok: false; message: string } {
  const todayIso = localDateInput(now);
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: true, isoDate: todayIso, date: now };
  }
  if (!isValidIsoCivilDate(trimmed)) {
    return { ok: false, message: "Data da venda inválida." };
  }
  if (trimmed < "1990-01-01") {
    return { ok: false, message: "Data da venda muito antiga. Confira o ano informado." };
  }
  if (trimmed > todayIso) {
    return { ok: false, message: "A data da venda não pode ser futura." };
  }
  const date = trimmed === todayIso ? now : businessDay(trimmed);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, message: "Data da venda inválida." };
  }
  return { ok: true, isoDate: trimmed, date };
}

/** Valida o JSON enviado pelo fluxo de venda (pagamentos, soma, comprador, identificadores, data). Pura: não toca no banco. */
export function parseSaleFlowInput(raw: string, now = new Date()): SaleFlowParseResult {
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return fail("Dados da venda inválidos."); }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("Dados da venda inválidos.");
  const input = payload as SaleFlowPayload;
  const vehicleId = typeof input.vehicleId === "string" ? input.vehicleId : "";
  if (!vehicleId) return fail("A soma dos pagamentos deve ser igual ao valor negociado.");
  const paymentCheck = validateSalePayments(input.total, input.payments);
  if (!paymentCheck.ok) return paymentCheck;
  const { total, payments } = paymentCheck;
  const customerId = typeof input.customerId === "string" ? input.customerId : "";
  const customerName = String(input.customerName ?? "").trim();
  const customerPhone = normalizeAdminPhone(String(input.customerPhone ?? "")) ?? "";
  if (!customerName || !customerPhone) return fail("Informe nome e telefone válidos do comprador.");
  const sellerName = String(input.seller ?? "").trim();
  const commission = input.commission == null ? null : Number(input.commission);
  if (commission != null && (!Number.isFinite(commission) || commission < 0)) return fail("Comissão inválida.");
  const cpf = digitsOnly(input.cpf);
  const rawPlate = typeof input.plate === "string" ? input.plate.trim() : "";
  if (rawPlate && !isValidPlate(rawPlate)) {
    return fail("Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).");
  }
  const plate = rawPlate ? normalizePlate(rawPlate) : "";
  const saleDateCheck = parseSaleDateInput(input.saleDate, now);
  if (!saleDateCheck.ok) return saleDateCheck;
  const publicConditions = extractPublicSaleNotes(String(input.conditions ?? ""));
  if (publicConditions.length > MAX_PUBLIC_SALE_NOTES_LENGTH) {
    return fail("As observações da venda devem ter no máximo 3.000 caracteres.", "conditions");
  }
  const earlyReleaseCheck = parseAndValidateEarlyRelease(input.earlyRelease, total, payments);
  if (!earlyReleaseCheck.ok) return earlyReleaseCheck;
  const identifiers = parseVehicleCustomerIds({ chassis: input.chassis, renavam: input.renavam, rg: input.rg });
  if (cpf && !isValidCpf(cpf)) return fail("CPF inválido. Confira os 11 dígitos.");
  if (identifiers.error) return fail(identifiers.error);
  return {
    ok: true,
    value: {
      input,
      vehicleId,
      total,
      payments,
      customerId,
      customerName,
      customerPhone,
      sellerName,
      commission,
      cpf,
      plate,
      saleDateIso: saleDateCheck.isoDate,
      saleDate: saleDateCheck.date,
      publicConditions,
      earlyRelease: earlyReleaseCheck.value,
      identifiers,
    },
  };
}

export type ResolvedSaleVehiclePlate =
  | { ok: true; plate: string; shouldSaveOnVehicle: boolean; plateEnd: string | null }
  | { ok: false; code: "PLATE_REQUIRED" | "PLATE_INVALID"; message: string };

/**
 * Resolve a placa efetiva de um veículo na venda ou emissão/reemissão de contrato:
 * - Se o veículo já tem placa cadastrada, preserva-a e nunca sobrescreve.
 * - Se não tem placa cadastrada, valida e normaliza a placa digitada (antigo ou Mercosul)
 *   para gravar no cadastro do veículo e no snapshot do documento.
 */
export function resolveSaleVehiclePlate(
  savedPlate: string | null | undefined,
  inputPlate: string | null | undefined,
  options: { required?: boolean } = {},
): ResolvedSaleVehiclePlate {
  const existing = (savedPlate ?? "").trim();
  if (existing) {
    return { ok: true, plate: existing, shouldSaveOnVehicle: false, plateEnd: null };
  }
  const raw = (inputPlate ?? "").trim();
  if (!raw) {
    if (options.required ?? true) {
      return {
        ok: false,
        code: "PLATE_REQUIRED",
        message: "Informe a placa do veículo vendido (ABC1D23 ou ABC-1234).",
      };
    }
    return { ok: true, plate: "", shouldSaveOnVehicle: false, plateEnd: null };
  }
  if (!isValidPlate(raw)) {
    return {
      ok: false,
      code: "PLATE_INVALID",
      message: "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).",
    };
  }
  const normalized = normalizePlate(raw);
  return {
    ok: true,
    plate: normalized,
    shouldSaveOnVehicle: true,
    plateEnd: normalized.slice(-1),
  };
}

/** Valida total e formas de pagamento com as mesmas regras da criação (usado em finalizeSaleFlow e updateSale). */
export function validateSalePayments(
  rawTotalInput: unknown,
  paymentsInput: unknown,
): { ok: true; total: number; payments: ContractPaymentItem[] } | { ok: false; message: string } {
  const rawTotal = Number(rawTotalInput);
  const total = Math.round(rawTotal * 100) / 100;
  if (hasInvalidCartaCreditoDate(paymentsInput)) {
    return fail("Carta de crédito: informe uma data prevista de liberação válida.");
  }
  const parsedPayments = (() => { try { return parseContractPaymentsJson(JSON.stringify(paymentsInput ?? [])); } catch { return undefined; } })();
  if (!Number.isFinite(rawTotal) || Math.abs(rawTotal - total) > 0.000001 || !Number.isSafeInteger(Math.round(total * 100)) || total <= 0 || !parsedPayments?.length || Math.abs(sumContractPayments(parsedPayments) - total) > 0.001) return fail("A soma dos pagamentos deve ser igual ao valor negociado.");
  const payments = parsedPayments;
  if (new Set(payments.map((payment) => payment.method)).size !== payments.length) return fail("Selecione cada forma de pagamento uma única vez.");
  for (const payment of payments) {
    if (payment.method === "financiamento") {
      const finError = validateNewFinancingPayment(payment);
      if (finError) return fail(finError);
    }
    if (payment.method === "carta_credito") {
      if ((payment.administrator?.trim().length ?? 0) < 2) {
        return fail("Carta de crédito: informe a administradora (mínimo 2 caracteres).");
      }
      const totalLetterErr = validateCartaCreditoTotalAmount(payment);
      if (totalLetterErr) return fail(totalLetterErr);
    }
    if (payment.method === "troca" && (!payment.tradeVehicle?.trim() || !payment.tradePlate?.trim())) {
      return fail("Complete os campos da forma de pagamento selecionada.");
    }
    if (payment.method === "cartao" && !payment.installments) {
      return fail("Complete os campos da forma de pagamento selecionada.");
    }
    if (payment.amount <= 0) return fail("Complete os campos da forma de pagamento selecionada.");
  }
  return { ok: true, total, payments };
}

/**
 * Valida preservação de sinal de reserva/recibo e de promissórias vinculadas na edição de venda.
 * Impede remover, alterar ou duplicar itens protegidos.
 */
export function validateSaleEditProtections(input: {
  total: number;
  payments: ContractPaymentItem[];
  lockedSignalAmount?: number | null;
  linkedPromissoryNoteIds?: string[];
  linkedPromissoryTotal?: number;
}): { ok: true } | { ok: false; message: string } {
  const signalItem = input.payments.find((p) => p.method === "sinal");
  const lockedSignal = input.lockedSignalAmount && input.lockedSignalAmount > 0
    ? Math.round(input.lockedSignalAmount * 100) / 100
    : 0;

  if (lockedSignal > 0) {
    if (!signalItem || Math.abs(signalItem.amount - lockedSignal) > 0.01) {
      return fail(
        `O sinal desta venda já está vinculado a reserva ou recibo emitido e deve permanecer em R$ ${lockedSignal.toFixed(2).replace(".", ",")}.`,
      );
    }
  }
  if (signalItem && (signalItem.amount <= 0 || signalExceedsTotal(signalItem.amount, input.total))) {
    return fail("O sinal deve ser positivo e não pode superar o total negociado.");
  }

  const linkedIds = [...new Set((input.linkedPromissoryNoteIds ?? []).filter(Boolean))].sort();
  const promissoryItem = input.payments.find((p) => p.method === "promissoria");

  if (linkedIds.length > 0) {
    if (!promissoryItem) {
      return fail(
        "Esta venda possui promissórias vinculadas e elas não podem ser removidas na edição.",
      );
    }
    const sentIds = [...new Set(promissoryItem.noteIds ?? [])].sort();
    const sameIds =
      sentIds.length === linkedIds.length &&
      sentIds.every((id, index) => id === linkedIds[index]);
    if (!sameIds) {
      return fail(
        "As promissórias vinculadas a esta venda não podem ser alteradas ou duplicadas na edição.",
      );
    }
    if (
      typeof input.linkedPromissoryTotal === "number" &&
      Math.abs(promissoryItem.amount - input.linkedPromissoryTotal) > 0.01
    ) {
      return fail(
        "O valor das promissórias vinculadas não pode ser alterado na edição da venda.",
      );
    }
  } else if (promissoryItem) {
    return fail(
      "Não é possível adicionar novas promissórias na edição da venda. Gerencie notas na aba Promissórias.",
    );
  }

  return { ok: true };
}

export {
  isSignalReceiptSnapshot,
  resolveLockedSaleSignal,
  type ResolvedSaleSignal,
  type SignalReceiptSnapshotLike,
} from "./sale-flow-validation";

type Tx = Prisma.TransactionClient;

/** Resolve (e grava) o comprador: cliente existente, cliente da reserva ou novo. Lança DUPLICATE_CUSTOMER, CUSTOMER_INVALID ou RESERVATION_CUSTOMER. */
export async function resolveBuyer(
  tx: Tx,
  p: { customerId: string; customerName: string; customerPhone: string; cpf: string; rg: string; address: unknown; reservationCustomerId?: string | null; hasReservation: boolean },
): Promise<Customer> {
  const { customerId, customerName, customerPhone, cpf } = p;
  if (p.hasReservation && ((customerId && customerId !== p.reservationCustomerId) || (!customerId && (customerName || customerPhone)))) throw new Error("RESERVATION_CUSTOMER");
  let customer = customerId && customerId !== "novo" ? await tx.customer.findUnique({ where: { id: customerId } }) : null;
  if (customerId && customerId !== "novo" && !customer) throw new Error("CUSTOMER_INVALID");
  if (!customer && p.reservationCustomerId) customer = await tx.customer.findUnique({ where: { id: p.reservationCustomerId } });
  if (!customer) {
    await lockCustomerIdentity(tx, customerPhone, cpf);
    if (await tx.customer.findFirst({ where: { OR: [{ phone: customerPhone }, ...(cpf ? [{ cpf }] : [])] } })) throw new Error("DUPLICATE_CUSTOMER");
    return tx.customer.create({ data: { name: customerName, phone: customerPhone, cpf: cpf || null, rg: p.rg || null, address: String(p.address ?? "").trim() || null } });
  }
  const customerCpf = cpf || customer.cpf;
  await lockCustomerIdentity(tx, customerPhone, customerCpf);
  if (await tx.customer.findFirst({ where: { OR: [{ phone: customerPhone }, ...(customerCpf ? [{ cpf: customerCpf }] : [])], NOT: { id: customer.id } } })) throw new Error("DUPLICATE_CUSTOMER");
  return tx.customer.update({ where: { id: customer.id }, data: { name: customerName, phone: customerPhone, cpf: customerCpf, rg: p.rg || customer.rg, address: String(p.address ?? customer.address ?? "").trim() || null } });
}

export type SaleSignal = { amount: number; reservationId: string | undefined };

/** Define o sinal da venda. Lança RESERVATION_SIGNAL_REQUIRED ou INVALID_SIGNAL. */
export function resolveSignal(p: { payments: ContractPaymentItem[]; total: number; signalEnabled: boolean; signalAmountInput?: number; reservation: { id: string; deposit: unknown } | null }): SaleSignal | undefined {
  const heldSignal = p.reservation ? Number(p.reservation.deposit) : 0;
  const signalPayment = p.payments.find((item) => item.method === "sinal");
  if (p.reservation && heldSignal > 0 && !p.signalEnabled) throw new Error("RESERVATION_SIGNAL_REQUIRED");
  const signal = p.signalEnabled ? { amount: heldSignal || Number(signalPayment?.amount ?? p.signalAmountInput ?? 0), reservationId: p.reservation?.id } : undefined;
  if (signal && (signal.amount <= 0 || signalExceedsTotal(signal.amount, p.total))) throw new Error("INVALID_SIGNAL");
  if (signalMismatch(p.payments, signal?.amount ?? 0) || (!signal && signalPayment?.amount)) throw new Error("INVALID_SIGNAL");
  return signal;
}
