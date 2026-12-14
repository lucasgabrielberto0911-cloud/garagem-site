import { buildStockFacets, type StockFacets } from "@/lib/stock-facets";
import { accessoryFilterVariants } from "@/lib/vehicle-accessories";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { stockSearchSuggestions, stockSearchWhere } from "@/lib/stock-search";
import { isMissingColumnError } from "@/lib/prisma-errors";
import { brandKey, formatBrandName } from "@/lib/format";
import { normalizeOfferedBrands } from "@/lib/seo";
import { extractVehicleIdFromParam, vehicleSlug } from "@/lib/vehicle-slug";
import { SEED_TESTIMONIALS } from "@/lib/testimonials-seed";
import { cleanTestimonialField } from "@/lib/testimonials-clean";
import {
  STOCK_PAGE_SIZE,
  isDailyStockSort,
  stockCityFilter,
  stockOrderBy,
  type StockFilters,
  type StockPageResult,
  type VehicleCardRecord,
} from "@/lib/stock-query";
import { isCacheableStockFilters } from "@/lib/stock-cache-key";
import { orderStockDaily, saoPauloDateKey } from "@/lib/stock-daily-order";
import {
  colorWhere,
  modelWhere,
  transmissionWhere,
} from "@/lib/vehicle-display";
import {
  MAX_FEATURED_PINS,
  MAX_HOME_FEATURED,
  featuredRotationPeriod,
  hasShowcaseCoverPhoto,
  shuffleForFeaturedPeriod,
  sortShowcaseVehicles,
} from "@/lib/featured";
import { queryPublicVehicleCards } from "@/lib/public-vehicle-cards";
import { mapCatalogBodyStyle } from "@/lib/catalog-feed";
import {
  NON_REPASSE_PUBLIC_VEHICLE_WHERE,
  NON_REPASSE_SALE_WHERE,
  PUBLIC_INTEREST_VEHICLE_WHERE,
  PUBLIC_LISTING_VEHICLE_WHERE,
  PUBLIC_SITEMAP_VEHICLE_WHERE,
} from "@/lib/public-stock";
import { pickRelatedVehicles, priceBandRange } from "@/lib/related-vehicles";

export {
  STOCK_PAGE_SIZE,
  coverSrc,
  galleryPreviewSrc,
  galleryThumbSrc,
  parseStockFilters,
  type GalleryPhoto,
  type StockFilters,
  type StockPageResult,
  type VehicleCardPhoto,
  type VehicleCardRecord,
} from "@/lib/stock-query";

export { isCacheableStockFilters, STOCK_CACHE_MAX_PAGE } from "@/lib/stock-cache-key";

export { PUBLIC_VEHICLE_CARD_SELECT } from "@/lib/public-stock";

/** Tag do cache público — invalidada quando o estoque muda no admin. */
export const VEHICLES_PUBLIC_CACHE_TAG = "vehicles-public";
export const TESTIMONIALS_CACHE_TAG = "testimonials";

const PUBLIC_CACHE: { revalidate: number; tags: string[] } = {
  revalidate: 3600,
  tags: [VEHICLES_PUBLIC_CACHE_TAG],
};

/** Anúncio público: sem FIPE, placa, compra, custos ou documentos. */
export const PUBLIC_VEHICLE_DETAIL_SELECT = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  fuel: true,
  transmission: true,
  color: true,
  description: true,
  engine: true,
  doors: true,
  warranty: true,
  inspection: true,
  accessories: true,
  hasSpareKey: true,
  hasManual: true,
  hasVideo: true,
  status: true,
  featured: true,
  createdAt: true,
  updatedAt: true,
  photos: {
    orderBy: { order: "asc" as const },
    select: { id: true, url: true, thumbnailUrl: true },
  },
} as const;

const PUBLIC_VEHICLE_DETAIL_SELECT_LEGACY = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  fuel: true,
  transmission: true,
  color: true,
  description: true,
  engine: true,
  doors: true,
  warranty: true,
  inspection: true,
  accessories: true,
  hasSpareKey: true,
  hasManual: true,
  hasVideo: true,
  status: true,
  featured: true,
  createdAt: true,
  updatedAt: true,
  photos: {
    orderBy: { order: "asc" as const },
    select: { id: true, url: true },
  },
} as const;

/** @deprecated Prefira PUBLIC_VEHICLE_CARD_SELECT. */
export const PUBLIC_VEHICLE_CARD_INCLUDE = {
  photos: { orderBy: { order: "asc" as const }, take: 1 },
} as const;

/** @deprecated Prefira PUBLIC_VEHICLE_DETAIL_SELECT. */
export const PUBLIC_VEHICLE_INCLUDE = {
  photos: { orderBy: { order: "asc" as const } },
} as const;

