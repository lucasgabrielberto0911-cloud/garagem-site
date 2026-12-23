import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import sharp from "sharp";
import { VehicleCard } from "@/components/site/VehicleCard";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import { FavoritesProvider } from "@/lib/favorites";
import {
  MAX_LQIP_MEMORY_ENTRIES,
  attachCachedPhotoLqip,
  clearPhotoLqipMemoryCacheForTests,
  isAllowedLqipUrl,
  isValidLqipDataUri,
  photoLqipMemoryCacheSizeForTests,
  setCachedPhotoLqip,
} from "@/lib/photo-lqip-cache";
import {
  DEFAULT_LQIP_TIMEOUT_MS,
  FIRST_PAINT_LQIP_TIMEOUT_MS,
  enrichFirstPaintVehiclesWithLqip,
  enrichVehiclesWithLqip,
  generatePhotoLqip,
  getPhotoLqip,
  lqipFromImageBuffer,
} from "@/lib/photo-lqip";
import {
  PHOTO_BLOB_ORIGIN,
  PHOTO_R2_ORIGIN,
  PHOTO_STORAGE_ORIGIN,
  publicPhotoR2Origin,
} from "@/lib/public-photo-url";
import {
  CARD_SIZES,
  HOME_PRIORITY_COUNT,
  STOCK_PRIORITY_COUNT,
  cardImageLoadingPlan,
  type VehicleCardRecord,
} from "@/lib/stock-query";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(srcRoot, "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

function makeVehicle(index: number, lqip?: string | null): VehicleCardRecord {
  const key = `179000000000${index}-carro-${index}`;
  return {
    id: `clqip000000000000000000${index}`,
    brand: "Honda",
    model: `Civic ${index}`,
    version: "LXR 2.0",
    yearModel: 2020,
    km: 55000,
    price: 74900,
    transmission: "Automático",
    fuel: "Flex",
    status: "disponivel",
    featured: index === 0,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    photos: [
      {
        url: `${PHOTO_R2_ORIGIN}/${key}.webp`,
        thumbnailUrl: `${PHOTO_R2_ORIGIN}/${key}-card.webp`,
        ...(lqip !== undefined ? { lqip } : {}),
      },
    ],
  };
}

async function sampleWebpBuffer(): Promise<Buffer> {
  // Gera imagem sintética colorida 480×360 (mesmo porte da miniatura real).
  const width = 480;
  const height = 360;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      raw[idx] = Math.round((x / width) * 200);
      raw[idx + 1] = Math.round((y / height) * 140);
      raw[idx + 2] = 90;
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).webp({ quality: 78 }).toBuffer();
}

