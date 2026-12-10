import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { site } from "./site";
import {
  PROMO_ART_SPECS,
  renderPromoArt,
  type PromoVehicle,
} from "./vehicle-promo-kit";
import {
  STORY_V2_CAR_BOTTOM,
  STORY_V2_CAR_MAX_WIDTH,
  STORY_V2_CAR_TOP_LIMIT,
  STORY_V2_DEFAULT_ARRIVAL_TAG,
  STORY_V2_HEIGHT,
  STORY_V2_RED,
  STORY_V2_SAFE_BOTTOM,
  STORY_V2_SAFE_TOP,
  STORY_V2_WIDTH,
  computeStoryV2CarPlacement,
  computeStoryV2CoverCrop,
  computeStoryV2TicketLayout,
  evaluateStoryV2SelfCheck,
  fitStoryV2FontSize,
  formatStoryV2PriceParts,
  normalizeCarBoxToPixels,
  renderStoryV2Art,
  resolveDefaultDetailPhotoIndex,
  shouldDefaultArrivalTag,
  type NormalizedCarBox,
  type StoryV2CanvasContext,
  type StoryV2DiagnosticsSink,
} from "./vehicle-promo-story-v2";
import {
  STORY_FONT_ERROR_MESSAGE,
  buildStoryV2FontDescriptors,
  ensureStoryV2FontLoaded,
  extractPrimaryFontFamily,
  resetStoryFontCacheForTests,
  type StoryFontFaceLike,
  type StoryFontFaceSetLike,
} from "./vehicle-promo-story-fonts";
import { STORY_BRAND_ICON_PATHS } from "./vehicle-promo-story-icons";
import { VehiclePromoKitModal } from "@/components/admin/VehiclePromoKitModal";

const baseVehicle: PromoVehicle = {
  id: "cmww8mdfm0000jm08rq6ipc6o",
  brand: "Ford",
  model: "Ecosport",
  version: "Titanium 2.0",
  year: 2018,
  yearModel: 2019,
  km: 88000,
  transmission: "Automático",
  fuel: "Flex",
  price: 76900,
  status: "disponivel",
  consigned: false,
  photos: [
    { url: "https://pub-revisao123.r2.dev/eco-0.webp" },
    { url: "https://pub-revisao123.r2.dev/eco-1.webp" },
    { url: "https://pub-revisao123.r2.dev/eco-2.webp" },
    { url: "https://pub-revisao123.r2.dev/eco-3.webp" },
    { url: "https://pub-revisao123.r2.dev/eco-4.webp" },
    { url: "https://pub-revisao123.r2.dev/eco-5.webp" },
  ],
};

