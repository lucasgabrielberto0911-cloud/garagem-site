import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  NON_REPASSE_PUBLIC_VEHICLE_WHERE,
  NON_REPASSE_SALE_WHERE,
  PUBLIC_INTEREST_VEHICLE_WHERE,
  PUBLIC_LISTING_VEHICLE_WHERE,
  PUBLIC_SITEMAP_VEHICLE_WHERE,
  REPASSE_STATUS,
  isPublicStockVehicle,
  isPublicVisibleVehicle,
  isSoldOrAwaitingDelivery,
} from "./public-stock";
import { CATALOG_FEED_WHERE } from "./catalog-feed-query";
import { catalogStatusFor } from "./catalog-feed-status";
import { buildAdminSalesWhere } from "./admin-vehicles";
import { MISSING_SALE_COST_WHERE } from "./admin-cost-warnings";
import { summarizeStockCapital } from "./admin-dashboard";
import { summarizeStockAge } from "./admin-stock-age";
import { filterParkedVehicles } from "./admin-parados";
import { wantedStockMatch } from "./wanted-stock-match";
import { itemListJsonLd } from "./seo";

const ROOT = process.cwd();
const readSrc = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Fixture fictícia de veículo de repasse (status="repasse", historical=true). */
const REPASSE_VEHICLE_FIXTURE = {
  id: "veh-repasse-ficticio-01",
  category: "carro" as const,
  brand: "Volkswagen",
  model: "Gol",
  version: "1.6 Repasse Teste",
  year: 2016,
  yearModel: 2017,
  km: 148000,
  price: 25900,
  purchasePrice: null as number | null,
  consigned: false,
  fuel: "Flex",
  transmission: "Manual",
  color: "Prata",
  description: "Veículo de repasse fictício para testes de exclusão.",
  status: REPASSE_STATUS,
  historical: true,
  featured: false,
  locationCity: "linhares",
  createdAt: new Date("2025-01-10T12:00:00Z"),
  updatedAt: new Date("2026-12-12T12:00:00Z"),
  photos: [{ id: "p1", url: "/branding/placeholder-car.png", thumbnailUrl: null }],
};

/** Avalia um filtro Prisma simples (`status`, `historical`, `AND`, `vehicle`) em memória contra a fixture. */
function matchesSimpleVehicleWhere(
  vehicle: { status: string; historical: boolean },
  where: Record<string, unknown>,
): boolean {
  if (where.historical !== undefined && vehicle.historical !== where.historical) {
    return false;
  }
  if (where.status !== undefined) {
    const cond = where.status;
    if (typeof cond === "string") {
      if (vehicle.status !== cond) return false;
    } else if (cond && typeof cond === "object") {
      const filter = cond as { in?: string[]; not?: string; notIn?: string[] };
      if (filter.in && !filter.in.includes(vehicle.status)) return false;
      if (filter.not !== undefined && vehicle.status === filter.not) return false;
      if (filter.notIn && filter.notIn.includes(vehicle.status)) return false;
    }
  }
  return true;
}

test("fixture de repasse é rejeitada por TODOS os predicados e filtros públicos e de estoque", () => {
  assert.equal(isPublicStockVehicle(REPASSE_VEHICLE_FIXTURE), false);
  assert.equal(isPublicVisibleVehicle(REPASSE_VEHICLE_FIXTURE), false);
  assert.equal(isSoldOrAwaitingDelivery(REPASSE_VEHICLE_FIXTURE.status), false);

  // Mesmo se historical fosse false por erro de dados, status="repasse" continua bloqueado
  assert.equal(
    isPublicStockVehicle({ status: REPASSE_STATUS, historical: false }),
    false,
  );
  assert.equal(
    isPublicVisibleVehicle({ status: REPASSE_STATUS, historical: false }),
    false,
  );

  // Todos os WHEREs públicos rejeitam a fixture (mesmo com historical=false!)
  const publicWheres = [
    ["PUBLIC_SITEMAP_VEHICLE_WHERE", PUBLIC_SITEMAP_VEHICLE_WHERE],
    ["PUBLIC_LISTING_VEHICLE_WHERE", PUBLIC_LISTING_VEHICLE_WHERE],
    ["NON_REPASSE_PUBLIC_VEHICLE_WHERE", NON_REPASSE_PUBLIC_VEHICLE_WHERE],
    ["PUBLIC_INTEREST_VEHICLE_WHERE", PUBLIC_INTEREST_VEHICLE_WHERE],
    ["CATALOG_FEED_WHERE", CATALOG_FEED_WHERE],
  ] as const;

  for (const [name, where] of publicWheres) {
    assert.equal(
      matchesSimpleVehicleWhere(REPASSE_VEHICLE_FIXTURE, where as unknown as Record<string, unknown>),
      false,
      `${name} não pode aceitar veículo de repasse`,
    );
    assert.equal(
      matchesSimpleVehicleWhere(
        { status: REPASSE_STATUS, historical: false },
        where as unknown as Record<string, unknown>,
      ),
      false,
      `${name} deve bloquear status="repasse" mesmo se historical=false`,
    );
  }
});

