import { PARKED_MIN_DAYS, parkedCutoffDate } from "@/lib/admin-parados";
import { customerSearchWhere } from "@/lib/admin-customer-search";
import {
  parseSalesSellerFilter,
  SALE_SELLER_PG_REGEX,
  salesExtraFiltersWhere,
  UNASSIGNED_SELLER_FILTER,
  type SalesFilterValues,
} from "@/lib/admin-sales-search";
import { businessNextMonthStart, businessPeriodStart } from "@/lib/admin-date";
import { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { ADMIN_DATA_TAG } from "@/lib/admin-cache";
import { prisma } from "@/lib/prisma";
import {
  NON_REPASSE_SALE_WHERE,
  NON_REPASSE_VEHICLE_WHERE,
  REPASSE_STATUS,
} from "@/lib/repasse";
import { isMissingColumnError } from "@/lib/prisma-errors";
import { investedTotal } from "@/lib/vehicle-ops";
import { DEFAULT_VEHICLE_LOCATION_CITY } from "@/lib/vehicle-location";

export const ADMIN_VEHICLES_PAGE_SIZE = 20;
/** Primeira dobra leve no celular; o resto vem por paginação / rolagem. */
export const ADMIN_SALES_PAGE_SIZE = 20;
export const ADMIN_CUSTOMERS_PAGE_SIZE = 20;
export const ADMIN_LEADS_PAGE_SIZE = 20;

export type SalesPeriod = "all" | "month" | "30" | "90" | "year";

export function parseSalesPeriod(value?: string | null): SalesPeriod {
  if (
    value === "month" ||
    value === "30" ||
    value === "90" ||
    value === "year"
  ) {
    return value;
  }
  return "all";
}

export function salesPeriodWhere(period: SalesPeriod, now = new Date()) {
  if (period === "all") return {};
  if (period === "month") {
    return {
      saleDate: {
        gte: businessPeriodStart("month", now),
        lt: businessNextMonthStart(now),
      },
    };
  }
  if (period === "year") {
    return { saleDate: { gte: businessPeriodStart("year", now) } };
  }
  const days = Number(period);
  return {
    saleDate: { gte: new Date(now.getTime() - days * 24 * 60 * 60 * 1000) },
  };
}

export type VehiclesTab = "estoque" | "vendidos" | "destaques";
export type AdminVehiclesSort = "recent" | "year" | "km" | "price";

/**
 * Select enxuto da lista de veículos: 1 foto de capa + contagem de fotos.
 * Nunca seleciona placa, chassi nem RENAVAM.
 */
export const ADMIN_VEHICLE_LIST_SELECT = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  status: true,
  locationCity: true,
  featured: true,
  inStoreName: true,
  hasSpareKey: true,
  hasManual: true,
  purchasePrice: true,
  consigned: true,
  createdAt: true,
  updatedAt: true,
  transmission: true,
  color: true,
  photos: {
    orderBy: { order: "asc" as const },
    take: 1,
    select: { url: true, thumbnailUrl: true },
  },
  sale: { select: { salePrice: true } },
  costs: { select: { amount: true } },
  _count: { select: { photos: true } },
} as const;

export type AdminVehicleListItem = {
  id: string;
  category: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  km: number;
  price: number;
  status: string;
  locationCity: string;
  featured: boolean;
  inStoreName: boolean;
  hasSpareKey: boolean;
  hasManual: boolean;
  purchasePrice: number | null;
  consigned: boolean;
  createdAt: Date;
  stockEnteredAt?: Date | string | null;
  updatedAt?: Date | string | null;
  transmission: string;
  color: string | null;
  photos: Array<{ url: string; thumbnailUrl?: string | null }>;
  photoCount: number;
  /** Soma dos custos extras (a lista não carrega as linhas de custo). */
  costsTotal: number;
  sale: { salePrice: number } | null;
};