function createRichStoryMockContext() {
  const texts: Array<{
    text: string;
    font: string;
    x: number;
    y: number;
    align: CanvasTextAlign;
  }> = [];
  const colorsUsed: string[] = [];
  const fontsUsed: string[] = [];
  const draws: Array<{ dx: number; dy: number; dw: number; dh: number; filter: string }> = [];
  const filterStack: string[] = [];

  const trackColor = (value: unknown) => {
    if (typeof value === "string") colorsUsed.push(value);
  };

  const ctx: StoryV2CanvasContext = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    filter: "none",
    letterSpacing: "0px",
    globalCompositeOperation: "source-over",
    shadowColor: "transparent",
    shadowBlur: 0,
    shadowOffsetY: 0,
    imageSmoothingQuality: "high",
    createLinearGradient() {
      const grad: CanvasGradient = {
        addColorStop(_offset: number, color: string) {
          colorsUsed.push(color);
        },
      };
      return grad;
    },
    fillRect() {
      trackColor(this.fillStyle);
    },
    strokeRect() {
      trackColor(this.strokeStyle);
    },
    fillText(text, x, y) {
      trackColor(this.fillStyle);
      fontsUsed.push(this.font);
      texts.push({ text, font: this.font, x, y, align: this.textAlign });
    },
    measureText(text) {
      const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(this.font);
      const px = sizeMatch ? Number(sizeMatch[1]) : 28;
      const isExtraCondensed = this.font.includes("extra-condensed");
      const spacing = Number.parseFloat(this.letterSpacing ?? "0") || 0;
      const factor = isExtraCondensed ? 0.36 : 0.56;
      const width =
        text.length * px * factor + Math.max(0, text.length - 1) * spacing;
      return {
        width,
        actualBoundingBoxAscent: px * 0.72,
        actualBoundingBoxDescent: px * 0.14,
      };
    },
    save() {
      filterStack.push(this.filter ?? "none");
    },
    restore() {
      this.filter = filterStack.pop() ?? "none";
    },
    beginPath() {},
    rect() {},
    roundRect() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {},
    closePath() {},
    clip() {},
    translate() {},
    scale() {},
    setLineDash() {},
    fill() {
      trackColor(this.fillStyle);
    },
    stroke() {
      trackColor(this.strokeStyle);
    },
    drawImage(_img, dx, dy, dw, dh) {
      draws.push({ dx, dy, dw, dh, filter: this.filter ?? "none" });
    },
  };

  return { ctx, texts, colorsUsed, fontsUsed, draws };
}

test("Story V2 geometria do carro: com carBox (EcoSport/Civic) e sem carBox (4:3, 16:9, vertical 3:4) nunca corta nem distorce", () => {
  // EcoSport com carBox normalizada do detect2.json: [304, 344, 719, 496] em 1280×960
  const ecoBox: NormalizedCarBox = [304 / 1280, 344 / 960, 719 / 1280, 496 / 960];
  const eco = computeStoryV2CarPlacement(1280, 960, ecoBox);
  assert.equal(eco.usedCarBox, true);
  assert.ok(eco.car.w <= STORY_V2_CAR_MAX_WIDTH + 0.01);
  assert.ok(eco.car.y >= STORY_V2_CAR_TOP_LIMIT - 0.01);
  assert.ok(Math.abs(eco.car.y + eco.car.h - STORY_V2_CAR_BOTTOM) < 0.01);
  assert.ok(eco.car.x >= 0 && eco.car.x + eco.car.w <= STORY_V2_WIDTH);
  // Sem distorção (escala uniforme na imagem)
  assert.ok(Math.abs(eco.w / eco.h - 1280 / 960) < 0.001);

  // Civic com carBox normalizada do detect2.json: [126, 302, 979, 526] em 1280×960
  const civicBox: NormalizedCarBox = [126 / 1280, 302 / 960, 979 / 1280, 526 / 960];
  const civic = computeStoryV2CarPlacement(1280, 960, civicBox);
  assert.equal(civic.usedCarBox, true);
  assert.equal(Math.round(civic.car.w), STORY_V2_CAR_MAX_WIDTH);
  assert.ok(Math.abs(civic.car.y + civic.car.h - STORY_V2_CAR_BOTTOM) < 0.01);

  // Sem carBox: foto 4:3, 16:9 e vertical 3:4 nunca cortam nem distorcem
  const ratios: Array<[number, number]> = [
    [1280, 960], // 4:3
    [1280, 720], // 16:9
    [960, 1280], // 3:4 vertical
  ];
  for (const [w, h] of ratios) {
    const p = computeStoryV2CarPlacement(w, h, null);
    assert.equal(p.usedCarBox, false);
    assert.ok(p.car.x >= 0 && p.car.x + p.car.w <= STORY_V2_WIDTH);
    assert.ok(p.car.y >= STORY_V2_CAR_TOP_LIMIT - 0.01);
    assert.ok(Math.abs(p.car.y + p.car.h - STORY_V2_CAR_BOTTOM) < 0.01);
    assert.ok(Math.abs(p.w / p.h - w / h) < 0.001);
  }

  // carBox inválida cai no modo seguro
  assert.equal(normalizeCarBoxToPixels(1280, 960, [0, 0, 0, 0]), null);
  const invalidFallback = computeStoryV2CarPlacement(1280, 960, [0, 0, -1, 0.5]);
  assert.equal(invalidFallback.usedCarBox, false);

  // Recorte cover do painel de interior preserva proporção e cobre 100% da área
  const cover = computeStoryV2CoverCrop(1280, 960, 60, 1596, 960, 210);
  assert.ok(cover.dw >= 960 && cover.dh >= 210);
  assert.ok(Math.abs(cover.dw / cover.dh - 1280 / 960) < 0.001);
});

