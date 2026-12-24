import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  COVER_CARD_HEIGHT,
  COVER_CARD_WIDTH,
  COVER_PHOTO_BOX,
  FEED_CARD_HEIGHT,
  FEED_CARD_WIDTH,
  FEED_PHOTO_BOX,
  PROMO_APPOINTMENT_TEXT,
  PROMO_ART_ORDER,
  PROMO_ART_SPECS,
  PROMO_BRAND_RED,
  PROMO_DOMAIN_TEXT,
  PROMO_LOGO_SRC,
  PROMO_SERVICE_AREAS_TEXT,
  PROMO_TRADE_FINANCE_TEXT,
  STORY_CARD_HEIGHT,
  STORY_CARD_WIDTH,
  STORY_PHOTO_BOX,
  buildInstagramPromo,
  buildMarketplacePromo,
  buildPromoFileName,
  buildPromoZipFileName,
  buildWhatsAppPromo,
  buildZipArchive,
  canUseVehiclePromoKit,
  computePerfectCircleSeal,
  computePhotoBox4x3Layout,
  computeProportionalPlacement,
  crc32,
  renderPromoArt,
  resolvePromoDetailProbeSrc,
  resolvePromoPhotoListUrl,
  resolvePromoPhotoSrc,
  resolvePromoTransmission,
  sanitizePromoText,
  shouldFetchPromoVehiclePhotos,
  type PromoCanvasContext2D,
  type PromoVehicle,
} from "./vehicle-promo-kit";
import { site } from "./site";
import { PROMO_HOOK_OPTIONS } from "./vehicle-promo-options";
import { VehiclePromoKitModal } from "@/components/admin/VehiclePromoKitModal";
import { SheetActions } from "@/components/admin/vehicles-table/SheetActions";
import type { VehicleRow } from "@/components/admin/VehiclesTable";

const mockVehicle: PromoVehicle = {
  id: "cmshv22g9000fl204fk6qz9l2",
  brand: "Toyota",
  model: "Corolla",
  version: "XEi 2.0",
  year: 2021,
  yearModel: 2022,
  km: 42000,
  transmission: "Automático",
  fuel: "Flex",
  color: "Prata",
  price: 119900,
  status: "disponivel",
  consigned: false,
  plate: "RBA1E23",
  chassis: "9BRBL3HE1M0123456",
  renavam: "01234567890",
  accessories: ["Ar-condicionado", "Direção elétrica", "Câmera de ré"],
  photos: [{ url: "https://pub-revisao123.r2.dev/corolla-capa.webp" }],
};

function makeMockVehicleRow(overrides: Partial<VehicleRow> = {}): VehicleRow {
  return {
    id: mockVehicle.id,
    category: "carro",
    brand: mockVehicle.brand,
    model: mockVehicle.model,
    version: mockVehicle.version ?? null,
    year: mockVehicle.year,
    yearModel: mockVehicle.yearModel,
    km: mockVehicle.km,
    price: mockVehicle.price,
    status: mockVehicle.status,
    locationCity: "linhares",
    featured: false,
    inStoreName: false,
    hasSpareKey: true,
    hasManual: true,
    purchasePrice: 100000,
    consigned: false,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    updatedAt: new Date("2026-10-02T12:00:00Z"),
    transmission: mockVehicle.transmission ?? "Automático",
    color: mockVehicle.color ?? null,
    photos: [
      {
        url: "https://pub-revisao123.r2.dev/corolla-capa.webp",
        thumbnailUrl: null,
      },
    ],
    sale: null,
    costsTotal: 0,
    photoCount: 1,
    ...overrides,
  };
}

function createMockCanvasContext() {
  const texts: Array<{
    text: string;
    font: string;
    x: number;
    y: number;
    fill: unknown;
  }> = [];
  const rects: Array<{
    x: number;
    y: number;
    w: number;
    h: number;
    fill: unknown;
  }> = [];
  const draws: Array<{
    dx: number;
    dy: number;
    dw: number;
    dh: number;
    filter: string;
  }> = [];
  const arcs: Array<{ x: number; y: number; radius: number }> = [];
  const fillsUsed: string[] = [];
  const fontsUsed: string[] = [];
  const filterStack: string[] = [];

  const ctx: PromoCanvasContext2D = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    filter: "none",
    fillRect(x, y, w, h) {
      if (typeof this.fillStyle === "string") fillsUsed.push(this.fillStyle);
      rects.push({ x, y, w, h, fill: this.fillStyle });
    },
    strokeRect() {},
    fillText(text, x, y) {
      if (typeof this.fillStyle === "string") fillsUsed.push(this.fillStyle);
      fontsUsed.push(this.font);
      texts.push({ text, font: this.font, x, y, fill: this.fillStyle });
    },
    measureText(text) {
      const sizeMatch = /(\d+)px/.exec(this.font);
      const px = sizeMatch ? Number(sizeMatch[1]) : 24;
      const factor = this.font.includes("Barlow Condensed") ? 0.46 : 0.58;
      return { width: text.length * px * factor };
    },
    save() {
      filterStack.push(this.filter ?? "none");
    },
    restore() {
      this.filter = filterStack.pop() ?? "none";
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {
      if (typeof this.fillStyle === "string") fillsUsed.push(this.fillStyle);
    },
    stroke() {},
    rect() {},
    clip() {},
    arc(x, y, radius) {
      arcs.push({ x, y, radius });
    },
    drawImage(_img, dx, dy, dw, dh) {
      draws.push({ dx, dy, dw, dh, filter: this.filter ?? "none" });
    },
  };

  return { ctx, texts, rects, draws, arcs, fillsUsed, fontsUsed };
}

