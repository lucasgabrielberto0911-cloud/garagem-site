import { localDateInput } from "./admin-date";
import { formatAdminMoney } from "./admin-money";
import type { ContractPaymentItem, EarlyReleaseConditions } from "./admin-commercial";
import { formatCartaCreditoPhrase, parseContractPaymentsJson } from "./admin-commercial";
import { formatPlateDisplay } from "./format";
import {
  extractSaleCommission,
  extractSaleSeller,
  hasSaleCommission,
} from "./sales-goals";

const DAY_MS = 86_400_000;
const SELLER_NOTE_REGEX =
  /\[(?:vendedor:\s*([^\]|]+)(?:\|\s*comissao:\s*([^\]]+))?|comissao:\s*([^\]]+))\]/gi;

const digitsOnly = (value?: string | null) => (value ?? "").replace(/\D/g, "");

export type SoldCommercialDoc = {
  id: string;
  kind: string;
  number: number;
  date: string;
  saleId?: string | null;
  customerId?: string | null;
  customer?: string;
  cpf?: string;
  conditions?: string;
  signal?: { amount?: number; receiptId?: string; date?: string };
  payments?: ContractPaymentItem[];
  earlyRelease?: EarlyReleaseConditions;
};

export type SaleContractMatchInput = {
  id: string;
  customerId?: string | null;
  customer?: { id?: string | null; cpf?: string | null } | null;
};

export type ReissuePreservedPromissory =
  | { status: "preserved"; payment: ContractPaymentItem }
  | { status: "blocked"; reason: string; amount: number };

/**
 * Mescla a lista recente de documentos comerciais com o último contrato da venda,
 * mantendo ordem cronológica decrescente (`createdAt` desc, `id` desc) e sinalizando
 * quando o contrato da venda precisou ser incluído fora da janela recente.
 */
export function mergeCommercialDocumentsWithSaleContract<
  T extends { id: string; createdAt: Date },
>(
  recentDocs: T[],
  saleLatestContract: T | null,
): { documents: T[]; pinnedOlderContract: boolean } {
  if (
    !saleLatestContract ||
    recentDocs.some((doc) => doc.id === saleLatestContract.id)
  ) {
    return { documents: recentDocs, pinnedOlderContract: false };
  }
  const documents = [...recentDocs, saleLatestContract].sort((a, b) => {
    const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });
  return { documents, pinnedOlderContract: true };
}

/** Normaliza IDs de notas promissórias vindos do cliente antes de consultar o banco. */
export function normalizePromissoryNoteIds(noteIds: unknown): string[] {
  if (!Array.isArray(noteIds)) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of noteIds) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

/** Ativa a visão própria "Carro vendido" quando o status é vendido ou já existe venda vinculada. */
export function isSoldVehicleView(vehicle: {
  status: string;
  sale?: { id: string } | null;
}): boolean {
  return vehicle.status === "vendido" || Boolean(vehicle.sale);
}

/** A visão própria de carro vendido só entra na aba operação (outras views preservam o comportamento atual). */
export function shouldRenderSoldVehicleView(
  vehicle: { status: string; sale?: { id: string } | null },
  view: string,
): boolean {
  return view === "operacao" && isSoldVehicleView(vehicle);
}

function civilDayTimestamp(date: Date): number | null {
  if (Number.isNaN(date.getTime())) return null;
  const iso = localDateInput(date);
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return null;
  return Date.UTC(year, month - 1, day);
}

/** Dias corridos em America/Sao_Paulo que o carro ficou no estoque até a data da venda. */
export function daysInStockUntilSale(
  createdAt: Date,
  saleDate?: Date | null,
): number | null {
  if (!saleDate) return null;
  const start = civilDayTimestamp(createdAt);
  const end = civilDayTimestamp(saleDate);
  if (start === null || end === null) return null;
  return Math.max(0, Math.round((end - start) / DAY_MS));
}

