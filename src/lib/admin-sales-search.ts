import type { Prisma } from "@prisma/client";

export const UNASSIGNED_SELLER_FILTER = "__sem_vendedor__";

/**
 * Vocabulário canônico de filtro de forma de pagamento (`/admin/vendas`, `/api/admin/vendas`
 * e `/api/admin/export`).
 *
 * Fontes canônicas de `Sale.paymentMethod` no sistema:
 * 1. Formulário manual/histórico (`PAYMENT_METHODS` em `SalesManager.tsx`):
 *    "À vista (Pix/dinheiro)", "Financiamento", "Consórcio", "Carta de crédito",
 *    "Cartão", "Troca + valor", "Histórico", "Outro".
 * 2. Resumo combinado de contrato (`summarizeContractPayments` em `src/lib/admin-commercial.ts`):
 *    segmentos unidos por " + " com os rótulos "À vista/PIX", "Financiamento", "Troca",
 *    "Cartão", "Sinal", "Promissória" e "Carta de crédito" (com detalhes e valor entre parênteses).
 *
 * Semântica do filtro (`salesPaymentWhere`):
 * - Cada opção casa os rótulos canônicos correspondentes (inclusive dentro de pagamentos combinados)
 *   e variantes sem acento ("a vista", "consorcio", "carta de credito", "cartao", "promissoria", "historico").
 * - "Outro" casa literalmente registros marcados com o termo canônico "Outro" (não abreviações livres
 *   como "Financ.").
 */
export const SALES_PAYMENT_FILTER_OPTIONS = [
  "À vista (Pix/dinheiro)",
  "Financiamento",
  "Consórcio",
  "Carta de crédito",
  "Cartão",
  "Troca + valor",
  "Promissória",
  "Sinal",
  "Histórico",
  "Outro",
] as const;

export type SalesPaymentFilter = (typeof SALES_PAYMENT_FILTER_OPTIONS)[number];

const SALES_PAYMENT_ALLOWLIST = new Set<string>(SALES_PAYMENT_FILTER_OPTIONS);
const MAX_SALES_QUERY_LENGTH = 120;
const MAX_SALES_SELLER_LENGTH = 80;

/** Prisma usa LIKE em `contains`: escapa barra, `%` e `_` para busca literal. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function normalizeSalesQuery(value?: string | null) {
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_SALES_QUERY_LENGTH);
}

export function parseSalesPaymentFilter(
  value?: string | null,
): SalesPaymentFilter | "" {
  const clean = (value ?? "").trim();
  return SALES_PAYMENT_ALLOWLIST.has(clean)
    ? (clean as SalesPaymentFilter)
    : "";
}

export function parseSalesSellerFilter(value?: string | null): string {
  const clean = (value ?? "")
    .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (clean === UNASSIGNED_SELLER_FILTER) return UNASSIGNED_SELLER_FILTER;
  return clean.slice(0, MAX_SALES_SELLER_LENGTH);
}

export function parseSalesLowPriceFilter(value?: string | null): boolean {
  const clean = (value ?? "").trim().toLowerCase();
  return clean === "1" || clean === "true";
}

/** Aplicado antes da paginação; cada palavra pode corresponder ao carro ou cliente. */
export function salesSearchWhere(value?: string | null): Prisma.SaleWhereInput {
  const query = normalizeSalesQuery(value);
  if (!query) return {};
  return {
    AND: query.split(" ").map((word) => {
      const contains = {
        contains: escapeLikePattern(word),
        mode: "insensitive" as const,
      };
      const plate = word.replace(/[^a-zA-Z0-9]/g, "");
      return {
        OR: [
          { customer: { is: { name: contains } } },
          {
            vehicle: {
              is: {
                OR: [
                  { brand: contains },
                  { model: contains },
                  { version: contains },
                  ...(plate
                    ? [{ plate: { contains: plate, mode: "insensitive" as const } }]
                    : []),
                ],
              },
            },
          },
        ],
      };
    }),
  };
}

/**
 * Filtra por tipo de pagamento casando tanto vendas simples quanto resumos
 * combinados (ex.: "Troca ... + Financiamento ... + À vista/PIX ...").
 */