test("isAllowedLqipUrl aceita apenas R2 da loja, Blob e bucket público veiculos", () => {
  assert.equal(isAllowedLqipUrl(`${PHOTO_R2_ORIGIN}/1790-foto-card.webp`), true);
  assert.equal(isAllowedLqipUrl(`${PHOTO_BLOB_ORIGIN}/estoque/foto-card.webp`), true);
  assert.equal(
    isAllowedLqipUrl(`${PHOTO_STORAGE_ORIGIN}/storage/v1/object/public/veiculos/foto-card.webp`),
    true,
  );

  // Hosts externos, HTTP, SSRF, credenciais, query string, path traversal e bucket privado são recusados.
  for (const blocked of [
    "http://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/foto.webp",
    "https://evil.example/foto.webp",
    "https://127.0.0.1/foto.webp",
    "https://169.254.169.254/latest/meta-data/",
    "https://pub-outro-host-desconhecido.r2.dev/foto.webp",
    `${PHOTO_R2_ORIGIN}:8443/foto.webp`,
    `${PHOTO_R2_ORIGIN}/foto.webp?download=1`,
    `${PHOTO_R2_ORIGIN}/foto.webp#hash`,
    `${PHOTO_R2_ORIGIN}/../segredo.webp`,
    `${PHOTO_STORAGE_ORIGIN}/storage/v1/object/public/documentos/cnh.jpg`,
    `${PHOTO_STORAGE_ORIGIN}/storage/v1/render/image/public/veiculos/foto.webp?width=480`,
    "https://user:pass@pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/foto.webp",
    "",
    null,
  ]) {
    assert.equal(isAllowedLqipUrl(blocked), false, String(blocked));
  }

  const prevR2 = process.env.R2_PUBLIC_URL;
  try {
    process.env.R2_PUBLIC_URL = "https://fotos.suagaragem.net";
    assert.equal(publicPhotoR2Origin(), "https://fotos.suagaragem.net");
    assert.equal(isAllowedLqipUrl("https://fotos.suagaragem.net/1790-foto-card.webp"), true);
    assert.equal(isAllowedLqipUrl(`${PHOTO_R2_ORIGIN}/1790-foto-card.webp`), true);
  } finally {
    if (prevR2 === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = prevR2;
  }
});

test("generatePhotoLqip gera WebP 16x12 leve, usa cache em memória e cai em undefined em falha/timeout", async () => {
  clearPhotoLqipMemoryCacheForTests();
  const sample = await sampleWebpBuffer();
  const url = `${PHOTO_R2_ORIGIN}/1790028541547-teste-card.webp`;
  let calls = 0;

  const okFetcher: typeof fetch = async () => {
    calls += 1;
    return new Response(new Uint8Array(sample), {
      status: 200,
      headers: { "Content-Type": "image/webp" },
    });
  };

  const first = await generatePhotoLqip(url, { fetcher: okFetcher });
  assert.ok(first, "deve gerar data URI");
  assert.equal(isValidLqipDataUri(first), true);
  assert.match(first, /^data:image\/webp;base64,/);
  assert.ok(first.length < 600, `LQIP deve ser compacto (obtido ${first.length} chars)`);

  // Segunda chamada usa o cache em memória sem novo fetch.
  const second = await generatePhotoLqip(url, { fetcher: okFetcher });
  assert.equal(second, first);
  assert.equal(calls, 1);

  // Fixture do repo também gera LQIP compacto (~150–400 bytes).
  const fixtureBytes = readFileSync(join(repoRoot, "public/branding/placeholder-car.png"));
  const fixtureLqip = await lqipFromImageBuffer(fixtureBytes);
  assert.equal(isValidLqipDataUri(fixtureLqip), true);
  assert.ok(fixtureLqip.length < 600);

  // Host proibido nem chama o fetcher.
  let forbiddenCalls = 0;
  const blocked = await generatePhotoLqip("https://evil.example/foto.webp", {
    fetcher: async () => {
      forbiddenCalls += 1;
      return new Response(new Uint8Array(sample), { status: 200 });
    },
  });
  assert.equal(blocked, undefined);
  assert.equal(forbiddenCalls, 0);

  // Timeout curto retorna undefined sem lançar erro.
  const timedOutUrl = `${PHOTO_R2_ORIGIN}/1790028541547-lento-card.webp`;
  const timedOut = await generatePhotoLqip(timedOutUrl, {
    timeoutMs: 60,
    fetcher: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  });
  assert.equal(timedOut, undefined);

  // HTTP 500 e Content-Type inválido retornam undefined.
  const failed = await generatePhotoLqip(`${PHOTO_R2_ORIGIN}/1790028541547-erro-card.webp`, {
    fetcher: async () => new Response("erro", { status: 500, headers: { "Content-Type": "text/plain" } }),
  });
  assert.equal(failed, undefined);

  const wrongType = await generatePhotoLqip(`${PHOTO_R2_ORIGIN}/1790028541547-html-card.webp`, {
    fetcher: async () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } }),
  });
  assert.equal(wrongType, undefined);

  clearPhotoLqipMemoryCacheForTests();
});

