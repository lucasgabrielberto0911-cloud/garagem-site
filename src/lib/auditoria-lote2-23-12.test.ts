import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { VehicleCard } from "@/components/site/VehicleCard";
import { VehicleConditions } from "@/components/site/VehicleConditions";
import { VehicleMobileBlocks } from "@/components/site/VehicleMobileDossier";
import { VehicleTrustNotes } from "@/components/site/VehicleTrustNotes";
import { BUYING_GUIDES } from "@/lib/buying-guides";
import { shouldLoadMetaPixel, writeStoredConsent } from "@/lib/consent";
import { FavoritesProvider } from "@/lib/favorites";
import { buildLlmsFullTxt } from "@/lib/llms-txt";
import { publicCardFacts } from "@/lib/public-card-facts";
import { SEO_GUIDES } from "@/lib/seo-guides";
import { HOME_SEO_DESCRIPTION } from "@/lib/seo-local";
import { site } from "@/lib/site";
import type { VehicleCardRecord } from "@/lib/stock-query";
import {
  DEFAULT_VEHICLE_CONDITIONS,
  STORE_INSPECTION_BODY,
  STORE_INSPECTION_BODY_ELECTRIC,
  STORE_WARRANTY_ELECTRIC,
  adaptVehicleConditionsForVehicle,
  isElectricVehicle,
  publicStoreInspectionText,
  vehicleWarrantyNote,
} from "@/lib/vehicle-conditions";
import { formatFuelLabel } from "@/lib/vehicle-display";
import { buildVehicleMarkdown } from "@/lib/vehicle-markdown";
import {
  buildInstagramPromo,
  buildMarketplacePromo,
  buildWhatsAppPromo,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";
import { buildVehiclePublicSpecs } from "@/lib/vehicle-specs";

const readRepo = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("elétricos: detecção não confunde acessórios elétricos nem híbridos/flex", () => {
  assert.equal(isElectricVehicle({ fuel: "Elétrico" }), true);
  assert.equal(isElectricVehicle({ fuel: "eletrico" }), true);
  assert.equal(isElectricVehicle({ fuel: null, version: "GL ELETRICO" }), true);
  assert.equal(isElectricVehicle({ fuel: "Flex", version: "GL" }), false);
  assert.equal(isElectricVehicle({ fuel: "Híbrido", version: "Electric" }), false);
  assert.equal(
    isElectricVehicle({ fuel: null, version: "1.0 com direção elétrica e vidros elétricos" }),
    false,
  );
});

test("elétricos: ficha, garantias, condições, kit, markdown e llms-full sem óleo nem motor e câmbio", () => {
  assert.equal(publicStoreInspectionText(null, { electric: true }), STORE_INSPECTION_BODY_ELECTRIC);
  assert.equal(
    publicStoreInspectionText(STORE_INSPECTION_BODY, { electric: true }),
    STORE_INSPECTION_BODY_ELECTRIC,
  );
  assert.equal(vehicleWarrantyNote(null, { electric: true }), STORE_WARRANTY_ELECTRIC.title);

  const adapted = adaptVehicleConditionsForVehicle(DEFAULT_VEHICLE_CONDITIONS, { electric: true });
  assert.doesNotMatch(JSON.stringify(adapted), /óleo|oleo|motor e câmbio/i);

  const desktopConditions = renderToStaticMarkup(
    createElement(VehicleConditions, {
      conditions: DEFAULT_VEHICLE_CONDITIONS,
      electric: true,
    }),
  );
  assert.doesNotMatch(desktopConditions, /óleo|oleo|motor e câmbio/i);
  assert.match(desktopConditions, /conjunto elétrico|bateria de tração/i);

  const trust = renderToStaticMarkup(
    createElement(VehicleTrustNotes, { warranty: null, electric: true }),
  );
  assert.doesNotMatch(trust, /óleo|oleo|motor e câmbio/i);
  assert.match(trust, /conjunto elétrico/i);

  const mobileBlocks = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleMobileBlocks, {
        hours: site.hours,
        fullLabel: "BYD Dolphin Mini GL 2026",
        path: "/estoque/byd-dolphin-mini-gl-2026-cmtest0001",
        sold: false,
        price: 109900,
        yearModel: 2026,
        make: "BYD",
        model: "Dolphin Mini",
        vehicleId: "cmtest0001",
        accessories: [],
        specs: buildVehiclePublicSpecs({
          category: "carro",
          year: 2025,
          yearModel: 2026,
          km: 6600,
          fuel: "Elétrico",
          transmission: "Automático",
          color: "Branco",
        }),
        conditions: DEFAULT_VEHICLE_CONDITIONS,
        electric: true,
      }),
    ),
  );
  assert.doesNotMatch(mobileBlocks, /óleo|oleo|motor e câmbio/i);
  assert.match(mobileBlocks, /bateria de tração/i);

  const promoVehicle = {
    id: "cmbyddolphin0000000000001",
    category: "carro",
    brand: "BYD",
    model: "Dolphin Mini",
    version: "GL ELETRICO",
    year: 2025,
    yearModel: 2026,
    km: 6600,
    price: 109900,
    fuel: "Elétrico",
    transmission: "Automático",
    color: "Branco",
    status: "disponivel",
    accessories: [] as string[],
  } satisfies PromoVehicle;
  for (const text of [
    buildWhatsAppPromo(promoVehicle),
    buildInstagramPromo(promoVehicle),
    buildMarketplacePromo(promoVehicle),
  ]) {
    assert.match(text, /conjunto elétrico/i);
    assert.doesNotMatch(text, /óleo|oleo|motor e câmbio/i);
  }

  const md = buildVehicleMarkdown({
    ...promoVehicle,
    engine: "Motor elétrico",
    doors: 4,
    warranty: null,
  });
  assert.match(md, /conjunto elétrico/i);
  assert.doesNotMatch(md, /motor e câmbio/i);

  const llms = buildLlmsFullTxt({
    siteConfig: site,
    vehicles: [
      {
        ...promoVehicle,
        warranty: null,
      },
    ],
    faqs: [],
  });
  const bydLine = llms.split("\n").find((line) => line.includes("BYD Dolphin Mini")) ?? "";
  assert.ok(bydLine, "linha do BYD Dolphin Mini presente no llms-full.txt");
  assert.match(bydLine, /conjunto elétrico/i);
  assert.doesNotMatch(bydLine, /motor e câmbio/i);
});

