/**
 * Regras de metas mensais e placar com comissões de vendas.
 * Totalmente testável e desacoplado de banco direto.
 *
 * Regra de comissão adotada no placar do mês:
 * 1. Venda com comissão informada (`commission` ou tag `[comissao: X]` em `notes`):
 *    usa o valor informado (inclusive R$ 0).
 * 2. Venda com vendedor identificado (`sellerName` ou tag `[vendedor: X]` em `notes`)
 *    e sem comissão explícita: aplica `DEFAULT_COMMISSION_RATE` (1,5%) sobre `salePrice`.
 * 3. Venda sem vendedor e sem comissão explícita: comissão = R$ 0 (nunca gera comissão
 *    "fantasma") e fica agrupada fora do ranking em `unassigned` ("Sem vendedor").
 */

import {
  businessNextMonthStart,
  businessPeriodStart,
  localDateInput,
} from "@/lib/admin-date";

export const DEFAULT_SALES_GOAL_UNITS = 10;
export const DEFAULT_SALES_GOAL_REVENUE = 500_000;
export const DEFAULT_COMMISSION_RATE = 1.5; // 1,5% sobre o valor da venda

export type SalesGoalConfig = {
  goalUnits: number;
  goalRevenue: number;
  defaultCommissionRate: number;
};

export type MonthlyGoalProgress = {
  goalUnits: number;
  goalRevenue: number;
  monthCount: number;
  monthRevenue: number;
  unitsPercent: number;
  revenuePercent: number;
  unitsRemaining: number;
  revenueRemaining: number;
  daysRemaining: number;
  paceNeededPerDay: number;
  isGoalReached: boolean;
};

export type SellerPerformance = {
  seller: string;
  count: number;
  revenue: number;
  commission: number;
};

export type UnassignedSalesSummary = {
  count: number;
  revenue: number;
  commission: number;
};

export type SalesLeaderboard = {
  totalCommission: number;
  totalCount: number;
  totalRevenue: number;
  leaderboard: SellerPerformance[];
  unassigned: UnassignedSalesSummary;
};

export type SaleRecordInput = {
  id: string;
  salePrice: number;
  sellerName?: string | null;
  commission?: number | null;
  notes?: string | null;
  saleDate?: Date | string;
};

export type MonthlySaleRecordInput = SaleRecordInput & {
  saleDate: Date | string;
};

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getDaysRemainingInMonth(now = new Date()): number {
  const [yearStr, monthStr, dayStr] = localDateInput(now).split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const currentDay = Number(dayStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(currentDay)) {
    return 0;
  }
  // Último dia do mês civil em America/Sao_Paulo (UTC evita deslocamento do fuso do servidor)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.max(0, lastDay - currentDay + 1);
}

export function computeMonthlySalesGoal(input: {
  now?: Date;
  salesCount: number;
  salesRevenue: number;
  goalUnits?: number | null;
  goalRevenue?: number | null;
}): MonthlyGoalProgress {
  const goalUnits =
    input.goalUnits && input.goalUnits > 0
      ? input.goalUnits
      : DEFAULT_SALES_GOAL_UNITS;
  const goalRevenue =
    input.goalRevenue && input.goalRevenue > 0
      ? input.goalRevenue
      : DEFAULT_SALES_GOAL_REVENUE;

  const monthCount = Math.max(0, input.salesCount);
  const monthRevenue = Math.max(0, roundCents(input.salesRevenue));

  const unitsPercent = Math.min(
    100,
    Math.round((monthCount / goalUnits) * 100),
  );
  const revenuePercent = Math.min(
    100,
    Math.round((monthRevenue / goalRevenue) * 100),
  );

  const unitsRemaining = Math.max(0, goalUnits - monthCount);
  const revenueRemaining = Math.max(0, roundCents(goalRevenue - monthRevenue));

  const daysRemaining = getDaysRemainingInMonth(input.now ?? new Date());
  const paceNeededPerDay =
    unitsRemaining > 0 && daysRemaining > 0
      ? Number((unitsRemaining / daysRemaining).toFixed(2))
      : 0;

  return {
    goalUnits,
    goalRevenue,
    monthCount,
    monthRevenue,
    unitsPercent,
    revenuePercent,
    unitsRemaining,
    revenueRemaining,
    daysRemaining,
    paceNeededPerDay,
    isGoalReached: monthCount >= goalUnits,
  };
}

export const SELLER_NOTE_REGEX =
  /\[(?:vendedor:\s*([^\]|]+)(?:\|\s*comissao:\s*([^\]]+))?|comissao:\s*([^\]]+))\]/i;

