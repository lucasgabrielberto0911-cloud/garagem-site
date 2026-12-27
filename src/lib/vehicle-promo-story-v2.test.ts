import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { site } from "./site";
import {
  PROMO_ART_SPECS,
  renderPromoArt,
  type PromoVehicle,
} from "./vehicle-promo-kit";
import {
  STORY_V2_ARRIVAL_TAG_Y,
  STORY_V2_CAR_BOTTOM,
  STORY_V2_CAR_MAX_WIDTH,
  STORY_V2_CAR_TOP_LIMIT,
  STORY_V2_CONTACT_Y,
  STORY_V2_CONTENT_SHIFT_UP,
  STORY_V2_CONTENT_WIDTH,
  STORY_V2_DEFAULT_ARRIVAL_TAG,
  STORY_V2_DETAIL_ACCENT_Y,
  STORY_V2_DETAIL_BOX,
  STORY_V2_FOOTER_DOMAIN_Y,
  STORY_V2_HEIGHT,
  STORY_V2_KICKER_MIN_PX,
  STORY_V2_KICKER_Y,
  STORY_V2_LOGO_Y,
  STORY_V2_MODEL_MIN_PX,
  STORY_V2_MODEL_Y,
  STORY_V2_RED,
  STORY_V2_SAFE_BOTTOM,
  STORY_V2_SAFE_TOP,
  STORY_V2_SPEC_Y,
  STORY_V2_TICKET,
  STORY_V2_WIDTH,
  computeStoryV2CarPlacement,
  computeStoryV2CoverCrop,
  computeStoryV2TicketLayout,
  evaluateStoryV2SelfCheck,
  fitStoryV2FontSize,
  formatStoryV2PriceParts,
  measureStoryV2TextWidth,
  normalizeCarBoxToPixels,
  renderStoryV2Art,
  resetLetterSpacingSupportCacheForTests,
  resolveDefaultDetailPhotoIndex,
  shouldDefaultArrivalTag,
  supportsNativeCanvasLetterSpacing,
  truncateStoryV2TextByWords,
  type NormalizedCarBox,
  type StoryV2CanvasContext,
  type StoryV2DiagnosticsSink,
} from "./vehicle-promo-story-v2";
import {
  EXTRA_CONDENSED_STRETCH_PCT,
  STORY_FONT_ERROR_MESSAGE,
  buildStoryV2FontDescriptors,
  ensureStoryV2FontLoaded,
  extractPrimaryFontFamily,
  faceMatchesStoryFontRequirement,
  parseFontStretchRange,
  parseFontWeightRange,
  resetStoryFontCacheForTests,
  type StoryFontFaceLike,
  type StoryFontFaceSetLike,
} from "./vehicle-promo-story-fonts";
import {
  PROMO_ART_LOADING_MESSAGE,
  PROMO_DOWNLOAD_ABORTED_MESSAGE,
  PROMO_PHOTO_LIST_ERROR_MESSAGE,
  STORY_FONT_LOADING_MESSAGE,
  STORY_PREPARING_MESSAGE,
  buildPromoNonStoryRenderKey,
  buildPromoStoryRenderKey,
  canDownloadPromoArt,
  fetchPromoPhotoList,
  resolvePromoKitModalState,
  shouldAbortPromoDownload,
} from "./vehicle-promo-kit-state";
import { STORY_BRAND_ICON_PATHS } from "./vehicle-promo-story-icons";
import {
  STORY_DETAIL_DEFAULT_FOCUS_Y,
  STORY_DETAIL_MIN_CONFIDENCE_SCORE,
  computePhotoColorSignature,
  estimateHorizontalCarBoxFromPixels,
  isDetailPhotoConfident,
  resolveDetailProbeIndices,
  runBoundedDetailProbes,
  scoreDetailPhotoPixels,
  selectBestDetailPhoto,
} from "./vehicle-promo-story-analysis";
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

function createRichStoryMockContext(options?: { nativeLetterSpacing?: boolean }) {
  const nativeLetterSpacing = options?.nativeLetterSpacing ?? true;
  const texts: Array<{
    text: string;
    font: string;
    x: number;
    y: number;
    align: CanvasTextAlign;
  }> = [];
  const colorsUsed: string[] = [];
  const fontsUsed: string[] = [];
  const draws: Array<{
    dx: number;
    dy: number;
    dw: number;
    dh: number;
    filter: string;
  }> = [];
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
      const spacing = nativeLetterSpacing
        ? Number.parseFloat(this.letterSpacing ?? "0") || 0
        : 0;
      const factor = isExtraCondensed ? 0.36 : 0.56;
      const chars = Array.from(text);
      const width =
        chars.length * px * factor + Math.max(0, chars.length - 1) * spacing;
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

test("Story V2 geometria do carro: com carBox, horizontal fullbleed (4:3, 3:2, 16:9) e cartão vertical (3:4, 9:16, 1:1)", () => {
  // EcoSport com carBox normalizada do detect2.json: [304, 344, 719, 496] em 1280×960
  const ecoBox: NormalizedCarBox = [304 / 1280, 344 / 960, 719 / 1280, 496 / 960];
  const eco = computeStoryV2CarPlacement(1280, 960, ecoBox);
  assert.equal(eco.mode, "carbox");
  assert.equal(eco.usedCarBox, true);
  assert.ok(eco.car.w <= STORY_V2_CAR_MAX_WIDTH + 0.01);
  assert.ok(eco.car.y >= STORY_V2_CAR_TOP_LIMIT - 0.01);
  assert.ok(Math.abs(eco.car.y + eco.car.h - STORY_V2_CAR_BOTTOM) < 0.01);
  assert.ok(eco.car.x >= 0 && eco.car.x + eco.car.w <= STORY_V2_WIDTH);
  assert.ok(Math.abs(eco.w / eco.h - 1280 / 960) < 0.001);

  // Sem carBox — foto 16:9 (960×540): largura total 1080 px, base em STORY_V2_CAR_BOTTOM, topo >= STORY_V2_CAR_TOP_LIMIT
  const wide16x9 = computeStoryV2CarPlacement(960, 540, null);
  assert.equal(wide16x9.mode, "fullbleed-horizontal");
  assert.equal(wide16x9.x, 0);
  assert.equal(wide16x9.w, STORY_V2_WIDTH);
  assert.ok(Math.abs(wide16x9.h - 607.5) < 0.1);
  assert.ok(wide16x9.y >= STORY_V2_CAR_TOP_LIMIT);
  assert.ok(Math.abs(wide16x9.y + wide16x9.h - STORY_V2_CAR_BOTTOM) < 0.1);
  assert.ok(Math.abs(wide16x9.w / wide16x9.h - 960 / 540) < 0.001);

  // Sem carBox — foto 3:2 (1500×1000): largura total 1080 px, base em STORY_V2_CAR_BOTTOM, topo >= STORY_V2_CAR_TOP_LIMIT
  const photo3x2 = computeStoryV2CarPlacement(1500, 1000, null);
  assert.equal(photo3x2.mode, "fullbleed-horizontal");
  assert.equal(photo3x2.x, 0);
  assert.equal(photo3x2.w, STORY_V2_WIDTH);
  assert.equal(photo3x2.h, 720);
  assert.equal(photo3x2.y, STORY_V2_CAR_BOTTOM - 720);

  // Sem carBox — foto 4:3 (1280×960): largura total 1080 px, topo fixo >= STORY_V2_CAR_TOP_LIMIT, proporção preservada
  const photo4x3 = computeStoryV2CarPlacement(1280, 960, null);
  assert.equal(photo4x3.mode, "fullbleed-horizontal");
  assert.equal(photo4x3.x, 0);
  assert.equal(photo4x3.w, STORY_V2_WIDTH);
  assert.equal(photo4x3.h, 810);
  assert.equal(photo4x3.y, STORY_V2_CAR_TOP_LIMIT);
  assert.ok(photo4x3.car.y >= STORY_V2_CAR_TOP_LIMIT);
  assert.ok(photo4x3.car.y + photo4x3.car.h <= STORY_V2_CAR_BOTTOM);
  assert.ok(Math.abs(photo4x3.w / photo4x3.h - 1280 / 960) < 0.001);

  // Sem carBox — foto vertical 3:4, 9:16 e quadrada 1:1: cartão nítido centralizado em STORY_V2_CAR_TOP_LIMIT..STORY_V2_CAR_BOTTOM
  const cardRatios: Array<[number, number]> = [
    [720, 960], // 3:4
    [720, 1280], // 9:16
    [1000, 1000], // 1:1
  ];
  for (const [w, h] of cardRatios) {
    const card = computeStoryV2CarPlacement(w, h, null);
    assert.equal(card.mode, "framed-card");
    assert.equal(card.usedCarBox, false);
    assert.ok(card.w <= STORY_V2_CONTENT_WIDTH + 0.01);
    assert.ok(card.h <= STORY_V2_CAR_BOTTOM - STORY_V2_CAR_TOP_LIMIT + 0.01);
    assert.ok(card.y >= STORY_V2_CAR_TOP_LIMIT - 0.01);
    assert.ok(card.y + card.h <= STORY_V2_CAR_BOTTOM + 0.01);
    assert.ok(Math.abs(card.x - (STORY_V2_WIDTH - card.w) / 2) < 0.1);
    assert.ok(Math.abs(card.w / card.h - w / h) < 0.001);
  }

  // carBox inválida cai no modo seguro
  assert.equal(normalizeCarBoxToPixels(1280, 960, [0, 0, 0, 0]), null);
  const invalidFallback = computeStoryV2CarPlacement(1280, 960, [0, 0, -1, 0.5]);
  assert.equal(invalidFallback.usedCarBox, false);
  assert.equal(invalidFallback.mode, "fullbleed-horizontal");

  // Recorte cover do painel de interior preserva proporção e cobre 100% da área
  const cover = computeStoryV2CoverCrop(1280, 960, 60, STORY_V2_DETAIL_BOX.y, 960, 210);
  assert.ok(cover.dw >= 960 && cover.dh >= 210);
  assert.ok(Math.abs(cover.dw / cover.dh - 1280 / 960) < 0.001);
});

test("letterSpacing: detecta suporte real no contexto e aplica fallback caractere a caractere idêntico em medição, desenho e auto-checagem", () => {
  resetLetterSpacingSupportCacheForTests();

  const nativeMock = createRichStoryMockContext({ nativeLetterSpacing: true });
  const fallbackMock = createRichStoryMockContext({ nativeLetterSpacing: false });

  assert.equal(supportsNativeCanvasLetterSpacing(nativeMock.ctx), true);
  assert.equal(supportsNativeCanvasLetterSpacing(fallbackMock.ctx), false);

  const font = '800 28px "__Archivo_Test"';
  const wNative = measureStoryV2TextWidth(nativeMock.ctx, "SUAGARAGEM.NET", font, 8);
  const wFallback = measureStoryV2TextWidth(fallbackMock.ctx, "SUAGARAGEM.NET", font, 8);
  assert.ok(Math.abs(wNative - wFallback) < 0.01);
  // Com spacing 8px em 14 caracteres, largura precisa superar largura sem spacing em 13*8 = 104px
  const wNoSpacing = measureStoryV2TextWidth(fallbackMock.ctx, "SUAGARAGEM.NET", font, 0);
  assert.ok(Math.abs(wFallback - wNoSpacing - 13 * 8) < 0.01);

  // No contexto sem suporte nativo, textos com letterSpacing são desenhados caractere a caractere
  const diagFallback: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(fallbackMock.ctx, baseVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    storyFontFamily: "__Archivo_Test",
    diagnostics: diagFallback,
  });

  // "À VISTA" tem spacing 7px -> no fallback vira 7 chamadas de 1 caractere com x crescente
  const aVistaChars = fallbackMock.texts.filter(
    (t) => Math.round(t.y) === STORY_V2_TICKET.y + 44,
  );
  assert.equal(aVistaChars.map((c) => c.text).join(""), "À VISTA");
  assert.equal(aVistaChars.length, 7);
  assert.ok(aVistaChars[6].x > aVistaChars[0].x);

  // Auto-checagem usa a largura COM espaçamento e aprova
  const aVistaBox = diagFallback.boxes.find((b) => b.label === "a-vista");
  assert.ok(aVistaBox);
  assert.ok(aVistaBox.w > measureStoryV2TextWidth(fallbackMock.ctx, "À VISTA", '800 27px "__Archivo_Test"', 0) + 30);

  const siteBox = diagFallback.boxes.find((b) => b.label === "site");
  assert.ok(siteBox);
  assert.ok(siteBox.x >= 40 && siteBox.x + siteBox.w <= STORY_V2_WIDTH - 40);

  const check = evaluateStoryV2SelfCheck(diagFallback.boxes);
  assert.equal(check.ok, true, check.issues.join(" | "));
});

