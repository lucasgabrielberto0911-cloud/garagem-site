import {
  CONTRACT_PAYMENT_METHODS,
  isValidIsoCivilDate,
  sanitizeContractPaymentText,
  type ContractPaymentItem,
} from "./admin-commercial";
import { normalizePlate } from "./format";

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const CPF_RE = /(?<!\d)\d{3}[.\s]\d{3}[.\s]\d{3}[.\s-]\d{2}(?!\d)/g;
const BR_PHONE_PARENS_RE = /(?:\+?55[\s.-]*)?\(0?\d{2}\)\s*(?:9[\s.-]?)?\d{4}[\s.-]?\d{4}(?!\d)/g;
const BR_PHONE_DDD_RE = /(?<!\d)(?:\+?55[\s.-]+)?0?\d{2}[\s.-]+(?:9[\s.-]?)?\d{4}[\s.-]?\d{4}(?!\d)/g;
const BR_PHONE_DDD_GLUED_RE = /(?<!\d)(?:\+?55)?0?\d{2}9?\d{4}[.-]\d{4}(?!\d)/g;
const BR_PHONE_LOCAL_RE = /(?<!\d)(?:9[\s.-]?)?\d{4}[.-]\d{4}(?!\d)/g;
const BR_PHONE_INTL_PLAIN_RE = /(?<!\d)\+55\d{10,11}(?!\d)/g;
const RG_LABELED_RE = /\b[Rr][Gg]\b\s*(?:[:nº°.-]+\s*)?(?:[A-Z]{2}[\s.-]+)?\d(?:[\d.-]|\s(?=\d)){3,14}[\dxX]?(?!\d)/g;
const RG_UNLABELED_RE = /(?<!\d)\d{1,2}\.?\d{3}\.?\d{3}-?[\dxX](?![\dA-Za-z])(?!,\d)|(?<!\d)\d{2}\.\d{3}\.\d{3}(?!\d)(?!,\d)/g;
const CEP_RE = /(?<!\d)\d{2}\.?\d{3}-?\d{3}(?!\d)(?!,\d)/g;
const LONG_DIGITS_RE = /(?<!\d)\d{9,}(?!\d)/g;

/**
 * Mascara padrões de CPF, RG, CEP, e-mail, telefone brasileiro e sequências longas de dígitos (≥ 9)
 * apenas na cópia salva em rascunho; o contrato/snapshot guarda o texto original digitado.
 */
export function maskDraftConditions(value: string): string {
  return value
    .replace(EMAIL_RE, "[removido]")
    .replace(CPF_RE, "[removido]")
    .replace(BR_PHONE_PARENS_RE, "[removido]")
    .replace(BR_PHONE_DDD_RE, "[removido]")
    .replace(BR_PHONE_DDD_GLUED_RE, "[removido]")
    .replace(BR_PHONE_LOCAL_RE, "[removido]")
    .replace(BR_PHONE_INTL_PLAIN_RE, "[removido]")
    .replace(RG_LABELED_RE, "[removido]")
    .replace(RG_UNLABELED_RE, "[removido]")
    .replace(CEP_RE, "[removido]")
    .replace(LONG_DIGITS_RE, "[removido]");
}

/**
 * Configuração sanitizada de liberação antecipada guardada no rascunho da venda.
 * Contém apenas flags, data civil, valor numérico e prazo em dias (sem dados pessoais).
 */
export type SaleDraftEarlyRelease = {
  enabled: true;
  releaseDate: string;
  paidAmountText: string;
  retainCrvUntilSettlement: boolean;
  fallbackDaysText: string;
};

/**
 * Lista fechada: nunca copia dados pessoais do cliente (CPF, RG, telefone, endereço)
 * e mascara padrões de CPF/telefone/sequências longas em `conditions`.
 */
