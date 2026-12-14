import { STOCK_PAGE_SIZE, type StockFilters } from "@/lib/stock-query";

/** Limite de páginas cacheadas para conter as escritas do Data Cache na Vercel Hobby. */
export const STOCK_CACHE_MAX_PAGE = 10;

const STOCK_CACHE_PAGE_SIZE = 48;

function hasText(value?: string | null) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Só a listagem padrão da UI pública pode usar o Data Cache.
 * Combinações de filtros/robôs são consultadas direto para não multiplicar ISR Writes.
 */
export function isCacheableStockFilters(filters: StockFilters): boolean {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? STOCK_PAGE_SIZE;

  return (
    !hasText(filters.q) &&
    !hasText(filters.category) &&
    !hasText(filters.body) &&
    !hasText(filters.brand) &&
    !hasText(filters.model) &&
    !hasText(filters.transmission) &&
    !hasText(filters.fuel) &&
    !hasText(filters.color) &&
    !hasText(filters.city) &&
    (!filters.accessories || filters.accessories.length === 0) &&
    !filters.hasInspection &&
    filters.minPrice === undefined &&
    filters.maxPrice === undefined &&
    filters.minYear === undefined &&
    filters.maxYear === undefined &&
    filters.maxKm === undefined &&
    (!hasText(filters.sort) || filters.sort?.trim() === "destaques") &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= STOCK_CACHE_MAX_PAGE &&
    (pageSize === STOCK_PAGE_SIZE || pageSize === STOCK_CACHE_PAGE_SIZE)
  );
}