export function salesPaymentWhere(value?: string | null): Prisma.SaleWhereInput {
  const payment = parseSalesPaymentFilter(value);
  if (!payment) return {};

  const ci = (term: string): Prisma.SaleWhereInput => ({
    paymentMethod: { contains: escapeLikePattern(term), mode: "insensitive" },
  });

  switch (payment) {
    case "À vista (Pix/dinheiro)":
      return {
        OR: [ci("pix"), ci("à vista"), ci("a vista"), ci("dinheiro")],
      };
    case "Financiamento":
      return ci("financiamento");
    case "Consórcio":
      return { OR: [ci("consórcio"), ci("consorcio")] };
    case "Carta de crédito":
      return { OR: [ci("carta de crédito"), ci("carta de credito")] };
    case "Cartão":
      return { OR: [ci("cartão"), ci("cartao")] };
    case "Troca + valor":
      return ci("troca");
    case "Promissória":
      return { OR: [ci("promissória"), ci("promissoria")] };
    case "Sinal":
      return ci("sinal");
    case "Histórico":
      return { OR: [ci("histórico"), ci("historico")] };
    case "Outro":
      return ci("outro");
  }
}

/**
 * Regex POSIX do PostgreSQL espelhada 1:1 com `SELLER_NOTE_REGEX` (`src/lib/sales-goals.ts`).
 * Extrai o nome do vendedor de tags canônicas (`[vendedor: Nome]`, `[vendedor: Nome | comissao: X]`)
 * e legadas com espaçamento variado (`[vendedor:Nome]`, `[vendedor:  Nome  | comissao: X]`).
 */
export const SALE_SELLER_PG_REGEX =
  "(?i)\\[vendedor:[[:space:]]*([^\\]|]+?)[[:space:]]*(?:\\|[[:space:]]*comissao:[^\\]]+)?\\]";

/**
 * Filtra por vendedor via tag `[vendedor: X]` / `[vendedor: X | comissao: Y]` em `notes`,
 * evitando colisões de prefixo (ex.: "Lucas" não casa "Lucas Gabriel") e cobrindo tags
 * sem espaço após `:` (`[vendedor:Nome]`).
 *
 * Nota: no servidor (`resolveAdminSalesWhere` em `src/lib/admin-vehicles.ts`), o filtro de
 * vendedor usa `SALE_SELLER_PG_REGEX` no PostgreSQL para alinhar 100% com o extrator
 * `extractSaleSellerOrNull` mesmo em tags legadas com múltiplos espaços (ex.: `[vendedor:  Nome |`).
 */
export function salesSellerWhere(value?: string | null): Prisma.SaleWhereInput {
  const seller = parseSalesSellerFilter(value);
  if (!seller) return {};

  if (seller === UNASSIGNED_SELLER_FILTER) {
    return {
      OR: [
        { notes: null },
        { NOT: { notes: { contains: "[vendedor:", mode: "insensitive" } } },
      ],
    };
  }

  const escaped = escapeLikePattern(seller);
  return {
    OR: [
      { notes: { contains: `[vendedor: ${escaped}]`, mode: "insensitive" } },
      { notes: { contains: `[vendedor: ${escaped} |`, mode: "insensitive" } },
      { notes: { contains: `[vendedor: ${escaped}|`, mode: "insensitive" } },
      { notes: { contains: `[vendedor:${escaped}]`, mode: "insensitive" } },
      { notes: { contains: `[vendedor:${escaped} |`, mode: "insensitive" } },
      { notes: { contains: `[vendedor:${escaped}|`, mode: "insensitive" } },
    ],
  };
}

export function salesLowPriceWhere(lowPrice?: boolean): Prisma.SaleWhereInput {
  return lowPrice ? { salePrice: { lt: 1000 } } : {};
}

export type SalesFilterValues = {
  q?: string | null;
  payment?: string | null;
  seller?: string | null;
  lowPrice?: boolean;
};

/** Combina busca textual e filtros de pagamento, vendedor e `< R$ 1.000`. */
export function salesExtraFiltersWhere(
  filters?: SalesFilterValues,
): Prisma.SaleWhereInput {
  if (!filters) return {};
  const clauses = [
    salesSearchWhere(filters.q),
    salesPaymentWhere(filters.payment),
    salesSellerWhere(filters.seller),
    salesLowPriceWhere(filters.lowPrice),
  ].filter((clause) => Object.keys(clause).length > 0);

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0];
  return { AND: clauses };
}

/** Monta `URLSearchParams` consistente para navegação, paginação e CSV. */
export function buildSalesFilterParams(options: {
  period?: string;
  q?: string | null;
  payment?: string | null;
  seller?: string | null;
  lowPrice?: boolean;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (options.period && options.period !== "all") {
    params.set("period", options.period);
  }
  const q = normalizeSalesQuery(options.q);
  if (q) params.set("q", q);
  const payment = parseSalesPaymentFilter(options.payment);
  if (payment) params.set("payment", payment);
  const seller = parseSalesSellerFilter(options.seller);
  if (seller) params.set("seller", seller);
  if (options.lowPrice) params.set("lowPrice", "1");
  return params;
}