const SELLER_NOTE_GLOBAL_REGEX =
  /\[(?:vendedor:\s*([^\]|]+)(?:\|\s*comissao:\s*([^\]]+))?|comissao:\s*([^\]]+))\]/gi;

const AUTO_SIGNAL_NOTE_LINE_REGEX =
  /^\s*Sinal recebido:\s*R\$\s*[\d.,]+\s*\(incluído no total da venda\)\.?\s*$/gim;

function normalizeExtractedSeller(value?: string | null): string | null {
  const clean = (value ?? "").replace(/\s+/g, " ").trim();
  return clean || null;
}

/** Remove a tag interna `[vendedor: ... | comissao: ...]` das observações para exibição limpa. */
export function cleanSaleNotes(notes?: string | null): string {
  return (notes ?? "").replace(SELLER_NOTE_GLOBAL_REGEX, "").trim();
}

/**
 * Extrai apenas o texto público de negociação de `Sale.notes` / `conditions`,
 * removendo metadados internos (`[vendedor: ... | comissao: ...]`) e linhas automáticas de sinal.
 * Seguro para ir para o contrato, recibo e proposta.
 */
export function extractPublicSaleNotes(notes?: string | null): string {
  return (notes ?? "")
    .replace(SELLER_NOTE_GLOBAL_REGEX, "")
    .replace(AUTO_SIGNAL_NOTE_LINE_REGEX, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Unifica observações vindas da venda (`Sale.notes`) e das condições do contrato (`conditions`)
 * sem duplicar texto igual ou já contido, sempre removendo metadados internos.
 */
export function mergeContractConditions(
  primary?: string | null,
  secondary?: string | null,
): string {
  const a = extractPublicSaleNotes(primary);
  const b = extractPublicSaleNotes(secondary);
  if (!a) return b;
  if (!b) return a;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const normA = norm(a);
  const normB = norm(b);
  if (normA === normB) return a;
  if (normA.includes(normB)) return a;
  if (normB.includes(normA)) return b;
  return `${a}\n\n${b}`;
}

/** Retorna o nome do vendedor identificado ou `null` quando não há vendedor informado. */
export function extractSaleSellerOrNull(sale: {
  sellerName?: string | null;
  notes?: string | null;
}): string | null {
  const direct = normalizeExtractedSeller(sale.sellerName);
  if (direct) {
    return direct;
  }
  if (sale.notes) {
    const match = sale.notes.match(SELLER_NOTE_REGEX);
    const fromNotes = normalizeExtractedSeller(match?.[1]);
    if (fromNotes) {
      return fromNotes;
    }
  }
  return null;
}

export function extractSaleSeller(sale: {
  sellerName?: string | null;
  notes?: string | null;
}): string {
  return extractSaleSellerOrNull(sale) ?? "Geral";
}

/** Só há comissão a mostrar quando a venda tem vendedor ou valor informado (sem o 1,5% "fantasma"). */
export function hasSaleCommission(sale: {
  sellerName?: string | null;
  commission?: number | null;
  notes?: string | null;
}): boolean {
  if (sale.commission != null) return true;
  if (sale.sellerName && sale.sellerName.trim()) return true;
  const match = sale.notes?.match(SELLER_NOTE_REGEX);
  return Boolean(match);
}

/** Retorna apenas a comissão explicitamente informada (campo ou tag `comissao:`), ou `null`. */
export function extractSaleExplicitCommission(sale: {
  commission?: number | null;
  notes?: string | null;
}): number | null {
  if (
    sale.commission != null &&
    Number.isFinite(sale.commission) &&
    sale.commission >= 0
  ) {
    return roundCents(sale.commission);
  }
  if (sale.notes) {
    const match = sale.notes.match(SELLER_NOTE_REGEX);
    const rawComm = match?.[2] ?? match?.[3];
    if (rawComm) {
      const parsed = Number(rawComm.replace(/[^\d.,]/g, "").replace(",", "."));
      if (Number.isFinite(parsed) && parsed >= 0) {
        return roundCents(parsed);
      }
    }
  }
  return null;
}

export function extractSaleCommission(
  sale: {
    salePrice: number;
    commission?: number | null;
    notes?: string | null;
  },
  defaultRate = DEFAULT_COMMISSION_RATE,
): number {
  const explicit = extractSaleExplicitCommission(sale);
  if (explicit !== null) return explicit;
  const calc = sale.salePrice * (defaultRate / 100);
  return roundCents(calc);
}

/**
 * Comissão real contabilizada no placar:
 * - Comissão explícita (campo ou tag `comissao:`): usa o valor informado.
 * - Vendedor identificado sem comissão explícita: aplica `defaultRate` (1,5%).
 * - Sem vendedor e sem comissão explícita: retorna 0 (evita comissão fantasma).
 */
export function extractSaleRealCommission(
  sale: {
    salePrice: number;
    sellerName?: string | null;
    commission?: number | null;
    notes?: string | null;
  },
  defaultRate = DEFAULT_COMMISSION_RATE,
): number {
  const explicit = extractSaleExplicitCommission(sale);
  if (explicit !== null) return explicit;
  if (!extractSaleSellerOrNull(sale)) return 0;
  return roundCents(sale.salePrice * (defaultRate / 100));
}

export function formatSaleNotes(
  cleanNotes: string | null | undefined,
  sellerName?: string | null,
  commission?: number | null,
): string | null {
  const base = (cleanNotes ?? "").replace(SELLER_NOTE_REGEX, "").trim();

  const seller = sellerName?.trim();
  const comm =
    commission != null && Number.isFinite(commission) ? commission : null;

  if (!seller && comm == null) {
    return base || null;
  }

  const metaParts: string[] = [];
  if (seller) metaParts.push(`vendedor: ${seller}`);
  if (comm != null) metaParts.push(`comissao: ${comm}`);

  const tag = `[${metaParts.join(" | ")}]`;
  return base ? `${base} ${tag}` : tag;
}

export function computeSalesLeaderboard(
  sales: SaleRecordInput[],
  defaultRate = DEFAULT_COMMISSION_RATE,
): SalesLeaderboard {
  const map = new Map<
    string,
    { count: number; revenue: number; commission: number }
  >();
  const unassigned = { count: 0, revenue: 0, commission: 0 };
  let totalCommission = 0;
  let totalCount = 0;
  let totalRevenue = 0;

  for (const sale of sales) {
    const seller = extractSaleSellerOrNull(sale);
    const comm = extractSaleRealCommission(sale, defaultRate);
    totalCount += 1;
    totalRevenue += sale.salePrice;
    totalCommission += comm;

    if (!seller) {
      unassigned.count += 1;
      unassigned.revenue += sale.salePrice;
      unassigned.commission += comm;
      continue;
    }

    const current = map.get(seller) ?? { count: 0, revenue: 0, commission: 0 };
    current.count += 1;
    current.revenue += sale.salePrice;
    current.commission += comm;
    map.set(seller, current);
  }

  const leaderboard: SellerPerformance[] = Array.from(map.entries())
    .map(([seller, data]) => ({
      seller,
      count: data.count,
      revenue: roundCents(data.revenue),
      commission: roundCents(data.commission),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return a.seller.localeCompare(b.seller, "pt-BR");
    });

  return {
    totalCommission: roundCents(totalCommission),
    totalCount,
    totalRevenue: roundCents(totalRevenue),
    leaderboard,
    unassigned: {
      count: unassigned.count,
      revenue: roundCents(unassigned.revenue),
      commission: roundCents(unassigned.commission),
    },
  };
}

/**
 * Filtra vendas dentro da janela do mês atual `[início do mês, início do próximo)`
 * no fuso `America/Sao_Paulo` e calcula Meta e Placar a partir da MESMA lista,
 * garantindo que contagem e faturamento da meta sempre coincidam com o placar
 * (vendedores + vendas sem vendedor).
 */
export function computeMonthlyGoalAndLeaderboard(
  sales: MonthlySaleRecordInput[],
  options?: {
    now?: Date;
    goalUnits?: number | null;
    goalRevenue?: number | null;
    defaultCommissionRate?: number;
  },
): {
  salesGoal: MonthlyGoalProgress;
  leaderboard: SalesLeaderboard;
} {
  const now = options?.now ?? new Date();
  const monthStart = businessPeriodStart("month", now).getTime();
  const nextMonthStart = businessNextMonthStart(now).getTime();

  const monthSales = sales.filter((sale) => {
    if (sale.saleDate == null || sale.saleDate === "") return false;
    const ts =
      sale.saleDate instanceof Date
        ? sale.saleDate.getTime()
        : new Date(sale.saleDate).getTime();
    if (!Number.isFinite(ts)) return false;
    return ts >= monthStart && ts < nextMonthStart;
  });

  const leaderboard = computeSalesLeaderboard(
    monthSales,
    options?.defaultCommissionRate ?? DEFAULT_COMMISSION_RATE,
  );
  const salesGoal = computeMonthlySalesGoal({
    now,
    salesCount: leaderboard.totalCount,
    salesRevenue: leaderboard.totalRevenue,
    goalUnits: options?.goalUnits,
    goalRevenue: options?.goalRevenue,
  });

  return { salesGoal, leaderboard };
}
