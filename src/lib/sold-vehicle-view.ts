import { formatAdminMoney } from "./admin-money";
import type { ContractPaymentItem } from "./admin-commercial";
import { parseContractPaymentsJson } from "./admin-commercial";
import { formatPlateDisplay } from "./format";
import {
  extractSaleCommission,
  extractSaleSeller,
  hasSaleCommission,
} from "./sales-goals";

const DAY_MS = 86_400_000;
const SELLER_NOTE_REGEX =
  /\[(?:vendedor:\s*([^\]|]+)(?:\|\s*comissao:\s*([^\]]+))?|comissao:\s*([^\]]+))\]/gi;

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
};

/** Ativa a visão própria "Carro vendido" quando o status é vendido ou já existe venda vinculada. */
export function isSoldVehicleView(vehicle: {
  status: string;
  sale?: { id: string } | null;
}): boolean {
  return vehicle.status === "vendido" || Boolean(vehicle.sale);
}

/** Dias que o carro ficou no estoque até a data da venda (nunca conta dias após a venda). */
export function daysInStockUntilSale(
  createdAt: Date,
  saleDate?: Date | null,
): number | null {
  if (!saleDate) return null;
  const diff = saleDate.getTime() - createdAt.getTime();
  if (!Number.isFinite(diff)) return null;
  return Math.max(0, Math.floor(diff / DAY_MS));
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
  if (kind === "recibo") return "Recibo";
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
  }
}

export function extractSalePaymentBreakdown(
  sale: { id: string; paymentMethod: string },
  documents: SoldCommercialDoc[],
): {
  fromContract: boolean;
  summary: string;
  lines: string[];
} {
  const contract =
    documents.find(
      (doc) => doc.kind === "contrato" && doc.saleId === sale.id,
    ) ?? documents.find((doc) => doc.kind === "contrato");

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
