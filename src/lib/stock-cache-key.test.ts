import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isCacheableStockFilters } from "@/lib/stock-cache-key";

test("filtros da listagem padrão são cacheáveis", () => {
  assert.equal(isCacheableStockFilters({}), true);
  assert.equal(isCacheableStockFilters({ page: 1, pageSize: 16 }), true);
  assert.equal(isCacheableStockFilters({ page: 10 }), true);
  assert.equal(isCacheableStockFilters({ pageSize: 48 }), true);
  assert.equal(isCacheableStockFilters({ sort: "destaques" }), true);
});

test("filtros, buscas e combinações fora do padrão não são cacheáveis", () => {
  const nonCacheable = [
    { q: "x" },
    { brand: "Honda" },
    { model: "Civic" },
    { color: "vermelho" },
    { fuel: "gasolina" },
    { transmission: "manual" },
    { category: "carro" },
    { body: "suv" },
    { accessories: ["airbag"] },
    { hasInspection: true },
    { minPrice: 1000 },
    { maxKm: 50000 },
    { page: 11 },
    { pageSize: 7 },
    { sort: "menor-preco" },
  ];

  for (const filters of nonCacheable) {
    assert.equal(isCacheableStockFilters(filters), false, JSON.stringify(filters));
  }
});

test("consultas não cacheáveis não usam os wrappers de cache do estoque", () => {
  const source = readFileSync(join(process.cwd(), "src", "lib", "vehicles.ts"), "utf8");

  assert.match(
    source,
    /isCacheableStockFilters\(filters\)[\s\S]*?loadStockPageCached\(stockQueryKey\(filters\)\)[\s\S]*?fetchStockPage\(filters, \{ cache: false \}\)/,
  );
  assert.match(
    source,
    /useCache[\s\S]*?loadDailyStockPoolCached[\s\S]*?loadDailyStockPool\(poolFilters\)/,
  );
  assert.match(
    source,
    /useCache[\s\S]*?loadStockCountCached[\s\S]*?loadStockCount\(countFilters\)/,
  );
});