test("resolvePromoTransmission e sanitizePromoText: câmbio só Manual ou Automático e bloqueio total de placa, chassi, RENAVAM, cv/marchas e consignado", () => {
  assert.equal(resolvePromoTransmission("XEi 2.0", "CVT"), "Automático");
  assert.equal(resolvePromoTransmission("1.8 Dualogic", "Automatizado"), "Automático");
  assert.equal(resolvePromoTransmission("1.0 Semi-automático", ""), "Automático");
  assert.equal(resolvePromoTransmission("EX 1.5 Manual", "Automático"), "Manual");
  assert.equal(resolvePromoTransmission("1.0", "Mecânico"), "Manual");
  assert.equal(resolvePromoTransmission("", ""), "");

  const dirty =
    "XEi 2.0 177cv 7 marchas Consignado Placa RBA1E23 ABC-1234 Chassi 9BRBL3HE1M0123456 Renavam 01234567890";
  const cleaned = sanitizePromoText(dirty);
  assert.equal(cleaned, "XEi 2.0");
  assert.doesNotMatch(cleaned, /RBA1E23|ABC-1234|9BRBL3HE1M0123456|01234567890/);
  assert.doesNotMatch(cleaned, /cv\b|marchas?|consignad/i);
});

test("buildInstagramPromo: gera legenda pronta sem URL longa (link na bio), garantia 3 meses, 60x/18x, até 5 hashtags e sem preço/garantia quando vendido ou aguardando entrega", () => {
  const hrvVehicle: PromoVehicle = {
    ...mockVehicle,
    model: "HR-V",
    version: "EXL 1.8 140cv 7 marchas CVT",
    transmission: "CVT",
    consigned: true,
    accessories: ["Bancos em couro", "Placa RBA1E23", "CPF 123.456.789-00", "Multimídia"],
  };
  const text = buildInstagramPromo(hrvVehicle);

  assert.match(text, /Toyota HR-V EXL 1\.8 — 2021\/2022/);
  assert.match(text, /💰 R\$\s*119\.900 à vista/);
  assert.match(text, /• Ano: 2021\/2022/);
  assert.match(text, /• KM: 42\.000 km/);
  assert.match(text, /• Câmbio: Automático/);
  assert.match(text, /Garantia de 3 meses \(motor e câmbio\)/);
  assert.match(text, /60x/);
  assert.match(text, /18x/);
  assert.ok(text.includes(PROMO_SERVICE_AREAS_TEXT));
  assert.ok(text.includes(PROMO_APPOINTMENT_TEXT));
  assert.ok(text.includes(site.whatsappLabel));
  assert.ok(text.includes(site.instagram));
  assert.ok(text.includes(PROMO_DOMAIN_TEXT));
  // Sem URL longa não-clicável na legenda do Instagram
  assert.doesNotMatch(text, /https?:\/\/\S+/);
  assert.match(text, /Link na bio:\s*suagaragem\.net/);

  const hashtags = text.match(/#[a-z0-9]+/g) ?? [];
  assert.ok(hashtags.length > 0 && hashtags.length <= 5, `Esperado até 5 hashtags, obteve ${hashtags.length}: ${hashtags.join(" ")}`);
  assert.deepEqual(hashtags, [
    "#garagem",
    "#hrv",
    "#toyota",
    "#linhares",
    "#seminovos",
  ]);

  assert.doesNotMatch(text, /RBA1E23|9BRBL3HE1M0123456|01234567890|123\.456\.789-00|\bCPF\b/);
  assert.doesNotMatch(text, /140cv|7 marchas/i);
  assert.doesNotMatch(text, /consignad/i);
  assert.doesNotMatch(text, /parcela|entrada\s*\+/i);
  assert.doesNotMatch(text, /Sua Garagem/);
  assert.doesNotMatch(text, /Lagoa Santa|\(31\)|24x|\/veiculo\//i);
  assert.doesNotMatch(
    text,
    /loja digital|loja física|pontos de venda|atendimento com hora marcada/i,
  );

  // Carro vendido ou aguardando entrega nunca exibe valor nem garantia
  for (const soldStatus of ["vendido", "aguardando_entrega"] as const) {
    const soldText = buildInstagramPromo({ ...mockVehicle, status: soldStatus });
    assert.match(soldText, /Veículo vendido/);
    assert.doesNotMatch(soldText, /119\.900|Garantia de 3 meses/i);
  }
});

test("buildWhatsAppPromo: inclui UTM limpa, emoji moto vs carro, gancho, @suagaragem1, câmbio e bloqueia preço em vendido/aguardando entrega", () => {
  const text = buildWhatsAppPromo({
    ...mockVehicle,
    consigned: true,
    transmission: "cvt",
  });

  assert.match(text, /🚗 \*Toyota Corolla XEi 2\.0\*/);
  assert.match(text, /Acabou de chegar na Garagem/);
  assert.match(text, /📅 Ano: 2021\/2022/);
  assert.match(text, /🛣️ KM: 42\.000 km/);
  assert.match(text, /⚙️ Câmbio: Automático/);
  assert.match(text, /💰 À vista: \*R\$\s*119\.900\*/);
  assert.match(text, /Garantia de 3 meses \(motor e câmbio\)/);
  assert.match(text, /Aceitamos troca · Financiamos em até 60x · Cartão em até 18x/);
  assert.ok(text.includes(PROMO_SERVICE_AREAS_TEXT));
  assert.ok(text.includes(PROMO_APPOINTMENT_TEXT));
  assert.ok(text.includes(site.whatsappLabel));
  assert.ok(text.includes(site.instagram));
  assert.match(
    text,
    /https:\/\/www\.suagaragem\.net\/estoque\/toyota-corolla-xei-2-0-2022-cmshv22g9000fl204fk6qz9l2\?utm_source=whatsapp&utm_medium=status&utm_campaign=kit_divulgacao/,
  );
  assert.doesNotMatch(text, /RBA1E23|9BRBL3HE1M0123456|01234567890|consignad/i);
  assert.doesNotMatch(text, /Lagoa Santa|\(31\)|24x|\/veiculo\//i);
  assert.doesNotMatch(
    text,
    /loja digital|loja física|pontos de venda|atendimento com hora marcada|Sua Garagem/i,
  );

  // Moto usa emoji de moto e gancho oportunidade
  const motoText = buildWhatsAppPromo(
    { ...mockVehicle, category: "moto", brand: "Honda", model: "CB 500X" },
    { hook: "oportunidade" },
  );
  assert.match(motoText, /🏍️ \*Honda CB 500X/);
  assert.match(motoText, /Oportunidade na Garagem/);

  // Vendido, aguardando_entrega e gancho entregue ocultam preço e garantia
  for (const [vehicleVariant, opts] of [
    [{ ...mockVehicle, status: "vendido" }, undefined],
    [{ ...mockVehicle, status: "aguardando_entrega" }, undefined],
    [mockVehicle, { hook: "entregue" as const }],
  ] as const) {
    const soldText = buildWhatsAppPromo(vehicleVariant, opts);
    assert.match(soldText, /Veículo vendido/);
    assert.doesNotMatch(soldText, /119\.900|Garantia de 3 meses/i);
  }
});

test("buildMarketplacePromo: gera anúncio limpo para OLX/Marketplace sem placa, chassi, FIPE, parcela ou consignado", () => {
  const olx = buildMarketplacePromo({
    ...mockVehicle,
    accessories: [
      "Ar-condicionado",
      "Abaixo da Tabela FIPE",
      "Parcelas baixas",
      "Entrada + 48x",
      "Placa RBA1E23",
      "Consignado particular",
      "Direção elétrica",
    ],
  });
  assert.match(olx, /Toyota Corolla XEi 2\.0 2021\/2022/);
  assert.match(olx, /Valor à vista: R\$\s*119\.900/);
  assert.match(olx, /Combustível: Flex/);
  assert.match(olx, /Cor: Prata/);
  assert.match(olx, /Ar-condicionado/);
  assert.match(olx, /Direção elétrica/);
  assert.match(olx, /Garantia de 3 meses \(motor e câmbio\)/);
  assert.doesNotMatch(
    olx,
    /RBA1E23|9BRBL3HE1M0123456|01234567890|FIPE|parcela|entrada\s*\+|consignad|Sua Garagem|loja física|loja digital|hora marcada/i,
  );

  const olxAwaiting = buildMarketplacePromo({
    ...mockVehicle,
    status: "aguardando_entrega",
  });
  assert.match(olxAwaiting, /Status: Veículo vendido/);
  assert.doesNotMatch(olxAwaiting, /119\.900|Garantia de 3 meses/i);
});

test("textos prontos do Kit de Divulgação (disponível e vendido): usa somente dados reais da Garagem e bloqueia regressão de outra loja", () => {
  const ecosportAvailable: PromoVehicle = {
    id: "cmficticioecosport0001",
    brand: "Ford",
    model: "EcoSport",
    version: "FreeStyle 1.5",
    year: 2019,
    yearModel: 2020,
    km: 68000,
    transmission: "Automático",
    fuel: "Flex",
    color: "Branco",
    price: 69900,
    status: "disponivel",
    consigned: false,
    plate: "PPD9A12",
    chassis: "9BFZB55P9L8123456",
    renavam: "00987654321",
    accessories: [
      "Ar-condicionado",
      "Direção elétrica",
      "Central multimídia",
      "Câmera de ré",
    ],
  };
  const ecosportSold: PromoVehicle = {
    ...ecosportAvailable,
    status: "vendido",
  };
  const ecosportAwaiting: PromoVehicle = {
    ...ecosportAvailable,
    status: "aguardando_entrega",
  };

  for (const [label, vehicle, isSold] of [
    ["disponível", ecosportAvailable, false],
    ["vendido", ecosportSold, true],
    ["aguardando entrega", ecosportAwaiting, true],
  ] as const) {
    const ig = buildInstagramPromo(vehicle);
    const wa = buildWhatsAppPromo(vehicle);
    const olx = buildMarketplacePromo(vehicle);

    for (const [channel, text] of [
      ["Instagram", ig],
      ["WhatsApp", wa],
      ["OLX", olx],
    ] as const) {
      assert.doesNotMatch(
        text,
        /Lagoa Santa/i,
        `${channel} (${label}) não pode conter Lagoa Santa`,
      );
      assert.doesNotMatch(
        text,
        /\(31\)/,
        `${channel} (${label}) não pode conter DDD (31)`,
      );
      assert.doesNotMatch(
        text,
        /24x/i,
        `${channel} (${label}) não pode conter 24x`,
      );
      assert.doesNotMatch(
        text,
        /\/veiculo\//i,
        `${channel} (${label}) não pode conter /veiculo/`,
      );
      assert.doesNotMatch(
        text,
        /99263|8706|99623|6706/,
        `${channel} (${label}) não pode conter telefone trocado/de outra loja`,
      );

      assert.match(text, /Linhares/);
      assert.ok(text.includes("(27) 99633-0706"));
      assert.ok(text.includes("@suagaragem1"));
      if (channel === "WhatsApp") {
        assert.match(
          text,
          /https:\/\/www\.suagaragem\.net\/estoque\/ford-ecosport-freestyle-1-5-2020-cmficticioecosport0001\?utm_source=whatsapp&utm_medium=status&utm_campaign=kit_divulgacao/,
        );
      } else {
        assert.doesNotMatch(text, /https?:\/\/\S+/);
        assert.ok(text.includes("suagaragem.net"));
      }

      if (isSold) {
        assert.match(text, /Veículo vendido/);
        assert.doesNotMatch(text, /69\.900|Garantia de 3 meses/i);
      } else {
        assert.match(text, /69\.900/);
        assert.match(text, /60x/i);
        assert.match(text, /18x/i);
        assert.match(text, /Garantia de 3 meses/i);
      }
    }

    const hashtags = ig.match(/#[^\s#]+/g) ?? [];
    assert.ok(
      hashtags.length <= 5,
      `Legenda do Instagram (${label}) deve ter no máximo 5 hashtags, obteve ${hashtags.length}: ${hashtags.join(" ")}`,
    );
    for (const tag of hashtags) {
      assert.match(tag, /^#[a-z0-9]+$/);
    }
  }
});

test("layout e geometria das 3 artes: FEED 1080x1350, STORY 1080x1920 e CAPA 1080x1080 com quadros 4:3, fundo desfocado sem barras pretas e safe zones", () => {
  assert.equal(FEED_CARD_WIDTH, 1080);
  assert.equal(FEED_CARD_HEIGHT, 1350);
  assert.equal(STORY_CARD_WIDTH, 1080);
  assert.equal(STORY_CARD_HEIGHT, 1920);
  assert.equal(COVER_CARD_WIDTH, 1080);
  assert.equal(COVER_CARD_HEIGHT, 1080);

  // Quadro da foto é estritamente 4:3 nas três artes
  assert.equal(FEED_PHOTO_BOX.width / FEED_PHOTO_BOX.height, 4 / 3);
  assert.equal(STORY_PHOTO_BOX.width / STORY_PHOTO_BOX.height, 4 / 3);
  assert.equal(COVER_PHOTO_BOX.width / COVER_PHOTO_BOX.height, 4 / 3);

  // Enquadramento 4:3 com foto vertical 9:16: fundo desfocado cobrindo 100% + frente contain sem filtro
  const portrait = computePhotoBox4x3Layout(720, 1280, FEED_PHOTO_BOX);
  assert.equal(portrait.needsBlurredBackdrop, true);
  assert.ok(portrait.backdrop.width >= FEED_PHOTO_BOX.width);
  assert.ok(portrait.backdrop.height >= FEED_PHOTO_BOX.height);
  assert.equal(Math.round(portrait.foreground.height), 720);
  assert.equal(Math.round(portrait.foreground.width), 405);

  // Foto nativa 4:3 (1440x1080): sem camada extra de blur
  const native4x3 = computePhotoBox4x3Layout(1440, 1080, COVER_PHOTO_BOX);
  assert.equal(native4x3.needsBlurredBackdrop, false);
  assert.equal(Math.round(native4x3.foreground.width), 760);
  assert.equal(Math.round(native4x3.foreground.height), 570);

  // Logo proporcional nunca distorce o aspect ratio real (887x160)
  const logoPlaced = computeProportionalPlacement(887, 160, {
    x: 60,
    y: 30,
    width: 330,
    height: 64,
  });
  assert.ok(Math.abs(logoPlaced.width / logoPlaced.height - 887 / 160) < 0.001);

  // Selo circular é sempre um círculo perfeito (width === height, radius === diameter / 2)
  const seal = computePerfectCircleSeal(540, 280, 120);
  assert.equal(seal.width, 120);
  assert.equal(seal.height, 120);
  assert.equal(seal.radius, 60);
  assert.equal(seal.innerBox.width, seal.innerBox.height);
});

test("renderPromoArt: desenha Feed, Story e Capa com Barlow Condensed itálica, Sora/Inter, vermelho do logo (nunca dourado), foto sem alterar cor e suporte a consignado e vendido", () => {
  const root = process.cwd();
  assert.equal(
    existsSync(join(root, "public/fonts/BarlowCondensed-ExtraBoldItalic.ttf")),
    true,
  );
  assert.equal(
    existsSync(join(root, "public/fonts/BarlowCondensed-OFL.txt")),
    true,
  );
  assert.equal(existsSync(join(root, "public", PROMO_LOGO_SRC)), true);

  for (const kind of PROMO_ART_ORDER) {
    const spec = PROMO_ART_SPECS[kind];
    const mock = createMockCanvasContext();

    renderPromoArt(
      mock.ctx,
      {
        ...mockVehicle,
        consigned: true,
        version: "XEi 2.0 177cv CVT",
        transmission: "CVT",
      },
      kind,
      {
        photoImg: { complete: true, naturalWidth: 720, naturalHeight: 1280 },
        logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
        ...(kind === "story" ? { storyFontFamily: '"Archivo"' } : {}),
      },
    );

    // Fundo da dimensão exata da arte
    assert.ok(
      mock.rects.some(
        (r) => r.x === 0 && r.y === 0 && r.w === spec.width && r.h === spec.height,
      ),
    );

    // 1 drawImage para o logo + 2 drawImages para a foto (fundo blur + frente sem filtro)
    // No Story V2 sem detailImg também desenha o logo na base limpa (total 4 drawImages).
    if (kind === "story") {
      assert.equal(mock.draws.length, 4);
      assert.match(mock.draws[0].filter, /blur\(/); // fundo desfocado tela cheia
      assert.equal(mock.draws[1].filter, "none"); // foto principal sem alterar cor
      assert.equal(mock.draws[2].filter, "none"); // logo topo sem filtro
      assert.equal(mock.draws[3].filter, "none"); // logo base limpa sem filtro
    } else {
      assert.equal(mock.draws.length, 3);
      assert.equal(mock.draws[0].filter, "none"); // logo real sem filtro
      assert.match(mock.draws[1].filter, /blur\(/); // fundo 4:3 desfocado
      assert.equal(mock.draws[2].filter, "none"); // foto principal sem alterar cor!
    }

    // Vermelho do logo usado como destaque principal e ZERO dourado/amarelo
    assert.ok(mock.fillsUsed.includes(PROMO_BRAND_RED));
    for (const color of mock.fillsUsed) {
      assert.doesNotMatch(color, /#FFC72C|#FFD700|#FF8A00|gold/i);
    }

    // Fontes: Feed e Capa seguem com Barlow/Sora/Inter; Story V2 usa só Archivo
    if (kind === "story") {
      assert.ok(
        mock.fontsUsed.some((f) => /italic\s+900\s+extra-condensed\s+\d+px\s+"Archivo"/.test(f)),
      );
      assert.ok(mock.fontsUsed.every((f) => !/Barlow|Sora|Inter/.test(f)));
    } else {
      assert.ok(
        mock.fontsUsed.some((f) => /italic\s+800\s+\d+px\s+"Barlow Condensed"/.test(f)),
      );
      assert.ok(mock.fontsUsed.some((f) => f.includes('"Sora"')));
      assert.ok(mock.fontsUsed.some((f) => f.includes('"Inter"')));
    }

    // Textos obrigatórios e segurança de dados
    // Agrupa chamadas por linha Y para validar tanto desenho nativo quanto fallback caractere a caractere
    const byLine = new Map<number, string[]>();
    for (const item of mock.texts) {
      const key = Math.round(item.y);
      const list = byLine.get(key) ?? [];
      list.push(item.text);
      byLine.set(key, list);
    }
    const allText = [
      ...mock.texts.map((t) => t.text),
      ...[...byLine.values()].map((parts) => parts.join("")),
    ].join("\n");
    assert.match(allText, /TOYOTA/);
    assert.match(allText, /COROLLA/);
    assert.match(allText, /2021\/2022/);
    assert.match(allText, /42\.000 km/);
    assert.match(allText, /Automático/);
    assert.doesNotMatch(allText, /\bCVT\b|\b177cv\b|RBA1E23|9BRBL3HE1M0123456|consignad/i);
    assert.ok(allText.includes(site.whatsappLabel));
    if (kind === "story") {
      assert.match(allText, /R\$/);
      assert.match(allText, /119\.900/);
      assert.match(allText, /ACEITAMOS TROCA/);
      assert.match(allText, /FINANCIAMOS EM/);
      assert.match(allText, /ATÉ 60X/);
      assert.ok(allText.includes(site.instagram));
      assert.match(allText, /SUAGARAGEM\.NET/);
    } else {
      assert.match(allText, /R\$\s*119\.900/);
      assert.ok(allText.includes(PROMO_TRADE_FINANCE_TEXT));
      assert.ok(allText.includes(PROMO_SERVICE_AREAS_TEXT));
      assert.ok(allText.includes(PROMO_DOMAIN_TEXT));
    }

    // Safe zone vertical estrita no Story V2 (250..1504 para textos essenciais;
    // SUAGARAGEM.NET fica no rodapé visual abaixo da zona segura).
    if (kind === "story") {
      assert.equal(spec.safeArea.top, 250);
      assert.equal(spec.safeArea.bottom, 1504);
      for (const [lineY, parts] of byLine.entries()) {
        if (parts.join("") === "SUAGARAGEM.NET") continue;
        assert.ok(
          lineY >= spec.safeArea.top && lineY <= spec.safeArea.bottom,
          `Texto "${parts.join("")}" fora da zona segura do Story (y=${lineY})`,
        );
      }
    }

    // Carro vendido na arte nunca desenha preço
    const soldMock = createMockCanvasContext();
    renderPromoArt(
      soldMock.ctx,
      { ...mockVehicle, status: "vendido" },
      kind,
      kind === "story" ? { storyFontFamily: '"Archivo"' } : undefined,
    );
    const soldLines = new Map<number, string[]>();
    for (const item of soldMock.texts) {
      const key = Math.round(item.y);
      const list = soldLines.get(key) ?? [];
      list.push(item.text);
      soldLines.set(key, list);
    }
    const soldText = [
      ...soldMock.texts.map((t) => t.text),
      ...[...soldLines.values()].map((parts) => parts.join("")),
    ].join("\n");
    assert.match(soldText, /VENDIDO/);
    assert.doesNotMatch(soldText, /119\.900|PREÇO À VISTA|À VISTA|\bR\$/);
  }

  // Se o logo for quadrado 1:1 num box quadrado, usa selo circular perfeito (arc)
  const sealMock = createMockCanvasContext();
  const squareLogo = { complete: true, naturalWidth: 1024, naturalHeight: 1024 };
  renderPromoArt(sealMock.ctx, mockVehicle, "feed", { logoImg: squareLogo });
  assert.equal(sealMock.draws[0].filter, "none");
});

test("buildZipArchive e nomes de arquivo: gera pacote ZIP válido com CRC-32 exato e os 3 arquivos PNG", () => {
  assert.equal(canUseVehiclePromoKit(mockVehicle), true);
  assert.equal(canUseVehiclePromoKit({ ...mockVehicle, consigned: true }), true);
  assert.equal(canUseVehiclePromoKit(null), false);

  const feedName = buildPromoFileName(mockVehicle, "feed");
  const storyName = buildPromoFileName(mockVehicle, "story");
  const coverName = buildPromoFileName(mockVehicle, "cover");
  const zipName = buildPromoZipFileName(mockVehicle);

  assert.match(feedName, /-feed-1080x1350\.png$/);
  assert.match(storyName, /-story-1080x1920\.png$/);
  assert.match(coverName, /-capa-1080x1080\.png$/);
  assert.match(zipName, /^kit-divulgacao-.*\.zip$/);

  const samplePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);

  const zipBytes = buildZipArchive([
    { name: feedName, data: samplePng },
    { name: storyName, data: samplePng },
    { name: coverName, data: samplePng },
  ]);

  const view = new DataView(zipBytes.buffer);
  // Assinatura Local File Header (PK\x03\x04)
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // Assinatura End of Central Directory nos últimos 22 bytes (PK\x05\x06)
  const eocdOffset = zipBytes.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 3); // 3 arquivos no ZIP

  const zipAscii = new TextDecoder().decode(zipBytes);
  assert.ok(zipAscii.includes(feedName));
  assert.ok(zipAscii.includes(storyName));
  assert.ok(zipAscii.includes(coverName));
});

test("resolvePromoPhotoSrc, modal e menus: funciona para consignados, alvos >= 44px, fonte >= 16px e sem crossOrigin externo", () => {
  const consignedVehicle: PromoVehicle = { ...mockVehicle, consigned: true };

  const r2Src = resolvePromoPhotoSrc(consignedVehicle);
  assert.match(r2Src, /^\/api\/fotos\/story\//);
  assert.ok(r2Src.includes(encodeURIComponent(mockVehicle.id)));

  const localSrc = resolvePromoPhotoSrc({
    ...consignedVehicle,
    photos: [{ url: "/branding/placeholder-car.png" }],
  });
  assert.equal(localSrc, "/branding/placeholder-car.png");

  const htmlConsignedModal = renderToStaticMarkup(
    createElement(VehiclePromoKitModal, {
      vehicle: consignedVehicle,
      open: true,
      onClose: () => {},
    }),
  );
  assert.match(htmlConsignedModal, /Baixar tudo \(ZIP\)/);
  assert.match(htmlConsignedModal, /Baixar Feed/);
  assert.match(htmlConsignedModal, /Baixar Story/);
  assert.match(htmlConsignedModal, /Baixar Capa/);
  assert.match(htmlConsignedModal, /Copiar legenda do Instagram/);
  assert.match(htmlConsignedModal, /Copiar texto do WhatsApp/);
  assert.doesNotMatch(htmlConsignedModal, /consigned-promo-modal-blocked/);
  assert.doesNotMatch(htmlConsignedModal, /\btext-xs\b|\btext-sm\b/);
  assert.doesNotMatch(htmlConsignedModal, /bg-brand-gradient/);

  const modalSource = readFileSync(
    new URL("../components/admin/VehiclePromoKitModal.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(modalSource, /crossOrigin\s*=\s*["']anonymous["']/);
  assert.match(modalSource, /document\.fonts\?\.ready/);

  // SheetActions e VehicleActionsMenu liberam Kit de divulgação também em consignado
  const noop = () => {};
  const consignedSheetHtml = renderToStaticMarkup(
    createElement(SheetActions, {
      vehicle: makeMockVehicleRow({ consigned: true }),
      busy: false,
      close: noop,
      onStatus: noop,
      onFeatured: noop,
      onDuplicate: noop,
      onMarkSold: noop,
      onMarkSoldSimple: noop,
      onDelete: noop,
      onPromo: noop,
    }),
  );
  assert.match(consignedSheetHtml, /Kit de divulgação/);
  assert.doesNotMatch(consignedSheetHtml, /consigned-promo-blocked/);

  const actionsMenuSource = readFileSync(
    new URL(
      "../components/admin/vehicle-form/VehicleActionsMenu.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(actionsMenuSource, /consigned-promo-blocked/);
  assert.match(actionsMenuSource, /Kit de divulgação/);
});

test("GET /api/fotos/story/[vehicleId]: exige sessão admin (401 antes do DB), bloqueia SSRF (400) e serve foto same-origin para estoque próprio e consignado (200)", async () => {
  let archiveDownloadCalls = 0;
  let prismaFindCalls = 0;
  let sessionActive = true;
  let dbVehicle: {
    photos: Array<{ id: string; url: string; thumbnailUrl?: string | null }>;
  } | null = {
    photos: [
      {
        id: "p1",
        url: "https://pub-revisao123.r2.dev/corolla-capa.webp",
        thumbnailUrl: "/api/fotos/corolla-capa-card.webp",
      },
      {
        id: "p2",
        url: "https://pub-revisao123.r2.dev/corolla-painel.webp",
        thumbnailUrl: "/api/fotos/corolla-painel-card.webp",
      },
    ],
  };

  const require = createRequire(import.meta.url);
  const downloadedUrls: string[] = [];
  const loader = Module as unknown as {
    _load: (id: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = loader._load;
  loader._load = function (id, parent, isMain) {
    if (id === "@/lib/auth") {
      return {
        getSession: async () => (sessionActive ? { adminId: "admin-1" } : null),
      };
    }
    if (id === "@/lib/prisma") {
      return {
        prisma: {
          vehicle: {
            findFirst: async () => {
              prismaFindCalls++;
              return dbVehicle;
            },
          },
        },
      };
    }
    if (id === "@/lib/photo-archive-download") {
      return {
        vehiclePhotoStoragePath: (url: string) =>
          url.includes("pub-revisao123.r2.dev/") ? "corolla-capa.webp" : null,
        loadArchiveOriginal: async (url: string) => {
          archiveDownloadCalls++;
          downloadedUrls.push(url);
          return {
            bytes: new Uint8Array([137, 80, 78, 71]),
            contentType: "image/png",
          };
        },
      };
    }
    return originalLoad.call(this, id, parent, isMain);
  };

  let GET: typeof import("../app/api/fotos/story/[vehicleId]/route").GET;
  try {
    ({ GET } = require("../app/api/fotos/story/[vehicleId]/route.ts"));
  } finally {
    loader._load = originalLoad;
  }

  const params = Promise.resolve({ vehicleId: mockVehicle.id });

  // 1. Sem sessão -> 401 ANTES de consultar o banco (inclusive para ?list=1 e veículo inexistente)
  sessionActive = false;
  prismaFindCalls = 0;
  const unauthRes = await GET(
    new Request(`https://site.test/api/fotos/story/${mockVehicle.id}`),
    { params },
  );
  assert.equal(unauthRes.status, 401);
  assert.equal(prismaFindCalls, 0);

  const unauthListRes = await GET(
    new Request(`https://site.test/api/fotos/story/${mockVehicle.id}?list=1`),
    { params },
  );
  assert.equal(unauthListRes.status, 401);
  assert.equal(prismaFindCalls, 0);

  const unauthMissingRes = await GET(
    new Request("https://site.test/api/fotos/story/veiculo-inexistente?list=1"),
    { params: Promise.resolve({ vehicleId: "veiculo-inexistente" }) },
  );
  assert.equal(unauthMissingRes.status, 401);
  assert.equal(prismaFindCalls, 0);

  // 2. ?list=1 autenticado retorna a lista ordenada sem baixar bytes do Storage
  sessionActive = true;
  const listRes = await GET(
    new Request(`https://site.test/api/fotos/story/${mockVehicle.id}?list=1`),
    { params },
  );
  assert.equal(listRes.status, 200);
  assert.equal(listRes.headers.get("cache-control"), "private, no-store");
  const listJson = (await listRes.json()) as {
    photos: Array<{ id: string; url: string; thumbnailUrl?: string | null }>;
  };
  assert.equal(listJson.photos.length, 2);
  assert.equal(listJson.photos[1].url, "https://pub-revisao123.r2.dev/corolla-painel.webp");
  assert.equal(archiveDownloadCalls, 0);

  // 2b. ?list=1 autenticado para veículo inexistente -> 404
  const savedVehicle = dbVehicle;
  dbVehicle = null;
  const missingListRes = await GET(
    new Request(`https://site.test/api/fotos/story/${mockVehicle.id}?list=1`),
    { params },
  );
  assert.equal(missingListRes.status, 404);
  dbVehicle = savedVehicle;

  // 3. URL externa arbitrária fora do acervo -> 400 (anti-SSRF)
  const ssrfRes = await GET(
    new Request(
      `https://site.test/api/fotos/story/${mockVehicle.id}?url=${encodeURIComponent("https://evil.example.com/x.jpg")}`,
    ),
    { params },
  );
  assert.equal(ssrfRes.status, 400);

  // 4. Próprio ou consignado válido -> 200 inline same-origin (full-res)
  const okRes = await GET(
    new Request(`https://site.test/api/fotos/story/${mockVehicle.id}`),
    { params },
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("content-type"), "image/png");
  assert.equal(okRes.headers.get("content-disposition"), "inline");
  assert.equal(okRes.headers.get("cache-control"), "private, max-age=300");
  assert.equal((await okRes.arrayBuffer()).byteLength, 4);
  assert.equal(archiveDownloadCalls, 1);

  // 5. ?probe=1 com thumbnailUrl no R2 baixa a versão leve e aumenta cache privado
  dbVehicle = {
    photos: [
      {
        id: "p1",
        url: "https://pub-revisao123.r2.dev/corolla-capa.webp",
        thumbnailUrl: "https://pub-revisao123.r2.dev/corolla-capa-card.webp",
      },
    ],
  };
  const probeRes = await GET(
    new Request(
      `https://site.test/api/fotos/story/${mockVehicle.id}?url=${encodeURIComponent("https://pub-revisao123.r2.dev/corolla-capa.webp")}&probe=1`,
    ),
    { params },
  );
  assert.equal(probeRes.status, 200);
  assert.equal(probeRes.headers.get("x-promo-probe"), "1");
  assert.equal(probeRes.headers.get("cache-control"), "private, max-age=1800");
  assert.equal(
    downloadedUrls[1],
    "https://pub-revisao123.r2.dev/corolla-capa-card.webp",
  );
});

test("Feed V2 e Capa V2: exibem selo configurável quando disponível e ocultam selo e preço em aguardando_entrega", () => {
  for (const kind of ["feed", "cover"] as const) {
    const mockAvail = createMockCanvasContext();
    renderPromoArt(mockAvail.ctx, mockVehicle, kind, {
      badge: "baixou_preco",
      photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
      logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    });
    const availText = mockAvail.texts.map((t) => t.text).join("\n");
    assert.match(availText, /BAIXOU O PREÇO/);
    assert.match(availText, /119\.900/);

    const mockAwaiting = createMockCanvasContext();
    renderPromoArt(
      mockAwaiting.ctx,
      { ...mockVehicle, status: "aguardando_entrega" },
      kind,
      {
        badge: "garantia_3_meses",
        photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
        logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
      },
    );
    const awaitingText = mockAwaiting.texts.map((t) => t.text).join("\n");
    assert.match(awaitingText, /MAIS UM ENTREGUE/);
    assert.match(awaitingText, /VENDIDO/);
    assert.match(awaitingText, /EM PREPARAÇÃO/);
    assert.doesNotMatch(
      awaitingText,
      /119\.900|PREÇO À VISTA|À VISTA|\bR\$|GARANTIA 3 MESES/,
    );
  }
});

test("hidratação de fotos do Kit: detecta listagem com apenas 1 foto (take: 1) e prefere thumbnail same-origin na triagem", () => {
  // Listagem do admin (/admin/veiculos) traz 1 foto de capa + photoCount total
  assert.equal(
    shouldFetchPromoVehiclePhotos({
      id: "veh-1",
      photos: [{ url: "/api/fotos/capa.webp" }],
      photoCount: 6,
    }),
    true,
  );
  // Edição do veículo já passa todas as fotos
  assert.equal(
    shouldFetchPromoVehiclePhotos({
      id: "veh-1",
      photos: [
        { url: "/api/fotos/1.webp" },
        { url: "/api/fotos/2.webp" },
      ],
      photoCount: 2,
    }),
    false,
  );
  // Veículo que realmente só tem 1 foto cadastrada não precisa buscar
  assert.equal(
    shouldFetchPromoVehiclePhotos({
      id: "veh-1",
      photos: [{ url: "/api/fotos/1.webp" }],
      photoCount: 1,
    }),
    false,
  );
  // Sem photoCount informado e com <= 1 foto: busca defensivamente
  assert.equal(
    shouldFetchPromoVehiclePhotos({
      id: "veh-1",
      photos: [{ url: "/api/fotos/1.webp" }],
    }),
    true,
  );
  assert.equal(shouldFetchPromoVehiclePhotos(null), false);

  assert.equal(
    resolvePromoPhotoListUrl("veh 1"),
    "/api/fotos/story/veh%201?list=1",
  );

  // Triagem prefere thumbnail same-origin leve; se externa, cai no proxy same-origin
  assert.equal(
    resolvePromoDetailProbeSrc(
      {
        id: "veh-1",
        photos: [
          {
            url: "https://cdn.example/full.webp",
            thumbnailUrl: "/api/fotos/thumb-card.webp",
          },
        ],
      },
      0,
    ),
    "/api/fotos/thumb-card.webp",
  );
  assert.match(
    resolvePromoDetailProbeSrc(
      {
        id: "veh-1",
        photos: [
          {
            url: "https://cdn.example/full.webp",
            thumbnailUrl: "https://external.example/thumb.webp",
          },
        ],
      },
      0,
    ),
    /^\/api\/fotos\/story\/veh-1\?url=.*&probe=1$/,
  );
  // data: e blob: vindos do banco não passam direto na triagem: caem no proxy anti-SSRF
  assert.match(
    resolvePromoDetailProbeSrc(
      {
        id: "veh-1",
        photos: [
          {
            url: "https://cdn.example/full.webp",
            thumbnailUrl: "data:image/png;base64,AAAA",
          },
        ],
      },
      0,
    ),
    /^\/api\/fotos\/story\/veh-1\?url=.*&probe=1$/,
  );
});

test("textos prontos do kit usam exclusivamente o telefone oficial (27) 99633-0706 em todos os ganchos e canais", () => {
  const builders = [
    ["WhatsApp", buildWhatsAppPromo],
    ["Instagram", buildInstagramPromo],
    ["OLX/Marketplace", buildMarketplacePromo],
  ] as const;

  for (const { value: hook } of PROMO_HOOK_OPTIONS) {
    for (const [channel, build] of builders) {
      const text = build(mockVehicle, { hook });
      assert.ok(
        text.includes("(27) 99633-0706"),
        `${channel} (${hook}) deve exibir (27) 99633-0706`,
      );
      assert.doesNotMatch(
        text,
        /99623|6706|99263|8706/,
        `${channel} (${hook}) não pode conter telefone trocado/de outra loja`,
      );
      const foundPhones = text.match(/\(27\)\s*9\d{4}-\d{4}/g) ?? [];
      assert.ok(foundPhones.length >= 1, `${channel} (${hook}) deve conter telefone`);
      for (const phone of foundPhones) {
        assert.equal(phone, "(27) 99633-0706", `${channel} (${hook}) telefone inesperado: ${phone}`);
      }
    }
  }
});