/** Nunca enviar preço FIPE, placa (inteira ou final) nem dados de operação ao site. */
export const PUBLIC_VEHICLE_OMIT = {
  fipePrice: true,
  plate: true,
  plateEnd: true,
  inStoreName: true,
  purchasePrice: true,
  consigned: true,
} as const;

export type PublicVehicleDetail = {
  id: string;
  category: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  km: number;
  price: number;
  fuel: string;
  transmission: string;
  color: string | null;
  description: string | null;
  engine: string | null;
  doors: number | null;
  warranty: string | null;
  plateEnd?: string | null;
  inspection: string | null;
  accessories: string[];
  hasSpareKey: boolean;
  hasManual: boolean;
  hasVideo: boolean;
  status: string;
  featured: boolean;
  locationCity?: string | null;
  createdAt: Date;
  updatedAt?: Date;
  /** `true` só para disponível do estoque próprio (nunca consignado). */
  catalog?: boolean;
  photos: Array<{ id: string; url: string; thumbnailUrl?: string | null }>;
};

export type SiteQueryMeta = {
  /** Preenchido quando a consulta falhou e o fallback foi usado. */
  error?: string;
};

export function attachQueryError<T>(
  fallback: T,
  message: string,
): T & SiteQueryMeta {
  if (Array.isArray(fallback)) {
    const clone = [...fallback] as unknown as T & SiteQueryMeta;
    Object.defineProperty(clone, "error", {
      value: message,
      enumerable: false,
      configurable: true,
    });
    return clone;
  }
  if (dataIsObject(fallback)) {
    return { ...fallback, error: message } as T & SiteQueryMeta;
  }
  return fallback as T & SiteQueryMeta;
}

/**
 * O site público evita quebrar por falha de banco, mas registra e sinaliza
 * o erro para a UI mostrar aviso (em vez de "estoque vazio" silencioso).
 */
async function safeQuery<T>(
  label: string,
  run: () => Promise<T>,
  fallback: T,
): Promise<T & SiteQueryMeta> {
  try {
    const data = await run();
    return data as T & SiteQueryMeta;
  } catch (error) {
    console.error(`[site] falha ao consultar ${label}:`, error);
    const message =
      error instanceof Error ? error.message : `Falha ao consultar ${label}`;
    return attachQueryError(fallback, message);
  }
}

function dataIsObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function findCardVehicles(
  args: Omit<Parameters<typeof prisma.vehicle.findMany>[0], "select">,
): Promise<VehicleCardRecord[]> {
  return queryPublicVehicleCards(args);
}

/** Preenche `catalog` sem expor `consigned`: true só para disponível e não consignado. */
async function withDetailCatalogFlag(
  vehicle: PublicVehicleDetail | null,
): Promise<PublicVehicleDetail | null> {
  if (!vehicle) return null;
  if (vehicle.status !== "disponivel") return { ...vehicle, catalog: false };
  try {
    const row = await prisma.vehicle.findFirst({
      where: { id: vehicle.id },
      select: { consigned: true },
    });
    return { ...vehicle, catalog: row?.consigned !== true };
  } catch (error) {
    if (!isMissingColumnError(error, "consigned")) throw error;
    return { ...vehicle, catalog: true };
  }
}

async function findDetailVehicle(
  id: string,
): Promise<PublicVehicleDetail | null> {
  try {
    return (await prisma.vehicle.findFirst({
      where: { id, ...NON_REPASSE_PUBLIC_VEHICLE_WHERE },
      select: PUBLIC_VEHICLE_DETAIL_SELECT,
    })) as PublicVehicleDetail | null;
  } catch (error) {
    if (!isMissingColumnError(error, "thumbnailUrl")) throw error;
    const row = await prisma.vehicle.findFirst({
      where: { id, ...NON_REPASSE_PUBLIC_VEHICLE_WHERE },
      select: PUBLIC_VEHICLE_DETAIL_SELECT_LEGACY,
    });
    if (!row) return null;
    return {
      ...row,
      photos: row.photos.map((photo) => ({ ...photo, thumbnailUrl: null })),
    };
  }
}

export type FeaturedShowcaseWhere = {
  status: "disponivel";
  historical?: false;
  featured: boolean;
};

export type FeaturedShowcaseQuery = {
  where: FeaturedShowcaseWhere;
  orderBy: Array<{ yearModel: "desc" } | { km: "asc" } | { createdAt: "desc" }>;
  take: number;
};

async function findShowcaseCards(
  featured: boolean,
  take: number,
  find: (args: FeaturedShowcaseQuery) => Promise<VehicleCardRecord[]>,
): Promise<VehicleCardRecord[]> {
  const where: FeaturedShowcaseWhere = {
    status: "disponivel",
    historical: false,
    featured,
  };
  const orderBy: FeaturedShowcaseQuery["orderBy"] = [
    { yearModel: "desc" },
    { km: "asc" },
    { createdAt: "desc" },
  ];

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await find({ where: { ...where }, orderBy: [...orderBy], take });
    } catch (error) {
      if (attempt >= 1) throw error;
      if (where.historical === false && isMissingColumnError(error, "historical")) {
        delete where.historical;
      } else {
        throw error;
      }
    }
  }
}