test("Story V2 truncamento por palavras: respeita mínimos 22px (kicker) e 70px (modelo) sem cortar palavra no meio nem estourar margem", () => {
  const mock = createRichStoryMockContext({ nativeLetterSpacing: true });
  const font = '800 22px "__Archivo_Test"';
  const truncated = truncateStoryV2TextByWords(
    mock.ctx,
    "LIMITED 2.0 16V TURBO DIESEL 4X4 PACOTE HIGH TECH EXECUTIVO",
    420,
    font,
    2,
  );
  assert.ok(truncated.endsWith("…"));
  assert.ok(measureStoryV2TextWidth(mock.ctx, truncated, font, 2) <= 420);
  // Não corta palavra no meio (cada palavra antes do "…" existe inteira no original)
  const wordsOriginal = new Set(
    "LIMITED 2.0 16V TURBO DIESEL 4X4 PACOTE HIGH TECH EXECUTIVO".split(" "),
  );
  for (const w of truncated.slice(0, -1).split(" ")) {
    assert.ok(wordsOriginal.has(w), `Palavra truncada no meio: "${w}" em "${truncated}"`);
  }

  // Render real com versão muito longa e modelo muito longo
  const diagnostics: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(
    mock.ctx,
    {
      ...baseVehicle,
      brand: "Mercedes-Benz",
      model: "GRAND CHEROKEE LIMITED OVERLAND 4X4 TURBO DIESEL",
      version:
        "Limited 2.0 16V Turbo Diesel 4x4 Pacote High Tech Executivo Blindado",
    },
    {
      photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
      logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
      storyFontFamily: "__Archivo_Test",
      diagnostics,
    },
  );

  const kickerCall = mock.texts.find((t) => Math.round(t.y) === STORY_V2_KICKER_Y);
  const modelCall = mock.texts.find((t) => Math.round(t.y) === STORY_V2_MODEL_Y);
  assert.ok(kickerCall && modelCall);

  const kickerPx = Number(/(\d+)px/.exec(kickerCall.font)?.[1] ?? 0);
  const modelPx = Number(/(\d+)px/.exec(modelCall.font)?.[1] ?? 0);
  assert.ok(
    kickerPx >= STORY_V2_KICKER_MIN_PX,
    `Kicker encolheu abaixo de ${STORY_V2_KICKER_MIN_PX}px: ${kickerPx}px`,
  );
  assert.ok(
    modelPx >= STORY_V2_MODEL_MIN_PX,
    `Modelo encolheu abaixo de ${STORY_V2_MODEL_MIN_PX}px: ${modelPx}px`,
  );
  assert.ok(kickerCall.text.endsWith("…"));
  assert.ok(modelCall.text.endsWith("…"));

  const check = evaluateStoryV2SelfCheck(diagnostics.boxes);
  assert.equal(check.ok, true, check.issues.join(" | "));
});

test("Story V2 exige storyFontFamily obrigatória (nunca gera arte com fallback silencioso)", () => {
  const mock = createRichStoryMockContext();
  assert.throws(
    () => renderStoryV2Art(mock.ctx, baseVehicle, { photoImg: null }),
    /storyFontFamily obrigatória/,
  );
  assert.throws(
    () => renderPromoArt(mock.ctx, baseVehicle, "story", { storyFontFamily: "   " }),
    /storyFontFamily obrigatória/,
  );
});

test("Story V2 geometria do ingresso, ajuste de fonte e formatação de preço", () => {
  const ticket = computeStoryV2TicketLayout();
  assert.equal(ticket.x, 60);
  assert.equal(ticket.y, STORY_V2_TICKET.y);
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
    "COMPASS LONGITUDE TURBO FLEX",
    952,
    108,
    70,
    (px) => `italic 900 extra-condensed ${px}px "Archivo"`,
  );
  assert.ok(fitted.sizePx >= 70 && fitted.sizePx <= 108);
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

test("Story V2 regras invioláveis: sem amarelo/dourado, sem parcela, ATÉ 60X, @suagaragem1, zona segura, sanitização (inclusive transmissão) e vendido", () => {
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
      name: "Versão longa, preço R$ 1.250.000 e dados sensíveis sanitizados (inclusive transmissão)",
      vehicle: {
        ...baseVehicle,
        brand: "Mercedes-Benz",
        model: "COMPASS LONGITUDE",
        version:
          "Limited 2.0 16V Turbo Diesel 4x4 170cv 9 marchas Placa ABC1D23 CPF 123.456.789-00 Consignado",
        transmission: "Automático ABC1D23",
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

    assert.ok(mock.colorsUsed.includes(STORY_V2_RED));
    for (const color of mock.colorsUsed) {
      assert.doesNotMatch(
        color,
        /#FFC72C|#FFD700|#FF8A00|#F59E0B|yellow|gold/i,
        `Cor proibida "${color}" em "${scenario.name}"`,
      );
    }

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
    assert.doesNotMatch(
      joined,
      /ABC1D23|123\.456\.789-00|consignad|\b170cv\b|9 marchas/i,
    );

    if (scenario.vehicle.status === "vendido") {
      assert.match(joined, /VENDIDO/);
      assert.doesNotMatch(joined, /76\.900|À VISTA|\bR\$/);
      assert.doesNotMatch(joined, new RegExp(STORY_V2_DEFAULT_ARRIVAL_TAG));
    } else if (scenario.arrivalTag) {
      assert.match(joined, new RegExp(STORY_V2_DEFAULT_ARRIVAL_TAG));
    }
  }
});

test("Story V2 auto-checagem detecta texto sobre carro, borda, zona segura, sobreposição, rodapé e carro cortado", () => {
  const bad = evaluateStoryV2SelfCheck([
    { kind: "car", x: -10, y: STORY_V2_CAR_TOP_LIMIT, w: 1100, h: 700, label: "carro" },
    { kind: "text", x: 20, y: STORY_V2_SAFE_TOP - 20, w: 200, h: 40, label: "topo" },
    { kind: "text", x: 100, y: 600, w: 300, h: 50, label: "sobre-carro" },
    { kind: "text", x: 150, y: 610, w: 300, h: 50, label: "colide" },
    { kind: "text", x: 60, y: STORY_V2_SAFE_BOTTOM - 14, w: 300, h: 40, label: "baixo" },
    { kind: "visual", x: 10, y: STORY_V2_FOOTER_DOMAIN_Y - 26, w: 1060, h: 30, label: "site" },
    { kind: "visual", x: 60, y: 1750, w: 960, h: 210, label: "painel" },
  ]);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.includes("CARRO CORTADO")));
  assert.ok(bad.issues.some((i) => i.includes("TEXTO SOBRE O CARRO")));
  assert.ok(bad.issues.some((i) => i.includes("texto perto da borda")));
  assert.ok(bad.issues.some((i) => i.includes("texto fora da zona segura: topo")));
  assert.ok(bad.issues.some((i) => i.includes("texto fora da zona segura: baixo")));
  assert.ok(bad.issues.some((i) => i.includes("textos se tocam")));
  assert.ok(bad.issues.some((i) => i.includes("rodapé perto da borda")));
  assert.ok(bad.issues.some((i) => i.includes("elemento visual cortado: painel")));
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
    true,
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: "2026-11-25T14:59:59Z" },
      now,
    ),
    false,
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "disponivel", createdAt: null, stockEnteredAt: null },
      now,
    ),
    false,
  );
  assert.equal(
    shouldDefaultArrivalTag(
      { status: "vendido", createdAt: "2026-12-10T12:00:00Z" },
      now,
    ),
    false,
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
    true,
  );
});