export function saleDraftFields(value: unknown) {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const money = (value: unknown) => typeof value === "string" && /^[\d.,\s]*$/.test(value) ? value : "";
  const id = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null;
  const shortText = (value: unknown, max: number) => sanitizeContractPaymentText(value, max);
  const seller = shortText(source.seller, 80);
  const plate = typeof source.plate === "string" ? normalizePlate(source.plate) : "";
  const rawSaleDate = typeof source.saleDate === "string" ? source.saleDate.trim() : "";
  const saleDate = rawSaleDate && isValidIsoCivilDate(rawSaleDate) ? rawSaleDate : "";
  const rawEarly =
    source.earlyRelease && typeof source.earlyRelease === "object" && !Array.isArray(source.earlyRelease)
      ? (source.earlyRelease as Record<string, unknown>)
      : null;
  const rawEarlyDate = typeof rawEarly?.releaseDate === "string" ? rawEarly.releaseDate.trim() : "";
  const rawFallback = typeof rawEarly?.fallbackDaysText === "string" ? rawEarly.fallbackDaysText.trim() : "";
  const earlyRelease: SaleDraftEarlyRelease | null =
    rawEarly?.enabled === true
      ? {
          enabled: true,
          releaseDate: rawEarlyDate && isValidIsoCivilDate(rawEarlyDate) ? rawEarlyDate : "",
          paidAmountText: money(rawEarly.paidAmountText),
          retainCrvUntilSettlement:
            typeof rawEarly.retainCrvUntilSettlement === "boolean"
              ? rawEarly.retainCrvUntilSettlement
              : true,
          fallbackDaysText: /^\d{1,3}$/.test(rawFallback) ? rawFallback : "",
        }
      : null;
  const conditions =
    typeof source.conditions === "string"
      ? maskDraftConditions(source.conditions).slice(0, 3000)
      : "";
  const payments: ContractPaymentItem[] = [];
  if (Array.isArray(source.payments)) for (const item of source.payments) {
    if (!item || typeof item !== "object" || !CONTRACT_PAYMENT_METHODS.some(method => method.id === item.method)) continue;
    const payment: ContractPaymentItem = { method: item.method, amount: Number.isFinite(item.amount) ? item.amount : 0 };
    for (const key of ["downPayment", "installments", "installmentAmount"] as const) {
      if (typeof item[key] === "number" && Number.isFinite(item[key])) payment[key] = item[key];
    }
    if (item.method === "financiamento") {
      const bank = shortText(item.bank, 120);
      if (bank) payment.bank = bank;
    }
    if (item.method === "carta_credito") {
      const administrator = shortText(item.administrator, 120);
      if (administrator) payment.administrator = administrator;
      const expectedDate = typeof item.expectedDate === "string" ? item.expectedDate.trim() : "";
      if (expectedDate && isValidIsoCivilDate(expectedDate)) payment.expectedDate = expectedDate;
      if (typeof item.totalLetterAmount === "number" && Number.isFinite(item.totalLetterAmount) && item.totalLetterAmount > 0) {
        payment.totalLetterAmount = item.totalLetterAmount;
      }
    }
    if (Array.isArray(item.noteIds)) payment.noteIds = item.noteIds.filter((id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id));
    if (Array.isArray(item.notes)) payment.notes = item.notes.flatMap((note: Record<string, unknown> | null) => {
      if (!note || typeof note.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(note.id)
        || typeof note.number !== "number" || !Number.isInteger(note.number)
        || typeof note.amount !== "number" || !Number.isFinite(note.amount)
        || typeof note.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(note.dueDate)) return [];
      return [{ id: note.id, number: note.number, amount: note.amount, dueDate: note.dueDate }];
    });
    payments.push(payment);
  }
  return {
    vehicleId: id(source.vehicleId), customerId: id(source.customerId),
    stage: typeof source.stage === "number" && Number.isInteger(source.stage) ? Math.min(2, Math.max(0, source.stage)) : 0,
    plate,
    saleDate,
    earlyRelease,
    total: money(source.total), seller, commission: money(source.commission),
    signal: source.signal === true, includeProposal: source.includeProposal === true,
    conditions,
    payments,
  };
}

/** Etapa segura ao restaurar um rascunho: só avança se veículo e comprador foram restaurados e a placa está presente quando exigida. */
export function resolveRestoredSaleStage(
  savedStage: number,
  hasVehicle: boolean,
  hasCustomer: boolean,
  hasVehiclePlate = true,
): number {
  if (!hasVehicle || !hasCustomer || !hasVehiclePlate) return 0;
  return Number.isInteger(savedStage) ? Math.min(2, Math.max(0, savedStage)) : 0;
}