export async function fetchFeaturedVehicles(
  take: number,
  find: (args: FeaturedShowcaseQuery) => Promise<VehicleCardRecord[]> = findCardVehicles,
  period: number = featuredRotationPeriod(),
): Promise<VehicleCardRecord[]> {
  if (take <= 0) return [];

  const maxPins = Math.min(MAX_FEATURED_PINS, take);
  const highlightedPool = await findShowcaseCards(
    true,
    Math.max(take * 2, 16),
    find,
  );
  const sortedHighlighted = sortShowcaseVehicles(
    highlightedPool.filter((vehicle) => vehicle.status === "disponivel"),
  );
  const highlightedWithCover = sortedHighlighted.filter(hasShowcaseCoverPhoto);
  const pinsWithCover = highlightedWithCover.slice(0, maxPins);
  if (pinsWithCover.length >= take) {
    return pinsWithCover.slice(0, take);
  }

  const fillerPool = await findShowcaseCards(
    false,
    Math.max(take * 25, 200),
    find,
  );
  const seenIds = new Set(sortedHighlighted.map((vehicle) => vehicle.id));
  const availableFillers = fillerPool.filter(
    (vehicle) => vehicle.status === "disponivel" && !seenIds.has(vehicle.id),
  );
  const fillersWithCover = shuffleForFeaturedPeriod(
    availableFillers.filter(hasShowcaseCoverPhoto),
    period,
  );
  const highlightedWithoutCover = sortedHighlighted.filter(
    (vehicle) => !hasShowcaseCoverPhoto(vehicle),
  );
  const remainingPinAllowance = Math.max(0, maxPins - pinsWithCover.length);
  const pinsWithoutCover = highlightedWithoutCover.slice(0, remainingPinAllowance);
  const fillersWithoutCover = shuffleForFeaturedPeriod(
    availableFillers.filter((vehicle) => !hasShowcaseCoverPhoto(vehicle)),
    period,
  );

  return [
    ...pinsWithCover,
    ...fillersWithCover,
    ...shuffleForFeaturedPeriod(highlightedWithCover.slice(maxPins), period),
    ...pinsWithoutCover,
    ...fillersWithoutCover,
    ...shuffleForFeaturedPeriod(
      highlightedWithoutCover.slice(remainingPinAllowance),
      period,
    ),
  ].slice(0, take);
}

export function featuredCacheKey(
  take: number = MAX_HOME_FEATURED,
  period: number = featuredRotationPeriod(),
): string {
  return `featured-vehicles-v9:${take}:${period}`;
}

const loadFeaturedCached = unstable_cache(
  async (_cacheKey: string, take: number, period: number) =>
    fetchFeaturedVehicles(take, findCardVehicles, period),
  ["featured-vehicles-v9"],
  PUBLIC_CACHE,
);

export const getFeaturedVehicles = cache(
  (take = MAX_HOME_FEATURED, period = featuredRotationPeriod()) =>
    safeQuery(
      "veículos em destaque",
      () => loadFeaturedCached(featuredCacheKey(take, period), take, period),
      [] as VehicleCardRecord[],
    ),
);

/** Mesmo conjunto do /estoque sem filtro: todos os disponíveis, mais recentes primeiro. */
async function fetchCityShowcaseVehicles(): Promise<VehicleCardRecord[]> {
  return findCardVehicles({
    where: { status: "disponivel" },
    orderBy: { createdAt: "desc" },
  });
}

const loadCityShowcaseCached = unstable_cache(
  async () => fetchCityShowcaseVehicles(),
  ["city-showcase-v6"],
  PUBLIC_CACHE,
);

/** Landing de cidade: estoque disponível inteiro, sem recorte por cidade. */
export const getCityShowcaseVehicles = cache(() =>
  safeQuery(
    "vitrine da cidade",
    () => loadCityShowcaseCached(),
    [] as VehicleCardRecord[],
  ),
);

const loadVehiclesByIdsCached = unstable_cache(
  async (sortedIdsKey: string): Promise<VehicleCardRecord[]> => {
    const ids = sortedIdsKey.split(",").filter(Boolean);
    if (ids.length === 0) return [];
    return findCardVehicles({
      where: { status: "disponivel", id: { in: ids } },
      orderBy: { createdAt: "desc" },
    });
  },
  ["vehicles-by-ids-v1"],
  PUBLIC_CACHE,
);

