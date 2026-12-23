import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { HomeRecentDeliveriesStrip } from "@/components/site/RecentDeliveries";
import { VehicleConditions } from "@/components/site/VehicleConditions";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import {
  VehicleMobileBlocks,
  VehicleMobileSummary,
} from "@/components/site/VehicleMobileDossier";
import { VehicleTrustNotes } from "@/components/site/VehicleTrustNotes";
import { FavoritesProvider } from "@/lib/favorites";
import { mergeConditions } from "@/lib/site-content";
import { site } from "@/lib/site";
import {
  STOCK_PRIORITY_COUNT,
  type VehicleCardRecord,
} from "@/lib/stock-query";
import {
  DEFAULT_VEHICLE_CONDITIONS,
  neutralizeVehicleCopy,
  vehicleWarrantyNote,
} from "@/lib/vehicle-conditions";
import {
  getRecentDeliveriesManifest,
  RECENT_DELIVERIES_HOME_MAX_WIDTH,
} from "@/lib/vendidos-recentes";

const readRepo = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("garantia de motos troca 'carros' por 'veículos' e neutraliza formas singulares na moto", () => {
  assert.equal(
    neutralizeVehicleCopy("Garantia de 3 meses para carros do estoque."),
    "Garantia de 3 meses para veículos do estoque.",
  );
  assert.equal(
    neutralizeVehicleCopy("Carros revisados com garantia.", { isMoto: true }),
    "Veículos revisados com garantia.",
  );
  assert.equal(
    neutralizeVehicleCopy("Garantia deste carro por 3 meses.", { isMoto: true }),
    "Garantia deste veículo por 3 meses.",
  );
  assert.equal(
    vehicleWarrantyNote("3 meses neste carro", { isMoto: true }),
    "Garantia deste veículo: 3 meses neste veículo",
  );

  const merged = mergeConditions(
    "Garantia de 3 meses para carros",
    "Cobertura para todos os carros da loja.",
    [
      {
        label: "Garantia",
        text: "Garantia comercial de 3 meses para carros seminovos.",
      },
    ],
  );
  assert.doesNotMatch(JSON.stringify(merged), /\bcarros\b/i);
  assert.match(merged.title, /veículos/i);
  assert.match(merged.intro, /veículos/i);
  assert.match(merged.items[0]?.text ?? "", /veículos/i);

  const conditionsWithCarros = {
    ...DEFAULT_VEHICLE_CONDITIONS,
    title: "Garantia de 3 meses para carros",
    intro: "Cobertura válida para carros e deste carro.",
    items: [
      {
        label: "Garantia",
        text: "Garantia comercial de 3 meses para carros do estoque.",
      },
    ],
  };
  const desktopHtml = renderToStaticMarkup(
    createElement(VehicleConditions, {
      conditions: conditionsWithCarros,
      vehicleWarranty: "3 meses neste carro",
      isMoto: true,
    }),
  );
  assert.doesNotMatch(desktopHtml, /\bcarros?\b/i);

  const trustHtml = renderToStaticMarkup(
    createElement(VehicleTrustNotes, {
      warranty: "3 meses deste carro",
      isMoto: true,
    }),
  );
  assert.doesNotMatch(trustHtml, /\bcarros?\b/i);

  const mobileBlocksHtml = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleMobileBlocks, {
        hours: site.hours,
        fullLabel: "Honda CG 160 Start 2024",
        path: "/estoque/honda-cg-160-start-2024-cmmoto001",
        sold: false,
        price: 15900,
        yearModel: 2024,
        make: "Honda",
        model: "CG 160 Start",
        vehicleId: "cmmoto001",
        accessories: [],
        specs: [],
        conditions: conditionsWithCarros,
        warranty: "3 meses neste carro",
        isMoto: true,
      }),
    ),
  );
  const warrantySection = mobileBlocksHtml.slice(
    mobileBlocksHtml.indexOf("data-vistoria-garantia"),
  );
  assert.doesNotMatch(warrantySection.split("</details>")[0] ?? "", /\bcarros?\b/i);
});

