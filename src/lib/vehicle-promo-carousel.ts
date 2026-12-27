import { site } from "@/lib/site";
import { isElectricVehicle } from "@/lib/vehicle-conditions";
import {
  FEED_CARD_HEIGHT,
  FEED_CARD_WIDTH,
  PROMO_BG_DARK,
  PROMO_BORDER_DARK,
  PROMO_BRAND_RED,
  PROMO_BRAND_RED_DARK,
  PROMO_DOMAIN_TEXT,
  PROMO_SERVICE_AREAS_TEXT,
  PROMO_SURFACE_DARK,
  computeProportionalPlacement,
  drawPromoPhotoFrame,
  drawRoundedRectPath,
  formatPromoYear,
  renderPromoArt,
  sanitizePromoText,
  shouldHidePromoPrice,
  type PromoCanvasContext2D,
  type PromoImageSource,
  type PromoRenderOptions,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";
import {
  drawStoryBrandIcon,
  type StoryIconDrawContext,
} from "@/lib/vehicle-promo-story-icons";
import { vehicleSlug, type VehiclePathInput } from "@/lib/vehicle-slug";

export const CAROUSEL_SLIDE_WIDTH = FEED_CARD_WIDTH;
export const CAROUSEL_SLIDE_HEIGHT = FEED_CARD_HEIGHT;
export const MAX_CAROUSEL_EXTRA_PHOTOS = 4;

export function resolveDefaultCarouselPhotoIndices(
  photoCount: number,
  mainPhotoIdx = 0,
  maxExtra = MAX_CAROUSEL_EXTRA_PHOTOS,
): number[] {
  const safeCount = Math.max(0, Math.floor(photoCount));
  const safeMax = Math.max(0, Math.floor(maxExtra));
  if (safeCount <= 1 || safeMax === 0) return [];
  const picked: number[] = [];
  for (let idx = 0; idx < safeCount && picked.length < safeMax; idx++) {
    if (idx === mainPhotoIdx) continue;
    picked.push(idx);
  }
  return picked;
}

export function normalizeCarouselPhotoIndices(
  selected: readonly number[],
  photoCount: number,
  maxExtra = MAX_CAROUSEL_EXTRA_PHOTOS,
): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const idx of selected) {
    if (
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= photoCount ||
      seen.has(idx)
    ) {
      continue;
    }
    seen.add(idx);
    out.push(idx);
    if (out.length >= maxExtra) break;
  }
  return out;
}

export function buildCarouselSlideFileName(
  vehicle: VehiclePathInput,
  slideNumber: number,
): string {
  const slug = vehicleSlug(vehicle);
  const padded = String(Math.max(1, Math.floor(slideNumber))).padStart(2, "0");
  return `${slug}-carrossel-${padded}-1080x1350.png`;
}

export function buildCarouselZipFileName(vehicle: VehiclePathInput): string {
  return `carrossel-${vehicleSlug(vehicle)}.zip`;
}

function drawCarouselLogo(
  ctx: PromoCanvasContext2D,
  logoImg: PromoImageSource | null | undefined,
  box: { x: number; y: number; width: number; height: number },
  align: "left" | "center",
): void {
  if (
    !logoImg ||
    logoImg.complete === false ||
    logoImg.naturalWidth <= 0 ||
    logoImg.naturalHeight <= 0
  ) {
    return;
  }
  const placed = computeProportionalPlacement(
    logoImg.naturalWidth,
    logoImg.naturalHeight,
    box,
    align,
  );
  ctx.save();
  ctx.filter = "none";
  ctx.drawImage(
    logoImg as HTMLImageElement,
    placed.x,
    placed.y,
    placed.width,
    placed.height,
  );
  ctx.restore();
}

function resolveFonts(options?: Pick<
  PromoRenderOptions,
  "titleFontFamily" | "displayFontFamily" | "bodyFontFamily"
>) {
  const titleFamily = options?.titleFontFamily?.trim()
    ? options.titleFontFamily.trim()
    : '"Barlow Condensed", "Sora", sans-serif';
  const displayFamily = options?.displayFontFamily?.trim()
    ? options.displayFontFamily.trim()
    : '"Sora", sans-serif';
  const bodyFamily = options?.bodyFontFamily?.trim()
    ? options.bodyFontFamily.trim()
    : '"Inter", "Sora", sans-serif';
  return { titleFamily, displayFamily, bodyFamily };
}