function toAdminVehicleListItem(
  row: Omit<
    AdminVehicleListItem,
    "photoCount" | "costsTotal" | "stockEnteredAt"
  > & {
    _count?: { photos: number };
    costs?: Array<{ amount: number }>;
  },
  stockEnteredAt: Date | null = null,
): AdminVehicleListItem {
  const { _count, costs, ...rest } = row;
  return {
    ...rest,
    locationCity: rest.locationCity || DEFAULT_VEHICLE_LOCATION_CITY,
    stockEnteredAt,
    photoCount: _count?.photos ?? rest.photos.length,
    // Consignado não soma custo da loja — igual à consulta antiga, que pulava esses ids.
    costsTotal: rest.consigned
      ? 0
      : (costs ?? []).reduce((sum, cost) => sum + (cost.amount || 0), 0),
  };
}

const ADMIN_VEHICLE_LIST_SELECT_NO_CITY = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  status: true,
  featured: true,
  inStoreName: true,
  hasSpareKey: true,
  hasManual: true,
  purchasePrice: true,
  consigned: true,
  createdAt: true,
  updatedAt: true,
  transmission: true,
  color: true,
  photos: {
    orderBy: { order: "asc" as const },
    take: 1,
    select: { url: true, thumbnailUrl: true },
  },
  sale: { select: { salePrice: true } },
  costs: { select: { amount: true } },
  _count: { select: { photos: true } },
} as const;

async function listAdminVehicles(args: {
  where: NonNullable<Parameters<typeof prisma.vehicle.findMany>[0]>["where"];
  orderBy: NonNullable<
    Parameters<typeof prisma.vehicle.findMany>[0]
  >["orderBy"];
  skip: number;
  take: number;
}) {
  try {
    return await prisma.vehicle.findMany({
      ...args,
      select: ADMIN_VEHICLE_LIST_SELECT,
    });
  } catch (error) {
    if (!isMissingColumnError(error, "locationCity")) throw error;
    const rows = await prisma.vehicle.findMany({
      ...args,
      select: ADMIN_VEHICLE_LIST_SELECT_NO_CITY,
    });
    return rows.map((row) => ({
      ...row,
      locationCity: DEFAULT_VEHICLE_LOCATION_CITY,
    }));
  }
}

export const ADMIN_SALE_LIST_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      brand: true,
      model: true,
      yearModel: true,
      plate: true,
      chassis: true,
      renavam: true,
      status: true,
      historical: true,
      purchasePrice: true,
      consigned: true,
      costs: { select: { amount: true } },
    },
  },
  customer: { select: { id: true, name: true, phone: true, cpf: true, rg: true, address: true } },
} as const;

function tabStatusFilter(tab: VehiclesTab) {
  if (tab === "vendidos") return { status: "vendido" };
  if (tab === "destaques") {
    return { featured: true, status: { in: ["disponivel", "reservado"] } };
  }
  return {
    status: { in: ["disponivel", "reservado", "aguardando_entrega"] },
  };
}

function tokenSearchClause(token: string): Prisma.VehicleWhereInput {
  const or: Prisma.VehicleWhereInput[] = [
    { brand: { contains: token, mode: "insensitive" } },
    { model: { contains: token, mode: "insensitive" } },
    { version: { contains: token, mode: "insensitive" } },
    { color: { contains: token, mode: "insensitive" } },
    { plate: { contains: token, mode: "insensitive" } },
  ];
  if (/^\d{4}$/.test(token)) {
    const year = Number(token);
    if (year >= 1950 && year <= 2100) {
      or.push({ year }, { yearModel: year });
    }
  }
  return { OR: or };
}

export function adminVehiclesSearchWhere(q: string): Prisma.VehicleWhereInput {
  const tokens = q.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (tokens.length === 0) return {};
  if (tokens.length === 1) return tokenSearchClause(tokens[0]);
  return { AND: tokens.map((token) => tokenSearchClause(token)) };
}