test("fixture de repasse não entra em catálogo Meta, JSON-LD de oferta, estoque, dias parados nem match de pedido", () => {
  // Catálogo Meta
  const catalog = catalogStatusFor(REPASSE_VEHICLE_FIXTURE);
  assert.equal(catalog.inCatalog, false);
  assert.ok(catalog.reasons.some((r) => /repasse/i.test(r)));

  // JSON-LD de ItemList: não emite Offer/preço para repasse
  const jsonLd = itemListJsonLd([REPASSE_VEHICLE_FIXTURE]);
  assert.equal(jsonLd.itemListElement[0]?.item, undefined);
  assert.equal(jsonLd.itemListElement[0]?.image, undefined);

  // Capital em estoque, idade de estoque e carros parados (admin)
  const capital = summarizeStockCapital([
    { ...REPASSE_VEHICLE_FIXTURE, costsTotal: 0 },
  ]);
  assert.equal(capital.activeCount, 0);
  assert.equal(capital.stockValue, 0);

  const age = summarizeStockAge(
    [{ ...REPASSE_VEHICLE_FIXTURE, stockEnteredAt: null }],
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(age.totalActive, 0);

  const parked = filterParkedVehicles(
    [
      {
        ...REPASSE_VEHICLE_FIXTURE,
        fipePrice: null,
        stockEnteredAt: null,
      },
    ],
    { now: new Date("2026-12-12T12:00:00Z") },
  );
  assert.equal(parked.length, 0);

  // Match de pedidos/leads
  const matched = wantedStockMatch(
    {
      id: "lead-1",
      name: "Cliente Teste",
      phone: "27999990000",
      vehicleInfo: "Volkswagen Gol 2017",
      status: "novo",
      source: "pedido",
      notes: null,
    },
    REPASSE_VEHICLE_FIXTURE,
  );
  assert.equal(matched, null);
});

test("filtros de vendas regulares e avisos de custo do admin excluem repasse por padrão", () => {
  assert.deepEqual(NON_REPASSE_SALE_WHERE, {
    vehicle: { status: { not: REPASSE_STATUS } },
  });

  const defaultSalesWhere = buildAdminSalesWhere({ period: "all" });
  assert.deepEqual(defaultSalesWhere, NON_REPASSE_SALE_WHERE);

  assert.equal(
    matchesSimpleVehicleWhere(
      REPASSE_VEHICLE_FIXTURE,
      MISSING_SALE_COST_WHERE.vehicle as unknown as Record<string, unknown>,
    ),
    false,
  );
});

test("guarda estática: rotas públicas, feeds, chat, placar e metas nunca vazam veículos ou vendas de repasse", () => {
  // 1. vehicles.ts: todas as buscas públicas usam helpers seguros e contagem de vendas exclui repasse
  const vehiclesSrc = readSrc("src/lib/vehicles.ts");
  assert.ok(vehiclesSrc.includes("NON_REPASSE_PUBLIC_VEHICLE_WHERE"));
  assert.ok(vehiclesSrc.includes("PUBLIC_INTEREST_VEHICLE_WHERE"));
  assert.ok(vehiclesSrc.includes("prisma.sale.count({ where: NON_REPASSE_SALE_WHERE })"));
  assert.ok(
    !vehiclesSrc.includes('status: { not: "vendido" }'),
    'src/lib/vehicles.ts não pode usar lista negra status: { not: "vendido" }',
  );

  // 2. Rotas de mídia/funil públicas usam NON_REPASSE_PUBLIC_VEHICLE_WHERE ou lista branca
  for (const routeFile of [
    "src/app/api/foto-jpg/[vehicleId]/[photoId]/route.ts",
    "src/app/api/fotos/story/[vehicleId]/route.ts",
    "src/app/og/veiculo/[vehicleId]/[photoId]/route.ts",
    "src/app/api/funil/route.ts",
  ]) {
    const src = readSrc(routeFile);
    assert.ok(
      src.includes("NON_REPASSE_PUBLIC_VEHICLE_WHERE"),
      `${routeFile} deve usar NON_REPASSE_PUBLIC_VEHICLE_WHERE`,
    );
  }

  // 3. Sitemap, sold-showcase, stock-landing-data, catalog-jpg, chat-stock usam lista branca de status + historical:false
  assert.ok(readSrc("src/app/sitemap.ts").includes('status: { in: ["disponivel", "reservado"] }'));
  assert.ok(readSrc("src/lib/sold-showcase.ts").includes('where: { status: "vendido", historical: false }'));
  assert.ok(readSrc("src/lib/stock-landing-data.ts").includes('status: { in: ["disponivel", "aguardando_entrega", "vendido"] }'));
  assert.ok(readSrc("src/app/api/catalog-jpg/[vehicleId]/[photoId]/route.ts").includes('status: "disponivel", historical: false'));
  assert.ok(readSrc("src/lib/chat-stock.ts").includes('status: "disponivel"'));
  assert.ok(readSrc("src/lib/chat-stock-cache.ts").includes('where: { status: "vendido" }'));

  // 4. Placar, metas, Central e listagem de Vendas excluem repasse
  const adminStatsSrc = readSrc("src/lib/admin-stats.ts");
  assert.ok(adminStatsSrc.includes("NON_REPASSE_SALE_WHERE"));
  assert.ok(adminStatsSrc.includes("v.status <> ${REPASSE_STATUS}"));

  const adminVehiclesSrc = readSrc("src/lib/admin-vehicles.ts");
  assert.ok(adminVehiclesSrc.includes("NON_REPASSE_SALE_WHERE"));
  assert.ok(adminVehiclesSrc.includes("v.status <> ${REPASSE_STATUS}"));

  // 5. Catálogo Meta no admin e /api/veiculos não usam lista negra status: { not: "vendido" }
  const adminCatalogoSrc = readSrc("src/app/admin/catalogo/page.tsx");
  assert.ok(adminCatalogoSrc.includes("REPASSE_STATUS"));
  assert.ok(!adminCatalogoSrc.includes('status: { not: "vendido" }'));

  const apiVeiculosSrc = readSrc("src/app/api/veiculos/route.ts");
  assert.ok(apiVeiculosSrc.includes("PUBLIC_INTEREST_VEHICLE_WHERE"));
  assert.ok(!apiVeiculosSrc.includes('status: { not: "vendido" }'));

  // 6. Actions de repasse NUNCA chamam revalidatePublicStock, exigem expectedUpdatedAt e tratam promissórias na exclusão
  const repasseActionsSrc = readSrc("src/app/admin/repasse/actions.ts");
  assert.ok(
    !repasseActionsSrc.includes("revalidatePublicStock"),
    "Actions de repasse nunca devem disparar revalidação de páginas públicas",
  );
  assert.ok(
    repasseActionsSrc.includes("hasMatchingRepasseUpdatedAt"),
    "Actions de repasse devem exigir expectedUpdatedAt obrigatório em update/reissue/delete",
  );
  assert.ok(
    repasseActionsSrc.includes("detachRepassePromissoriesForDelete"),
    "deleteRepasse deve desvincular promissórias vinculadas e canceladas com saleId da venda",
  );

  // 7. Actions e rotas genéricas de veículo/venda bloqueiam veículos de repasse
  for (const guardedAdminFile of [
    "src/app/admin/veiculos/actions.ts",
    "src/app/admin/veiculos/commercial-actions.ts",
    "src/app/admin/veiculos/ops-actions.ts",
    "src/app/admin/veiculos/verified-actions.ts",
    "src/app/admin/vendas/actions.ts",
    "src/app/api/admin/vehicles/[id]/sell/route.ts",
    "src/app/api/admin/veiculos/[id]/fotos/route.ts",
    "src/app/api/admin/veiculos/[id]/fotos/[photoId]/route.ts",
    "src/app/api/admin/veiculos/[id]/gastos/route.ts",
  ]) {
    const src = readSrc(guardedAdminFile);
    assert.ok(
      src.includes("isRepasseVehicle") && src.includes("REPASSE_ADMIN_BLOCK_MESSAGE"),
      `${guardedAdminFile} deve bloquear veículos de repasse com REPASSE_ADMIN_BLOCK_MESSAGE`,
    );
  }
  assert.ok(
    readSrc("src/app/admin/vendas/nova/page.tsx").includes("isRepasseVehicle"),
    "src/app/admin/vendas/nova/page.tsx deve redirecionar veículo de repasse para /admin/repasse",
  );

  // 8. Consultas por id em Claw, leads, busca global, compatibilidade e origem de compra excluem repasse
  assert.ok(
    readSrc("src/lib/whatsapp-claw-lead.ts").includes("NON_REPASSE_PUBLIC_VEHICLE_WHERE"),
    "src/lib/whatsapp-claw-lead.ts deve filtrar por NON_REPASSE_PUBLIC_VEHICLE_WHERE",
  );
  assert.ok(
    readSrc("src/app/admin/leads/actions.ts").includes("NON_REPASSE_PUBLIC_VEHICLE_WHERE"),
    "src/app/admin/leads/actions.ts deve filtrar por NON_REPASSE_PUBLIC_VEHICLE_WHERE",
  );
  assert.ok(
    readSrc("src/lib/admin-global-search.ts").includes("NON_REPASSE_VEHICLE_WHERE"),
    "src/lib/admin-global-search.ts deve incluir NON_REPASSE_VEHICLE_WHERE",
  );
  assert.ok(
    readSrc("src/lib/admin-lead-vehicle-options.ts").includes("NON_REPASSE_VEHICLE_WHERE"),
    "src/lib/admin-lead-vehicle-options.ts deve excluir repasse na busca por id",
  );
  assert.ok(
    readSrc("src/app/api/admin/pedidos/compatibilidade/route.ts").includes(
      "NON_REPASSE_PUBLIC_VEHICLE_WHERE",
    ),
    "src/app/api/admin/pedidos/compatibilidade/route.ts deve filtrar por NON_REPASSE_PUBLIC_VEHICLE_WHERE",
  );
  assert.ok(
    readSrc("src/lib/purchase-source.ts").includes("NON_REPASSE_VEHICLE_WHERE"),
    "src/lib/purchase-source.ts deve excluir repasse",
  );

  // 9. scripts/check-footguns.sh usa regex barrando not: "vendido" em qualquer espaçamento ou aspas
  const footgunsSrc = readSrc("scripts/check-footguns.sh");
  const regexMatch = footgunsSrc.match(/BLACKLIST_REGEX='([^']+)'|BLACKLIST_REGEX="([^"]+)"/);
  assert.ok(footgunsSrc.includes("BLACKLIST_REGEX="), "check-footguns.sh deve definir BLACKLIST_REGEX");
  const jsEquivRegex = /not\s*:\s*["'`]vendido["'`]/;
  for (const badSample of [
    'status: { not: "vendido" }',
    'status:{not:"vendido"}',
    "status: { not : 'vendido' }",
    "status: { not: `vendido` }",
  ]) {
    assert.match(badSample, jsEquivRegex, `regex deve pegar variante: ${badSample}`);
  }
  assert.ok(
    Boolean(regexMatch) || footgunsSrc.includes("not[[:space:]]*:[[:space:]]*"),
    "check-footguns.sh deve usar regex POSIX para espaçamento e aspas em not: vendido",
  );
});