test("cards: selos não vazam no nome acessível e câmbio/combustível batem com a ficha", () => {
  const cases: Array<{
    vehicle: VehicleCardRecord;
    showDestaque?: boolean;
    forbidden: RegExp;
    expectedGearFuel: string;
  }> = [
    {
      vehicle: {
        id: "cmbiz0001",
        category: "moto",
        brand: "Honda",
        model: "Biz",
        version: "125I EX",
        yearModel: 2026,
        km: 5500,
        price: 17900,
        fuel: "flex",
        transmission: "Manual",
        color: "Branco",
        status: "disponivel",
        featured: false,
        createdAt: new Date(),
        photos: [{ url: "/fotos/biz.webp", thumbnailUrl: null }],
      },
      forbidden: /Honda\s+Novo|Novo\s+Biz/i,
      expectedGearFuel: "Manual · Flex",
    },
    {
      vehicle: {
        id: "cmhb200001",
        category: "carro",
        brand: "Hyundai",
        model: "HB20",
        version: "Evolution 1.0",
        yearModel: 2022,
        km: 68450,
        price: 61900,
        fuel: "Flex",
        transmission: "Manual",
        color: "Prata",
        status: "disponivel",
        featured: false,
        priceDrop: 3000,
        createdAt: new Date("2025-01-01"),
        photos: [{ url: "/fotos/hb20.webp", thumbnailUrl: null }],
      },
      forbidden: /Hyundai\s+Baixou|Baixou\s+HB20/i,
      expectedGearFuel: "Manual · Flex",
    },
    {
      vehicle: {
        id: "cmkicks001",
        category: "carro",
        brand: "Nissan",
        model: "Kicks",
        version: "SL 1.6 Flex Start XTRONIC",
        yearModel: 2019,
        km: 78000,
        price: 86900,
        fuel: "Flex",
        transmission: "Automático",
        color: "Branco",
        status: "disponivel",
        featured: true,
        createdAt: new Date("2025-01-01"),
        photos: [{ url: "/fotos/kicks.webp", thumbnailUrl: null }],
      },
      showDestaque: true,
      forbidden: /Nissan\s+Destaque|Destaque\s+Kicks/i,
      expectedGearFuel: "Automático · Flex",
    },
  ];

  for (const { vehicle, showDestaque, forbidden, expectedGearFuel } of cases) {
    const html = renderToStaticMarkup(
      createElement(
        FavoritesProvider,
        null,
        createElement(VehicleCard, { vehicle, showDestaque }),
      ),
    );
    const linkTag = html.match(/<a[^>]*data-stock-card=""[^>]*>/)?.[0] ?? "";
    assert.ok(linkTag, "card deve ter link principal");
    assert.doesNotMatch(linkTag, /aria-label=/);
    assert.match(html, /class="listing-card-badges[^"]*"[^>]*aria-hidden="true"/);
    assert.ok(html.indexOf("<h2") < html.indexOf("listing-card-badges"));
    const mainInner = html.match(/<a[^>]*data-stock-card=""[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? "";
    // Remove bloco de selos aria-hidden e tags HTML para simular o nome acessível natural do link.
    const accessibleText = mainInner
      .replace(/<div class="listing-card-badges[^"]*"[^>]*aria-hidden="true">[\s\S]*?<\/div>/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    assert.ok(accessibleText.includes(vehicle.brand));
    assert.ok(accessibleText.includes(vehicle.model));
    assert.doesNotMatch(accessibleText, forbidden);
    assert.doesNotMatch(accessibleText, /\b(?:Novo|Baixou|Destaque)\b/i);
    assert.ok(html.includes(expectedGearFuel), `${expectedGearFuel} deve aparecer no card`);

    const card = publicCardFacts(vehicle);
    const specs = buildVehiclePublicSpecs({
      category: vehicle.category ?? "carro",
      year: vehicle.yearModel,
      yearModel: vehicle.yearModel,
      km: vehicle.km,
      fuel: vehicle.fuel ?? "",
      transmission: vehicle.transmission,
      color: vehicle.color,
    });
    assert.equal(
      card.facts.find((f) => f.label === "Combustível")?.value,
      specs.find((s) => s.label === "Combustível")?.value,
    );
    assert.equal(
      formatFuelLabel(vehicle.fuel),
      specs.find((s) => s.label === "Combustível")?.value,
    );
  }
});

test("privacidade e cookies: essential revoga fbq, limpa garagem_ad_visit e /privacidade detalha /vender e WhatsApp", () => {
  assert.equal(shouldLoadMetaPixel("essential", "?fbclid=abc", true), false);
  assert.equal(shouldLoadMetaPixel("essential", "?utm_source=meta", false), false);

  const g = globalThis as unknown as {
    window?: unknown;
    document?: unknown;
  };
  const prevWindow = g.window;
  const prevDoc = g.document;
  const removedKeys: string[] = [];
  const fbqCalls: unknown[][] = [];
  const stored = new Map<string, string>();
  try {
    g.window = {
      localStorage: {
        setItem: (k: string, v: string) => stored.set(k, v),
        getItem: (k: string) => stored.get(k) ?? null,
      },
      sessionStorage: {
        removeItem: (k: string) => removedKeys.push(k),
      },
      fbq: (...args: unknown[]) => fbqCalls.push(args),
      dispatchEvent: () => true,
    };
    g.document = { documentElement: { dataset: {} } };
    writeStoredConsent("essential");
    assert.equal(stored.get("garagem_consent"), "essential");
    assert.ok(removedKeys.includes("garagem_ad_visit"));
    assert.deepEqual(fbqCalls, [["consent", "revoke"]]);
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  }

  const privacidade = readRepo("src/app/(site)/privacidade/page.tsx");
  assert.match(privacidade, /placa e fotos/i);
  assert.match(privacidade, /\/vender/);
  assert.match(privacidade, /WhatsApp/);
  assert.match(privacidade, /Só o essencial/);
  assert.doesNotMatch(privacidade, /mesmo se a escolha salva for só o essencial/i);
});

test("SEO técnico: meta descriptions únicas em páginas e guias e H1 único em /seminovos", () => {
  const seen = new Set<string>([HOME_SEO_DESCRIPTION]);
  const checkUnique = (label: string, text: string) => {
    const normalized = text.replace(/\s+/g, " ").trim();
    assert.ok(normalized.length >= 90, `${label} muito curta (${normalized.length}): ${normalized}`);
    assert.equal(seen.has(normalized), false, `description duplicada em ${label}: ${normalized}`);
    seen.add(normalized);
  };

  for (const guide of BUYING_GUIDES) {
    checkUnique(`/guias/${guide.slug}`, guide.description);
  }
  for (const guide of SEO_GUIDES) {
    checkUnique(`/guia/${guide.slug}`, guide.description);
  }

  for (const file of [
    "src/app/(site)/vendidos/page.tsx",
    "src/app/(site)/modelos/page.tsx",
    "src/app/(site)/privacidade/page.tsx",
  ]) {
    const src = readRepo(file);
    assert.match(src, /description:\s*\n?\s*"([^"]+)"/, file);
    const match = src.match(/description:\s*\n?\s*"([^"]+)"/);
    if (match) checkUnique(file, match[1]);
  }

  // /vendidos continua só com fotos (sem vídeos).
  assert.doesNotMatch(readRepo("src/app/(site)/vendidos/page.tsx"), /videos?\b/i);

  for (const file of [
    "src/app/(site)/seminovos/page.tsx",
    "src/app/(site)/seminovos/[cidade]/page.tsx",
  ]) {
    const src = readRepo(file);
    assert.equal((src.match(/<PageHeader\b/g) ?? []).length, 1, `${file} deve ter 1 PageHeader`);
    assert.equal((src.match(/<h1\b/g) ?? []).length, 0, `${file} não deve ter h1 extra`);
  }
});