test("ensureStoryV2FontLoaded: valida style, weight e stretch (extra-condensed 62.5% dentro de 62%–125%), cache, retry único e falha sem fallback", async () => {
  resetStoryFontCacheForTests();
  assert.equal(
    extractPrimaryFontFamily("'__Archivo_abc123', '__Archivo_Fallback_abc123'"),
    "__Archivo_abc123",
  );
  assert.deepEqual(parseFontWeightRange("100 900"), [100, 900]);
  assert.deepEqual(parseFontWeightRange("bold"), [700, 700]);
  assert.deepEqual(parseFontStretchRange("62% 125%"), [62, 125]);
  assert.deepEqual(parseFontStretchRange("extra-condensed"), [62.5, 62.5]);
  assert.equal(EXTRA_CONDENSED_STRETCH_PCT, 62.5);

  const descriptors = buildStoryV2FontDescriptors("__Archivo_abc123");
  assert.ok(
    descriptors.some((d) =>
      d.includes("italic 900 extra-condensed 100px __Archivo_abc123"),
    ),
  );

  // Confere faceMatchesStoryFontRequirement contra faixa do next/font (62% 125%, 100 900)
  const variableItalicFace: StoryFontFaceLike = {
    family: "__Archivo_ok",
    style: "italic",
    weight: "100 900",
    stretch: "62% 125%",
    status: "loaded",
  };
  assert.equal(
    faceMatchesStoryFontRequirement(variableItalicFace, "__Archivo_ok", {
      style: "italic",
      weight: 900,
      stretchPct: 62.5,
    }),
    true,
  );
  // Face sem eixo wdth (stretch: "normal" = 100%) NÃO pode satisfazer extra-condensed (62.5%)
  assert.equal(
    faceMatchesStoryFontRequirement(
      { ...variableItalicFace, stretch: "normal" },
      "__Archivo_ok",
      { style: "italic", weight: 900, stretchPct: 62.5 },
    ),
    false,
  );
  // Face com weight 400 NÃO pode satisfazer weight 900
  assert.equal(
    faceMatchesStoryFontRequirement(
      { ...variableItalicFace, weight: "400" },
      "__Archivo_ok",
      { style: "italic", weight: 900, stretchPct: 62.5 },
    ),
    false,
  );

  // 1. Caminho feliz + cache (segunda chamada não chama load de novo)
  let loadCalls = 0;
  const loadedFaces: StoryFontFaceLike[] = [
    {
      family: "__Archivo_ok",
      style: "normal",
      weight: "100 900",
      stretch: "62% 125%",
      status: "loaded",
    },
    {
      family: "__Archivo_ok",
      style: "italic",
      weight: "100 900",
      stretch: "62% 125%",
      status: "loaded",
    },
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
          weight: "100 900",
          stretch: "62% 125%",
          status: "loaded",
        },
      ];
    },
    check: () => attemptCount >= 2,
    ready: Promise.resolve(),
  };
  const rRetry = await ensureStoryV2FontLoaded("__Archivo_retry", flakyFonts);
  assert.deepEqual(rRetry, { ok: true, family: "__Archivo_retry", attempts: 2 });

  // 3. Fonte carregou só em largura normal (100%), sem extra-condensed -> bloqueia!
  const nonCondensedFonts: StoryFontFaceSetLike = {
    async load(font) {
      return [
        {
          family: "__Archivo_no_wdth",
          style: font.startsWith("italic") ? "italic" : "normal",
          weight: "100 900",
          stretch: "100%",
          status: "loaded",
        },
      ];
    },
    check: () => true,
    ready: Promise.resolve(),
  };
  const rNoWdth = await ensureStoryV2FontLoaded(
    "__Archivo_no_wdth",
    nonCondensedFonts,
  );
  assert.deepEqual(rNoWdth, {
    ok: false,
    family: "__Archivo_no_wdth",
    attempts: 2,
  });

  // 4. Falso positivo de document.fonts.check sem FontFace carregado -> bloqueia e NÃO fica preso no cache
  let missingCalls = 0;
  const missingFaceFonts: StoryFontFaceSetLike = {
    async load() {
      missingCalls += 1;
      return [];
    },
    check: () => true,
    ready: Promise.resolve(),
  };
  const rMissing1 = await ensureStoryV2FontLoaded(
    "__Archivo_missing",
    missingFaceFonts,
  );
  assert.deepEqual(rMissing1, {
    ok: false,
    family: "__Archivo_missing",
    attempts: 2,
  });
  const callsAfterFail = missingCalls;
  await ensureStoryV2FontLoaded("__Archivo_missing", missingFaceFonts);
  assert.ok(missingCalls > callsAfterFail, "Falha não deve ficar presa em cache");
});

