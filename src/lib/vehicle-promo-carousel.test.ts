import test from "node:test";
import assert from "node:assert/strict";
import {
  CAROUSEL_SLIDE_HEIGHT,
  CAROUSEL_SLIDE_WIDTH,
  MAX_CAROUSEL_EXTRA_PHOTOS,
  buildCarouselSlideFileName,
  buildCarouselZipFileName,
  normalizeCarouselPhotoIndices,
  renderCarouselCoverSlide,
  renderCarouselCtaSlide,
  renderCarouselPhotoSlide,
  resolveDefaultCarouselPhotoIndices,
} from "./vehicle-promo-carousel";
import type { PromoCanvasContext2D, PromoVehicle } from "./vehicle-promo-kit";
import { site } from "./site";

const baseVehicle: PromoVehicle = {
  id: "cmcarousel001",
  brand: "Honda",
  model: "Civic",
  version: "EXL 2.0",
  year: 2020,
  yearModel: 2021,
  km: 52000,
  transmission: "Automático",
  fuel: "Flex",
  color: "Preto",
  price: 124900,
  status: "disponivel",
  plate: "ABC1D23",
  chassis: "93HFC2670LZ000123",
  photos: [
    { url: "/branding/placeholder-car.png" },
    { url: "/branding/placeholder-car.png" },
    { url: "/branding/placeholder-car.png" },
  ],
};

function makeCanvasMock() {
  const texts: string[] = [];
  const fills: string[] = [];
  const draws: Array<{ filter: string }> = [];
  const ctx: PromoCanvasContext2D = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    filter: "none",
    fillRect: () => {
      if (typeof ctx.fillStyle === "string") fills.push(ctx.fillStyle);
    },
    fillText: (text: string) => {
      texts.push(String(text));
    },
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
    fill: () => {
      if (typeof ctx.fillStyle === "string") fills.push(ctx.fillStyle);
    },
    stroke: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arcTo: () => {},
    arc: () => {},
    closePath: () => {},
    drawImage: () => {
      draws.push({ filter: ctx.filter ?? "none" });
    },
    measureText: (t: string) => ({ width: t.length * 10 }),
  };
  return { ctx, texts, fills, draws };
}

test("índices e nomes de arquivo do carrossel 4:5: limita a 4 extras e pula a capa por padrão", () => {
  assert.equal(CAROUSEL_SLIDE_WIDTH, 1080);
  assert.equal(CAROUSEL_SLIDE_HEIGHT, 1350);
  assert.equal(MAX_CAROUSEL_EXTRA_PHOTOS, 4);
  assert.deepEqual(resolveDefaultCarouselPhotoIndices(7, 0), [1, 2, 3, 4]);
  assert.deepEqual(resolveDefaultCarouselPhotoIndices(6, 2), [0, 1, 3, 4]);
  assert.deepEqual(resolveDefaultCarouselPhotoIndices(1, 0), []);
  assert.deepEqual(normalizeCarouselPhotoIndices([2, 2, 99, -1, 0, 1, 3, 4], 6), [2, 0, 1, 3]);
  assert.match(buildCarouselSlideFileName(baseVehicle, 1), /-carrossel-01-1080x1350\.png$/);
  assert.match(buildCarouselSlideFileName(baseVehicle, 6), /-carrossel-06-1080x1350\.png$/);
  assert.match(buildCarouselZipFileName(baseVehicle), /^carrossel-.*\.zip$/);
});

test("renderCarouselCoverSlide, PhotoSlide e CtaSlide: respeitam marca, sem dourado e sem preço em vendido/aguardando_entrega", () => {
  const cover = makeCanvasMock();
  renderCarouselCoverSlide(cover.ctx, baseVehicle, {
    photoImg: { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    logoImg: { complete: true, naturalWidth: 887, naturalHeight: 160 },
    badge: "baixou_preco",
  });
  const coverText = cover.texts.join("\n");
  assert.match(coverText, /BAIXOU O PREÇO/);
  assert.match(coverText, /124\.900/);

  const photo = makeCanvasMock();
  renderCarouselPhotoSlide(
    photo.ctx,
    baseVehicle,
    { complete: true, naturalWidth: 1280, naturalHeight: 960 },
    { complete: true, naturalWidth: 887, naturalHeight: 160 },
    2,
    5,
  );
  const photoText = photo.texts.join("\n");
  assert.match(photoText, /02\/05/);
  assert.match(photoText, /suagaragem\.net/i);
  assert.doesNotMatch(photoText, /124\.900|R\$|ABC1D23|93HFC2670LZ000123/);

  const cta = makeCanvasMock();
  renderCarouselCtaSlide(cta.ctx, baseVehicle, {
    complete: true,
    naturalWidth: 887,
    naturalHeight: 160,
  });
  const ctaText = cta.texts.join("\n");
  assert.match(ctaText, /Garantia de 3 meses/);
  assert.match(ctaText, /até 60x/i);
  assert.match(ctaText, /até 18x/i);
  assert.ok(ctaText.includes(site.whatsappLabel));
  assert.ok(ctaText.includes(site.instagram));
  assert.doesNotMatch(ctaText, /Sua Garagem/i);

  const ctaSold = makeCanvasMock();
  renderCarouselCtaSlide(
    ctaSold.ctx,
    { ...baseVehicle, status: "aguardando_entrega" },
    { complete: true, naturalWidth: 887, naturalHeight: 160 },
  );
  const ctaSoldText = ctaSold.texts.join("\n");
  assert.match(ctaSoldText, /PROCURA UM ASSIM\?/);
  assert.match(ctaSoldText, /Mais um entregue/i);
  assert.doesNotMatch(ctaSoldText, /124\.900|Garantia de 3 meses/i);

  for (const color of [...cover.fills, ...photo.fills, ...cta.fills, ...ctaSold.fills]) {
    assert.doesNotMatch(color, /#FFC72C|#FFD700|#FF8A00|gold/i);
  }
});