test("Story V2 geometria do ingresso, ajuste de fonte e formatação de preço", () => {
  const ticket = computeStoryV2TicketLayout();
  assert.equal(ticket.x, 60);
  assert.equal(ticket.y, 1276);
  assert.equal(ticket.w, 960);
  assert.equal(ticket.h, 178);
  assert.equal(ticket.stubWidth, 372);
  assert.equal(ticket.bodyWidth, 588);
  assert.equal(ticket.stubX, 648);
  assert.ok(ticket.perforationY1 > ticket.y + ticket.notchRadius);
  assert.ok(ticket.perforationY2 < ticket.y + ticket.h - ticket.notchRadius);

  const mock = createRichStoryMockContext();
  const fitted = fitStoryV2FontSize(
    mock.ctx,
    "COMPASS LONGITUDE TURBO FLEX 4X4 LIMITED EDITION",
    952,
    108,
    50,
    (px) => `italic 900 extra-condensed ${px}px "Archivo"`,
  );
  assert.ok(fitted.sizePx < 108);
  assert.ok(fitted.width <= 952);

  assert.deepEqual(formatStoryV2PriceParts(76900), {
    currency: "R$",
    numberText: "76.900",
    valid: true,
  });
  assert.deepEqual(formatStoryV2PriceParts(1250000), {
    currency: "R$",
    numberText: "1.250.000",
    valid: true,
  });
  assert.equal(formatStoryV2PriceParts(0).valid, false);
  assert.equal(formatStoryV2PriceParts(-100).valid, false);
});