test("canDownloadPromoArt (função pura): isola Feed/Capa do Story, bloqueia enquanto carrega ou ao trocar de veículo/seleção", () => {
  const nonStoryKeyA = buildPromoNonStoryRenderKey({ vehicleId: "v1", photoIdx: 0 });
  const storyKeyA = buildPromoStoryRenderKey({
    vehicleId: "v1",
    photoIdx: 0,
    detailIdx: 5,
    arrivalTag: true,
    storyFontFamily: "__Archivo_123",
  });

  // 1. Estado inicial (nada desenhado): tudo bloqueado
  const loadingState = {
    open: true,
    busyAction: null,
    expectedNonStoryKey: nonStoryKeyA,
    readyNonStoryKey: null,
    expectedStoryKey: storyKeyA,
    readyStoryKey: null,
    storyFontFamily: "__Archivo_123",
    storyFontError: null,
  };
  assert.equal(canDownloadPromoArt("feed", loadingState).allowed, false);
  assert.equal(canDownloadPromoArt("cover", loadingState).allowed, false);
  assert.equal(canDownloadPromoArt("story", loadingState).allowed, false);
  assert.equal(canDownloadPromoArt("zip", loadingState).allowed, false);
  assert.equal(
    canDownloadPromoArt("story", loadingState).reason,
    PROMO_ART_LOADING_MESSAGE,
  );

  // 1b. Fonte do Story ainda carregando (storyFontFamily === "" e storyFontError === null):
  // devolve mensagem neutra ("Preparando o Story…"), NÃO mensagem de falha de fonte
  const fontLoadingState = {
    ...loadingState,
    readyNonStoryKey: nonStoryKeyA,
    expectedStoryKey: "",
    readyStoryKey: null,
    storyFontFamily: "",
    storyFontError: null,
  };
  assert.equal(canDownloadPromoArt("feed", fontLoadingState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", fontLoadingState).allowed, true);
  assert.deepEqual(canDownloadPromoArt("story", fontLoadingState), {
    allowed: false,
    reason: STORY_FONT_LOADING_MESSAGE,
  });
  assert.notEqual(
    canDownloadPromoArt("story", fontLoadingState).reason,
    STORY_FONT_ERROR_MESSAGE,
  );
  assert.deepEqual(canDownloadPromoArt("zip", fontLoadingState), {
    allowed: false,
    reason: STORY_FONT_LOADING_MESSAGE,
  });

  // 2. Feed e Capa prontos enquanto Story falhou por fonte: Feed/Capa LIBERADOS, Story/ZIP BLOQUEADOS com erro explícito
  const storyFailedState = {
    ...loadingState,
    readyNonStoryKey: nonStoryKeyA,
    storyFontFamily: "",
    storyFontError: STORY_FONT_ERROR_MESSAGE,
  };
  assert.equal(canDownloadPromoArt("feed", storyFailedState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", storyFailedState).allowed, true);
  assert.equal(canDownloadPromoArt("story", storyFailedState).allowed, false);
  assert.equal(
    canDownloadPromoArt("story", storyFailedState).reason,
    STORY_FONT_ERROR_MESSAGE,
  );
  assert.equal(canDownloadPromoArt("zip", storyFailedState).allowed, false);
  assert.equal(
    canDownloadPromoArt("zip", storyFailedState).reason,
    STORY_FONT_ERROR_MESSAGE,
  );

  // 3. Tudo pronto para v1: todos liberados
  const readyState = {
    ...loadingState,
    readyNonStoryKey: nonStoryKeyA,
    readyStoryKey: storyKeyA,
  };
  assert.equal(canDownloadPromoArt("feed", readyState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", readyState).allowed, true);
  assert.equal(canDownloadPromoArt("story", readyState).allowed, true);
  assert.equal(canDownloadPromoArt("zip", readyState).allowed, true);

  // 4. Usuário troca para outro veículo (v2) antes de redesenhar: bloqueia tudo imediatamente (nunca baixa arte de v1!)
  const switchedVehicleState = {
    ...readyState,
    expectedNonStoryKey: buildPromoNonStoryRenderKey({
      vehicleId: "v2",
      photoIdx: 0,
    }),
    expectedStoryKey: buildPromoStoryRenderKey({
      vehicleId: "v2",
      photoIdx: 0,
      detailIdx: 2,
      arrivalTag: false,
      storyFontFamily: "__Archivo_123",
    }),
  };
  assert.equal(canDownloadPromoArt("feed", switchedVehicleState).allowed, false);
  assert.equal(canDownloadPromoArt("cover", switchedVehicleState).allowed, false);
  assert.equal(canDownloadPromoArt("story", switchedVehicleState).allowed, false);
  assert.equal(canDownloadPromoArt("zip", switchedVehicleState).allowed, false);

  // 5. Usuário muda só o painel/selo de v1: Feed/Capa continuam prontos, Story/ZIP aguardam novo desenho
  const switchedPanelState = {
    ...readyState,
    expectedStoryKey: buildPromoStoryRenderKey({
      vehicleId: "v1",
      photoIdx: 0,
      detailIdx: null,
      arrivalTag: false,
      storyFontFamily: "__Archivo_123",
    }),
  };
  assert.equal(canDownloadPromoArt("feed", switchedPanelState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", switchedPanelState).allowed, true);
  assert.equal(canDownloadPromoArt("story", switchedPanelState).allowed, false);
  assert.equal(canDownloadPromoArt("zip", switchedPanelState).allowed, false);

  // 6. Ação de download em andamento bloqueia todas as outras
  const busyState = { ...readyState, busyAction: "zip" };
  assert.equal(canDownloadPromoArt("feed", busyState).allowed, false);
  assert.equal(canDownloadPromoArt("story", busyState).allowed, false);
});

test("shouldAbortPromoDownload (função pura): aborta com aviso se a chave mudar ou limpar após await", () => {
  const nonStoryKeyA = buildPromoNonStoryRenderKey({ vehicleId: "v1", photoIdx: 0 });
  const nonStoryKeyB = buildPromoNonStoryRenderKey({ vehicleId: "v1", photoIdx: 2 });
  const storyKeyA = buildPromoStoryRenderKey({
    vehicleId: "v1",
    photoIdx: 0,
    detailIdx: 5,
    arrivalTag: true,
    storyFontFamily: "__Archivo_123",
  });
  const storyKeyB = buildPromoStoryRenderKey({
    vehicleId: "v1",
    photoIdx: 0,
    detailIdx: null,
    arrivalTag: false,
    storyFontFamily: "__Archivo_123",
  });

  const captured = {
    expectedNonStoryKey: nonStoryKeyA,
    expectedStoryKey: storyKeyA,
  };

  // 1. Chaves intactas: segue com o download
  assert.deepEqual(
    shouldAbortPromoDownload("feed", captured, {
      readyNonStoryKey: nonStoryKeyA,
      readyStoryKey: storyKeyA,
    }),
    { abort: false },
  );
  assert.deepEqual(
    shouldAbortPromoDownload("cover", captured, {
      readyNonStoryKey: nonStoryKeyA,
      readyStoryKey: storyKeyA,
    }),
    { abort: false },
  );
  assert.deepEqual(
    shouldAbortPromoDownload("story", captured, {
      readyNonStoryKey: nonStoryKeyA,
      readyStoryKey: storyKeyA,
    }),
    { abort: false },
  );
  assert.deepEqual(
    shouldAbortPromoDownload("zip", captured, {
      readyNonStoryKey: nonStoryKeyA,
      readyStoryKey: storyKeyA,
    }),
    { abort: false },
  );

  // 2. Painel/selo mudou ou limpou Story durante await: Story e ZIP abortam; Feed/Capa não dependem do Story
  const storyCleared = {
    readyNonStoryKey: nonStoryKeyA,
    readyStoryKey: null,
  };
  assert.equal(shouldAbortPromoDownload("feed", captured, storyCleared).abort, false);
  assert.equal(shouldAbortPromoDownload("cover", captured, storyCleared).abort, false);
  assert.deepEqual(shouldAbortPromoDownload("story", captured, storyCleared), {
    abort: true,
    reason: PROMO_DOWNLOAD_ABORTED_MESSAGE,
  });
  assert.deepEqual(shouldAbortPromoDownload("zip", captured, storyCleared), {
    abort: true,
    reason: PROMO_DOWNLOAD_ABORTED_MESSAGE,
  });

  // 3. Story redesenhou rápido para outra seleção durante await: Story e ZIP abortam por divergência de chave
  const storyChanged = {
    readyNonStoryKey: nonStoryKeyA,
    readyStoryKey: storyKeyB,
  };
  assert.equal(shouldAbortPromoDownload("story", captured, storyChanged).abort, true);
  assert.equal(shouldAbortPromoDownload("zip", captured, storyChanged).abort, true);

  // 4. Foto principal ou veículo mudou durante await: Feed, Capa e ZIP abortam
  const nonStoryChanged = {
    readyNonStoryKey: nonStoryKeyB,
    readyStoryKey: storyKeyA,
  };
  assert.deepEqual(shouldAbortPromoDownload("feed", captured, nonStoryChanged), {
    abort: true,
    reason: PROMO_DOWNLOAD_ABORTED_MESSAGE,
  });
  assert.deepEqual(shouldAbortPromoDownload("cover", captured, nonStoryChanged), {
    abort: true,
    reason: PROMO_DOWNLOAD_ABORTED_MESSAGE,
  });
  assert.deepEqual(shouldAbortPromoDownload("zip", captured, nonStoryChanged), {
    abort: true,
    reason: PROMO_DOWNLOAD_ABORTED_MESSAGE,
  });

  // 5. Modal fechou (chaves zeradas): tudo aborta
  const closedModal = {
    readyNonStoryKey: null,
    readyStoryKey: null,
  };
  assert.equal(shouldAbortPromoDownload("feed", captured, closedModal).abort, true);
  assert.equal(shouldAbortPromoDownload("story", captured, closedModal).abort, true);
  assert.equal(shouldAbortPromoDownload("zip", captured, closedModal).abort, true);
});

test("VehiclePromoKitModal: acessibilidade dos controles, rótulos distintos, bloqueio inicial de downloads e dica de vendido", () => {
  const htmlAvailable = renderToStaticMarkup(
    createElement(VehiclePromoKitModal, {
      vehicle: {
        ...baseVehicle,
        createdAt: new Date().toISOString(),
      },
      open: true,
      onClose: () => {},
    }),
  );

  // Grupos com role="group" + aria-labelledby
  assert.match(htmlAvailable, /role="group"[^>]*aria-labelledby="promo-main-photo-label"/);
  assert.match(htmlAvailable, /role="group"[^>]*aria-labelledby="promo-detail-photo-label"/);
  // Label in Name: texto visível coincide com o nome acessível (miniatura usa alt="" decorativo)
  assert.doesNotMatch(htmlAvailable, /aria-label="Foto do painel/);
  assert.match(
    htmlAvailable,
    /<button[^>]*aria-pressed="true"[^>]*>.*?alt="".*?<span>Foto 1<\/span><\/button>/,
  );
  assert.match(
    htmlAvailable,
    /<button[^>]*>.*?<span>Painel 3<\/span><\/button>/,
  );
  // Foto principal (1) fica desabilitada no seletor de painel com aria-describedby + texto sr-only
  assert.match(
    htmlAvailable,
    /<button[^>]*disabled=""[^>]*aria-describedby="promo-detail-main-photo-hint"[^>]*>.*?<span>Painel 1<\/span><\/button>/,
  );
  assert.match(
    htmlAvailable,
    /id="promo-detail-main-photo-hint"[^>]*class="sr-only"[^>]*>Já usada como foto principal\./,
  );
  // Controles novos: selo configurável, gancho, textareas editáveis e carrossel opcional
  assert.match(htmlAvailable, /role="group"[^>]*aria-labelledby="promo-badge-label"/);
  assert.match(htmlAvailable, /role="group"[^>]*aria-labelledby="promo-hook-label"/);
  assert.match(htmlAvailable, /Baixou o preço/);
  assert.match(htmlAvailable, /Garantia 3 meses/);
  assert.match(htmlAvailable, /OLX \/ Facebook Marketplace/);
  assert.match(htmlAvailable, /Restaurar padrão/);
  assert.match(htmlAvailable, /Compartilhar agora/);
  assert.match(htmlAvailable, /Gerar carrossel 4:5/);
  // Todos os botões de download começam desabilitados até os canvases ficarem prontos
  assert.match(htmlAvailable, /<button[^>]*disabled=""[^>]*>Baixar tudo \(ZIP\)<\/button>/);
  assert.match(htmlAvailable, /<button[^>]*disabled=""[^>]*>Baixar Story<\/button>/);
  // Estado acessível de espera no contêiner do Story
  assert.match(htmlAvailable, /aria-busy="true"/);
  assert.match(
    htmlAvailable,
    /role="status"[^>]*aria-live="polite"[^>]*>Preparando Story…<\/div>/,
  );
  assert.doesNotMatch(htmlAvailable, /\btext-xs\b|\btext-sm\b/);
  assert.doesNotMatch(htmlAvailable, /bg-brand-gradient/);

  // Veículo vendido: botões de selo desabilitados com aria-describedby explicativo
  const htmlSold = renderToStaticMarkup(
    createElement(VehiclePromoKitModal, {
      vehicle: {
        ...baseVehicle,
        status: "vendido",
      },
      open: true,
      onClose: () => {},
    }),
  );
  assert.match(htmlSold, /aria-describedby="promo-arrival-sold-hint"/);
  assert.match(htmlSold, /id="promo-arrival-sold-hint"[^>]*>Indisponível para veículos vendidos\./);

  // Veículo aguardando entrega: também bloqueia selo e gancho
  const htmlAwaiting = renderToStaticMarkup(
    createElement(VehiclePromoKitModal, {
      vehicle: {
        ...baseVehicle,
        status: "aguardando_entrega",
      },
      open: true,
      onClose: () => {},
    }),
  );
  assert.match(
    htmlAwaiting,
    /id="promo-arrival-sold-hint"[^>]*>Indisponível para veículos vendidos ou aguardando entrega\./,
  );
  assert.doesNotMatch(htmlAwaiting, /76\.900/);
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
      storyFontFamily: "__Archivo_Test",
      diagnostics,
    },
  );
  const allText = mock.texts.map((t) => t.text).join("\n");
  assert.match(allText, /CONSULTE/);
  assert.doesNotMatch(allText, /R\$\s*0/);
  const check = evaluateStoryV2SelfCheck(diagnostics.boxes);
  assert.equal(check.ok, true, check.issues.join(" | "));
});

test("Story V2 painel de interior: desenha o panorama 960×210 quando há foto interna e cartão base composto quando não há", () => {
  // 1. Com foto interna: presença do painel na caixa 960×210 em STORY_V2_DETAIL_BOX.y e domínio em STORY_V2_FOOTER_DOMAIN_Y
  const withDetail = createRichStoryMockContext();
  const diagWithDetail: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(withDetail.ctx, baseVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    detailImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    arrivalTag: true,
    storyFontFamily: "__Archivo_Test",
    diagnostics: diagWithDetail,
  });

  const panelBox = diagWithDetail.boxes.find((b) => b.label === "painel");
  assert.ok(panelBox, "Painel de interior precisa aparecer quando detailImg existe");
  assert.equal(panelBox.x, 60);
  assert.equal(panelBox.y, STORY_V2_DETAIL_BOX.y);
  assert.equal(panelBox.w, 960);
  assert.equal(panelBox.h, 210);
  assert.equal(
    diagWithDetail.boxes.some((b) => b.label === "painel-base"),
    false,
  );
  // 4 drawImages: fundo blur + foto principal + logo topo + foto do painel
  assert.equal(withDetail.draws.length, 4);
  assert.equal(withDetail.draws[3].filter, "none");
  assert.equal(evaluateStoryV2SelfCheck(diagWithDetail.boxes).ok, true);

  // 2. Sem foto interna: base institucional na mesma caixa 960×210 + logo + domínio sem vazio grande
  const withoutDetail = createRichStoryMockContext();
  const diagWithoutDetail: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(withoutDetail.ctx, baseVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    detailImg: null,
    arrivalTag: true,
    storyFontFamily: "__Archivo_Test",
    diagnostics: diagWithoutDetail,
  });

  const basePanel = diagWithoutDetail.boxes.find((b) => b.label === "painel-base");
  const baseLogo = diagWithoutDetail.boxes.find((b) => b.label === "logo-base");
  assert.ok(basePanel);
  assert.ok(baseLogo);
  assert.equal(basePanel.x, 60);
  assert.equal(basePanel.y, STORY_V2_DETAIL_BOX.y);
  assert.equal(basePanel.w, 960);
  assert.equal(basePanel.h, 210);
  assert.equal(evaluateStoryV2SelfCheck(diagWithoutDetail.boxes).ok, true);
});

test("escolha local da foto interna e estimação de carBox: prefere painel horizontal sobre externas e verticais", () => {
  const makeSyntheticRgba = (
    w: number,
    h: number,
    paint: (x: number, y: number) => [number, number, number],
  ) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = paint(x, y);
        const i = (y * w + x) * 4;
        out[i] = r;
        out[i + 1] = g;
        out[i + 2] = b;
        out[i + 3] = 255;
      }
    }
    return out;
  };

  const w = 64;
  const h = 48;

  // Cena externa típica: céu azul no topo, vegetação na faixa média, asfalto cinza embaixo
  const exteriorRgba = makeSyntheticRgba(w, h, (_x, y) => {
    if (y < h * 0.35) return [170, 200, 235]; // céu azul claro
    if (y < h * 0.52) return [70, 125, 65]; // vegetação verde
    return [135, 138, 142]; // asfalto homogêneo
  });
  const mainSignature = computePhotoColorSignature(exteriorRgba, w, h);

  // Cena interna de painel frontal: forro de teto + colunas A nas laterais do para-brisa,
  // metade inferior escura/neutra com botões e detalhes equilibrados L/R
  const interiorRgba = makeSyntheticRgba(w, h, (x, y) => {
    const inWindshield =
      y >= h * 0.06 && y < h * 0.24 && x >= w * 0.2 && x <= w * 0.8;
    if (inWindshield) return [190, 196, 202]; // para-brisa central
    const detail = ((x + y) % 3 === 0 ? 42 : 0) + (x % 7 === 0 ? 28 : 0);
    const base = 32 + detail;
    return [base, base + 2, base + 4];
  });

  // Cena externa traseira (céu + carro + asfalto) e close de roda/pneu escuro com topo claro
  const rearExteriorRgba = makeSyntheticRgba(w, h, (_x, y) => {
    if (y < h * 0.34) return [176, 204, 232];
    if (y < h * 0.54) return [65, 118, 60];
    return [132, 136, 140];
  });
  const wheelCloseupRgba = makeSyntheticRgba(w, h, (x, y) => {
    if (y < h * 0.36) return [210, 212, 216]; // paralama / fundo claro no topo
    const dx = x - w / 2;
    const dy = y - h * 0.65;
    const dist = Math.hypot(dx, dy);
    if (dist < 11) return [175, 178, 182]; // calota/aro claro
    if (dist < 18) return [32, 34, 38]; // pneu escuro
    return [145, 148, 152]; // piso cinza ao redor
  });

  const extScore = scoreDetailPhotoPixels({
    rgba: exteriorRgba,
    width: w,
    height: h,
    naturalWidth: 1280,
    naturalHeight: 960,
    index: 1,
    totalCount: 6,
    mainSignature,
  });
  const rearScore = scoreDetailPhotoPixels({
    rgba: rearExteriorRgba,
    width: w,
    height: h,
    naturalWidth: 1280,
    naturalHeight: 960,
    index: 2,
    totalCount: 6,
    mainSignature,
  });
  const wheelScore = scoreDetailPhotoPixels({
    rgba: wheelCloseupRgba,
    width: w,
    height: h,
    naturalWidth: 1280,
    naturalHeight: 960,
    index: 4,
    totalCount: 6,
    mainSignature,
  });
  const intHorizontal = scoreDetailPhotoPixels({
    rgba: interiorRgba,
    width: w,
    height: h,
    naturalWidth: 1280,
    naturalHeight: 960,
    index: 3,
    totalCount: 6,
    mainSignature,
  });
  const intVertical = scoreDetailPhotoPixels({
    rgba: interiorRgba,
    width: w,
    height: h,
    naturalWidth: 960,
    naturalHeight: 1280,
    index: 5,
    totalCount: 6,
    mainSignature,
  });

  assert.equal(intHorizontal.isLikelyInterior, true);
  assert.equal(isDetailPhotoConfident(intHorizontal), true);
  assert.ok(intHorizontal.score >= STORY_DETAIL_MIN_CONFIDENCE_SCORE);

  // Externas (frente, traseira, roda) e retrato vertical são rejeitadas pela confiança mínima
  assert.equal(isDetailPhotoConfident(extScore), false);
  assert.equal(isDetailPhotoConfident(rearScore), false);
  assert.equal(isDetailPhotoConfident(wheelScore), false);
  assert.equal(isDetailPhotoConfident(intVertical), false);
  assert.ok(intHorizontal.score > extScore.score + 40);
  assert.ok(intHorizontal.score > intVertical.score + 40);

  const picked = selectBestDetailPhoto(
    [extScore, rearScore, wheelScore, intVertical, intHorizontal],
    0,
  );
  assert.equal(picked.index, 3);
  assert.ok(picked.focusY >= 0.46 && picked.focusY <= 0.6);

  // Nenhuma candidata plausível (só externas/roda/retrato ou vazio) -> retorna null (cartão com logo), NUNCA foto externa
  assert.deepEqual(
    selectBestDetailPhoto([extScore, rearScore, wheelScore, intVertical], 0),
    { index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
  );
  assert.deepEqual(selectBestDetailPhoto([], 0), {
    index: null,
    focusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
  });
  // Nunca devolve o índice da foto principal
  assert.equal(selectBestDetailPhoto([intHorizontal], 3).index, null);

  // Lista de sondagem exclui a principal e inclui o índice tradicional de painel
  assert.deepEqual(resolveDetailProbeIndices(1, 0), []);
  const probes6 = resolveDetailProbeIndices(6, 0);
  assert.equal(probes6.includes(0), false);
  assert.equal(probes6.includes(5), true);
  assert.ok(probes6.length <= 6);

  // Estimação de carBox: foto vertical, uniforme, carro distante ou base poluída (interior) retornam null (fallback sem corte)
  const carW = 96;
  const carH = 72;
  const outdoorCarRgba = makeSyntheticRgba(carW, carH, (x, y) => {
    const insideCar =
      x >= carW * 0.22 &&
      x <= carW * 0.78 &&
      y >= carH * 0.34 &&
      y <= carH * 0.84;
    if (insideCar) return [24, 58, 168]; // carro azul saturado no centro
    if (y < carH * 0.32) return [185, 208, 232]; // céu uniforme
    return [136, 138, 140]; // asfalto uniforme
  });
  const uniformRgba = makeSyntheticRgba(carW, carH, () => [130, 132, 135]);
  const distantCarRgba = makeSyntheticRgba(carW, carH, (x, y) => {
    const tiny =
      x >= carW * 0.42 &&
      x <= carW * 0.58 &&
      y >= carH * 0.45 &&
      y <= carH * 0.62;
    return tiny ? [24, 58, 168] : [150, 152, 155];
  });
  const clutteredInteriorRgba = makeSyntheticRgba(carW, carH, (x, y) =>
    (x + y) % 2 === 0 ? [28, 30, 34] : [185, 180, 172],
  );

  assert.equal(
    estimateHorizontalCarBoxFromPixels({
      rgba: outdoorCarRgba,
      width: carW,
      height: carH,
      naturalWidth: 960,
      naturalHeight: 1280,
    }),
    null,
  );
  assert.equal(
    estimateHorizontalCarBoxFromPixels({
      rgba: uniformRgba,
      width: carW,
      height: carH,
      naturalWidth: 1280,
      naturalHeight: 960,
    }),
    null,
  );
  assert.equal(
    estimateHorizontalCarBoxFromPixels({
      rgba: distantCarRgba,
      width: carW,
      height: carH,
      naturalWidth: 1280,
      naturalHeight: 960,
    }),
    null,
  );
  assert.equal(
    estimateHorizontalCarBoxFromPixels({
      rgba: clutteredInteriorRgba,
      width: carW,
      height: carH,
      naturalWidth: 1280,
      naturalHeight: 960,
    }),
    null,
  );

  const estBox = estimateHorizontalCarBoxFromPixels({
    rgba: outdoorCarRgba,
    width: carW,
    height: carH,
    naturalWidth: 1280,
    naturalHeight: 960,
  });
  assert.ok(estBox !== null);
  // Contém o carro inteiro com margem de segurança (nunca corta)
  assert.ok(estBox[0] <= 0.22);
  assert.ok(estBox[0] + estBox[2] >= 0.78);
  assert.ok(estBox[1] <= 0.34);
  assert.ok(estBox[1] + estBox[3] >= 0.84);
});

test("veículo vendido no Story V2: oculta selo ACABOU DE CHEGAR e preço, preserva layout/painel e pula auto-detecção no modal", () => {
  const soldVehicle: PromoVehicle = {
    ...baseVehicle,
    status: "vendido",
    createdAt: new Date().toISOString(),
  };

  // 1. Render do Story V2 com detailImg fornecido: sem preço, sem selo de chegada, painel 960×210 preservado
  const mockWithDetail = createRichStoryMockContext();
  const diagWithDetail: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(mockWithDetail.ctx, soldVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    detailImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    arrivalTag: true,
    storyFontFamily: "__Archivo_Test",
    diagnostics: diagWithDetail,
  });
  const renderedTexts = mockWithDetail.texts.map((t) => t.text).join("\n");
  assert.doesNotMatch(renderedTexts, /ACABOU DE CHEGAR/);
  assert.doesNotMatch(renderedTexts, /76\.900|R\$/);
  assert.match(renderedTexts, /VENDIDO/);
  const panel = diagWithDetail.boxes.find((b) => b.label === "painel");
  assert.ok(panel, "Painel de interior continua suportado quando escolhido manualmente em vendido");
  assert.equal(panel.y, STORY_V2_DETAIL_BOX.y);
  assert.equal(evaluateStoryV2SelfCheck(diagWithDetail.boxes).ok, true);

  // 2. Estado do modal para vendido: pula auto-detecção (zero sondagens), usa cartão com logo por padrão e aceita override manual
  const soldModalDefault = resolvePromoKitModalState({
    open: true,
    vehicle: soldVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: soldVehicle.id },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(soldModalDefault.isSold, true);
  assert.equal(soldModalDefault.arrivalTagEnabled, false);
  assert.equal(soldModalDefault.shouldRunAutoDetail, false);
  assert.equal(soldModalDefault.isWaitingForAutoDetail, false);
  assert.equal(soldModalDefault.activeDetailIdx, null);

  const soldModalManualDetail = resolvePromoKitModalState({
    open: true,
    vehicle: soldVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: soldVehicle.id, detailIdx: 3, arrivalTag: true },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(soldModalManualDetail.arrivalTagEnabled, false);
  assert.equal(soldModalManualDetail.activeDetailIdx, 3);
  assert.equal(soldModalManualDetail.activeBadge, "none");
  assert.equal(soldModalManualDetail.activeHook, "entregue");

  // 3. aguardando_entrega no Story V2: mesma proteção (zero preço, zero selo, pula auto-detecção)
  const awaitingVehicle: PromoVehicle = {
    ...baseVehicle,
    status: "aguardando_entrega",
    createdAt: new Date().toISOString(),
  };
  const mockAwaiting = createRichStoryMockContext();
  renderStoryV2Art(mockAwaiting.ctx, awaitingVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    badge: "baixou_preco",
    storyFontFamily: "__Archivo_Test",
  });
  const awaitingText = mockAwaiting.texts.map((t) => t.text).join("\n");
  assert.doesNotMatch(awaitingText, /BAIXOU O PREÇO|76\.900|R\$/);
  assert.match(awaitingText, /VENDIDO/);

  const awaitingModal = resolvePromoKitModalState({
    open: true,
    vehicle: awaitingVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: awaitingVehicle.id, badge: "garantia_3_meses", hook: "oportunidade" },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(awaitingModal.isSold, true);
  assert.equal(awaitingModal.activeBadge, "none");
  assert.equal(awaitingModal.activeHook, "entregue");
  assert.equal(awaitingModal.shouldRunAutoDetail, false);

  // 4. Disponível com selo configurável no Story V2
  const mockBadge = createRichStoryMockContext();
  const diagBadge: StoryV2DiagnosticsSink = { boxes: [] };
  renderStoryV2Art(mockBadge.ctx, baseVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    badge: "garantia_3_meses",
    storyFontFamily: "__Archivo_Test",
    diagnostics: diagBadge,
  });
  assert.match(mockBadge.texts.map((t) => t.text).join("\n"), /GARANTIA 3 MESES/);
  assert.equal(evaluateStoryV2SelfCheck(diagBadge.boxes).ok, true);
});

test("escolha manual de detailIdx e photoIdx tem precedência total sobre a auto-detecção", () => {
  const autoKey = `${baseVehicle.id}|main:0|count:6`;
  const autoDetected5 = { key: autoKey, index: 5, focusY: 0.54 };

  // 1. Sem override manual: usa o resultado confiante da auto-detecção
  const autoState = resolvePromoKitModalState({
    open: true,
    vehicle: baseVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: baseVehicle.id },
    autoDetailState: autoDetected5,
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(autoState.activeDetailIdx, 5);
  assert.equal(autoState.activeDetailFocusY, 0.54);

  // 2. Override manual de painel (detailIdx = 2) sobrescreve auto-detecção e não dispara novas sondagens
  const manualDetail = resolvePromoKitModalState({
    open: true,
    vehicle: baseVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: baseVehicle.id, detailIdx: 2 },
    autoDetailState: autoDetected5,
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(manualDetail.activeDetailIdx, 2);
  assert.equal(manualDetail.shouldRunAutoDetail, false);
  assert.equal(manualDetail.isWaitingForAutoDetail, false);

  // 3. Override manual para "Sem painel" (detailIdx = null) prevalece sobre auto-detecção
  const manualNoPanel = resolvePromoKitModalState({
    open: true,
    vehicle: baseVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: baseVehicle.id, detailIdx: null },
    autoDetailState: autoDetected5,
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(manualNoPanel.activeDetailIdx, null);
  assert.equal(manualNoPanel.shouldRunAutoDetail, false);

  // 4. Override manual de foto principal (photoIdx = 2) atualiza foto e evita duplicar o painel igual à capa
  const manualMainSameAsDetail = resolvePromoKitModalState({
    open: true,
    vehicle: baseVehicle,
    photoListState: { vehicleId: "", status: "idle", photos: null, errorMessage: null },
    overrides: { vehicleId: baseVehicle.id, photoIdx: 2, detailIdx: 2 },
    autoDetailState: autoDetected5,
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: null,
    readyStoryKey: null,
  });
  assert.equal(manualMainSameAsDetail.activePhotoIdx, 2);
  assert.equal(manualMainSameAsDetail.activeDetailIdx, null);
  assert.equal(
    manualMainSameAsDetail.expectedNonStoryKey,
    buildPromoNonStoryRenderKey({ vehicleId: baseVehicle.id, photoIdx: 2 }),
  );
});

test("falha na busca da lista de fotos (?list=1): nunca marca pronto calado, expõe alerta/retry e mantém Feed/Capa independentes", async () => {
  // 1. !res.ok (HTTP 500)
  const res500 = await fetchPromoPhotoList({
    url: "/api/fotos/story/v1?list=1",
    fetchImpl: async () => new Response("erro", { status: 500 }),
  });
  assert.deepEqual(res500, {
    ok: false,
    errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
    aborted: false,
  });

  // 2. Erro de rede
  const resNetwork = await fetchPromoPhotoList({
    url: "/api/fotos/story/v1?list=1",
    fetchImpl: async () => {
      throw new Error("Failed to fetch");
    },
  });
  assert.equal(resNetwork.ok, false);
  assert.equal(resNetwork.aborted, false);

  // 3. JSON inválido
  const resBadJson = await fetchPromoPhotoList({
    url: "/api/fotos/story/v1?list=1",
    fetchImpl: async () => new Response("<html>502</html>", { status: 200 }),
  });
  assert.equal(resBadJson.ok, false);

  // 4. Payload JSON sem array photos
  const resBadShape = await fetchPromoPhotoList({
    url: "/api/fotos/story/v1?list=1",
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
  });
  assert.equal(resBadShape.ok, false);

  // 5. Timeout estourado
  const resTimeout = await fetchPromoPhotoList({
    url: "/api/fotos/story/v1?list=1",
    timeoutMs: 20,
    fetchImpl: (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      }),
  });
  assert.equal(resTimeout.ok, false);
  assert.equal(resTimeout.aborted, false);

  // 6. Estado do modal em falha de hidratação: exibe alerta, não fica preso, libera Story com cartão-logo e Feed/Capa independentes
  const tableVehicle: PromoVehicle = {
    ...baseVehicle,
    photos: [baseVehicle.photos![0]],
    photoCount: 6,
  };
  const nonStoryKey = buildPromoNonStoryRenderKey({
    vehicleId: tableVehicle.id,
    photoIdx: 0,
  });
  const storyFallbackKey = buildPromoStoryRenderKey({
    vehicleId: tableVehicle.id,
    photoIdx: 0,
    detailIdx: null,
    arrivalTag: false,
    storyFontFamily: "__Archivo_Test",
  });

  const failedState = resolvePromoKitModalState({
    open: true,
    vehicle: tableVehicle,
    photoListState: {
      vehicleId: tableVehicle.id,
      status: "error",
      photos: null,
      errorMessage: PROMO_PHOTO_LIST_ERROR_MESSAGE,
    },
    overrides: { vehicleId: tableVehicle.id },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: nonStoryKey,
    readyStoryKey: storyFallbackKey,
  });

  assert.equal(failedState.isWaitingForPhotoList, false);
  assert.equal(failedState.photoListError, PROMO_PHOTO_LIST_ERROR_MESSAGE);
  assert.equal(failedState.effectivePhotos.length, 1);
  assert.equal(failedState.activeDetailIdx, null);
  assert.equal(canDownloadPromoArt("feed", failedState.readinessState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", failedState.readinessState).allowed, true);
  assert.equal(canDownloadPromoArt("story", failedState.readinessState).allowed, true);
  assert.equal(canDownloadPromoArt("zip", failedState.readinessState).allowed, true);

  // 7. Após retry bem-sucedido, o alerta some e todas as 6 fotos ficam disponíveis
  const recoveredState = resolvePromoKitModalState({
    open: true,
    vehicle: tableVehicle,
    photoListState: {
      vehicleId: tableVehicle.id,
      status: "ready",
      photos: baseVehicle.photos ?? [],
      errorMessage: null,
    },
    overrides: { vehicleId: tableVehicle.id },
    autoDetailState: {
      key: `${tableVehicle.id}|main:0|count:6`,
      index: 5,
      focusY: 0.54,
    },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: nonStoryKey,
    readyStoryKey: null,
  });
  assert.equal(recoveredState.photoListError, null);
  assert.equal(recoveredState.photoCount, 6);
  assert.equal(recoveredState.activeDetailIdx, 5);
});

test("runBoundedDetailProbes: limita concorrência, aplica timeout por imagem e teto global sem travar o Story", async () => {
  // 1. Concorrência limitada a 3 por vez
  let inFlight = 0;
  let maxInFlight = 0;
  const bounded = await runBoundedDetailProbes({
    items: [0, 1, 2, 3, 4, 5, 6],
    concurrency: 3,
    perItemTimeoutMs: 200,
    totalTimeoutMs: 500,
    load: async (item) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      return `ok-${item}`;
    },
  });
  assert.equal(bounded.timedOut, false);
  assert.ok(maxInFlight <= 3, `maxInFlight esperado <= 3, obtido ${maxInFlight}`);
  assert.deepEqual(bounded.results, [
    "ok-0",
    "ok-1",
    "ok-2",
    "ok-3",
    "ok-4",
    "ok-5",
    "ok-6",
  ]);

  // 2. Timeout individual aborta a imagem travada sem impedir as demais
  let abortedHungItem = false;
  const partialTimeout = await runBoundedDetailProbes({
    items: ["fast", "hung", "fast2"],
    concurrency: 3,
    perItemTimeoutMs: 25,
    totalTimeoutMs: 300,
    load: (item, signal) =>
      new Promise<string | undefined>((resolve) => {
        if (item === "hung") {
          signal.addEventListener(
            "abort",
            () => {
              abortedHungItem = true;
              resolve(undefined);
            },
            { once: true },
          );
          return;
        }
        setTimeout(() => resolve(`img-${item}`), 5);
      }),
  });
  assert.equal(partialTimeout.timedOut, true);
  assert.equal(abortedHungItem, true);
  assert.equal(partialTimeout.results[0], "img-fast");
  assert.equal(partialTimeout.results[1], undefined);
  assert.equal(partialTimeout.results[2], "img-fast2");

  // 3. Teto global aborta tudo que ainda estiver pendente e libera com fallback seguro (cartão com logo)
  let globalAborts = 0;
  const globalTimeout = await runBoundedDetailProbes({
    items: [1, 2, 3],
    concurrency: 3,
    perItemTimeoutMs: 500,
    totalTimeoutMs: 30,
    load: (_item, signal) =>
      new Promise<string | undefined>((resolve) => {
        signal.addEventListener(
          "abort",
          () => {
            globalAborts++;
            resolve(undefined);
          },
          { once: true },
        );
      }),
  });
  assert.equal(globalTimeout.timedOut, true);
  assert.equal(globalAborts, 3);
  assert.deepEqual(globalTimeout.results, [undefined, undefined, undefined]);
  assert.equal(selectBestDetailPhoto([], 0).index, null);
});

test("Story e ZIP ficam bloqueados durante isWaitingForPhotoList e isWaitingForAutoDetail enquanto Feed e Capa seguem liberados", () => {
  const tableVehicle: PromoVehicle = {
    ...baseVehicle,
    photos: [baseVehicle.photos![0]],
    photoCount: 6,
  };
  const nonStoryKey = buildPromoNonStoryRenderKey({
    vehicleId: tableVehicle.id,
    photoIdx: 0,
  });

  // 1. Janela isWaitingForPhotoList (hidratação em andamento): Feed/Capa LIBERADOS, Story/ZIP BLOQUEADOS
  const waitingPhotoList = resolvePromoKitModalState({
    open: true,
    vehicle: tableVehicle,
    photoListState: {
      vehicleId: tableVehicle.id,
      status: "loading",
      photos: null,
      errorMessage: null,
    },
    overrides: { vehicleId: tableVehicle.id },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: nonStoryKey,
    readyStoryKey: null,
  });
  assert.equal(waitingPhotoList.isWaitingForPhotoList, true);
  assert.equal(waitingPhotoList.isStoryPreparing, true);
  assert.equal(canDownloadPromoArt("feed", waitingPhotoList.readinessState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", waitingPhotoList.readinessState).allowed, true);
  assert.deepEqual(canDownloadPromoArt("story", waitingPhotoList.readinessState), {
    allowed: false,
    reason: STORY_PREPARING_MESSAGE,
  });
  assert.deepEqual(canDownloadPromoArt("zip", waitingPhotoList.readinessState), {
    allowed: false,
    reason: STORY_PREPARING_MESSAGE,
  });

  // 2. Janela isWaitingForAutoDetail (fotos hidratadas, sondagem de painel em andamento): Feed/Capa LIBERADOS, Story/ZIP BLOQUEADOS
  const waitingAutoDetail = resolvePromoKitModalState({
    open: true,
    vehicle: baseVehicle,
    photoListState: {
      vehicleId: baseVehicle.id,
      status: "ready",
      photos: baseVehicle.photos ?? [],
      errorMessage: null,
    },
    overrides: { vehicleId: baseVehicle.id },
    autoDetailState: { key: "", index: null, focusY: STORY_DETAIL_DEFAULT_FOCUS_Y },
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    busyAction: null,
    readyNonStoryKey: nonStoryKey,
    readyStoryKey: null,
  });
  assert.equal(waitingAutoDetail.isWaitingForPhotoList, false);
  assert.equal(waitingAutoDetail.isWaitingForAutoDetail, true);
  assert.equal(waitingAutoDetail.isStoryPreparing, true);
  assert.equal(canDownloadPromoArt("feed", waitingAutoDetail.readinessState).allowed, true);
  assert.equal(canDownloadPromoArt("cover", waitingAutoDetail.readinessState).allowed, true);
  assert.deepEqual(canDownloadPromoArt("story", waitingAutoDetail.readinessState), {
    allowed: false,
    reason: STORY_PREPARING_MESSAGE,
  });
  assert.deepEqual(canDownloadPromoArt("zip", waitingAutoDetail.readinessState), {
    allowed: false,
    reason: STORY_PREPARING_MESSAGE,
  });

  // 3. Mesmo se canDownloadPromoArt receber chaves preenchidas com flag de espera ativa, Story e ZIP continuam bloqueados
  const readyStoryKey = buildPromoStoryRenderKey({
    vehicleId: baseVehicle.id,
    photoIdx: 0,
    detailIdx: 5,
    arrivalTag: false,
    storyFontFamily: "__Archivo_Test",
  });
  const defensiveCheck = {
    open: true,
    busyAction: null,
    expectedNonStoryKey: nonStoryKey,
    readyNonStoryKey: nonStoryKey,
    expectedStoryKey: readyStoryKey,
    readyStoryKey,
    storyFontFamily: "__Archivo_Test",
    storyFontError: null,
    isWaitingForAutoDetail: true,
  };
  assert.equal(canDownloadPromoArt("feed", defensiveCheck).allowed, true);
  assert.equal(canDownloadPromoArt("cover", defensiveCheck).allowed, true);
  assert.equal(canDownloadPromoArt("story", defensiveCheck).allowed, false);
  assert.equal(canDownloadPromoArt("zip", defensiveCheck).allowed, false);
});

test("Story V2 deslocamento vertical uniforme: sobe o bloco inteiro até equilibrar margens visíveis (<= 4 px) sem cortar o carro", () => {
  // Referência do layout base do #667 antes do deslocamento
  const baseline = {
    logoY: 282,
    arrivalTagY: 284,
    carTopLimit: 346,
    carBottom: 1068,
    kickerY: 1112,
    modelY: 1200,
    specY: 1252,
    ticketY: 1276,
    contactY: 1518,
    safeBottom: 1536,
    detailAccentY: 1580,
    detailBoxY: 1596,
    footerDomainY: 1866,
  } as const;

  const shift = STORY_V2_CONTENT_SHIFT_UP;
  assert.equal(shift, 117);

  // Todas as coordenadas sobem exatamente pelo mesmo deslocamento (posições relativas preservadas)
  assert.equal(baseline.logoY - STORY_V2_LOGO_Y, shift);
  assert.equal(baseline.arrivalTagY - STORY_V2_ARRIVAL_TAG_Y, shift);
  assert.equal(baseline.carTopLimit - STORY_V2_CAR_TOP_LIMIT, shift);
  assert.equal(baseline.carBottom - STORY_V2_CAR_BOTTOM, shift);
  assert.equal(baseline.kickerY - STORY_V2_KICKER_Y, shift);
  assert.equal(baseline.modelY - STORY_V2_MODEL_Y, shift);
  assert.equal(baseline.specY - STORY_V2_SPEC_Y, shift);
  assert.equal(baseline.ticketY - STORY_V2_TICKET.y, shift);
  assert.equal(baseline.contactY - STORY_V2_CONTACT_Y, shift);
  assert.equal(baseline.safeBottom - STORY_V2_SAFE_BOTTOM, shift);
  assert.equal(baseline.detailAccentY - STORY_V2_DETAIL_ACCENT_Y, shift);
  assert.equal(baseline.detailBoxY - STORY_V2_DETAIL_BOX.y, shift);
  assert.equal(baseline.footerDomainY - STORY_V2_FOOTER_DOMAIN_Y, shift);

  // Zona segura superior acompanha a logo na nova posição equilibrada
  assert.equal(STORY_V2_SAFE_TOP, STORY_V2_LOGO_Y);
  assert.equal(STORY_V2_LOGO_Y, 165);
  assert.equal(STORY_V2_ARRIVAL_TAG_Y, 167);
  assert.equal(STORY_V2_SAFE_BOTTOM, 1419);
  assert.ok(STORY_V2_CAR_TOP_LIMIT > 0);

  // Margens visíveis equilibradas (diferença <= 4 px) com e sem selo:
  // logo-wordmark.png (887×160) desenhado com h=54 tem ~9 px de padding superior
  const logoVisibleTop = STORY_V2_LOGO_Y + 9;
  const badgeVisibleTop = STORY_V2_ARRIVAL_TAG_Y;
  const beforeBottomMargin = STORY_V2_HEIGHT - baseline.footerDomainY;
  const afterBottomMargin = STORY_V2_HEIGHT - STORY_V2_FOOTER_DOMAIN_Y;
  assert.equal(afterBottomMargin, 171);
  assert.ok(Math.abs(logoVisibleTop - afterBottomMargin) <= 4);
  assert.ok(Math.abs(badgeVisibleTop - afterBottomMargin) <= 4);
  assert.ok(afterBottomMargin > beforeBottomMargin);
  // Altura útil da área do carro permanece intacta (722 px)
  assert.equal(
    STORY_V2_CAR_BOTTOM - STORY_V2_CAR_TOP_LIMIT,
    baseline.carBottom - baseline.carTopLimit,
  );

  // Todos os estados do Story (com painel, sem painel, sem selo, vendido) passam com zero corte
  const states: Array<{
    name: string;
    vehicle: PromoVehicle;
    withDetail: boolean;
    arrivalTag: boolean;
    carBox: NormalizedCarBox | null;
  }> = [
    {
      name: "com painel e selo (carBox)",
      vehicle: baseVehicle,
      withDetail: true,
      arrivalTag: true,
      carBox: [304 / 1280, 344 / 960, 719 / 1280, 496 / 960],
    },
    {
      name: "sem painel (cartão com logo) e com selo",
      vehicle: baseVehicle,
      withDetail: false,
      arrivalTag: true,
      carBox: [304 / 1280, 344 / 960, 719 / 1280, 496 / 960],
    },
    {
      name: "com painel e sem selo (fullbleed)",
      vehicle: baseVehicle,
      withDetail: true,
      arrivalTag: false,
      carBox: null,
    },
    {
      name: "vendido sem painel",
      vehicle: { ...baseVehicle, status: "vendido" },
      withDetail: false,
      arrivalTag: true,
      carBox: null,
    },
    {
      name: "vendido com painel manual",
      vehicle: { ...baseVehicle, status: "vendido" },
      withDetail: true,
      arrivalTag: true,
      carBox: null,
    },
  ];

  for (const state of states) {
    const mock = createRichStoryMockContext();
    const diagnostics: StoryV2DiagnosticsSink = { boxes: [] };
    renderStoryV2Art(mock.ctx, state.vehicle, {
      photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
      logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
      detailImg: state.withDetail
        ? { complete: true, naturalWidth: 1280, naturalHeight: 960 }
        : null,
      carBox: state.carBox,
      arrivalTag: state.arrivalTag,
      storyFontFamily: "__Archivo_Test",
      diagnostics,
    });

    const check = evaluateStoryV2SelfCheck(diagnostics.boxes);
    assert.equal(check.ok, true, `${state.name}: ${check.issues.join(" | ")}`);

    // Fundo desfocado continua cobrindo 100% da tela 1080×1920
    const blurDraw = mock.draws[0];
    assert.ok(blurDraw && blurDraw.filter.includes("blur("));
    assert.ok(blurDraw.dw >= STORY_V2_WIDTH && blurDraw.dh >= STORY_V2_HEIGHT);

    // Logo, painel/cartão e domínio nas novas posições deslocadas
    const logoBox = diagnostics.boxes.find((b) => b.label === "logo");
    const footerPanel = diagnostics.boxes.find(
      (b) => b.label === (state.withDetail ? "painel" : "painel-base"),
    );
    const siteBox = diagnostics.boxes.find((b) => b.label === "site");
    assert.ok(logoBox && footerPanel && siteBox);
    assert.equal(logoBox.y, STORY_V2_LOGO_Y);
    assert.equal(footerPanel.y, STORY_V2_DETAIL_BOX.y);
    assert.ok(siteBox.y + siteBox.h < STORY_V2_HEIGHT);
    assert.ok(
      STORY_V2_HEIGHT - (siteBox.y + siteBox.h) > beforeBottomMargin,
      `${state.name}: margem inferior precisa ter crescido`,
    );
  }

  // Feed e Capa permanecem intocados
  assert.deepEqual(PROMO_ART_SPECS.feed.safeArea, {
    top: 24,
    bottom: 1326,
    left: 60,
    right: 1020,
  });
  assert.deepEqual(PROMO_ART_SPECS.cover.safeArea, {
    top: 24,
    bottom: 1056,
    left: 60,
    right: 1020,
  });
});