function listOrderBy(sort: AdminVehiclesSort, dir: "asc" | "desc") {
  if (sort === "year") return { yearModel: dir };
  if (sort === "km") return { km: dir };
  if (sort === "price") return { price: dir };
  return { createdAt: dir };
}

export function parseAdminVehiclesSort(
  value?: string | null,
): AdminVehiclesSort {
  if (
    value === "year" ||
    value === "km" ||
    value === "price" ||
    value === "recent"
  ) {
    return value;
  }
  return "recent";
}

export function parseAdminVehiclesDir(
  value?: string | null,
  sort: AdminVehiclesSort = "recent",
): "asc" | "desc" {
  if (value === "asc" || value === "desc") return value;
  return sort === "recent" ? "desc" : "asc";
}

/** Limites locais até a integração do parser compartilhado da Frente C. */
function finiteInteger(value: number | undefined, fallback: number, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(1, Math.trunc(value))) : fallback;
}

async function resolveParkedWhere(
  onlyParked: boolean,
  now: Date = new Date(),
): Promise<Prisma.VehicleWhereInput> {
  if (!onlyParked) return {};
  const cutoff = parkedCutoffDate(PARKED_MIN_DAYS, now);
  try {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT v.id
      FROM "Vehicle" v
      LEFT JOIN "VehicleAcquisitionMetadata" m ON m."vehicleId" = v.id
      WHERE v.historical = false
        AND v.status = 'disponivel'
        AND coalesce(m."stockEnteredAt", v."createdAt") <= ${cutoff}
    `;
    return { id: { in: rows.map((row) => row.id) } };
  } catch {
    return { status: "disponivel", createdAt: { lte: cutoff } };
  }
}

async function loadEnteredAtMap(vehicleIds: string[]) {
  const map = new Map<string, Date>();
  if (vehicleIds.length === 0) return map;
  try {
    const rows = await prisma.vehicleAcquisitionMetadata.findMany({
      where: { vehicleId: { in: vehicleIds }, stockEnteredAt: { not: null } },
      select: { vehicleId: true, stockEnteredAt: true },
    });
    for (const row of rows) {
      if (row.stockEnteredAt) map.set(row.vehicleId, row.stockEnteredAt);
    }
  } catch {
    // Tabela opcional antes da migração do avaliador; usa createdAt normalmente.
  }
  return map;
}

export async function getAdminVehiclesPage(options: {
  q?: string;
  tab: VehiclesTab;
  status?: string;
  parked?: boolean;
  page?: number;
  pageSize?: number;
  sort?: AdminVehiclesSort;
  dir?: "asc" | "desc";
}) {
  const pageSize = finiteInteger(options.pageSize, ADMIN_VEHICLES_PAGE_SIZE, 50);
  const page = finiteInteger(options.page, 1, 1_000_000);
  const sort = options.sort ?? "recent";
  const dir = options.dir ?? (sort === "recent" ? "desc" : "asc");
  const statusFilter =
    options.status === "disponivel" ||
    options.status === "reservado" ||
    options.status === "aguardando_entrega"
      ? { status: options.status }
      : tabStatusFilter(options.tab);
  const parkedFilter = await resolveParkedWhere(
    options.tab === "estoque" && Boolean(options.parked),
  );
  const where: Prisma.VehicleWhereInput = {
    AND: [
      { historical: false },
      statusFilter,
      adminVehiclesSearchWhere(options.q ?? ""),
      parkedFilter,
    ],
  };

  const [total, vehicleRows] = await Promise.all([
    prisma.vehicle.count({ where }),
    listAdminVehicles({
      where,
      orderBy: [listOrderBy(sort, dir), { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const enteredAtMap = await loadEnteredAtMap(vehicleRows.map((row) => row.id));

  return {
    vehicles: vehicleRows.map((row) =>
      toAdminVehicleListItem(row, enteredAtMap.get(row.id) ?? null),
    ),
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
  };
}

/** Estoque próprio: consignado fica na vitrine, mas fora do valor e do investido. */
export const OWNED_AVAILABLE_WHERE = {
  status: "disponivel",
  historical: false,
  consigned: false,
} as const;

export type AdminVehicleStats = {
  available: number;
  reserved: number;
  sold: number;
  estoqueCount: number;
  vendidosCount: number;
  stockValue: number;
  ownedAvailable: number;
  consignedAvailable: number;
  invested: number;
  withCostBasis: number;
  featured: number;
  parked: number;
};

export type AdminVehicleStatsRow = {
  available?: unknown;
  reserved?: unknown;
  awaitingDelivery?: unknown;
  sold?: unknown;
  featured?: unknown;
  parked?: unknown;
  stockValue?: unknown;
  purchaseSum?: unknown;
  ownedAvailable?: unknown;
  withCostBasis?: unknown;
  extraCosts?: unknown;
};

function statNum(value: unknown) {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/** Uma linha do SQL único dos contadores → o mesmo formato da tela. */
export function mapAdminVehicleStatsRow(
  row?: AdminVehicleStatsRow | null,
): AdminVehicleStats {
  const available = statNum(row?.available);
  const reserved = statNum(row?.reserved);
  const awaitingDelivery = statNum(row?.awaitingDelivery);
  const ownedAvailable = statNum(row?.ownedAvailable);
  return {
    available,
    reserved,
    sold: statNum(row?.sold),
    estoqueCount: available + reserved + awaitingDelivery,
    vendidosCount: statNum(row?.sold),
    stockValue: statNum(row?.stockValue),
    ownedAvailable,
    consignedAvailable: Math.max(available - ownedAvailable, 0),
    invested: investedTotal(
      statNum(row?.purchaseSum),
      statNum(row?.extraCosts),
    ),
    withCostBasis: statNum(row?.withCostBasis),
    featured: statNum(row?.featured),
    parked: statNum(row?.parked),
  };
}

function isStatsSchemaDrift(error: unknown) {
  if (isMissingColumnError(error)) return true;
  const message = error instanceof Error ? error.message : "";
  return /42703|42P01|column .+ does not exist|relation .+ does not exist/i.test(
    message,
  );
}

/**
 * Uma ida ao banco no lugar de várias contagens.
 * Consignado continua fora do valor e do investido.
 */
async function loadAdminVehicleStatsSql(): Promise<AdminVehicleStats> {
  const parkedBefore = parkedCutoffDate(PARKED_MIN_DAYS);
  const rows = await prisma.$queryRaw<AdminVehicleStatsRow[]>`
    SELECT
      count(*) FILTER (WHERE v.status = 'disponivel')::int AS "available",
      count(*) FILTER (WHERE v.status = 'reservado')::int AS "reserved",
      count(*) FILTER (WHERE v.status = 'aguardando_entrega')::int AS "awaitingDelivery",
      count(*) FILTER (WHERE v.status = 'vendido')::int AS "sold",
      count(*) FILTER (WHERE v.status = 'disponivel' AND v.featured)::int AS "featured",
      count(*) FILTER (
        WHERE v.status = 'disponivel'
          AND coalesce(m."stockEnteredAt", v."createdAt") <= ${parkedBefore}
      )::int AS "parked",
      coalesce(sum(v.price) FILTER (
        WHERE v.status = 'disponivel' AND v.consigned = false
      ), 0) AS "stockValue",
      coalesce(sum(v."purchasePrice") FILTER (
        WHERE v.status = 'disponivel' AND v.consigned = false
      ), 0) AS "purchaseSum",
      count(*) FILTER (
        WHERE v.status = 'disponivel' AND v.consigned = false
      )::int AS "ownedAvailable",
      count(*) FILTER (
        WHERE v.status = 'disponivel'
          AND v.consigned = false
          AND v."purchasePrice" > 0
      )::int AS "withCostBasis",
      (
        SELECT coalesce(sum(c.amount), 0)
        FROM "VehicleCost" c
        INNER JOIN "Vehicle" owned ON owned.id = c."vehicleId"
        WHERE owned.historical = false
          AND owned.status = 'disponivel'
          AND owned.consigned = false
      ) AS "extraCosts"
    FROM "Vehicle" v
    LEFT JOIN "VehicleAcquisitionMetadata" m ON m."vehicleId" = v.id
    WHERE v.historical = false
  `;
  return mapAdminVehicleStatsRow(rows[0]);
}

/** Plano B se uma coluna/tabela nova ainda não existir no banco. */
async function loadAdminVehicleStatsQueries(): Promise<AdminVehicleStats> {
  const parkedBefore = parkedCutoffDate(PARKED_MIN_DAYS);

  const [
    groups,
    stockValue,
    extraCosts,
    withCostBasis,
    featured,
    parked,
  ] = await Promise.all([
    prisma.vehicle.groupBy({
      by: ["status"],
      where: { historical: false },
      _count: { _all: true },
    }),
    prisma.vehicle.aggregate({
      where: OWNED_AVAILABLE_WHERE,
      _sum: { price: true, purchasePrice: true },
      _count: { _all: true },
    }),
    prisma.vehicleCost.aggregate({
      where: { vehicle: OWNED_AVAILABLE_WHERE },
      _sum: { amount: true },
    }),
    prisma.vehicle.count({
      where: {
        ...OWNED_AVAILABLE_WHERE,
        purchasePrice: { gt: 0 },
      },
    }),
    prisma.vehicle.count({
      where: { historical: false, status: "disponivel", featured: true },
    }),
    prisma.vehicle.count({
      where: {
        historical: false,
        status: "disponivel",
        createdAt: { lte: parkedBefore },
      },
    }),
  ]);

  const count = (value: string) =>
    groups.find((group) => group.status === value)?._count._all ?? 0;
  const available = count("disponivel");
  const ownedAvailable = stockValue._count._all;

  return {
    available,
    reserved: count("reservado"),
    sold: count("vendido"),
    estoqueCount: available + count("reservado") + count("aguardando_entrega"),
    vendidosCount: count("vendido"),
    stockValue: stockValue._sum.price ?? 0,
    ownedAvailable,
    consignedAvailable: Math.max(available - ownedAvailable, 0),
    invested: investedTotal(
      stockValue._sum.purchasePrice,
      extraCosts._sum.amount ?? 0,
    ),
    withCostBasis,
    featured,
    parked,
  };
}

async function loadAdminVehicleStats() {
  try {
    return await loadAdminVehicleStatsSql();
  } catch (error) {
    if (!isStatsSchemaDrift(error)) throw error;
    console.error(
      "[admin-vehicles] contadores em SQL único indisponíveis, usando consultas separadas:",
      error,
    );
    return loadAdminVehicleStatsQueries();
  }
}

/** Contadores do topo da lista: só números, expiram com expireAdminData(). */
export const getAdminVehicleStats = unstable_cache(
  loadAdminVehicleStats,
  ["admin-vehicle-stats-v6"],
  { revalidate: 60, tags: [ADMIN_DATA_TAG] },
);

/** Limite superior de linhas lidas ao extrair opções distintas de vendedor. */
const SELLER_OPTIONS_SCAN_LIMIT = 5_000;

type SaleQueryClient = Pick<typeof prisma, "$queryRaw">;

function salesPeriodSqlAnd(period: SalesPeriod, now = new Date()): Prisma.Sql {
  const where = salesPeriodWhere(period, now);
  const start = "saleDate" in where ? where.saleDate?.gte : null;
  const end =
    "saleDate" in where && where.saleDate && "lt" in where.saleDate
      ? where.saleDate.lt
      : null;
  if (start && end) {
    return Prisma.sql`AND s."saleDate" >= ${start} AND s."saleDate" < ${end}`;
  }
  if (start) {
    return Prisma.sql`AND s."saleDate" >= ${start}`;
  }
  return Prisma.empty;
}

const EXTRACTED_SALE_SELLER_SQL = Prisma.sql`nullif(
  regexp_replace(
    btrim(substring(s.notes FROM ${SALE_SELLER_PG_REGEX})),
    '[[:space:]]+',
    ' ',
    'g'
  ),
  ''
)`;

export function buildAdminSalesWhere(
  options?: {
    period?: SalesPeriod;
    now?: Date;
  } & SalesFilterValues,
): Prisma.SaleWhereInput {
  const period = options?.period ?? "all";
  const clauses: Prisma.SaleWhereInput[] = [
    NON_REPASSE_SALE_WHERE,
    salesPeriodWhere(period, options?.now),
    salesExtraFiltersWhere({
      q: options?.q,
      payment: options?.payment,
      seller: options?.seller,
      lowPrice: options?.lowPrice,
    }),
  ].filter((clause) => Object.keys(clause).length > 0);

  if (clauses.length === 1) return clauses[0];
  return { AND: clauses };
}

/**
 * Resolve o filtro completo de vendas alinhando o filtro de vendedor no PostgreSQL
 * exatamente ao extrator `extractSaleSellerOrNull` (inclusive tags legadas com variação
 * de espaçamento como `[vendedor:Nome]` ou `[vendedor:  Nome | comissao: X]` e tags vazias).
 */
export async function resolveAdminSalesWhere(
  options?: {
    period?: SalesPeriod;
    now?: Date;
  } & SalesFilterValues,
  client: SaleQueryClient = prisma,
): Promise<Prisma.SaleWhereInput> {
  const seller = parseSalesSellerFilter(options?.seller);
  if (!seller) {
    return buildAdminSalesWhere(options);
  }

  const period = options?.period ?? "all";
  const now = options?.now ?? new Date();
  const periodAndSql = salesPeriodSqlAnd(period, now);

  let sellerClause: Prisma.SaleWhereInput;
  if (seller === UNASSIGNED_SELLER_FILTER) {
    const malformedRows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT s.id
      FROM "Sale" s
      JOIN "Vehicle" v ON v.id = s."vehicleId"
      WHERE v.status <> ${REPASSE_STATUS}
        AND s.notes ILIKE '%[vendedor:%'
        ${periodAndSql}
        AND ${EXTRACTED_SALE_SELLER_SQL} IS NULL
    `);
    const malformedIds = malformedRows.map((row) => row.id);
    sellerClause = {
      OR: [
        { notes: null },
        { NOT: { notes: { contains: "[vendedor:", mode: "insensitive" } } },
        ...(malformedIds.length > 0 ? [{ id: { in: malformedIds } }] : []),
      ],
    };
  } else {
    const matchedRows = await client.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT s.id
      FROM "Sale" s
      JOIN "Vehicle" v ON v.id = s."vehicleId"
      WHERE v.status <> ${REPASSE_STATUS}
        AND s.notes ILIKE '%[vendedor:%'
        ${periodAndSql}
        AND lower(${EXTRACTED_SALE_SELLER_SQL}) = lower(${seller})
    `);
    sellerClause = { id: { in: matchedRows.map((row) => row.id) } };
  }

  const clauses: Prisma.SaleWhereInput[] = [
    NON_REPASSE_SALE_WHERE,
    salesPeriodWhere(period, now),
    salesExtraFiltersWhere({
      q: options?.q,
      payment: options?.payment,
      lowPrice: options?.lowPrice,
    }),
    sellerClause,
  ].filter((clause) => Object.keys(clause).length > 0);

  if (clauses.length === 1) return clauses[0];
  return { AND: clauses };
}

export async function getAdminSalesPage(options?: {
  id?: string;
  page?: number;
  pageSize?: number;
  period?: SalesPeriod;
  q?: string;
  payment?: string;
  seller?: string;
  lowPrice?: boolean;
}) {
  const pageSize = finiteInteger(options?.pageSize, ADMIN_SALES_PAGE_SIZE, 80);
  const page = finiteInteger(options?.page, 1, 1_000_000);
  const period = options?.period ?? "all";
  const where = options?.id
    ? { id: options.id, ...NON_REPASSE_SALE_WHERE }
    : await resolveAdminSalesWhere({
        period,
        q: options?.q,
        payment: options?.payment,
        seller: options?.seller,
        lowPrice: options?.lowPrice,
      });

  const [total, sales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      orderBy: [{ saleDate: "desc" }, { id: "asc" }],
      include: ADMIN_SALE_LIST_INCLUDE,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  // Venda de estoque sem contrato (modal ou "vender" rápido) ganha o aviso e o atalho "Gerar contrato" na lista.
  const withContract = new Set(
    (await prisma.commercialDocument.findMany({
      where: { kind: "contrato", vehicleId: { in: sales.map((sale) => sale.vehicleId) } },
      select: { vehicleId: true },
    })).map((doc) => doc.vehicleId),
  );

  return {
    sales: sales.map((sale) => ({ ...sale, hasContract: withContract.has(sale.vehicleId) })),
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
  };
}

export const SELLABLE_VEHICLE_SELECT = {
  id: true,
  brand: true,
  model: true,
  version: true,
  yearModel: true,
  plate: true,
  chassis: true,
  renavam: true,
  price: true,
  status: true,
  purchasePrice: true,
  consigned: true,
  costs: { select: { amount: true } },
} as const;

export type SellableVehicleRecord = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  yearModel: number;
  plate: string | null;
  chassis: string | null;
  renavam: string | null;
  price: number;
  status: string;
  purchasePrice: number | null;
  consigned: boolean;
  costs: Array<{ amount: number }>;
};

/** Veículos sem venda para o formulário de vendas — busca sob demanda. */
export async function getSellableVehicles(options?: {
  q?: string;
  take?: number;
}) {
  const take = finiteInteger(options?.take, 20, 50);
  const vehicles = await prisma.vehicle.findMany({
    where: {
      AND: [
        { sale: null, historical: false, ...NON_REPASSE_VEHICLE_WHERE },
        adminVehiclesSearchWhere(options?.q ?? ""),
      ],
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take,
    select: SELLABLE_VEHICLE_SELECT,
  });
  return vehicles as SellableVehicleRecord[];
}

export type CustomerSearchRecord = {
  id: string;
  name: string;
  phone: string;
  cpf?: string | null;
  rg?: string | null;
  address?: string | null;
};

export async function searchCustomers(options?: { q?: string; take?: number }) {
  const take = finiteInteger(options?.take, 20, 50);
  const term = (options?.q ?? "").trim();
  const where = customerSearchWhere(term);

  return prisma.customer.findMany({
    where,
    orderBy: { name: "asc" },
    take,
    select: { id: true, name: true, phone: true, cpf: true, rg: true, address: true },
  }) as Promise<CustomerSearchRecord[]>;
}

/**
 * Lista os vendedores distintos disponíveis para o filtro da barra sem trafegar `notes`
 * para fora do banco nem varrer o histórico sem limite: extrai apenas o nome do vendedor
 * diretamente no PostgreSQL (com `GROUP BY` e teto de leitura ordenado por `saleDate DESC`).
 */
export async function getAdminSalesSellerOptions(
  period: SalesPeriod = "all",
  now = new Date(),
): Promise<{ sellers: string[]; hasUnassigned: boolean }> {
  const periodAndSql = salesPeriodSqlAnd(period, now);
  const [sellerRows, unassignedRows] = await Promise.all([
    prisma.$queryRaw<Array<{ seller: string }>>(Prisma.sql`
      WITH scoped AS (
        SELECT s.notes
        FROM "Sale" s
        JOIN "Vehicle" v ON v.id = s."vehicleId"
        WHERE v.status <> ${REPASSE_STATUS}
          AND s.notes ILIKE '%[vendedor:%'
          ${periodAndSql}
        ORDER BY s."saleDate" DESC
        LIMIT ${SELLER_OPTIONS_SCAN_LIMIT}
      ),
      extracted AS (
        SELECT nullif(
          regexp_replace(
            btrim(substring(scoped.notes FROM ${SALE_SELLER_PG_REGEX})),
            '[[:space:]]+',
            ' ',
            'g'
          ),
          ''
        ) AS seller
        FROM scoped
      )
      SELECT MIN(seller) AS seller
      FROM extracted
      WHERE seller IS NOT NULL
      GROUP BY lower(seller)
    `),
    prisma.$queryRaw<Array<{ hasUnassigned: boolean }>>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM "Sale" s
        JOIN "Vehicle" v ON v.id = s."vehicleId"
        WHERE v.status <> ${REPASSE_STATUS}
          AND (
            s.notes IS NULL
            OR s.notes NOT ILIKE '%[vendedor:%'
            OR ${EXTRACTED_SALE_SELLER_SQL} IS NULL
          )
        ${periodAndSql}
      ) AS "hasUnassigned"
    `),
  ]);

  return {
    sellers: sellerRows
      .map((row) => row.seller)
      .filter((seller): seller is string => Boolean(seller))
      .sort((a, b) => a.localeCompare(b, "pt-BR")),
    hasUnassigned: Boolean(unassignedRows[0]?.hasUnassigned),
  };
}