test("Story V2 regras invioláveis: sem amarelo/dourado, sem parcela, ATÉ 60X, @suagaragem1, zona segura 270–1536, nome longo, preço alto e vendido", () => {
  assert.equal(PROMO_ART_SPECS.story.width, STORY_V2_WIDTH);
  assert.equal(PROMO_ART_SPECS.story.height, STORY_V2_HEIGHT);
  assert.equal(PROMO_ART_SPECS.story.safeArea.top, STORY_V2_SAFE_TOP);
  assert.equal(PROMO_ART_SPECS.story.safeArea.bottom, STORY_V2_SAFE_BOTTOM);
  assert.ok(STORY_BRAND_ICON_PATHS.instagram.length > 0);
  assert.ok(STORY_BRAND_ICON_PATHS.whatsapp.length > 0);

  const cases: Array<{
    name: string;
    vehicle: PromoVehicle;
    arrivalTag?: boolean;
    withDetail?: boolean;
    carBox?: NormalizedCarBox | null;
  }> = [
    {
      name: "EcoSport com carBox, selo e painel",
      vehicle: baseVehicle,
      arrivalTag: true,
      withDetail: true,
      carBox: [304 / 1280, 344 / 960, 719 / 1280, 496 / 960],
    },
    {
      name: "Nome longo, versão 50+ chars, marca longa, preço R$ 1.250.000 e dados sensíveis sanitizados",
      vehicle: {
        ...baseVehicle,
        brand: "Mercedes-Benz",
        model: "COMPASS LONGITUDE TURBO",
        version:
          "Limited 2.0 16V Turbo Diesel 4x4 170cv 9 marchas Placa ABC1D23 CPF 123.456.789-00 Consignado",
        price: 1250000,
        consigned: true,
      },
      arrivalTag: true,
      withDetail: false,
      carBox: null,
    },
    {
      name: "Modelo curto (UP) e preço baixo (R$ 14.900)",
      vehicle: {
        ...baseVehicle,
        brand: "Volkswagen",
        model: "Up",
        version: "Move 1.0",
        price: 14900,
        transmission: "Manual",
      },
      arrivalTag: false,
      withDetail: true,
      carBox: null,
    },
    {
      name: "Veículo vendido (sem preço e sem selo)",
      vehicle: {
        ...baseVehicle,
        status: "vendido",
      },
      arrivalTag: true,
      withDetail: false,
      carBox: null,
    },
  ];

  for (const scenario of cases) {
    const mock = createRichStoryMockContext();
    const diagnostics: StoryV2DiagnosticsSink = { boxes: [] };
    renderPromoArt(mock.ctx, scenario.vehicle, "story", {
      photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
      logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
      detailImg: scenario.withDetail
        ? { complete: true, naturalWidth: 1280, naturalHeight: 960 }
        : null,
      carBox: scenario.carBox,
      arrivalTag: scenario.arrivalTag,
      storyFontFamily: "__Archivo_Test",
      diagnostics,
    });

    const check = evaluateStoryV2SelfCheck(diagnostics.boxes);
    assert.equal(
      check.ok,
      true,
      `Falha na auto-checagem em "${scenario.name}": ${check.issues.join(" | ")}`,
    );
    assert.ok(check.maxTextBottom <= STORY_V2_SAFE_BOTTOM);

    // Só vermelho + neutros: ZERO amarelo ou dourado
    assert.ok(mock.colorsUsed.includes(STORY_V2_RED));
    for (const color of mock.colorsUsed) {
      assert.doesNotMatch(
        color,
        /#FFC72C|#FFD700|#FF8A00|#F59E0B|yellow|gold/i,
        `Cor proibida "${color}" em "${scenario.name}"`,
      );
    }

    // Só Archivo no Story (nada de Barlow/Sora/Inter)
    for (const font of mock.fontsUsed) {
      assert.ok(font.includes("__Archivo_Test"), `Fonte inesperada no Story: ${font}`);
      assert.doesNotMatch(font, /Barlow|Sora|Inter/i);
    }

    const joined = mock.texts.map((t) => t.text).join("\n");
    assert.ok(joined.includes(site.instagram));
    assert.ok(joined.includes(site.whatsappLabel));
    assert.match(joined, /ACEITAMOS TROCA/);
    assert.match(joined, /FINANCIAMOS EM/);
    assert.match(joined, /ATÉ 60X/);
    assert.doesNotMatch(joined, /parcela|R\$\s*[\d.,]+\s*x/i);
    assert.doesNotMatch(joined, /Sua Garagem/);
    assert.doesNotMatch(joined, /ABC1D23|123\.456\.789-00|consignad|\b170cv\b|9 marchas/i);

    if (scenario.vehicle.status === "vendido") {
      assert.match(joined, /VENDIDO/);
      assert.doesNotMatch(joined, /76\.900|À VISTA|\bR\$/);
      assert.doesNotMatch(joined, new RegExp(STORY_V2_DEFAULT_ARRIVAL_TAG));
    } else if (scenario.arrivalTag) {
      assert.match(joined, new RegExp(STORY_V2_DEFAULT_ARRIVAL_TAG));
    }
  }
});