/** Bloqueia qualquer gravação enquanto o rascunho não foi restaurado com segurança ou após falha de restore. */
export function canPersistSaleDraft(state: {
  ready: boolean;
  restoreFailed: boolean;
  closed: boolean;
  snapshot: string;
  saved: string;
}): boolean {
  if (!state.ready || state.restoreFailed || state.closed) return false;
  if (!state.snapshot || state.snapshot === state.saved) return false;
  return true;
}

/**
 * Resolve o status visível do rascunho no próprio render da edição.
 * Evita exibir "Rascunho guardado" enquanto houver alterações locais ainda não persistidas.
 */
export function resolveSaleDraftStatus(state: {
  ready: boolean;
  restoreFailed: boolean;
  closed: boolean;
  json: string;
  savedJson: string | null;
  status: string;
  saveError: { snapshot: string; message: string } | null;
}): string {
  if (!state.ready || state.restoreFailed || state.closed) return state.status;
  const dirty = state.savedJson !== null && state.json !== state.savedJson;
  if (!dirty) return state.status;
  if (state.saveError && state.saveError.snapshot === state.json) {
    return state.saveError.message;
  }
  return "Guardando rascunho…";
}

export type RestorableSaleVehicle = {
  id: string;
  plate?: string | null;
  chassis: string | null;
  renavam: string | null;
};

export type RestorableSaleCustomer = {
  id: string;
  rg: string;
};

/**
 * Restaura as entidades de um rascunho de venda via `resolveEntities`.
 * Propaga erros de rede/servidor para o chamador nunca marcar o rascunho como salvo
 * nem sobrescrever os IDs originais com `null`.
 */
export async function restoreSaleDraftState<
  TVehicle extends RestorableSaleVehicle,
  TCustomer extends RestorableSaleCustomer,
>(
  saved: ReturnType<typeof saleDraftFields>,
  deps: {
    initialVehicle: TVehicle | null;
    initialCustomer: TCustomer | null;
    resolveEntities: (input: {
      vehicleId?: string | null;
      customerId?: string | null;
    }) => Promise<{ vehicle: TVehicle | null; customer: TCustomer | null }>;
  },
) {
  let vehicle: TVehicle | null =
    saved.vehicleId && deps.initialVehicle?.id === saved.vehicleId
      ? deps.initialVehicle
      : null;
  let customer: TCustomer | null =
    saved.customerId && deps.initialCustomer?.id === saved.customerId
      ? deps.initialCustomer
      : null;

  const needVehicleId = saved.vehicleId && !vehicle ? saved.vehicleId : null;
  const needCustomerId = saved.customerId && !customer ? saved.customerId : null;

  if (needVehicleId || needCustomerId) {
    const resolved = await deps.resolveEntities({
      vehicleId: needVehicleId,
      customerId: needCustomerId,
    });
    if (needVehicleId) vehicle = resolved.vehicle;
    if (needCustomerId) customer = resolved.customer;
  }

  const vehicleHasSavedPlate = Boolean(vehicle?.plate?.trim());
  const restoredPlate =
    vehicle && !vehicleHasSavedPlate && vehicle.id === saved.vehicleId
      ? saved.plate
      : "";
  const restoredEarlyRelease =
    vehicle && vehicle.id === saved.vehicleId ? saved.earlyRelease : null;
  const missingRequiredPlate =
    Boolean(vehicle) && vehicle?.plate !== undefined && !vehicleHasSavedPlate && !restoredPlate;

  return {
    vehicle,
    customer,
    ids: {
      plate: restoredPlate,
      chassis: vehicle?.chassis ?? "",
      renavam: vehicle?.renavam ?? "",
      rg: customer?.rg ?? "",
    },
    stage: resolveRestoredSaleStage(
      saved.stage,
      Boolean(vehicle),
      Boolean(customer),
      !missingRequiredPlate,
    ),
    total: saved.total,
    saleDate: saved.saleDate,
    earlyRelease: restoredEarlyRelease,
    payments: saved.payments,
    signal: saved.signal,
    seller: saved.seller,
    commission: saved.commission,
    includeProposal: saved.includeProposal,
    conditions: saved.conditions,
  };
}

/** Também protege a leitura de rascunhos gravados por versões anteriores. */
export function safeAdminDraftPayload(key: string, payload: unknown) {
  if (!key.startsWith("sale:")) return payload;
  const fields = payload && typeof payload === "object" && "fields" in payload ? payload.fields : undefined;
  return { fields: saleDraftFields(fields) };
}