/**
 * Fonte única das vendas do mês atual para Meta & Placar (`/admin/vendas`).
 * Usa a janela `[início do mês, início do próximo)` no fuso do negócio, sem paginação
 * nem busca, e seleciona apenas os campos necessários (sem placa, CPF ou telefone).
 */
export async function getAdminMonthSalesForGoal(now = new Date()) {
  const start = businessPeriodStart("month", now);
  const end = businessNextMonthStart(now);
  return prisma.sale.findMany({
    where: { saleDate: { gte: start, lt: end }, ...NON_REPASSE_SALE_WHERE },
    select: {
      id: true,
      salePrice: true,
      saleDate: true,
      notes: true,
    },
  });
}

export async function getAdminSalesTotals(period: SalesPeriod) {
  const where = salesPeriodWhere(period);
  const start = "saleDate" in where ? where.saleDate?.gte : null;
  const end =
    "saleDate" in where && where.saleDate && "lt" in where.saleDate
      ? where.saleDate.lt
      : null;
  const periodSql =
    start && end
      ? Prisma.sql`AND s."saleDate" >= ${start} AND s."saleDate" < ${end}`
      : start
        ? Prisma.sql`AND s."saleDate" >= ${start}`
        : Prisma.empty;
  const [row] = await prisma.$queryRaw<
    Array<{
      count: number;
      revenue: number;
      profit: number;
      profitCount: number;
      incomplete: number;
      reviewCount: number;
    }>
  >(Prisma.sql`
    SELECT count(*)::int AS "count", coalesce(sum(round(s."salePrice"::numeric, 2)),0)::float8 AS "revenue",
      coalesce(sum(CASE WHEN v.consigned = false AND v."purchasePrice" > 0
        THEN round(s."salePrice"::numeric,2) - round(v."purchasePrice"::numeric,2) - coalesce(c.total,0) ELSE 0 END),0)::float8 AS "profit",
      count(*) FILTER (WHERE v.consigned = false AND v."purchasePrice" > 0)::int AS "profitCount",
      count(*) FILTER (WHERE v.consigned = false AND (v."purchasePrice" IS NULL OR v."purchasePrice" <= 0))::int AS "incomplete",
      count(*) FILTER (WHERE s."salePrice" < 1000)::int AS "reviewCount"
    FROM "Sale" s JOIN "Vehicle" v ON v.id = s."vehicleId"
    LEFT JOIN LATERAL (SELECT sum(round(amount::numeric,2)) AS total FROM "VehicleCost" WHERE "vehicleId" = v.id) c ON true
    WHERE v.status <> ${REPASSE_STATUS} ${periodSql}`);
  return row;
}