test("ficha mobile: H1 em 22-24px com versão completa + ano e preço + km visíveis no topo", () => {
  const pageSrc = readRepo("src/app/(vehicle)/estoque/[id]/page.tsx");
  assert.match(pageSrc, /min-\[360px\]:text-\[1\.375rem\]/);
  assert.match(pageSrc, /sm:text-\[1\.5rem\]/);
  assert.match(pageSrc, /const h1Title =/);
  assert.match(pageSrc, /data-ficha-top-km=""/);

  const summaryHtml = renderToStaticMarkup(
    createElement(VehicleMobileSummary, {
      title: "Honda Civic",
      version: "LXR 2.0 FlexOne",
      yearLabel: "2014/2015",
      price: 74900,
      sold: false,
      facts: [
        { label: "Ano", value: "2014/2015" },
        { label: "KM", value: "106.000" },
        { label: "Câmbio", value: "Automático" },
        { label: "Combustível", value: "Flex" },
      ],
    }),
  );
  const h1Match = summaryHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(h1Match);
  assert.match(h1Match[0], /min-\[360px\]:text-\[1\.375rem\]/);
  assert.match(h1Match[0], /sm:text-\[1\.5rem\]/);
  assert.match(h1Match[1], /Honda Civic LXR 2\.0 FlexOne/);
  assert.match(h1Match[1], /2014\/2015/);
  assert.match(summaryHtml, /data-ficha-price=""/);
  assert.match(summaryHtml, /data-ficha-top-km=""/);
  assert.match(summaryHtml, /106\.000 km/);
});

test("performance mobile: /estoque carrega só 4 eager e galeria da ficha evita preload redundante", () => {
  assert.equal(STOCK_PRIORITY_COUNT, 4);
  const vehicles: VehicleCardRecord[] = Array.from({ length: 8 }, (_, idx) => ({
    id: `cmperf${idx}`,
    category: "carro",
    brand: "Honda",
    model: "Civic",
    version: `LX ${idx}`,
    yearModel: 2020,
    km: 40000,
    price: 80000,
    transmission: "Automático",
    fuel: "Flex",
    status: "disponivel",
    featured: false,
    color: "Prata",
    createdAt: new Date("2025-01-01"),
    photos: [{ url: `/fotos/car-${idx}.webp`, thumbnailUrl: null }],
  }));
  const gridHtml = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleGrid, { vehicles, priorityCount: STOCK_PRIORITY_COUNT }),
    ),
  );
  const eagerCount = (gridHtml.match(/loading="eager"/g) ?? []).length;
  const lazyCount = (gridHtml.match(/loading="lazy"/g) ?? []).length;
  assert.equal(eagerCount, 4);
  assert.equal(lazyCount, 4);

  const gallerySrc = readRepo("src/components/site/VehicleGallery.tsx");
  assert.match(gallerySrc, /preloadImage=\{index === 0 \? false : undefined\}/);
  assert.match(gallerySrc, /eager=\{index === active\}/);
  assert.doesNotMatch(gallerySrc, /\[0,\s*1,\s*2\]/);
  assert.doesNotMatch(gallerySrc, /active === 0 && index === 2/);
});

test("home entregas recentes: serve variantes <=480w e mantém videosLive false", () => {
  const manifest = getRecentDeliveriesManifest();
  assert.equal(manifest.videosLive, false);
  assert.equal(RECENT_DELIVERIES_HOME_MAX_WIDTH, 480);

  const homeHtml = renderToStaticMarkup(createElement(HomeRecentDeliveriesStrip));
  const imgs = [...homeHtml.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(imgs.length > 0);
  for (const img of imgs) {
    assert.match(img, /src="[^"]*-480\.webp"/);
    assert.doesNotMatch(img, /-800\.webp|-1200\.webp|-900\.webp|-960\.webp|-720\.webp/);
  }
});

test("acessibilidade mobile: piso de 12px na home e alvo de toque 44px no checkbox de autorização", () => {
  for (const file of [
    "src/app/(catalog)/page.tsx",
    "src/components/site/ui.tsx",
    "src/components/site/FavoritesLink.tsx",
    "src/components/site/SiteFooter.tsx",
  ]) {
    const src = readRepo(file);
    assert.doesNotMatch(src, /text-\[(?:9|10|11)px\]/, `${file} não deve ter texto < 12px`);
  }

  const formSrc = readRepo("src/components/site/MissingModelForm.tsx");
  assert.match(formSrc, /h-11 w-11 shrink-0/);
  assert.match(formSrc, /peer absolute inset-0 h-11 w-11/);
});