/** Busca somente os veículos disponíveis de uma lista de IDs (ex.: landings de marca/modelo). */
export const getVehiclesByIds = cache((ids: readonly string[]) => {
  const normalized = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].sort();
  if (normalized.length === 0) {
    return Promise.resolve([] as VehicleCardRecord[]);
  }
  return safeQuery(
    "veículos por id",
    () => loadVehiclesByIdsCached(normalized.join(",")),
    [] as VehicleCardRecord[],
  );
});

const loadVehicleByIdCached = unstable_cache(
  async (id: string) =>
    prisma.vehicle.findFirst({
      where: { id, ...PUBLIC_INTEREST_VEHICLE_WHERE },
      select: {
        id: true,
        brand: true,
        model: true,
        yearModel: true,
      },
    }),
  ["vehicle-interest-v2"],
  PUBLIC_CACHE,
);

/** Para interesse/troca: não resolve veículos já vendidos. */
export const getVehicleById = cache((id: string) =>
  safeQuery(`veículo ${id}`, () => loadVehicleByIdCached(id), null),
);

const loadVehicleDetailCached = unstable_cache(
  async (id: string) => withDetailCatalogFlag(await findDetailVehicle(id)),
  ["vehicle-detail-v7"],
  PUBLIC_CACHE,
);

/**
 * Resolve por cuid ou slug SEO (`marca-modelo-ano-{cuid}`).
 * Inclui vendidos para a página de detalhe não retornar 404 após a venda.
 * Deduplica generateMetadata + page no mesmo request e cacheia 60s.
 */
export const getVehicleByParam = cache(async (param: string) => {
  const id = extractVehicleIdFromParam(param);
  if (!id) return null;

  return loadVehicleDetailCached(id);
});

async function findRelatedCardPool(where: {
  status: "disponivel";
  historical: false;
  id: { not: string };
  price: { gte: number; lte: number };
  category?: string;
}) {
  try {
    return await findCardVehicles({
      where: { ...where, consigned: false },
      orderBy: { price: "asc" },
    });
  } catch (error) {
    if (!isMissingColumnError(error, "consigned")) throw error;
    return findCardVehicles({
      where,
      orderBy: { price: "asc" },
    });
  }
}

async function fetchRelatedVehicles(
  vehicleId: string,
  brand: string,
  take: number,
  category: string,
  price: number,
  transmission: string,
): Promise<VehicleCardRecord[]> {
  const { min, max } = priceBandRange(price);
  if (max <= 0) return [];

  const pool = await findRelatedCardPool({
    status: "disponivel",
    historical: false,
    id: { not: vehicleId },
    price: { gte: min, lte: max },
    ...(category ? { category } : {}),
  });

  return pickRelatedVehicles(
    pool,
    { id: vehicleId, brand, category, price, transmission },
    take,
  );
}

const loadRelatedCached = unstable_cache(
  async (
    vehicleId: string,
    brand: string,
    take: number,
    category: string,
    price: number,
    transmission: string,
  ) =>
    fetchRelatedVehicles(
      vehicleId,
      brand,
      take,
      category,
      price,
      transmission,
    ),
  ["related-vehicles-v8"],
  PUBLIC_CACHE,
);

/**
 * Relacionados: mesmo tipo, perto no preço, com marca ou câmbio na frente
 * quando isso ainda enche o lote.
 */
export const getRelatedVehicles = cache(
  (
    vehicleId: string,
    brand: string,
    take = 4,
    category?: string,
    price?: number,
    transmission?: string,
  ) =>
    safeQuery(
      "veículos relacionados",
      () =>
        loadRelatedCached(
          vehicleId,
          brand,
          take,
          category ?? "",
          price && price > 0 ? price : 0,
          transmission ?? "",
        ),
      [] as VehicleCardRecord[],
    ),
);

const BODY_TO_CATALOG_STYLE = { suv: "SUV", sedan: "SEDAN", hatch: "HATCHBACK", pickup: "PICKUP" } as const;