export function soldVehicleHeaderFacts(vehicle: {
  version?: string | null;
  year: number;
  yearModel: number;
  plate?: string | null;
  km: number;
  color?: string | null;
}): string[] {
  const yearLabel =
    vehicle.year && vehicle.yearModel && vehicle.year !== vehicle.yearModel
      ? `${vehicle.year}/${vehicle.yearModel}`
      : String(vehicle.yearModel || vehicle.year || "");
  return [
    vehicle.version?.trim() || "",
    yearLabel,
    vehicle.plate ? formatPlateDisplay(vehicle.plate) : "",
    Number.isFinite(vehicle.km) ? `${vehicle.km.toLocaleString("pt-BR")} km` : "",
    vehicle.color?.trim() || "",
  ].filter(Boolean);
}

export function commercialDocumentKindLabel(kind: string): string {
  if (kind === "contrato") return "Contrato";
  if (kind === "contrato-repasse") return "Contrato de repasse";
  if (kind === "recibo") return "Recibo";
  if (kind === "recibo-repasse") return "Recibo de repasse";
  if (kind === "proposta") return "Proposta";
  return kind;
}

export function formatSoldPaymentLine(
  item: ContractPaymentItem,
  signalReceiptId?: string,
): string {
  const amount = formatAdminMoney(item.amount);
  switch (item.method) {
    case "sinal":
      return `Sinal: ${amount}${signalReceiptId ? ` (recibo nº ${signalReceiptId})` : ""}`;
    case "pix":
      return `À vista/PIX: ${amount}`;
    case "financiamento": {
      const details = [
        item.downPayment && item.downPayment > 0
          ? `entrada ${formatAdminMoney(item.downPayment)}`
          : "",
        `financiado ${amount}`,
        item.bank ? item.bank : "",
        item.installments
          ? `${item.installments}x${item.installmentAmount ? ` de ${formatAdminMoney(item.installmentAmount)}` : ""}`
          : "",
      ].filter(Boolean);
      return `Financiamento: ${details.join(" · ")}`;
    }
    case "troca": {
      const details = [
        item.tradeVehicle || "",
        item.tradePlate ? `placa ${formatPlateDisplay(item.tradePlate)}` : "",
        amount,
      ].filter(Boolean);
      return `Troca: ${details.join(" · ")}`;
    }
    case "cartao":
      return `Cartão: ${amount}${item.installments ? ` (${item.installments}x)` : ""}`;
    case "promissoria": {
      const noteInfo = item.notes?.length
        ? ` · ${item.notes.length} nota(s)`
        : "";
      return `Promissória: ${amount}${noteInfo}`;
    }
    case "carta_credito":
      return `Carta de crédito: ${formatCartaCreditoPhrase(item)}`;
  }
}

/**
 * Helper único de vínculo contrato ↔ venda:
 * 1) Primeiro casa exclusivamente por `saleId === sale.id`.
 * 2) Para contratos legados sem `saleId`, exige casamento explícito do comprador (`customerId` ou CPF de 11 dígitos).
 * Nunca cai para contrato de outra venda ou sem vínculo identificável.
 */
export function findContractForSale(
  sale: SaleContractMatchInput,
  documents: SoldCommercialDoc[],
): SoldCommercialDoc | null {
  const bySaleId = documents.find(
    (doc) => doc.kind === "contrato" && doc.saleId === sale.id,
  );
  if (bySaleId) return bySaleId;

  const saleCustomerId = sale.customerId ?? sale.customer?.id ?? null;
  const saleCpf = digitsOnly(sale.customer?.cpf);

  return (
    documents.find((doc) => {
      if (doc.kind !== "contrato" || doc.saleId) return false;
      if (saleCustomerId && doc.customerId) {
        return doc.customerId === saleCustomerId;
      }
      if (!doc.customerId && saleCpf.length === 11) {
        return digitsOnly(doc.cpf) === saleCpf;
      }
      return false;
    }) ?? null
  );
}