test("Story V2 auto-checagem detecta texto sobre o carro, borda, zona segura, sobreposição e carro cortado", () => {
  const bad = evaluateStoryV2SelfCheck([
    { kind: "car", x: -10, y: 350, w: 1100, h: 700, label: "carro" },
    { kind: "text", x: 20, y: 250, w: 200, h: 40, label: "topo" },
    { kind: "text", x: 100, y: 600, w: 300, h: 50, label: "sobre-carro" },
    { kind: "text", x: 150, y: 610, w: 300, h: 50, label: "colide" },
    { kind: "text", x: 60, y: 1520, w: 300, h: 40, label: "baixo" },
  ]);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.includes("CARRO CORTADO")));
  assert.ok(bad.issues.some((i) => i.includes("TEXTO SOBRE O CARRO")));
  assert.ok(bad.issues.some((i) => i.includes("texto perto da borda")));
  assert.ok(bad.issues.some((i) => i.includes("texto fora da zona segura")));
  assert.ok(bad.issues.some((i) => i.includes("textos se tocam")));
});

test("resolveDefaultDetailPhotoIndex e shouldDefaultArrivalTag: padrões de painel e selo de 14 dias", () => {
  assert.equal(resolveDefaultDetailPhotoIndex(0, 0), null);
  assert.equal(resolveDefaultDetailPhotoIndex(1, 0), null);
  assert.equal(resolveDefaultDetailPhotoIndex(2, 0), 1);
  assert.equal(resolveDefaultDetailPhotoIndex(2, 1), 0);
  assert.equal(resolveDefaultDetailPhotoIndex(4, 0), 2);
  assert.equal(resolveDefaultDetailPhotoIndex(4, 2), 3);
  assert.equal(resolveDefaultDetailPhotoIndex(6, 0), 5);
  assert.equal(resolveDefaultDetailPhotoIndex(6, 5), 2);

  const now = new Date("2026-12-10T15:00:00Z");
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: "2026-12-01T15:00:00Z" },
      now,
    ),
    true,
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: "2026-11-26T15:00:00Z" },
      now,
    ),
    true, // exatamente 14 dias
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: "2026-11-25T14:59:59Z" },
      now,
    ),
    false, // > 14 dias
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: null, stockEnteredAt: null },
      now,
    ),
    false, // sem data -> desligado
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "vendido", createdAt: "2026-12-10T12:00:00Z" },
      now,
    ),
    false, // vendido nunca liga selo
  );
  assert.equal(
    shouldDefaultArrivalTag(
      {
        status: "disponivel",
        createdAt: "2026-08-01T00:00:00Z",
        stockEnteredAt: "2026-12-08T00:00:00Z",
      },
      now,
    ),
    true, // stockEnteredAt recente vence createdAt antigo
  );
});