/** Carroceria vem do modelo/versão (mesma regra do feed), pois não há coluna própria. */
function stockBodyWhere(
  body: string | undefined,
  catalog: { model: string; version?: string | null }[],
) {
  const style = BODY_TO_CATALOG_STYLE[body as keyof typeof BODY_TO_CATALOG_STYLE];
  if (!style) return null;
  const seen = new Set<string>();
  const matches: object[] = [];
  for (const item of catalog) {
    if (mapCatalogBodyStyle("carro", item.model, item.version ?? null) !== style) continue;
    const key = `${item.model}\u0000${item.version ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push({ model: item.model, version: item.version ?? null });
  }
  // Sem modelo dessa carroceria no estoque: lista vazia, não "tudo".
  return matches.length ? { OR: matches } : { id: { in: [] as string[] } };
}

function stockNeedsCatalog(filters: StockFilters) {
  return Boolean(filters.q?.trim() || filters.body);
}

export function buildStockWhere(filters: StockFilters, catalog: { brand: string; model: string; version?: string | null }[] = []) {
  const priceFilter =
    filters.minPrice || filters.maxPrice
      ? {
          price: {
            ...(filters.minPrice ? { gte: filters.minPrice } : {}),
            ...(filters.maxPrice ? { lte: filters.maxPrice } : {}),
          },
        }
      : {};
  const yearFilter =
    filters.minYear || filters.maxYear
      ? {
          yearModel: {
            ...(filters.minYear ? { gte: filters.minYear } : {}),
            ...(filters.maxYear ? { lte: filters.maxYear } : {}),
          },
        }
      : {};

  const and: object[] = [];
  if (filters.hasInspection) {
    and.push({ inspection: { not: null } }, { inspection: { not: "" } });
  }
  if (filters.accessories && filters.accessories.length > 0) {
    for (const acc of filters.accessories) {
      const variants = accessoryFilterVariants(acc);
      if (variants.length > 0) {
        and.push({ accessories: { hasSome: variants } });
      }
    }
  }
  and.push(...stockSearchWhere(filters.q ?? "", catalog));
  const gear = transmissionWhere(filters.transmission);
  if (Object.keys(gear).length > 0) and.push(gear);
  const modelFilter = modelWhere(filters.model);
  if (Object.keys(modelFilter).length > 0) and.push(modelFilter);
  if (filters.accessories && filters.accessories.length > 0) {
    for (const acc of filters.accessories) {
      and.push({ accessories: { hasSome: accessoryFilterVariants(acc) } });
    }
  }

  const bodyWhere = stockBodyWhere(filters.body, catalog);
  if (bodyWhere) and.push(bodyWhere);

  return {
    ...PUBLIC_LISTING_VEHICLE_WHERE,
    ...(filters.category ? { category: filters.category } : filters.body ? { category: "carro" } : {}),
    ...(filters.brand
      ? { brand: { equals: filters.brand, mode: "insensitive" as const } }
      : {}),
    ...(filters.fuel ? { fuel: filters.fuel } : {}),
    ...colorWhere(filters.color),
    ...priceFilter,
    ...yearFilter,
    ...(filters.maxKm ? { km: { lte: filters.maxKm } } : {}),
    ...stockCityFilter(filters.city),
    ...(and.length ? { AND: and } : {}),
  };
}

function stockQueryKey(filters: StockFilters) {
  const pageSize = Math.min(
    Math.max(filters.pageSize ?? STOCK_PAGE_SIZE, 1),
    48,
  );
  const page = Math.max(filters.page ?? 1, 1);
  return JSON.stringify({
    q: (filters.q ?? "").trim(),
    category: filters.category ?? "",
    body: filters.body ?? "",
    brand: filters.brand ?? "",
    model: (filters.model ?? "").trim().toLocaleLowerCase("pt-BR"),
    transmission: filters.transmission ?? "",
    fuel: filters.fuel ?? "",
    color: (filters.color ?? "").trim().toLocaleLowerCase("pt-BR"),
    // hasEvery compara os valores exatos; o cache preserva o array e a grafia.
    accessories: [...(filters.accessories ?? [])].sort(),
    hasInspection: Boolean(filters.hasInspection),
    minPrice: filters.minPrice ?? 0,
    maxPrice: filters.maxPrice ?? 0,
    minYear: filters.minYear ?? 0,
    maxYear: filters.maxYear ?? 0,
    maxKm: filters.maxKm ?? 0,
    city: filters.city ?? "",
    sort: filters.sort ?? "destaques",
    ...(isDailyStockSort(filters.sort) ? { dateKey: saoPauloDateKey() } : {}),
    page,
    pageSize,
  });
}

const loadStockSearchCatalog = unstable_cache(
  () => prisma.vehicle.findMany({
    where: PUBLIC_LISTING_VEHICLE_WHERE, distinct: ["brand", "model", "version"],
    select: { brand: true, model: true, version: true },
  }),
  ["stock-search-catalog-v3"], PUBLIC_CACHE,
);

/** O mesmo conjunto ordenado atende todas as páginas sem repetir fotos/histórico. */
async function loadDailyStockPool(filters: StockFilters) {
  const catalog = stockNeedsCatalog(filters) ? await loadStockSearchCatalog() : [];
  return orderStockDaily(await findCardVehicles({
    where: buildStockWhere(filters, catalog),
    orderBy: stockOrderBy(filters.sort),
  }));
}

const loadDailyStockPoolCached = unstable_cache(
  async (key: string) => loadDailyStockPool(JSON.parse(key) as StockFilters),
  ["stock-daily-pool-v1"],
  PUBLIC_CACHE,
);

/** Total compartilhado entre páginas nas ordenações paginadas pelo banco. */
async function loadStockCount(filters: StockFilters) {
  const catalog = stockNeedsCatalog(filters) ? await loadStockSearchCatalog() : [];
  return prisma.vehicle.count({ where: buildStockWhere(filters, catalog) });
}

const loadStockCountCached = unstable_cache(
  async (key: string) => loadStockCount(JSON.parse(key) as StockFilters),
  ["stock-count-v1"],
  PUBLIC_CACHE,
);

async function fetchStockPage(
  filters: StockFilters,
  options: { cache?: boolean } = {},
): Promise<StockPageResult> {
  const useCache = options.cache !== false;
  const pageSize = Math.min(
    Math.max(filters.pageSize ?? STOCK_PAGE_SIZE, 1),
    48,
  );
  const page = Math.max(filters.page ?? 1, 1);
  const catalog = stockNeedsCatalog(filters) ? await loadStockSearchCatalog() : [];
  const where = buildStockWhere(filters, catalog);
  const orderBy = stockOrderBy(filters.sort);

  if (isDailyStockSort(filters.sort)) {
    const poolFilters = { ...filters, page: 1, pageSize: STOCK_PAGE_SIZE };
    const ordered = useCache
      ? await loadDailyStockPoolCached(stockQueryKey(poolFilters))
      : await loadDailyStockPool(poolFilters);
    const total = ordered.length;
    const startIndex = (page - 1) * pageSize;
    const vehicles = ordered.slice(startIndex, startIndex + pageSize);

    if (page > 1) {
      return {
        vehicles,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    }

    const suggestions =
      total === 0 && filters.q?.trim()
        ? (
            await Promise.all(
              stockSearchSuggestions(filters.q, catalog).map(async (query) => ({
                query,
                count: await prisma.vehicle.count({
                  where: buildStockWhere({ ...filters, q: query }, catalog),
                }),
              })),
            )
          ).filter((item) => item.count > 0)
        : [];

    return {
      vehicles,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      ...(suggestions.length ? { suggestions } : {}),
    };
  }

  const countFilters = { ...filters, page: 1, pageSize: STOCK_PAGE_SIZE };
  const [vehicles, total] = await Promise.all([
    findCardVehicles({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    useCache
      ? loadStockCountCached(stockQueryKey(countFilters))
      : loadStockCount(countFilters),
  ]);

  // Página 2+ mantém o total real sem repetir a contagem no banco.
  if (page > 1) {
    return {
      vehicles,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  // Só após resultado vazio. Cada sugestão é conferida com TODOS os filtros atuais.
  const suggestions = total === 0 && filters.q?.trim()
    ? (await Promise.all(stockSearchSuggestions(filters.q, catalog).map(async query => ({
        query, count: await prisma.vehicle.count({ where: buildStockWhere({ ...filters, q: query }, catalog) }),
      })))).filter(item => item.count > 0)
    : [];

  return {
    vehicles,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    ...(suggestions.length ? { suggestions } : {}),
  };
}

const loadStockPageCached = unstable_cache(
  async (key: string) => fetchStockPage(JSON.parse(key) as StockFilters),
  ["stock-page-v17"],
  PUBLIC_CACHE,
);

/** @deprecated Use getStockPage — mantido para callers simples. */
export function getStockVehicles(filters: StockFilters) {
  return safeQuery(
    "estoque",
    async () => {
      const pageFilters = { ...filters, page: 1, pageSize: 48 };
      const result = await (
        isCacheableStockFilters(filters) && isCacheableStockFilters(pageFilters)
          ? loadStockPageCached(stockQueryKey(pageFilters))
          : fetchStockPage(pageFilters, { cache: false })
      );
      return result.vehicles;
    },
    [] as VehicleCardRecord[],
  );
}

const STOCK_CATALOG_SELECT = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  yearModel: true,
  price: true,
  status: true,
  createdAt: true,
  photos: {
    orderBy: { order: "asc" as const },
    take: 1,
    select: { url: true },
  },
} as const;

export type StockCatalogLink = {
  id: string;
  category?: string;
  brand: string;
  model: string;
  version: string | null;
  yearModel: number;
  price: number;
  status?: string;
  createdAt: Date | string;
  photos?: Array<{ url: string }>;
};

/**
 * Todas as fichas disponíveis, na ordem da listagem (destaques do dia).
 * A grade visível continua em lotes de 8; este índice entra no HTML
 * para o crawler abrir cada anúncio sem rodar o scroll infinito.
 */
async function loadStockCatalogLinks(): Promise<StockCatalogLink[]> {
  const orderBy = { createdAt: "desc" as const };
  let links: StockCatalogLink[];
  try {
    links = await prisma.vehicle.findMany({
      where: PUBLIC_SITEMAP_VEHICLE_WHERE,
      select: STOCK_CATALOG_SELECT,
      orderBy,
    });
  } catch (error) {
    if (!isMissingColumnError(error, "historical")) throw error;
    links = await prisma.vehicle.findMany({
      where: { status: "disponivel" },
      select: STOCK_CATALOG_SELECT,
      orderBy,
    });
  }
  return orderStockDaily(links);
}

const loadStockCatalogCached = unstable_cache(
  async (_dateKey: string) => loadStockCatalogLinks(),
  ["stock-catalog-links-v2"],
  PUBLIC_CACHE,
);

export const getStockCatalogLinks = cache(() =>
  safeQuery(
    "índice do estoque",
    () => loadStockCatalogCached(saoPauloDateKey()),
    [] as StockCatalogLink[],
  ),
);

/**
 * Marcas reais com anúncio público disponível (para JSON-LD AutoDealer).
 * Reaproveita o cache de `getStockCatalogLinks` (`PUBLIC_CACHE` / `VEHICLES_PUBLIC_CACHE_TAG`),
 * sem incluir veículos vendidos ou históricos.
 */
export const getPublicStockBrands = cache(async (): Promise<string[]> => {
  const links = await getStockCatalogLinks();
  return normalizeOfferedBrands(links.map((item) => item.brand));
});

export const getStockPage = cache(
  (filters: StockFilters): Promise<StockPageResult> =>
    safeQuery(
      "estoque",
      () =>
        isCacheableStockFilters(filters)
          ? loadStockPageCached(stockQueryKey(filters))
          : fetchStockPage(filters, { cache: false }),
      {
        vehicles: [] as VehicleCardRecord[],
        total: 0,
        page: 1,
        pageSize: filters.pageSize ?? STOCK_PAGE_SIZE,
        totalPages: 1,
      },
    ),
);

const EMPTY_FACETS: StockFacets = {
  categories: [],
  brands: [],
  models: [],
  transmissions: [],
  fuels: [],
  colors: [],
  accessories: [],
  years: [],
};

const loadStockFacetsCached = unstable_cache(
  async (): Promise<StockFacets> => {
    // Uma projeção enxuta substitui oito consultas e exclui veículos históricos.
    const rows = await prisma.vehicle.findMany({
      where: PUBLIC_LISTING_VEHICLE_WHERE,
      select: {
        category: true, brand: true, model: true, transmission: true,
        fuel: true, color: true, yearModel: true, accessories: true,
      },
      orderBy: { brand: "asc" },
    });
    return buildStockFacets(rows);
  },
  ["stock-facets-v9"],
  PUBLIC_CACHE,
);


export const getStockFacets = cache(() =>
  safeQuery("filtros do estoque", () => loadStockFacetsCached(), EMPTY_FACETS),
);

const loadStockBrandsCached = unstable_cache(
  async (take: number) => {
    const rows = await prisma.vehicle.groupBy({
      by: ["brand"],
      where: PUBLIC_SITEMAP_VEHICLE_WHERE,
      _count: { _all: true },
      orderBy: { _count: { brand: "desc" } },
      take,
    });

    const brandsByKey = new Map<string, string>();
    for (const row of rows) {
      const raw = row.brand?.trim();
      if (!raw) continue;
      const key = brandKey(raw);
      if (!brandsByKey.has(key)) {
        brandsByKey.set(key, formatBrandName(raw));
      }
    }
    return Array.from(brandsByKey.values());
  },
  ["stock-brands-v1"],
  PUBLIC_CACHE,
);

/** Só as marcas mais presentes — home/hero, sem as 7 consultas de facets. */
export const getStockBrands = cache((take = 5) =>
  safeQuery("marcas do estoque", () => loadStockBrandsCached(take), [] as string[]),
);

const EMPTY_STATS = {
  availableLive: 0,
  salesLive: 0,
  stockBase: 0,
  salesBase: 0,
  available: 0,
  sales: 0,
};

const loadSiteStatsCached = unstable_cache(
  async () => {
    const [availableLive, salesLive, settings] = await Promise.all([
      prisma.vehicle.count({ where: PUBLIC_SITEMAP_VEHICLE_WHERE }),
      prisma.sale.count({ where: NON_REPASSE_SALE_WHERE }),
      prisma.siteSettings.findUnique({
        where: { id: "default" },
        select: {
          statsStockBase: true,
          statsSalesBase: true,
          aboutSold: true,
        },
      }),
    ]);

    const stockBase = settings?.statsStockBase ?? 0;
    const salesBaseFromRow = settings?.statsSalesBase ?? 0;
    const salesBase =
      salesBaseFromRow > 0
        ? salesBaseFromRow
        : Number(String(settings?.aboutSold ?? "").replace(/\D/g, "") || 0);

    return {
      availableLive,
      salesLive,
      stockBase,
      salesBase,
      available: availableLive + stockBase,
      sales: salesLive + salesBase,
    };
  },
  ["site-stats-v3"],
  PUBLIC_CACHE,
);

export const getSiteStats = cache(() =>
  safeQuery("estatísticas", () => loadSiteStatsCached(), EMPTY_STATS),
);

/** Igual ao estoque: a home também lê depoimentos, e o menor cache da rota vira o ISR. */
const TESTIMONIALS_CACHE: { revalidate: number; tags: string[] } = {
  revalidate: 3600,
  tags: [TESTIMONIALS_CACHE_TAG],
};

function testimonialsFromSeed() {
  return SEED_TESTIMONIALS.map((item, index) => ({
    id: `seed-${index}`,
    name: cleanTestimonialField(item.name) ?? item.name,
    city: cleanTestimonialField(item.city),
    message: cleanTestimonialField(item.message) ?? item.message,
    photoUrl: null as string | null,
    rating: item.rating,
    vehicleLabel: cleanTestimonialField(item.vehicleLabel) ?? null,
    createdAt: null as Date | null,
  }));
}

const TESTIMONIAL_SELECT = {
  id: true,
  name: true,
  city: true,
  message: true,
  photoUrl: true,
  rating: true,
  vehicleLabel: true,
  createdAt: true,
} as const;

const TESTIMONIAL_SELECT_LEGACY = {
  id: true,
  name: true,
  city: true,
  message: true,
  photoUrl: true,
  vehicleLabel: true,
  createdAt: true,
} as const;

async function fetchPublishedTestimonials(take: number) {
  try {
    const rows = await prisma.testimonial.findMany({
      where: { published: true },
      select: TESTIMONIAL_SELECT,
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      take,
    });

    return rows.map((item) => ({
      ...item,
      name: cleanTestimonialField(item.name) ?? item.name,
      city: cleanTestimonialField(item.city),
      vehicleLabel: cleanTestimonialField(item.vehicleLabel),
      message: cleanTestimonialField(item.message) ?? item.message,
    }));
  } catch (error) {
    if (!isMissingColumnError(error, "rating")) throw error;
    const rows = await prisma.testimonial.findMany({
      where: { published: true },
      select: TESTIMONIAL_SELECT_LEGACY,
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      take,
    });
    return rows.map((item) => ({
      ...item,
      name: cleanTestimonialField(item.name) ?? item.name,
      city: cleanTestimonialField(item.city),
      vehicleLabel: cleanTestimonialField(item.vehicleLabel),
      message: cleanTestimonialField(item.message) ?? item.message,
      rating: 5,
    }));
  }
}

const loadTestimonialsCached = unstable_cache(
  async (take: number) => fetchPublishedTestimonials(take),
  ["testimonials-v6"],
  TESTIMONIALS_CACHE,
);

export const getTestimonials = cache(async (take = 6) => {
  const fromDb = await safeQuery(
    "depoimentos",
    () => loadTestimonialsCached(take),
    [] as Awaited<ReturnType<typeof loadTestimonialsCached>>,
  );
  if (fromDb.length > 0) {
    return fromDb.map((item) => ({
      ...item,
      name: cleanTestimonialField(item.name) ?? item.name,
      city: cleanTestimonialField(item.city),
      vehicleLabel: cleanTestimonialField(item.vehicleLabel),
      message: cleanTestimonialField(item.message) ?? item.message,
      rating: Math.min(5, Math.max(1, item.rating || 5)),
    }));
  }
  return testimonialsFromSeed().slice(0, take);
});

const loadSoldFallbackVehiclesCached = unstable_cache(
  async () => {
    try {
      return await findCardVehicles({
        where: PUBLIC_SITEMAP_VEHICLE_WHERE,
        orderBy: [{ createdAt: "desc" }, { featured: "desc" }],
        take: 16,
      });
    } catch (error) {
      if (!isMissingColumnError(error, "historical")) throw error;
      return findCardVehicles({
        where: { status: "disponivel" },
        orderBy: [{ createdAt: "desc" }, { featured: "desc" }],
        take: 16,
      });
    }
  },
  ["sold-fallback-vehicles-v2"],
  PUBLIC_CACHE,
);

/** Veículos disponíveis para sugerir em links antigos de carros vendidos/apagados. */
export const getSoldFallbackVehicles = cache(async () =>
  safeQuery(
    "estoque alternativo para anúncio vendido",
    () => loadSoldFallbackVehiclesCached(),
    [] as VehicleCardRecord[],
  ),
);

/** Pré-gera os anúncios ativos no build / ISR. Falha de banco não quebra o build. */
export async function getPublicVehicleStaticParams() {
  try {
    const vehicles = await prisma.vehicle.findMany({
      where: {
        historical: false,
        status: { in: ["disponivel", "reservado"] },
      },
      select: {
        id: true,
        brand: true,
        model: true,
        version: true,
        yearModel: true,
      },
      orderBy: { updatedAt: "desc" },
    });
    return vehicles.map((vehicle) => ({ id: vehicleSlug(vehicle) }));
  } catch (error) {
    console.error("[site] falha ao pré-gerar anúncios:", error);
    return [] as Array<{ id: string }>;
  }
}
