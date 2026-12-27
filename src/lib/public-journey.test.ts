import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

test("cidade do veículo fica fora dos filtros e consultas públicos", () => {
  const browse = readSrc("components/site/EstoqueBrowse.tsx");
  const vehicles = readSrc("lib/vehicles.ts");
  const where = vehicles.slice(
    vehicles.indexOf("function buildStockWhere"),
    vehicles.indexOf("function stockQueryKey"),
  );

  assert.doesNotMatch(browse, /VEHICLE_LOCATION_CITIES|Onde o veículo está/);
  const stockQuery = readSrc("lib/stock-query.ts");
  assert.doesNotMatch(stockQuery, /"city",/);
  assert.doesNotMatch(browse, /city/);
  assert.match(where, /stockCityFilter\(filters\.city\)/);
  assert.match(vehicles, /stock-page-v17/);
});

test("landing de cidade lista o estoque inteiro e não filtra pela cidade", () => {
  const page = readSrc("app/(site)/seminovos/[cidade]/page.tsx");
  assert.match(page, /cityPageStockCopy/);
  assert.doesNotMatch(page, /Ver todos em/);
  assert.match(page, /stock\.stockHref/);
  assert.doesNotMatch(page, /showWhatsApp/);
  assert.match(page, /Falar no WhatsApp/);
  assert.doesNotMatch(page, /estão em \$\{city\.name\}/);
  assert.doesNotMatch(page, /city=serra|city=linhares/);
  const vehicles = readSrc("lib/vehicles.ts");
  const showcase = vehicles.slice(
    vehicles.indexOf("async function fetchCityShowcaseVehicles"),
    vehicles.indexOf("const loadCityShowcaseCached"),
  );
  assert.match(showcase, /status: "disponivel"/);
  assert.doesNotMatch(showcase, /locationCity|stockCityFilter|pickCityShowcase/);
});

test("estoque no celular tem rodapé e grade de 2 colunas sem filtros", () => {
  assert.match(readSrc("components/site/VehicleGrid.tsx"), /grid-cols-2/);
  assert.match(readSrc("components/site/MobileBottomNav.tsx"), /fixed inset-x-0 bottom-0/);
  assert.match(readSrc("lib/site.ts"), /label: "\(27\) 99633-0706"/);
  assert.doesNotMatch(readSrc("app/(catalog)/estoque/page.tsx"), /StockFilters/);
});

test("estoque no celular não trava o body nem esconde a bottom nav", () => {
  const css = readSrc("app/globals.css");
  const layout = readSrc("components/site/SiteShell.tsx");
  const shell = layout.slice(layout.indexOf("site-shell"), layout.indexOf("</FavoritesProvider>"));
  assert.match(shell, /MobileBottomNav/);
  assert.match(shell, /pb-site-nav/);
  assert.doesNotMatch(
    css,
    /body:has\(\[data-stock-page\]\)[\s\S]{0,240}overflow:\s*hidden/,
  );
  assert.doesNotMatch(css, /body:has\(\[data-stock-page\]\) \.site-shell/);
  assert.doesNotMatch(
    css,
    /body:has\(\[data-stock-page\]\) \.pb-site-nav[\s\S]{0,80}display:\s*none/,
  );
  assert.match(css, /\.pb-site-nav\s*\{[^}]*padding-bottom:/);
  assert.match(readSrc("components/site/VehicleGrid.tsx"), /grid-cols-2/);
  assert.match(readSrc("components/site/MobileBottomNav.tsx"), /fixed inset-x-0 bottom-0/);
});

test("hero mobile não gasta blur largo nem empurra o estoque com padding morto", () => {
  const css = readSrc("app/globals.css");
  const marker = css.indexOf("Sem blur largo no celular");
  const orb = css.slice(marker, marker + 220);
  assert.match(orb, /filter:\s*none/);
});