test("cache em memória respeita o teto MAX_LQIP_MEMORY_ENTRIES e attachCachedPhotoLqip não puxa sharp", () => {
  clearPhotoLqipMemoryCacheForTests();
  const dummyUri = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
  for (let i = 0; i < MAX_LQIP_MEMORY_ENTRIES + 25; i++) {
    setCachedPhotoLqip(`${PHOTO_R2_ORIGIN}/item-${i}-card.webp`, dummyUri);
  }
  assert.equal(photoLqipMemoryCacheSizeForTests(), MAX_LQIP_MEMORY_ENTRIES);

  const vCached = makeVehicle(1);
  setCachedPhotoLqip(vCached.photos[0].thumbnailUrl!, dummyUri);
  const vCold = makeVehicle(2);
  const attached = attachCachedPhotoLqip([vCached, vCold]);
  assert.equal(attached[0].photos[0].lqip, dummyUri);
  assert.equal(attached[1].photos[0].lqip, undefined);

  // Garante que rotas sem sharp não importam photo-lqip.ts nem sharp.
  for (const rel of [
    "lib/photo-lqip-cache.ts",
    "app/api/estoque/route.ts",
    "app/api/veiculos/route.ts",
  ]) {
    const code = readSrc(rel);
    assert.doesNotMatch(code, /from\s+["']sharp["']|from\s+["']@\/lib\/photo-lqip["']|\bphoto-lqip["']/);
  }

  clearPhotoLqipMemoryCacheForTests();
});

test("enrichVehiclesWithLqip limita quantidade em paralelo, preserva lista vazia e aplica cache abaixo do limite", async () => {
  clearPhotoLqipMemoryCacheForTests();
  try {
    const empty: VehicleCardRecord[] = [];
    assert.equal(await enrichVehiclesWithLqip(empty), empty);
    assert.equal(await enrichFirstPaintVehiclesWithLqip(empty, STOCK_PRIORITY_COUNT), empty);

    const dummyUri = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const cachedBelowFoldUri = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAB=";
    const vehicles = Array.from({ length: 5 }, (_, i) => makeVehicle(i));
    // Card 3 está abaixo do limite, mas já tem prévia aquecida em memória.
    setCachedPhotoLqip(vehicles[3].photos[0].thumbnailUrl!, cachedBelowFoldUri);

    const seen: string[] = [];
    const enriched = await enrichVehiclesWithLqip(vehicles, {
      limit: 3,
      resolver: async (url) => {
        seen.push(url);
        return url.includes("carro-1") ? undefined : dummyUri;
      },
    });

    assert.equal(seen.length, 3);
    assert.equal(enriched[0].photos[0].lqip, dummyUri);
    assert.equal(enriched[1].photos[0].lqip, undefined);
    assert.equal(enriched[2].photos[0].lqip, dummyUri);
    assert.equal(enriched[3].photos[0].lqip, cachedBelowFoldUri);
    assert.equal(enriched[4].photos[0].lqip, undefined);

    // limit: 0 não chama o resolver, mas ainda anexa LQIP já em memória.
    let zeroCalls = 0;
    const onlyCached = await enrichVehiclesWithLqip(vehicles, {
      limit: 0,
      resolver: async () => {
        zeroCalls += 1;
        return dummyUri;
      },
    });
    assert.equal(zeroCalls, 0);
    assert.equal(onlyCached[3].photos[0].lqip, cachedBelowFoldUri);
    assert.equal(onlyCached[0].photos[0].lqip, undefined);
  } finally {
    clearPhotoLqipMemoryCacheForTests();
  }
});

test("enrichFirstPaintVehiclesWithLqip aguarda só a 1ª dobra com timeout curto, aplica cache no restante e libera rápido em lentidão", async () => {
  clearPhotoLqipMemoryCacheForTests();
  try {
    assert.ok(FIRST_PAINT_LQIP_TIMEOUT_MS >= 300 && FIRST_PAINT_LQIP_TIMEOUT_MS <= 400);
    assert.ok(FIRST_PAINT_LQIP_TIMEOUT_MS < DEFAULT_LQIP_TIMEOUT_MS);

    const fastUri = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const cachedUri = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAB=";
    const vehicles = Array.from({ length: 16 }, (_, i) => makeVehicle(i));
    // Cards abaixo da 1ª dobra: apenas o índice 8 está no cache em memória.
    setCachedPhotoLqip(vehicles[8].photos[0].thumbnailUrl!, cachedUri);

    // 1. Geração rápida: todos da 1ª dobra recebem LQIP; abaixo da dobra só quem já estava em cache.
    const fastSeen: string[] = [];
    const fastResult = await enrichFirstPaintVehiclesWithLqip(vehicles, STOCK_PRIORITY_COUNT, {
      resolver: async (url) => {
        fastSeen.push(url);
        return fastUri;
      },
    });

    assert.equal(fastSeen.length, STOCK_PRIORITY_COUNT);
    for (let i = 0; i < STOCK_PRIORITY_COUNT; i++) {
      assert.equal(fastResult[i].photos[0].lqip, fastUri, `card ${i} da 1ª dobra deve receber LQIP`);
    }
    assert.equal(fastResult[6].photos[0].lqip, undefined);
    assert.equal(fastResult[7].photos[0].lqip, undefined);
    assert.equal(fastResult[8].photos[0].lqip, cachedUri);
    assert.equal(fastResult[15].photos[0].lqip, undefined);

    // 2. Timeout curto não trava o HTML quando um card da 1ª dobra fica pendurado, mantendo os rápidos.
    const startedAt = Date.now();
    const slowSeen: string[] = [];
    const timedResult = await enrichFirstPaintVehiclesWithLqip(vehicles, HOME_PRIORITY_COUNT, {
      timeoutMs: 80,
      resolver: (url) => {
        slowSeen.push(url);
        if (url.includes("carro-1")) {
          return new Promise<string | undefined>(() => {
            // Simula origem travada: não resolve nunca, precisa ser liberado pelo timeout curto.
          });
        }
        return Promise.resolve(fastUri);
      },
    });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(slowSeen.length, HOME_PRIORITY_COUNT);
    assert.ok(elapsedMs < 500, `esperava liberação rápida pelo timeout curto, levou ${elapsedMs} ms`);
    assert.equal(timedResult[0].photos[0].lqip, fastUri);
    assert.equal(timedResult[1].photos[0].lqip, undefined);
    assert.equal(timedResult[2].photos[0].lqip, fastUri);
    assert.equal(timedResult[3].photos[0].lqip, fastUri);
    assert.equal(timedResult[8].photos[0].lqip, cachedUri);

    // 3. Cache hit em memória em getPhotoLqip continua imediato mesmo com timeout curto.
    const hotUrl = vehicles[8].photos[0].thumbnailUrl!;
    assert.equal(await getPhotoLqip(hotUrl, { timeoutMs: 80 }), cachedUri);

    // 4. Falha isolada em um card não quebra a 1ª dobra nem os demais cards.
    const partialFail = await enrichFirstPaintVehiclesWithLqip(vehicles.slice(0, 3), 3, {
      timeoutMs: 80,
      resolver: async (url) => {
        if (url.includes("carro-1")) throw new Error("falha simulada");
        return fastUri;
      },
    });
    assert.equal(partialFail[0].photos[0].lqip, fastUri);
    assert.equal(partialFail[1].photos[0].lqip, undefined);
    assert.equal(partialFail[2].photos[0].lqip, fastUri);

    // 5. Contrato SSR: /estoque, home e landings usam o caminho de primeira pintura com suas constantes de dobra.
    const estoquePage = readSrc("app/(catalog)/estoque/page.tsx");
    assert.match(estoquePage, /enrichFirstPaintVehiclesWithLqip\(\s*stock\.vehicles\s*,\s*STOCK_PRIORITY_COUNT\s*\)/);
    const homePage = readSrc("app/(catalog)/page.tsx");
    assert.match(homePage, /enrichFirstPaintVehiclesWithLqip\(\s*featured\s*,\s*HOME_PRIORITY_COUNT\s*\)/);
    const landing = readSrc("components/site/StockLanding.tsx");
    assert.doesNotMatch(landing, /\benrichVehiclesWithLqip\b/);
    assert.match(
      landing,
      /enrichFirstPaintVehiclesWithLqip\(\s*await getVehiclesByIds\(\[\.\.\.ids\]\)\s*,\s*HOME_PRIORITY_COUNT\s*\)/,
    );
    assert.match(
      landing,
      /enrichFirstPaintVehiclesWithLqip\(\s*await getFeaturedVehicles\(3\)\s*,\s*HOME_PRIORITY_COUNT\s*\)/,
    );

    // 6. Contrato SSR das demais páginas públicas (financiamento, guias, /seminovos e not-found da ficha):
    // todas limitam o enrich à 1ª dobra (HOME_PRIORITY_COUNT), sem enriquecer a lista inteira.
    const remainingPages: Array<{ rel: string; callPattern: RegExp }> = [
      {
        rel: "app/(site)/financiamento/page.tsx",
        callPattern: /enrichFirstPaintVehiclesWithLqip\(\s*evenVehicleGridItems\(featured\)\s*,\s*HOME_PRIORITY_COUNT\s*,?\s*\)/,
      },
      {
        rel: "app/(site)/guia/[slug]/page.tsx",
        callPattern:
          /enrichFirstPaintVehiclesWithLqip\(\s*pickGuideVehicles\(await getCityShowcaseVehicles\(\),\s*guide\.models\)\s*,\s*HOME_PRIORITY_COUNT\s*,?\s*\)/,
      },
      {
        rel: "app/(site)/guias/[slug]/page.tsx",
        callPattern:
          /enrichFirstPaintVehiclesWithLqip\(\s*\(await getCityShowcaseVehicles\(\)\)\.slice\(0,\s*3\)\s*,\s*HOME_PRIORITY_COUNT\s*,?\s*\)/,
      },
      {
        rel: "app/(site)/seminovos/page.tsx",
        callPattern:
          /enrichFirstPaintVehiclesWithLqip\(\s*await getFeaturedVehicles\(MAX_HOME_FEATURED\)\s*,\s*HOME_PRIORITY_COUNT\s*,?\s*\)/,
      },
      {
        rel: "app/(vehicle)/estoque/[id]/not-found.tsx",
        callPattern:
          /enrichFirstPaintVehiclesWithLqip\(\s*await getSoldFallbackVehicles\(\)\s*,\s*HOME_PRIORITY_COUNT\s*,?\s*\)/,
      },
    ];
    for (const { rel, callPattern } of remainingPages) {
      const code = readSrc(rel);
      assert.doesNotMatch(code, /\benrichVehiclesWithLqip\b/, `${rel} não deve usar enrichVehiclesWithLqip`);
      assert.match(code, callPattern, `${rel} deve limitar LQIP SSR a HOME_PRIORITY_COUNT`);
    }

    // 7. Garante também que listas menores que HOME_PRIORITY_COUNT (ex.: 3 cards em /guias/[slug])
    // e listas acima do limite (ex.: 8 em /financiamento e /seminovos) respeitam Math.min(HOME_PRIORITY_COUNT, len).
    const smallSeen: string[] = [];
    const smallResult = await enrichFirstPaintVehiclesWithLqip(
      vehicles.slice(0, 3),
      HOME_PRIORITY_COUNT,
      {
        resolver: async (url) => {
          smallSeen.push(url);
          return fastUri;
        },
      },
    );
    assert.equal(smallSeen.length, 3);
    for (let i = 0; i < 3; i++) {
      assert.equal(smallResult[i].photos[0].lqip, fastUri);
    }

    const mediumSeen: string[] = [];
    const mediumResult = await enrichFirstPaintVehiclesWithLqip(
      vehicles.slice(0, 8),
      HOME_PRIORITY_COUNT,
      {
        resolver: async (url) => {
          mediumSeen.push(url);
          return fastUri;
        },
      },
    );
    assert.equal(mediumSeen.length, HOME_PRIORITY_COUNT);
    for (let i = 0; i < HOME_PRIORITY_COUNT; i++) {
      assert.equal(mediumResult[i].photos[0].lqip, fastUri);
    }
    for (let i = HOME_PRIORITY_COUNT; i < 8; i++) {
      assert.equal(mediumResult[i].photos[0].lqip, undefined);
    }
  } finally {
    clearPhotoLqipMemoryCacheForTests();
  }
});

test("ficha busca LQIP somente da capa com timeout de primeira pintura e o entrega à galeria", () => {
  const fichaPage = readSrc("app/(vehicle)/estoque/[id]/page.tsx");

  assert.match(
    fichaPage,
    /getPhotoLqip\(\s*lqipSourceUrl\(vehicle\.photos\),\s*\{\s*timeoutMs:\s*FIRST_PAINT_LQIP_TIMEOUT_MS,?\s*\}\s*\)/,
  );
  assert.equal(
    (fichaPage.match(/getPhotoLqip\(/g) ?? []).length,
    1,
    "a ficha não pode gerar LQIP das demais fotos",
  );
  assert.match(
    fichaPage,
    /<VehicleGallery photos=\{vehicle\.photos\} alt=\{galleryAlt\} coverLqip=\{coverLqip\} \/>/,
  );
});

test("cardImageLoadingPlan e VehicleGrid aplicam high nas 2 primeiras (preload só na 1ª), eager/auto na 1ª dobra e lazy/low no resto", () => {
  assert.equal(STOCK_PRIORITY_COUNT, 6);
  assert.equal(HOME_PRIORITY_COUNT, 4);

  assert.deepEqual(cardImageLoadingPlan(0, STOCK_PRIORITY_COUNT), {
    preload: true,
    priority: true,
    eager: false,
    loading: "eager",
    fetchPriority: "high",
    decoding: "sync",
  });
  assert.deepEqual(cardImageLoadingPlan(1, STOCK_PRIORITY_COUNT), {
    preload: false,
    priority: true,
    eager: false,
    loading: "eager",
    fetchPriority: "high",
    decoding: "async",
  });
  for (const idx of [2, 3, 4, 5]) {
    assert.deepEqual(cardImageLoadingPlan(idx, STOCK_PRIORITY_COUNT), {
      preload: false,
      priority: false,
      eager: true,
      loading: "eager",
      fetchPriority: "auto",
      decoding: "async",
    });
  }
  assert.deepEqual(cardImageLoadingPlan(6, STOCK_PRIORITY_COUNT), {
    preload: false,
    priority: false,
    eager: false,
    loading: "lazy",
    fetchPriority: "low",
    decoding: "async",
  });
  assert.deepEqual(cardImageLoadingPlan(0, 0), {
    preload: false,
    priority: false,
    eager: false,
    loading: "lazy",
    fetchPriority: "low",
    decoding: "async",
  });

  const vehicles = Array.from({ length: 8 }, (_, i) => makeVehicle(i));
  const html = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleGrid, { vehicles, priorityCount: STOCK_PRIORITY_COUNT }),
    ),
  );
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(imgs.length, 8);
  assert.match(imgs[0], /fetchpriority="high"/i);
  assert.match(imgs[0], /loading="eager"/);
  assert.match(imgs[0], /decoding="sync"/);

  assert.match(imgs[1], /fetchpriority="high"/i);
  assert.match(imgs[1], /loading="eager"/);
  assert.match(imgs[1], /decoding="async"/);

  for (const idx of [2, 3, 4, 5]) {
    assert.match(imgs[idx], /fetchpriority="auto"/i);
    assert.match(imgs[idx], /loading="eager"/);
  }
  for (const idx of [6, 7]) {
    assert.match(imgs[idx], /fetchpriority="low"/i);
    assert.match(imgs[idx], /loading="lazy"/);
  }
});