test("ensureStoryV2FontLoaded: carrega, valida normal+italic, usa cache, tenta novamente uma vez e falha sem permitir fallback", async () => {
  resetStoryFontCacheForTests();
  assert.equal(
    extractPrimaryFontFamily("'__Archivo_abc123', '__Archivo_Fallback_abc123'"),
    "__Archivo_abc123",
  );
  const descriptors = buildStoryV2FontDescriptors("__Archivo_abc123");
  assert.ok(
    descriptors.some((d) =>
      d.includes("italic 900 extra-condensed 100px __Archivo_abc123"),
    ),
  );
  assert.ok(descriptors.some((d) => d.includes("800 28px __Archivo_abc123")));

  // 1. Caminho feliz + cache (segunda chamada não chama load de novo)
  let loadCalls = 0;
  const loadedFaces: StoryFontFaceLike[] = [
    { family: "__Archivo_ok", style: "normal", status: "loaded" },
    { family: "__Archivo_ok", style: "italic", status: "loaded" },
  ];
  const okFonts: StoryFontFaceSetLike = {
    async load(font) {
      loadCalls += 1;
      const isItalic = font.startsWith("italic");
      return [loadedFaces[isItalic ? 1 : 0]];
    },
    check: () => true,
    ready: Promise.resolve(),
  };

  const r1 = await ensureStoryV2FontLoaded("__Archivo_ok", okFonts);
  assert.deepEqual(r1, { ok: true, family: "__Archivo_ok", attempts: 1 });
  const callsAfterFirst = loadCalls;
  const r2 = await ensureStoryV2FontLoaded("__Archivo_ok", okFonts);
  assert.deepEqual(r2, { ok: true, family: "__Archivo_ok", attempts: 1 });
  assert.equal(loadCalls, callsAfterFirst);

  // 2. Falha na 1ª tentativa e sucesso na 2ª (retry único)
  let attemptCount = 0;
  const flakyFonts: StoryFontFaceSetLike = {
    async load(font) {
      if (font.includes("100px")) attemptCount += 1;
      if (attemptCount === 1) throw new Error("network blip");
      const isItalic = font.startsWith("italic");
      return [
        {
          family: "__Archivo_retry",
          style: isItalic ? "italic" : "normal",
          status: "loaded",
        },
      ];
    },
    check: () => attemptCount >= 2,
    ready: Promise.resolve(),
  };
  const rRetry = await ensureStoryV2FontLoaded("__Archivo_retry", flakyFonts);
  assert.deepEqual(rRetry, { ok: true, family: "__Archivo_retry", attempts: 2 });

  // 3. Falso positivo de document.fonts.check sem FontFace carregado (fallback) -> deve falhar!
  const missingFaceFonts: StoryFontFaceSetLike = {
    async load() {
      return [];
    },
    check: () => true,
    ready: Promise.resolve(),
  };
  const rMissing = await ensureStoryV2FontLoaded(
    "__Archivo_missing",
    missingFaceFonts,
  );
  assert.deepEqual(rMissing, {
    ok: false,
    family: "__Archivo_missing",
    attempts: 2,
  });
});

test("VehiclePromoKitModal: expõe seletor de painel, checkbox de selo e exige Archivo carregada antes de desenhar o Story", () => {
  const html = renderToStaticMarkup(
    createElement(VehiclePromoKitModal, {
      vehicle: {
        ...baseVehicle,
        createdAt: new Date().toISOString(),
      },
      open: true,
      onClose: () => {},
    }),
  );

  assert.match(html, /Foto do painel \(interior\):/);
  assert.match(html, /Sem painel/);
  assert.match(html, /Selo Acabou de chegar/);
  assert.doesNotMatch(html, /\btext-xs\b|\btext-sm\b/);
  assert.doesNotMatch(html, /bg-brand-gradient/);

  const modalSource = readFileSync(
    new URL("../components/admin/VehiclePromoKitModal.tsx", import.meta.url),
    "utf8",
  );
  assert.match(modalSource, /ensureStoryV2FontLoaded/);
  assert.match(modalSource, /if \(!storyFontResult\.ok\)/);
  assert.match(modalSource, /STORY_FONT_ERROR_MESSAGE/);
  assert.ok(STORY_FONT_ERROR_MESSAGE.includes("Fonte do Story não carregou"));

  const adminLayoutSource = readFileSync(
    new URL("../app/admin/layout.tsx", import.meta.url),
    "utf8",
  );
  assert.match(adminLayoutSource, /Archivo/);
  assert.match(adminLayoutSource, /axes:\s*\["wdth"\]/);
  assert.match(adminLayoutSource, /data-promo-story-font/);
});

test("renderStoryV2Art: funciona sem foto principal (fallback limpo) e sem preço válido (CONSULTE)", () => {
  const mock = createRichStoryMockContext();
  const diagnostics: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(
    mock.ctx,
    { ...baseVehicle, price: 0 },
    {
      photoImg: null,
      logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
      detailImg: null,
      diagnostics,
    },
  );
  const allText = mock.texts.map((t) => t.text).join("\n");
  assert.match(allText, /CONSULTE/);
  assert.doesNotMatch(allText, /R\$\s*0/);
  const check = evaluateStoryV2SelfCheck(diagnostics.boxes);
  assert.equal(check.ok, true, check.issues.join(" | "));
});