/**
 * Slide 1 do carrossel 4:5: reutiliza exatamente a Capa/Feed V2 com selo e ingresso.
 */
export function renderCarouselCoverSlide(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  options?: PromoRenderOptions,
): void {
  renderPromoArt(ctx, vehicle, "feed", options);
}

/**
 * Slides intermediários (até 4 fotos extras): moldura limpa 4:5 com logo
 * discreto, contador e zero preço (seguro inclusive para vendido/aguardando entrega).
 */
export function renderCarouselPhotoSlide(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  photoImg: PromoImageSource | null | undefined,
  logoImg: PromoImageSource | null | undefined,
  slideNumber: number,
  totalSlides: number,
  options?: Pick<
    PromoRenderOptions,
    "titleFontFamily" | "displayFontFamily" | "bodyFontFamily"
  >,
): void {
  const W = CAROUSEL_SLIDE_WIDTH;
  const H = CAROUSEL_SLIDE_HEIGHT;
  const { bodyFamily, displayFamily } = resolveFonts(options);

  ctx.filter = "none";
  ctx.fillStyle = PROMO_BG_DARK;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(0, 0, W, 8);
  ctx.fillStyle = PROMO_BRAND_RED_DARK;
  ctx.fillRect(W - 180, 8, 70, 5);

  // Cabeçalho discreto: logo à esquerda + contador à direita
  drawCarouselLogo(ctx, logoImg, { x: 56, y: 28, width: 220, height: 44 }, "left");

  const counterText = `${String(slideNumber).padStart(2, "0")}/${String(
    totalSlides,
  ).padStart(2, "0")}`;
  ctx.save();
  ctx.fillStyle = PROMO_SURFACE_DARK;
  drawRoundedRectPath(ctx, W - 156, 28, 100, 44, 10);
  if (typeof ctx.fill === "function") ctx.fill();
  else ctx.fillRect(W - 156, 28, 100, 44);
  ctx.strokeStyle = PROMO_BORDER_DARK;
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, W - 156, 28, 100, 44, 10);
  ctx.stroke?.();
  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 20px ${displayFamily}`;
  ctx.fillText(counterText, W - 106, 57, 86);
  ctx.restore();

  // Moldura limpa em destaque
  drawPromoPhotoFrame(
    ctx,
    { x: 48, y: 108, width: 984, height: 1094 },
    photoImg,
    bodyFamily,
    22,
  );

  // Rodapé minimalista (sem preço)
  const cleanBrand = sanitizePromoText(vehicle.brand).toLocaleUpperCase("pt-BR");
  const cleanModel = sanitizePromoText(vehicle.model).toLocaleUpperCase("pt-BR");
  const footerTitle = [cleanBrand, cleanModel].filter(Boolean).join(" ");
  const yearText = formatPromoYear(vehicle);

  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(56, 1246, W - 112, 2);

  ctx.textAlign = "left";
  ctx.fillStyle = "#D4D4D8";
  ctx.font = `700 22px ${displayFamily}`;
  ctx.fillText(
    footerTitle ? `${footerTitle}  ·  ${yearText}` : yearText,
    56,
    1292,
    680,
  );

  ctx.textAlign = "right";
  ctx.fillStyle = "#A1A1AA";
  ctx.font = `600 21px ${bodyFamily}`;
  ctx.fillText(PROMO_DOMAIN_TEXT, W - 56, 1292, 280);
}

/**
 * Slide final do carrossel 4:5: CTA institucional da Garagem com WhatsApp,
 * Instagram e site (sem preço e sem garantia em vendido/aguardando entrega/entregue).
 */
export function renderCarouselCtaSlide(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  logoImg: PromoImageSource | null | undefined,
  options?: Pick<
    PromoRenderOptions,
    "hook" | "titleFontFamily" | "displayFontFamily" | "bodyFontFamily"
  >,
): void {
  const W = CAROUSEL_SLIDE_WIDTH;
  const H = CAROUSEL_SLIDE_HEIGHT;
  const { titleFamily, displayFamily, bodyFamily } = resolveFonts(options);
  const isSold = shouldHidePromoPrice(vehicle.status, options?.hook);

  ctx.filter = "none";
  ctx.fillStyle = PROMO_BG_DARK;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(0, 0, W, 12);
  ctx.fillStyle = PROMO_BRAND_RED_DARK;
  ctx.fillRect(W - 220, 12, 90, 8);

  // Logo centralizado no topo
  drawCarouselLogo(
    ctx,
    logoImg,
    { x: W / 2 - 190, y: 120, width: 380, height: 76 },
    "center",
  );

  // Chamada principal
  ctx.textAlign = "center";
  ctx.fillStyle = "#FF4D4D";
  ctx.font = `700 26px ${bodyFamily}`;
  ctx.fillText(
    isSold ? "MAIS UM ENTREGUE" : "GOSTOU DESSE SEMINOVO?",
    W / 2,
    296,
    920,
  );

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `italic 800 84px ${titleFamily}`;
  ctx.fillText(
    isSold ? "PROCURA UM ASSIM?" : "CHAMA NO WHATSAPP",
    W / 2,
    396,
    960,
  );

  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(W / 2 - 70, 428, 140, 6);

  // Cartão escuro estilo ingresso com benefícios reais da Garagem
  const cardX = 80;
  const cardY = 492;
  const cardW = W - 160;
  const cardH = 330;

  ctx.save();
  ctx.fillStyle = PROMO_SURFACE_DARK;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 20);
  if (typeof ctx.fill === "function") ctx.fill();
  else ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = PROMO_BORDER_DARK;
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.stroke?.();
  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(cardX, cardY + 24, 10, cardH - 48);
  ctx.restore();

  const bullets = isSold
    ? [
        "Mais um entregue pela Garagem",
        "Buscamos o seminovo ideal para você",
        "Aceitamos troca · Financiamento em até 60x",
      ]
    : [
        `Garantia de 3 meses (${isElectricVehicle(vehicle) ? "conjunto elétrico" : "motor e câmbio"})`,
        "Aceitamos seu usado na troca",
        "Financiamento em até 60x · Cartão em até 18x",
      ];

  ctx.textAlign = "left";
  bullets.forEach((line, idx) => {
    const by = cardY + 96 + idx * 84;
    ctx.fillStyle = PROMO_BRAND_RED;
    ctx.beginPath();
    if (ctx.arc && ctx.fill) {
      ctx.arc(cardX + 54, by - 10, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(cardX + 46, by - 18, 16, 16);
    }

    ctx.fillStyle = "#F7F5F2";
    ctx.font = `700 32px ${displayFamily}`;
    ctx.fillText(line, cardX + 86, by, cardW - 120);
  });

  // Botões / faixas de contato
  const contactCardX = 160;
  const contactCardW = W - 320;
  const waY = 890;

  ctx.save();
  ctx.fillStyle = PROMO_BRAND_RED;
  drawRoundedRectPath(ctx, contactCardX, waY, contactCardW, 96, 16);
  if (typeof ctx.fill === "function") ctx.fill();
  else ctx.fillRect(contactCardX, waY, contactCardW, 96);
  drawStoryBrandIcon(
    ctx as StoryIconDrawContext,
    "whatsapp",
    contactCardX + 44,
    waY + 26,
    44,
    "#FFFFFF",
  );
  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `italic 800 48px ${titleFamily}`;
  ctx.fillText(site.whatsappLabel, W / 2 + 18, waY + 65, contactCardW - 110);
  ctx.restore();

  const igY = 1016;
  ctx.save();
  ctx.fillStyle = PROMO_SURFACE_DARK;
  drawRoundedRectPath(ctx, contactCardX, igY, contactCardW, 84, 16);
  if (typeof ctx.fill === "function") ctx.fill();
  else ctx.fillRect(contactCardX, igY, contactCardW, 84);
  ctx.strokeStyle = PROMO_BORDER_DARK;
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, contactCardX, igY, contactCardW, 84, 16);
  ctx.stroke?.();
  drawStoryBrandIcon(
    ctx as StoryIconDrawContext,
    "instagram",
    contactCardX + 44,
    igY + 22,
    40,
    "#FF5A5A",
  );
  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 32px ${displayFamily}`;
  ctx.fillText(site.instagram, W / 2 + 16, igY + 53, contactCardW - 110);
  ctx.restore();

  // Rodapé institucional
  ctx.textAlign = "center";
  ctx.fillStyle = "#D4D4D8";
  ctx.font = `600 24px ${bodyFamily}`;
  ctx.fillText(PROMO_SERVICE_AREAS_TEXT, W / 2, 1196, 920);

  ctx.fillStyle = "#A1A1AA";
  ctx.font = `700 24px ${displayFamily}`;
  ctx.fillText(PROMO_DOMAIN_TEXT.toLocaleUpperCase("pt-BR"), W / 2, 1252, 920);
}