test("VehicleCard renderiza LQIP seguro atrás do <img>, nunca oculta foto no SSR e não usa bg-asphalt chapado", () => {
  const validLqip = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
  const htmlWithLqip = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleCard, { vehicle: makeVehicle(0, validLqip) }),
    ),
  );
  assert.match(htmlWithLqip, /data-photo-lqip=""/);
  assert.match(htmlWithLqip, /background-image:url\(/);
  assert.doesNotMatch(htmlWithLqip, /listing-card-photo[^>]*bg-asphalt/);
  // Sem JS o atributo data-photo-state="loading" não aparece no HTML SSR.
  assert.doesNotMatch(htmlWithLqip, /data-photo-state="loading"/);
  assert.match(htmlWithLqip, /vehicle-photo-fade/);

  // Valor malicioso em lqip é descartado.
  const htmlUnsafeLqip = renderToStaticMarkup(
    createElement(
      FavoritesProvider,
      null,
      createElement(VehicleCard, { vehicle: makeVehicle(1, '") ; background: red; ("') }),
    ),
  );
  assert.doesNotMatch(htmlUnsafeLqip, /data-photo-lqip/);

  const css = readSrc("app/globals.css");
  assert.match(css, /\.listing-card-photo\s*\{[\s\S]*?linear-gradient\(/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.vehicle-photo-fade\s*\{\s*transition:\s*none;/);

  const remoteFill = readSrc("components/NativeRemoteFillImage.tsx");
  assert.match(remoteFill, /PHOTO_FADE_FALLBACK_MS/);
  assert.match(remoteFill, /addEventListener\("pageshow"/);

  const siteLayout = readSrc("components/site/SiteShell.tsx");
  assert.match(siteLayout, /preconnect\(publicPhotoR2Origin\(\)\)/);
  assert.doesNotMatch(siteLayout, /preconnect\(publicPhotoR2Origin\(\),\s*\{[^}]*crossOrigin/);

  // CARD_SIZES corresponde à grade real de 4 colunas no desktop e 2 no celular.
  assert.match(CARD_SIZES, /\(min-width:\s*1440px\)\s*335px/);
  assert.match(CARD_SIZES, /\(min-width:\s*1024px\)\s*calc\(\(100vw - 100px\) \/ 4\)/);
  assert.match(CARD_SIZES, /calc\(\(100vw - 42px\) \/ 2\)/);
});