/**
 * Contrato anterior elegível para pré-preencher o formulário de reemissão:
 * só reaproveita pagamentos/sinal/condições se a venda tiver comprador atual
 * e o contrato mais recente da venda pertencer ao mesmo comprador (por customerId ou CPF).
 * Se o comprador da venda mudou ou foi removido, retorna null para não vazar dados do comprador anterior.
 */
export function findPreviousContractForReissue(
  sale: SaleContractMatchInput,
  documents: SoldCommercialDoc[],
): SoldCommercialDoc | null {
  const saleCustomerId = sale.customerId ?? sale.customer?.id ?? null;
  if (!saleCustomerId) return null;
  const contract = findContractForSale(sale, documents);
  if (!contract) return null;
  if (contract.customerId) {
    return contract.customerId === saleCustomerId ? contract : null;
  }
  const saleCpf = digitsOnly(sale.customer?.cpf);
  if (saleCpf.length === 11 && digitsOnly(contract.cpf) === saleCpf) {
    return contract;
  }
  return null;
}

/** Monta os pagamentos para reemissão preservando promissória vinculada ou bloqueando explicitamente. */
export function buildReissuePaymentsPayload(input: {
  signalAmount: number;
  previousSignalDate?: string;
  manualPayments: ContractPaymentItem[];
  preservedPromissory?: ReissuePreservedPromissory | null;
}):
  | { ok: true; payments: ContractPaymentItem[] }
  | { ok: false; message: string } {
  if (input.preservedPromissory?.status === "blocked") {
    return { ok: false, message: input.preservedPromissory.reason };
  }
  const payments: ContractPaymentItem[] = [
    ...(input.signalAmount > 0
      ? [
          {
            method: "sinal" as const,
            amount: input.signalAmount,
            signalDate: input.previousSignalDate,
          },
        ]
      : []),
    ...input.manualPayments.filter(
      (item) => item.method !== "sinal" && item.method !== "promissoria",
    ),
    ...(input.preservedPromissory?.status === "preserved"
      ? [input.preservedPromissory.payment]
      : []),
  ];
  return { ok: true, payments };
}

export function extractSalePaymentBreakdown(
  sale: SaleContractMatchInput & { paymentMethod: string },
  documents: SoldCommercialDoc[],
): {
  fromContract: boolean;
  summary: string;
  lines: string[];
} {
  const contract = findContractForSale(sale, documents);

  const parsedPayments = contract?.payments?.length
    ? parseContractPaymentsJson(JSON.stringify(contract.payments))
    : undefined;

  if (parsedPayments?.length) {
    const hasSignalInPayments = parsedPayments.some(
      (item) => item.method === "sinal",
    );
    const lines: string[] = [];
    if (!hasSignalInPayments && contract?.signal?.amount && contract.signal.amount > 0) {
      lines.push(
        formatSoldPaymentLine(
          { method: "sinal", amount: contract.signal.amount },
          contract.signal.receiptId,
        ),
      );
    }
    for (const item of parsedPayments) {
      lines.push(
        formatSoldPaymentLine(
          item,
          item.method === "sinal" ? contract?.signal?.receiptId : undefined,
        ),
      );
    }
    return {
      fromContract: true,
      summary: sale.paymentMethod,
      lines,
    };
  }

  return {
    fromContract: false,
    summary: sale.paymentMethod || "Não informado",
    lines: [],
  };
}

export function extractSaleSellerSummary(sale: {
  salePrice: number;
  notes?: string | null;
}): {
  seller: string;
  hasExplicitSeller: boolean;
  commission: number | null;
  cleanNotes: string | null;
} {
  const seller = extractSaleSeller(sale);
  const hasExplicitSeller = seller !== "Geral";
  const commission = hasSaleCommission(sale)
    ? extractSaleCommission(sale)
    : null;
  const cleanNotes =
    (sale.notes ?? "")
      .replace(SELLER_NOTE_REGEX, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim() || null;

  return { seller, hasExplicitSeller, commission, cleanNotes };
}
