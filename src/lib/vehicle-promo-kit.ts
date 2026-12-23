import { formatCurrencyBRL, formatNumberBR } from "@/lib/format";
import { isSoldOrAwaitingDelivery } from "@/lib/public-stock";
import { site } from "@/lib/site";
import { isElectricVehicle } from "@/lib/vehicle-conditions";
import { inferGearFromText, resolveTransmission } from "@/lib/vehicle-display";
import {
  PROMO_BADGE_OPTIONS,
  PROMO_HOOK_OPTIONS,
  PROMO_WHATSAPP_UTM,
  appendPromoUtm,
  resolveDefaultPromoHook,
  resolvePromoBadgeText,
  resolveVehicleEmoji,
  shouldHidePromoPrice,
  type PromoBadgePreset,
  type PromoHookPreset,
} from "@/lib/vehicle-promo-options";
import {
  drawStorySpecIcon,
  type StoryIconDrawContext,
} from "@/lib/vehicle-promo-story-icons";
import {
  renderStoryV2Art,
  STORY_V2_SAFE_BOTTOM,
  STORY_V2_SAFE_TOP,
  type NormalizedCarBox,
  type StoryV2CanvasContext,
  type StoryV2DiagnosticsSink,
} from "@/lib/vehicle-promo-story-v2";
import {
  vehiclePath,
  vehicleSlug,
  type VehiclePathInput,
} from "@/lib/vehicle-slug";

export {
  PROMO_BADGE_OPTIONS,
  PROMO_HOOK_OPTIONS,
  PROMO_WHATSAPP_UTM,
  appendPromoUtm,
  resolveDefaultPromoHook,
  resolvePromoBadgeText,
  resolveVehicleEmoji,
  shouldHidePromoPrice,
  type PromoBadgePreset,
  type PromoHookPreset,
};

/** Vermelho oficial extraído do logo real da Garagem (nunca dourado). */
export const PROMO_BRAND_RED = "#F80000";
export const PROMO_BRAND_RED_DARK = "#B80000";
export const PROMO_BG_DARK = "#0D0D0F";
export const PROMO_SURFACE_DARK = "#16161A";
export const PROMO_BORDER_DARK = "#2A2A30";

export const PROMO_TRADE_FINANCE_TEXT =
  "ACEITAMOS TROCA · FINANCIAMOS EM ATÉ 60X";
export const PROMO_SERVICE_AREAS_TEXT =
  "Atendemos Linhares, Aracruz e Grande Vitória";
export const PROMO_APPOINTMENT_TEXT =
  "Combinamos o atendimento pelo WhatsApp";
export const PROMO_DOMAIN_TEXT = "suagaragem.net";
export const PROMO_LOGO_SRC = "/branding/logo-wordmark.png";

export type PromoArtKind = "feed" | "story" | "cover";

export type PhotoPlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PromoSafeArea = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type PromoArtSpec = {
  kind: PromoArtKind;
  label: string;
  shortLabel: string;
  helperText: string;
  width: number;
  height: number;
  ratioLabel: string;
  fileSuffix: string;
  photoBox: PhotoPlacement;
  safeArea: PromoSafeArea;
};

export const FEED_CARD_WIDTH = 1080;
export const FEED_CARD_HEIGHT = 1350;
export const STORY_CARD_WIDTH = 1080;
export const STORY_CARD_HEIGHT = 1920;
export const COVER_CARD_WIDTH = 1080;
export const COVER_CARD_HEIGHT = 1080;

export const FEED_PHOTO_BOX: PhotoPlacement = {
  x: 60,
  y: 112,
  width: 960,
  height: 720,
};

export const STORY_PHOTO_BOX: PhotoPlacement = {
  x: 60,
  y: 340,
  width: 960,
  height: 720,
};

export const COVER_PHOTO_BOX: PhotoPlacement = {
  x: 160,
  y: 94,
  width: 760,
  height: 570,
};

export const PROMO_ART_SPECS: Record<PromoArtKind, PromoArtSpec> = {
  feed: {
    kind: "feed",
    label: "Feed do Instagram",
    shortLabel: "Feed",
    helperText: "Retrato 1080×1350 para publicar no feed",
    width: FEED_CARD_WIDTH,
    height: FEED_CARD_HEIGHT,
    ratioLabel: "4:5",
    fileSuffix: "feed-1080x1350",
    photoBox: FEED_PHOTO_BOX,
    safeArea: { top: 24, bottom: 1326, left: 60, right: 1020 },
  },
  story: {
    kind: "story",
    label: "Story e Status",
    shortLabel: "Story",
    helperText: "Tela cheia 1080×1920 para Stories e Status do WhatsApp",
    width: STORY_CARD_WIDTH,
    height: STORY_CARD_HEIGHT,
    ratioLabel: "9:16",
    fileSuffix: "story-1080x1920",
    photoBox: STORY_PHOTO_BOX,
    // Zona segura de texto (250–1504): logo, selo, modelo, ficha, ingresso e contatos.
    // O painel de interior (ou base limpa com logo) e o site no rodapé ficam abaixo dela e são só visuais.
    safeArea: {
      top: STORY_V2_SAFE_TOP,
      bottom: STORY_V2_SAFE_BOTTOM,
      left: 60,
      right: 1020,
    },
  },
  cover: {
    kind: "cover",
    label: "Capa do anúncio",
    shortLabel: "Capa",
    helperText: "Quadrada 1080×1080 (1:1) para capa, vitrine e grupos",
    width: COVER_CARD_WIDTH,
    height: COVER_CARD_HEIGHT,
    ratioLabel: "1:1",
    fileSuffix: "capa-1080x1080",
    photoBox: COVER_PHOTO_BOX,
    safeArea: { top: 24, bottom: 1056, left: 60, right: 1020 },
  },
};

export const PROMO_ART_ORDER: readonly PromoArtKind[] = [
  "feed",
  "story",
  "cover",
] as const;

export type PromoVehicle = VehiclePathInput & {
  category?: string | null;
  year: number;
  km: number;
  transmission?: string | null;
  fuel?: string | null;
  color?: string | null;
  price: number;
  status: string;
  consigned?: boolean | null;
  plate?: string | null;
  chassis?: string | null;
  renavam?: string | null;
  createdAt?: Date | string | null;
  stockEnteredAt?: Date | string | null;
  accessories?: string[] | string | null;
  photos?: Array<{ id?: string; url: string; thumbnailUrl?: string | null }>;
  /** Total real de fotos cadastradas quando a listagem traz só a foto de capa. */
  photoCount?: number | null;
};

export type StoryPhotoLayout = {
  box: PhotoPlacement;
  needsBlurredBackdrop: boolean;
  backdrop: PhotoPlacement;
  foreground: PhotoPlacement;
};

export type SealCircleLayout = {
  cx: number;
  cy: number;
  radius: number;
  width: number;
  height: number;
  innerBox: PhotoPlacement;
};

export type PromoImageSource = {
  complete?: boolean;
  naturalWidth: number;
  naturalHeight: number;
};

export type PromoCanvasContext2D = Pick<
  CanvasRenderingContext2D,
  | "fillStyle"
  | "font"
  | "textAlign"
  | "fillRect"
  | "fillText"
  | "save"
  | "restore"
  | "beginPath"
  | "rect"
  | "clip"
> & {
  strokeStyle?: string | CanvasGradient | CanvasPattern;
  lineWidth?: number;
  lineCap?: CanvasLineCap;
  lineJoin?: CanvasLineJoin;
  textBaseline?: CanvasTextBaseline;
  filter?: string;
  letterSpacing?: string;
  globalCompositeOperation?: GlobalCompositeOperation;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  imageSmoothingQuality?: ImageSmoothingQuality;
  strokeRect?: (x: number, y: number, w: number, h: number) => void;
  roundRect?: (
    x: number,
    y: number,
    w: number,
    h: number,
    radii?: number | DOMPointInit | Iterable<number | DOMPointInit>,
  ) => void;
  moveTo?: (x: number, y: number) => void;
  lineTo?: (x: number, y: number) => void;
  arcTo?: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    radius: number,
  ) => void;
  closePath?: () => void;
  fill?: {
    (): void;
    (path: Path2D): void;
  };
  stroke?: () => void;
  translate?: (x: number, y: number) => void;
  scale?: (x: number, y: number) => void;
  setLineDash?: (segments: number[]) => void;
  createLinearGradient?: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => CanvasGradient;
  arc?: (
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ) => void;
  measureText?: (text: string) => {
    width: number;
    actualBoundingBoxAscent?: number;
    actualBoundingBoxDescent?: number;
  };
  drawImage(
    image: HTMLImageElement | HTMLCanvasElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
};

export type StoryImageSource = PromoImageSource;
export type StoryCanvasContext2D = PromoCanvasContext2D;

/**
 * O Kit de Divulgação funciona tanto para veículos do estoque próprio quanto
 * para consignados (sem expor "consignado" nas peças geradas).
 */
export function canUseVehiclePromoKit(
  vehicle: { id?: string | null; consigned?: boolean | null } | null | undefined,
): boolean {
  return Boolean(vehicle);
}

/**
 * Remove qualquer ocorrência acidental de placa (antiga ou Mercosul), chassi/VIN,
 * RENAVAM, potência (cv), marchas e a palavra interna "consignado".
 */
export function sanitizePromoText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/\b(?:placa\s*:?\s*)?[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/gi, " ")
    .replace(/\b(?:renavam\s*:?\s*)\d{9,11}\b/gi, " ")
    .replace(/\b(?:cpf\s*:?\s*)?\d{3}\.\d{3}\.\d{3}-\d{2}\b/gi, " ")
    .replace(/\b\d{11}\b/g, " ")
    .replace(
      /\b(?:chassi\s*:?\s*)?(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/gi,
      " ",
    )
    .replace(/\b\d{2,4}\s*cv\b/gi, " ")
    .replace(/\b\d{1,2}\s*marchas?\b/gi, " ")
    .replace(
      /\b(?:[ei]-?cvt|cvt|dualogic|i-?motion|easytronic|automatizad[oa]|semi[\s-]*autom[aá]tic[oa]|semiautom[aá]tic[oa])\b/gi,
      " ",
    )
    .replace(/\bconsignad[oa]s?\b/gi, " ")
    .replace(/\s*[·•/-]\s*(?=[·•/-]|$)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s·•,-]+|[\s·•,-]+$/g, "")
    .trim();
}

/**
 * Nas artes e legendas do Kit de Divulgação, o câmbio é sempre normalizado
 * exclusivamente para "Manual" ou "Automático" (CVT, automatizado e
 * semi-automático entram como "Automático").
 */
export function resolvePromoTransmission(
  version: string | null | undefined,
  transmission: string | null | undefined,
): "Manual" | "Automático" | "" {
  const canonical = resolveTransmission(version, transmission);
  const kind =
    inferGearFromText(canonical) ??
    inferGearFromText(version ?? "") ??
    inferGearFromText(transmission ?? "");
  if (kind === "manual") return "Manual";
  if (
    kind === "automatico" ||
    kind === "cvt" ||
    kind === "automatizado" ||
    kind === "semi"
  ) {
    return "Automático";
  }
  return "";
}

export function formatPromoYear(
  vehicle: Pick<PromoVehicle, "year" | "yearModel">,
): string {
  return vehicle.year === vehicle.yearModel
    ? `${vehicle.year}`
    : `${vehicle.year}/${vehicle.yearModel}`;
}

export function formatPromoKm(km: number): string {
  const safeKm = Number.isFinite(km) ? Math.max(0, Math.round(km)) : 0;
  return `${formatNumberBR(safeKm)} km`;
}

export function formatPromoTag(value: string): string {
  return sanitizePromoText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Converte a foto escolhida para rota local `/api/fotos/story/...` (same-origin),
 * evitando erro de CORS e contaminação do `<canvas>` ao exportar PNG.
 */
export function resolvePromoPhotoSrc(
  vehicle: Pick<PromoVehicle, "id" | "photos">,
  photoIndex = 0,
): string {
  if (!vehicle) return "";
  const chosen =
    vehicle.photos?.[photoIndex]?.url?.trim() ||
    vehicle.photos?.[0]?.url?.trim() ||
    "";
  if (!chosen) return "";
  if (
    (chosen.startsWith("/") && !chosen.startsWith("//")) ||
    chosen.startsWith("data:") ||
    chosen.startsWith("blob:")
  ) {
    return chosen;
  }
  const params = new URLSearchParams({ url: chosen });
  return `/api/fotos/story/${encodeURIComponent(vehicle.id)}?${params.toString()}`;
}

export function resolvePromoPhotoListUrl(vehicleId: string): string {
  const safeId = vehicleId.trim();
  if (!safeId) return "";
  return `/api/fotos/story/${encodeURIComponent(safeId)}?list=1`;
}

/**
 * Indica se o modal precisa buscar a lista completa de fotos do anúncio no
 * servidor. Na tabela do admin (`/admin/veiculos`), a query de listagem traz
 * apenas a foto de capa (`take: 1`) + `photoCount` total; sem hidratar todas
 * as fotos, o Story V2 ficaria sem a foto interna/painel.
 */
export function shouldFetchPromoVehiclePhotos(
  vehicle: Pick<PromoVehicle, "id" | "photos" | "photoCount"> | null | undefined,
): boolean {
  if (!vehicle?.id?.trim()) return false;
  const loadedCount = vehicle.photos?.length ?? 0;
  if (
    typeof vehicle.photoCount === "number" &&
    Number.isFinite(vehicle.photoCount)
  ) {
    return vehicle.photoCount > loadedCount;
  }
  return loadedCount <= 1;
}

/**
 * URL leve same-origin usada para miniaturas clicáveis e para inspecionar
 * candidatas à foto interna no navegador: prefere `thumbnailUrl` same-origin
 * (card WebP leve em cache), caindo no proxy `/api/fotos/story/...&probe=1`
 * quando a miniatura não for local.
 */
export function resolvePromoDetailProbeSrc(
  vehicle: Pick<PromoVehicle, "id" | "photos">,
  photoIndex: number,
): string {
  const photo = vehicle?.photos?.[photoIndex];
  const thumb = photo?.thumbnailUrl?.trim() ?? "";
  if (thumb && thumb.startsWith("/") && !thumb.startsWith("//")) {
    return thumb;
  }
  const baseSrc = resolvePromoPhotoSrc(vehicle, photoIndex);
  if (baseSrc.startsWith("/api/fotos/story/")) {
    const separator = baseSrc.includes("?") ? "&" : "?";
    return `${baseSrc}${separator}probe=1`;
  }
  return baseSrc;
}

export const resolvePromoThumbnailSrc = resolvePromoDetailProbeSrc;

export const resolveStoryPhotoSrc = resolvePromoPhotoSrc;

/**
 * Calcula o enquadramento 4:3: se a imagem original não estiver em 4:3,
 * preenche o fundo com a própria foto ampliada e desfocada (sem barras pretas)
 * e centraliza a foto nítida inteira (`contain`) em primeiro plano sem cortar.
 */
export function computePhotoBox4x3Layout(
  imgWidth: number,
  imgHeight: number,
  box: PhotoPlacement = STORY_PHOTO_BOX,
): StoryPhotoLayout {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const imgRatio = safeW / safeH;
  const boxRatio = box.width / box.height;
  const needsBlurredBackdrop = Math.abs(imgRatio - boxRatio) > 0.02;

  const coverScale =
    Math.max(box.width / safeW, box.height / safeH) *
    (needsBlurredBackdrop ? 1.08 : 1);
  const backdropW = safeW * coverScale;
  const backdropH = safeH * coverScale;
  const backdrop: PhotoPlacement = {
    x: box.x + (box.width - backdropW) / 2,
    y: box.y + (box.height - backdropH) / 2,
    width: backdropW,
    height: backdropH,
  };

  if (!needsBlurredBackdrop) {
    return {
      box,
      needsBlurredBackdrop: false,
      backdrop,
      foreground: backdrop,
    };
  }

  const containScale = Math.min(box.width / safeW, box.height / safeH);
  const fgW = safeW * containScale;
  const fgH = safeH * containScale;
  const foreground: PhotoPlacement = {
    x: box.x + (box.width - fgW) / 2,
    y: box.y + (box.height - fgH) / 2,
    width: fgW,
    height: fgH,
  };

  return {
    box,
    needsBlurredBackdrop: true,
    backdrop,
    foreground,
  };
}

export const computeStoryPhotoLayout = computePhotoBox4x3Layout;

/**
 * Calcula o posicionamento proporcional (`contain`) de um ativo gráfico (como o
 * logo real da Garagem) sem achatar ou esticar a imagem.
 */
export function computeProportionalPlacement(
  imgWidth: number,
  imgHeight: number,
  targetBox: PhotoPlacement,
  align: "left" | "center" | "right" = "center",
): PhotoPlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const scale = Math.min(targetBox.width / safeW, targetBox.height / safeH);
  const width = safeW * scale;
  const height = safeH * scale;
  let x = targetBox.x + (targetBox.width - width) / 2;
  if (align === "left") x = targetBox.x;
  if (align === "right") x = targetBox.x + targetBox.width - width;
  const y = targetBox.y + (targetBox.height - height) / 2;
  return { x, y, width, height };
}

/**
 * Geometria de selo circular: garante sempre um círculo perfeito (`width === height`
 * e raio único `radius`) caso um emblema seja aplicado em selo.
 */
export function computePerfectCircleSeal(
  cx: number,
  cy: number,
  diameter: number,
  paddingRatio = 0.16,
): SealCircleLayout {
  const safeDiameter = Math.max(2, diameter);
  const radius = safeDiameter / 2;
  const innerSize = safeDiameter * Math.max(0.2, 1 - paddingRatio * 2);
  return {
    cx,
    cy,
    radius,
    width: safeDiameter,
    height: safeDiameter,
    innerBox: {
      x: cx - innerSize / 2,
      y: cy - innerSize / 2,
      width: innerSize,
      height: innerSize,
    },
  };
}

function parseAccessories(raw?: string[] | string | null): string[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map(String);
  } else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed.map(String);
    } catch {
      list = [];
    }
  }
  return list.map((item) => sanitizePromoText(item)).filter(Boolean);
}

export function buildPromoFileName(
  vehicle: VehiclePathInput,
  kind: PromoArtKind,
): string {
  const slug = vehicleSlug(vehicle);
  const spec = PROMO_ART_SPECS[kind];
  return `${slug}-${spec.fileSuffix}.png`;
}

export function buildPromoZipFileName(vehicle: VehiclePathInput): string {
  return `kit-divulgacao-${vehicleSlug(vehicle)}.zip`;
}

const MAX_INSTAGRAM_HASHTAGS = 5;

export type PromoTextOptions = {
  siteOrigin?: string;
  hook?: PromoHookPreset | null;
};

function normalizePromoTextOptions(
  siteOriginOrOptions?: string | PromoTextOptions,
): { siteOrigin: string; hook: PromoHookPreset | null } {
  if (typeof siteOriginOrOptions === "string") {
    return { siteOrigin: siteOriginOrOptions, hook: null };
  }
  return {
    siteOrigin: siteOriginOrOptions?.siteOrigin ?? site.url,
    hook: siteOriginOrOptions?.hook ?? null,
  };
}

function sanitizeMarketplaceText(raw?: string | null): string {
  return sanitizePromoText(raw)
    .replace(/\b(?:tabela\s+)?fipe\b/gi, " ")
    .replace(/\bparcelas?\b/gi, " ")
    .replace(/\bentrada\s*\+/gi, " ")
    .replace(/\bsimula(?:r|ção|cao)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s·•,-]+|[\s·•,-]+$/g, "")
    .trim();
}

function resolvePromoHookLine(
  hook: PromoHookPreset,
  hidePrice: boolean,
  forWhatsApp: boolean,
): string {
  if (hidePrice) {
    return forWhatsApp
      ? "🤝 *Mais um entregue pela Garagem!*"
      : "🤝 Mais um entregue pela Garagem!";
  }
  if (hook === "oportunidade") {
    return forWhatsApp
      ? "🔥 *Oportunidade na Garagem!*"
      : "🔥 Oportunidade na Garagem!";
  }
  return forWhatsApp
    ? "✨ *Acabou de chegar na Garagem!*"
    : "✨ Acabou de chegar na Garagem!";
}

function buildPromoVehicleUrl(
  vehicle: VehiclePathInput,
  siteOrigin: string = site.url,
): string {
  const origin =
    (siteOrigin || site.url).trim().replace(/\/+$/, "") || site.url;
  return `${origin}${vehiclePath(vehicle)}`;
}

export function buildWhatsAppPromo(
  vehicle: PromoVehicle,
  siteOriginOrOptions: string | PromoTextOptions = site.url,
): string {
  const { siteOrigin, hook: requestedHook } =
    normalizePromoTextOptions(siteOriginOrOptions);
  const isSold = isSoldOrAwaitingDelivery(vehicle.status);
  const hook = isSold
    ? "entregue"
    : (requestedHook ?? resolveDefaultPromoHook(isSold));
  const hidePrice = shouldHidePromoPrice(vehicle.status, hook);
  const emoji = resolveVehicleEmoji(vehicle.category);
  const cleanBrand = sanitizePromoText(vehicle.brand);
  const cleanModel = sanitizePromoText(vehicle.model);
  const cleanVersion = sanitizePromoText(vehicle.version);
  const title = [cleanBrand, cleanModel, cleanVersion]
    .filter(Boolean)
    .join(" ");
  const yearText = formatPromoYear(vehicle);
  const kmText = formatPromoKm(vehicle.km);
  const transmission = resolvePromoTransmission(
    vehicle.version,
    vehicle.transmission,
  );
  const url = appendPromoUtm(buildPromoVehicleUrl(vehicle, siteOrigin));
  const hasPrice = Number.isFinite(vehicle.price) && vehicle.price > 0;

  const lines = [
    resolvePromoHookLine(hook, hidePrice, true),
    `${emoji} *${title}*`,
    `📅 Ano: ${yearText}`,
    `🛣️ KM: ${kmText}`,
    ...(transmission ? [`⚙️ Câmbio: ${transmission}`] : []),
    ...(!hidePrice
      ? [
          hasPrice
            ? `💰 À vista: *${formatCurrencyBRL(vehicle.price)}*`
            : `💰 Valor: *Consulte*`,
        ]
      : [`🏷️ *Veículo vendido*`]),
    "",
    ...(!hidePrice
      ? [
          `✅ Garantia de 3 meses (${isElectricVehicle(vehicle) ? "conjunto elétrico" : "motor e câmbio"})`,
          `✅ Aceitamos troca · Financiamos em até 60x · Cartão em até 18x`,
        ]
      : [`🔎 Procurando um assim? Fale com a gente no WhatsApp!`]),
    `📍 ${PROMO_SERVICE_AREAS_TEXT}`,
    `📲 ${PROMO_APPOINTMENT_TEXT}: ${site.whatsappLabel}`,
    `📸 Instagram: ${site.instagram}`,
    `🔗 Veja as fotos e a ficha completa: ${url}`,
  ];

  return lines.join("\n");
}

export function buildInstagramPromo(
  vehicle: PromoVehicle,
  siteOriginOrOptions: string | PromoTextOptions = site.url,
): string {
  const { hook: requestedHook } =
    normalizePromoTextOptions(siteOriginOrOptions);
  const isSold = isSoldOrAwaitingDelivery(vehicle.status);
  const hook = isSold
    ? "entregue"
    : (requestedHook ?? resolveDefaultPromoHook(isSold));
  const hidePrice = shouldHidePromoPrice(vehicle.status, hook);
  const cleanBrand = sanitizePromoText(vehicle.brand);
  const cleanModel = sanitizePromoText(vehicle.model);
  const cleanVersion = sanitizePromoText(vehicle.version);
  const title = [cleanBrand, cleanModel, cleanVersion]
    .filter(Boolean)
    .join(" ");
  const yearText = formatPromoYear(vehicle);
  const kmText = formatPromoKm(vehicle.km);
  const transmission = resolvePromoTransmission(
    vehicle.version,
    vehicle.transmission,
  );
  const accessories = parseAccessories(vehicle.accessories).slice(0, 4);
  const hasPrice = Number.isFinite(vehicle.price) && vehicle.price > 0;

  const modelTag = formatPromoTag(vehicle.model);
  const brandTag = formatPromoTag(vehicle.brand);

  const hashtags = Array.from(
    new Set([
      "#garagem",
      ...(modelTag ? [`#${modelTag}`] : []),
      ...(brandTag ? [`#${brandTag}`] : []),
      "#linhares",
      "#seminovos",
    ]),
  )
    .slice(0, MAX_INSTAGRAM_HASHTAGS)
    .join(" ");

  const lines = [
    resolvePromoHookLine(hook, hidePrice, false),
    `${title} — ${yearText}`,
    "",
    ...(!hidePrice
      ? [
          hasPrice
            ? `💰 ${formatCurrencyBRL(vehicle.price)} à vista`
            : "💰 Consulte condições no WhatsApp",
        ]
      : ["🏷️ Veículo vendido"]),
    `• Ano: ${yearText}`,
    `• KM: ${kmText}`,
    ...(transmission ? [`• Câmbio: ${transmission}`] : []),
    ...(!hidePrice ? accessories.map((item) => `• ${item}`) : []),
    "",
    ...(!hidePrice
      ? [
          `Garantia de 3 meses (${isElectricVehicle(vehicle) ? "conjunto elétrico" : "motor e câmbio"}).`,
          "Aceitamos troca e financiamos em até 60x (cartão em até 18x).",
        ]
      : ["Procurando um seminovo assim? Chama no WhatsApp ou confira o estoque no link da bio."]),
    `${PROMO_SERVICE_AREAS_TEXT}. ${PROMO_APPOINTMENT_TEXT}: ${site.whatsappLabel}.`,
    `Instagram: ${site.instagram}`,
    `Link na bio: ${PROMO_DOMAIN_TEXT}`,
    "",
    hashtags,
  ];

  return lines.join("\n");
}

/**
 * Texto pronto para OLX e Facebook Marketplace: título objetivo, ficha limpa e
 * opcionais sanitizados. Nunca inclui placa, chassi, RENAVAM, CPF, FIPE,
 * parcela, entrada +, consignado, potência/marchas nem cidade do veículo.
 */
export function buildMarketplacePromo(
  vehicle: PromoVehicle,
  siteOriginOrOptions?: string | PromoTextOptions,
): string {
  const { hook: requestedHook } =
    normalizePromoTextOptions(siteOriginOrOptions);
  const isSold = isSoldOrAwaitingDelivery(vehicle.status);
  const hook = isSold
    ? "entregue"
    : (requestedHook ?? resolveDefaultPromoHook(isSold));
  const hidePrice = shouldHidePromoPrice(vehicle.status, hook);
  const cleanBrand = sanitizeMarketplaceText(vehicle.brand);
  const cleanModel = sanitizeMarketplaceText(vehicle.model);
  const cleanVersion = sanitizeMarketplaceText(vehicle.version);
  const cleanFuel = sanitizeMarketplaceText(vehicle.fuel);
  const cleanColor = sanitizeMarketplaceText(vehicle.color);
  const yearText = formatPromoYear(vehicle);
  const kmText = formatPromoKm(vehicle.km);
  const transmission = resolvePromoTransmission(
    vehicle.version,
    vehicle.transmission,
  );
  const title = [cleanBrand, cleanModel, cleanVersion, yearText]
    .filter(Boolean)
    .join(" ");
  const hasPrice = Number.isFinite(vehicle.price) && vehicle.price > 0;

  const accessories = Array.from(
    new Set(
      parseAccessories(vehicle.accessories)
        .map((item) => sanitizeMarketplaceText(item))
        .filter(Boolean),
    ),
  ).slice(0, 12);

  const specLines = [
    `Ano: ${yearText}`,
    `KM: ${kmText}`,
    ...(transmission ? [`Câmbio: ${transmission}`] : []),
    ...(cleanFuel ? [`Combustível: ${cleanFuel}`] : []),
    ...(cleanColor ? [`Cor: ${cleanColor}`] : []),
    ...(!hidePrice
      ? [
          hasPrice
            ? `Valor à vista: ${formatCurrencyBRL(vehicle.price)}`
            : "Valor: Consulte",
        ]
      : ["Status: Veículo vendido"]),
  ];

  const lines = [
    title,
    "",
    "Ficha do veículo:",
    ...specLines.map((line) => `- ${line}`),
    ...(accessories.length > 0 && !hidePrice
      ? ["", "Principais opcionais:", ...accessories.map((item) => `- ${item}`)]
      : []),
    "",
    ...(!hidePrice
      ? [
          "Condições:",
          `- Garantia de 3 meses (${isElectricVehicle(vehicle) ? "conjunto elétrico" : "motor e câmbio"}).`,
          "- Aceitamos troca.",
          "- Financiamento em até 60x e cartão em até 18x.",
        ]
      : [
          "Mais um entregue pela Garagem! Procurando um modelo parecido? Fale com a gente.",
        ]),
    "",
    `${PROMO_SERVICE_AREAS_TEXT}. ${PROMO_APPOINTMENT_TEXT}: ${site.whatsappLabel}.`,
    `Site: ${PROMO_DOMAIN_TEXT} · Instagram: ${site.instagram}`,
  ];

  return lines.join("\n");
}

export type PromoRenderOptions = {
  photoImg?: PromoImageSource | null;
  logoImg?: PromoImageSource | null;
  /** Foto opcional do painel/interior para a base do Story V2. */
  detailImg?: PromoImageSource | null;
  /** Foco opcional [fx, fy] (0..1) do recorte cover do painel de interior. */
  detailFocus?: readonly [number, number];
  /** Caixa normalizada (0..1) [x, y, w, h] do carro na foto principal (opcional). */
  carBox?: NormalizedCarBox | null;
  /** Selo "ACABOU DE CHEGAR" legado no Story V2 (boolean ou texto customizado). */
  arrivalTag?: boolean | string | null;
  /** Selo configurável compartilhado entre Feed V2, Capa V2 e Story V2. */
  badge?: PromoBadgePreset | null;
  /** Gancho selecionado (Novidade, Oportunidade, Mais um entregue). */
  hook?: PromoHookPreset | null;
  /** Família Archivo (normal + italic) carregada via next/font para o Story V2. */
  storyFontFamily?: string;
  /** Sobrescrita opcional da família display itálica (ExtraCondensed) do Story V2. */
  storyDisplayFontFamily?: string;
  /** Sobrescrita opcional da família sans normal do Story V2. */
  storyBodyFontFamily?: string;
  /** Coletor opcional de caixas para auto-checagem e testes do Story V2. */
  diagnostics?: StoryV2DiagnosticsSink;
  titleFontFamily?: string;
  displayFontFamily?: string;
  bodyFontFamily?: string;
  /** Mantido para compatibilidade com chamadas antigas. */
  fontFamily?: string;
};

function resolvePromoFonts(options?: PromoRenderOptions) {
  const titleFamily = options?.titleFontFamily?.trim()
    ? options.titleFontFamily.trim()
    : '"Barlow Condensed", "Sora", sans-serif';
  const legacyDisplay = options?.fontFamily?.trim();
  const displayFamily = options?.displayFontFamily?.trim()
    ? options.displayFontFamily.trim()
    : legacyDisplay
      ? legacyDisplay.includes("Sora")
        ? legacyDisplay
        : `${legacyDisplay}, "Sora", sans-serif`
      : '"Sora", sans-serif';
  const bodyFamily = options?.bodyFontFamily?.trim()
    ? options.bodyFontFamily.trim()
    : '"Inter", "Sora", sans-serif';
  return { titleFamily, displayFamily, bodyFamily };
}

function fitFontSize(
  ctx: PromoCanvasContext2D,
  text: string,
  maxWidth: number,
  initialPx: number,
  minPx: number,
  fontBuilder: (px: number) => string,
): string {
  let size = initialPx;
  ctx.font = fontBuilder(size);
  if (!ctx.measureText) return ctx.font;

  while (size > minPx && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = fontBuilder(size);
  }
  return ctx.font;
}

function drawDiagonalSlash(
  ctx: PromoCanvasContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  slant: number,
  color: string,
) {
  ctx.fillStyle = color;
  if (ctx.moveTo && ctx.lineTo && ctx.closePath && ctx.fill) {
    ctx.beginPath();
    ctx.moveTo(x + slant, y);
    ctx.lineTo(x + width + slant, y);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(x, y, width, height);
  }
}

function drawBrandLogo(
  ctx: PromoCanvasContext2D,
  logoImg: PromoImageSource | null | undefined,
  box: PhotoPlacement,
  align: "left" | "center" = "center",
) {
  if (
    logoImg &&
    logoImg.complete !== false &&
    logoImg.naturalWidth > 0 &&
    logoImg.naturalHeight > 0
  ) {
    const isSquareSeal =
      Math.abs(logoImg.naturalWidth / logoImg.naturalHeight - 1) < 0.05 &&
      Math.abs(box.width / box.height - 1) < 0.05;

    if (isSquareSeal && ctx.arc) {
      const diameter = Math.min(box.width, box.height);
      const seal = computePerfectCircleSeal(
        box.x + box.width / 2,
        box.y + box.height / 2,
        diameter,
      );
      ctx.save();
      ctx.beginPath();
      ctx.arc(seal.cx, seal.cy, seal.radius, 0, Math.PI * 2);
      if (ctx.fill) {
        ctx.fillStyle = PROMO_SURFACE_DARK;
        ctx.fill();
      }
      ctx.clip();
      const placed = computeProportionalPlacement(
        logoImg.naturalWidth,
        logoImg.naturalHeight,
        seal.innerBox,
        "center",
      );
      ctx.drawImage(
        logoImg as HTMLImageElement,
        placed.x,
        placed.y,
        placed.width,
        placed.height,
      );
      ctx.restore();
      return;
    }

    const placed = computeProportionalPlacement(
      logoImg.naturalWidth,
      logoImg.naturalHeight,
      box,
      align,
    );
    ctx.drawImage(
      logoImg as HTMLImageElement,
      placed.x,
      placed.y,
      placed.width,
      placed.height,
    );
  }
}

export function drawRoundedRectPath(
  ctx: PromoCanvasContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  if (ctx.moveTo && ctx.arcTo && ctx.closePath) {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
    return;
  }
  ctx.rect(x, y, w, h);
}

function tracePromoTicketPath(
  ctx: PromoCanvasContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bodyWidth: number,
  radius: number,
  notchRadius: number,
): void {
  const seamX = x + bodyWidth;
  ctx.beginPath();
  if (ctx.moveTo && ctx.lineTo && ctx.arcTo && ctx.arc && ctx.closePath) {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(seamX - notchRadius, y);
    ctx.arc(seamX, y, notchRadius, Math.PI, 0, true);
    ctx.lineTo(x + w - radius, y);
    ctx.arcTo(x + w, y, x + w, y + radius, radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
    ctx.lineTo(seamX + notchRadius, y + h);
    ctx.arc(seamX, y + h, notchRadius, 0, Math.PI, true);
    ctx.lineTo(x + radius, y + h);
    ctx.arcTo(x, y + h, x, y + h - radius, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
    return;
  }
  ctx.rect(x, y, w, h);
}

export function drawPromoPhotoFrame(
  ctx: PromoCanvasContext2D,
  photoBox: PhotoPlacement,
  photoImg: PromoImageSource | null | undefined,
  bodyFamily: string,
  radius = 20,
): void {
  const { x: photoX, y: photoY, width: photoW, height: photoH } = photoBox;

  // Base escura com sombra sutil
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = PROMO_SURFACE_DARK;
  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, radius);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(photoX, photoY, photoW, photoH);
  }
  ctx.restore();

  if (
    photoImg &&
    photoImg.complete !== false &&
    photoImg.naturalWidth > 0 &&
    photoImg.naturalHeight > 0
  ) {
    const layout = computePhotoBox4x3Layout(
      photoImg.naturalWidth,
      photoImg.naturalHeight,
      photoBox,
    );

    ctx.save();
    drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, radius);
    ctx.clip();

    if (layout.needsBlurredBackdrop) {
      ctx.save();
      ctx.filter = "blur(28px) brightness(0.72)";
      ctx.drawImage(
        photoImg as HTMLImageElement,
        layout.backdrop.x,
        layout.backdrop.y,
        layout.backdrop.width,
        layout.backdrop.height,
      );
      ctx.restore();

      ctx.fillStyle = "rgba(13, 13, 15, 0.22)";
      ctx.fillRect(photoX, photoY, photoW, photoH);
    }

    // Foto principal sem filtro: preserva 100% as cores originais
    ctx.filter = "none";
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      photoImg as HTMLImageElement,
      layout.foreground.x,
      layout.foreground.y,
      layout.foreground.width,
      layout.foreground.height,
    );
    ctx.restore();
  } else {
    ctx.fillStyle = "#A1A1AA";
    ctx.font = `600 28px ${bodyFamily}`;
    ctx.textAlign = "center";
    ctx.fillText("Foto do veículo", photoX + photoW / 2, photoY + photoH / 2);
  }

  // Moldura fina translúcida + filete vermelho inferior discreto
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, radius);
  if (typeof ctx.stroke === "function") {
    ctx.stroke();
  } else if (ctx.strokeRect) {
    ctx.strokeRect(photoX, photoY, photoW, photoH);
  }
  ctx.restore();

  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(photoX + 24, photoY + photoH + 2, photoW - 48, 5);
}

function drawPromoBadgePill(
  ctx: PromoCanvasContext2D,
  text: string,
  rightEdgeX: number,
  y: number,
  height: number,
  maxWidth: number,
  titleFamily: string,
): void {
  const padX = Math.round(height * 0.85);
  const availTextW = Math.max(100, maxWidth - padX);
  fitFontSize(
    ctx,
    text,
    availTextW,
    Math.round(height * 0.56),
    18,
    (px) => `italic 800 ${px}px ${titleFamily}`,
  );
  const measuredW = ctx.measureText
    ? ctx.measureText(text).width
    : Math.min(availTextW, text.length * height * 0.34);
  const pillW = Math.min(maxWidth, Math.max(120, measuredW + padX));
  const pillX = rightEdgeX - pillW;

  ctx.save();
  ctx.fillStyle = PROMO_BRAND_RED;
  drawRoundedRectPath(ctx, pillX, y, pillW, height, 6);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(pillX, y, pillW, height);
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(text, pillX + pillW / 2, y + height * 0.68, pillW - 18);
  ctx.restore();
}

function drawPromoSpecsBar(
  ctx: PromoCanvasContext2D,
  specs: Array<{ icon: "cal" | "gauge" | "gear"; label: string; value: string }>,
  box: PhotoPlacement,
  displayFamily: string,
  bodyFamily: string,
): void {
  ctx.save();
  ctx.fillStyle = PROMO_SURFACE_DARK;
  drawRoundedRectPath(ctx, box.x, box.y, box.width, box.height, 12);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(box.x, box.y, box.width, box.height);
  }
  ctx.strokeStyle = PROMO_BORDER_DARK;
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, box.x, box.y, box.width, box.height, 12);
  if (typeof ctx.stroke === "function") {
    ctx.stroke();
  } else if (ctx.strokeRect) {
    ctx.strokeRect(box.x, box.y, box.width, box.height);
  }
  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(box.x, box.y + 10, 6, box.height - 20);
  ctx.restore();

  const count = Math.max(1, specs.length);
  const segW = (box.width - 12) / count;
  const iconSize = Math.round(box.height * 0.44);
  const valueFontPx = box.height >= 64 ? 26 : 22;

  specs.forEach((spec, idx) => {
    const segX = box.x + 12 + idx * segW;
    if (idx > 0) {
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(segX, box.y + 14, 2, box.height - 28);
    }

    const iconX = segX + 20;
    const iconY = box.y + (box.height - iconSize) / 2;
    drawStorySpecIcon(
      ctx as StoryIconDrawContext,
      spec.icon,
      iconX,
      iconY,
      iconSize,
      "#FF5A5A",
      spec.icon === "gear" ? spec.value.slice(0, 1) : "",
      displayFamily,
    );

    const textX = iconX + iconSize + 12;
    const availW = segW - iconSize - 42;
    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    fitFontSize(
      ctx,
      spec.value,
      availW,
      valueFontPx,
      16,
      (px) => `700 ${px}px ${displayFamily}`,
    );
    ctx.fillText(spec.value, textX, box.y + box.height * 0.63, availW);

    // Mantém também rótulo acessível discreto de fonte Inter no contexto
    ctx.fillStyle = "#A1A1AA";
    ctx.font = `600 12px ${bodyFamily}`;
  });
}

function drawPromoTicketBlock(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  box: PhotoPlacement,
  titleFamily: string,
  displayFamily: string,
  bodyFamily: string,
  isSold: boolean,
  stubWidth: number,
  radius: number,
  notchRadius: number,
): void {
  const bodyWidth = box.width - stubWidth;
  const seamX = box.x + bodyWidth;

  // Sombra externa suave do ingresso
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.48)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = isSold ? "#27272A" : "#FFFFFF";
  tracePromoTicketPath(
    ctx,
    box.x,
    box.y,
    box.width,
    box.height,
    bodyWidth,
    radius,
    notchRadius,
  );
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(box.x, box.y, box.width, box.height);
  }
  ctx.restore();

  // Corpo + canhoto recortados no contorno do ingresso
  ctx.save();
  tracePromoTicketPath(
    ctx,
    box.x,
    box.y,
    box.width,
    box.height,
    bodyWidth,
    radius,
    notchRadius,
  );
  ctx.clip();

  if (typeof ctx.createLinearGradient === "function") {
    const bodyGrad = ctx.createLinearGradient(0, box.y, 0, box.y + box.height);
    if (isSold) {
      bodyGrad.addColorStop(0, "#27272A");
      bodyGrad.addColorStop(1, "#18181B");
    } else {
      bodyGrad.addColorStop(0, "#FFFFFF");
      bodyGrad.addColorStop(1, "#E9E9EC");
    }
    ctx.fillStyle = bodyGrad;
  } else {
    ctx.fillStyle = isSold ? "#27272A" : "#FFFFFF";
  }
  ctx.fillRect(box.x, box.y, bodyWidth, box.height);

  if (typeof ctx.createLinearGradient === "function") {
    const stubGrad = ctx.createLinearGradient(0, box.y, 0, box.y + box.height);
    stubGrad.addColorStop(0, "#FF1F1F");
    stubGrad.addColorStop(1, "#C80000");
    ctx.fillStyle = stubGrad;
  } else {
    ctx.fillStyle = PROMO_BRAND_RED;
  }
  ctx.fillRect(seamX, box.y, stubWidth, box.height);
  ctx.restore();

  // Picote tracejado vertical
  ctx.save();
  ctx.strokeStyle = isSold ? "rgba(255,255,255,0.28)" : "rgba(11,11,13,0.32)";
  ctx.setLineDash?.([8, 8]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo?.(seamX, box.y + 18);
  ctx.lineTo?.(seamX, box.y + box.height - 18);
  ctx.stroke?.();
  ctx.setLineDash?.([]);
  ctx.restore();

  // Conteúdo do corpo do ingresso (Preço à vista ou MAIS UM ENTREGUE / VENDIDO)
  const padLeft = 32;
  const innerBodyW = bodyWidth - padLeft * 2;
  const isCompact = box.height < 130;

  if (isSold) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#FF4D4D";
    ctx.font = `700 ${isCompact ? 18 : 20}px ${bodyFamily}`;
    ctx.fillText(
      "MAIS UM ENTREGUE",
      box.x + padLeft,
      box.y + (isCompact ? 34 : 40),
      innerBodyW,
    );

    ctx.fillStyle = "#F7F5F2";
    fitFontSize(
      ctx,
      "VENDIDO",
      innerBodyW,
      isCompact ? 62 : 76,
      44,
      (px) => `italic 800 ${px}px ${titleFamily}`,
    );
    ctx.fillText(
      "VENDIDO",
      box.x + padLeft,
      box.y + box.height - (isCompact ? 22 : 24),
      innerBodyW,
    );

    // Canhoto comemorativo sem preço
    ctx.textAlign = "center";
    const stubCenterX = seamX + stubWidth / 2;
    const isAwaiting = vehicle.status === "aguardando_entrega";
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = `700 ${isCompact ? 18 : 20}px ${displayFamily}`;
    ctx.fillText(
      isAwaiting ? "EM PREPARAÇÃO" : "OBRIGADO",
      stubCenterX,
      box.y + box.height * 0.44,
      stubWidth - 32,
    );
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `italic 800 ${isCompact ? 26 : 30}px ${titleFamily}`;
    ctx.fillText(
      isAwaiting ? "PARA ENTREGA" : "PELA CONFIANÇA",
      stubCenterX,
      box.y + box.height * 0.72,
      stubWidth - 28,
    );
    return;
  }

  const hasPrice = Number.isFinite(vehicle.price) && vehicle.price > 0;
  if (hasPrice) {
    const priceLabel = formatCurrencyBRL(vehicle.price);
    ctx.textAlign = "left";
    ctx.fillStyle = PROMO_BRAND_RED;
    ctx.font = `700 ${isCompact ? 18 : 20}px ${bodyFamily}`;
    ctx.fillText(
      "PREÇO À VISTA",
      box.x + padLeft,
      box.y + (isCompact ? 34 : 40),
      innerBodyW,
    );

    ctx.fillStyle = "#0B0B0D";
    fitFontSize(
      ctx,
      priceLabel,
      innerBodyW,
      isCompact ? 62 : 76,
      40,
      (px) => `italic 800 ${px}px ${titleFamily}`,
    );
    ctx.fillText(
      priceLabel,
      box.x + padLeft,
      box.y + box.height - (isCompact ? 22 : 26),
      innerBodyW,
    );
  } else {
    ctx.textAlign = "left";
    ctx.fillStyle = PROMO_BRAND_RED;
    ctx.font = `700 ${isCompact ? 18 : 20}px ${bodyFamily}`;
    ctx.fillText(
      "VALOR",
      box.x + padLeft,
      box.y + (isCompact ? 34 : 40),
      innerBodyW,
    );
    ctx.fillStyle = "#0B0B0D";
    ctx.font = `italic 800 ${isCompact ? 58 : 70}px ${titleFamily}`;
    ctx.fillText(
      "CONSULTE",
      box.x + padLeft,
      box.y + box.height - (isCompact ? 22 : 26),
      innerBodyW,
    );
  }

  // Conteúdo do canhoto vermelho (troca + até 60x, sem parcela)
  const stubX = seamX + 24;
  const stubInnerW = stubWidth - 48;
  drawStorySpecIcon(
    ctx as StoryIconDrawContext,
    "swap",
    stubX,
    box.y + (isCompact ? 18 : 22),
    24,
    "#FFFFFF",
  );
  ctx.textAlign = "left";
  ctx.fillStyle = "#FFFFFF";
  fitFontSize(
    ctx,
    "ACEITAMOS TROCA",
    stubInnerW - 32,
    isCompact ? 15 : 17,
    13,
    (px) => `700 ${px}px ${bodyFamily}`,
  );
  ctx.fillText(
    "ACEITAMOS TROCA",
    stubX + 32,
    box.y + (isCompact ? 36 : 41),
    stubInnerW - 32,
  );

  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillRect(stubX, box.y + (isCompact ? 52 : 58), stubInnerW, 2);

  ctx.fillStyle = "#FFE4E4";
  ctx.font = `700 ${isCompact ? 14 : 16}px ${bodyFamily}`;
  ctx.fillText(
    "FINANCIAMOS EM",
    stubX,
    box.y + (isCompact ? 76 : 86),
    stubInnerW,
  );

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `italic 800 ${isCompact ? 34 : 42}px ${titleFamily}`;
  ctx.fillText(
    "ATÉ 60X",
    stubX,
    box.y + box.height - (isCompact ? 16 : 20),
    stubInnerW,
  );
}

export function renderPromoArt(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  kind: PromoArtKind,
  options?: PromoRenderOptions,
): void {
  const spec = PROMO_ART_SPECS[kind];
  const W = spec.width;
  const H = spec.height;
  const { titleFamily, displayFamily, bodyFamily } = resolvePromoFonts(options);
  const isSold = shouldHidePromoPrice(vehicle.status, options?.hook);
  const badgeText = resolvePromoBadgeText(
    options?.badge ?? options?.arrivalTag,
    isSold,
    sanitizePromoText,
  );

  const cleanBrand = sanitizePromoText(vehicle.brand).toLocaleUpperCase("pt-BR");
  const cleanModel = sanitizePromoText(vehicle.model).toLocaleUpperCase("pt-BR");
  const cleanVersion = sanitizePromoText(vehicle.version).toLocaleUpperCase("pt-BR");
  const kickerText = [cleanBrand, cleanVersion].filter(Boolean).join("  ·  ");
  const modelHeadline = cleanModel || cleanBrand;
  const yearText = formatPromoYear(vehicle);
  const kmText = formatPromoKm(vehicle.km);
  const transmission = resolvePromoTransmission(
    vehicle.version,
    vehicle.transmission,
  );

  const specsList: Array<{
    icon: "cal" | "gauge" | "gear";
    label: string;
    value: string;
  }> = [
    { icon: "cal", label: "ANO", value: yearText },
    { icon: "gauge", label: "KM", value: kmText },
    ...(transmission
      ? [{ icon: "gear" as const, label: "CÂMBIO", value: transmission }]
      : []),
  ];

  // Fundo principal preto asfalto
  ctx.filter = "none";
  ctx.fillStyle = PROMO_BG_DARK;
  ctx.fillRect(0, 0, W, H);

  if (kind === "feed") {
    // Topo: barra vermelha sólida + slash + logo esquerda + selo configurável direita
    ctx.fillStyle = PROMO_BRAND_RED;
    ctx.fillRect(0, 0, W, 10);
    drawDiagonalSlash(ctx, W - 180, 10, 70, 8, 12, PROMO_BRAND_RED_DARK);

    drawBrandLogo(
      ctx,
      options?.logoImg,
      { x: 60, y: 26, width: 300, height: 56 },
      "left",
    );

    if (badgeText) {
      drawPromoBadgePill(ctx, badgeText, W - 60, 32, 44, 520, titleFamily);
    } else {
      ctx.textAlign = "right";
      ctx.fillStyle = "#D4D4D8";
      ctx.font = `600 20px ${bodyFamily}`;
      ctx.fillText(
        `${PROMO_DOMAIN_TEXT}  ·  WhatsApp ${site.whatsappLabel}`,
        W - 60,
        62,
        600,
      );
    }

    // Quadro 4:3 (960×720) com cantos arredondados e moldura limpa
    drawPromoPhotoFrame(ctx, spec.photoBox, options?.photoImg, bodyFamily, 20);

    const contentX = 60;
    const contentW = 960;

    // Hierarquia V2: kicker marca · versão + modelo grande em Barlow Condensed ExtraBold Italic
    if (kickerText) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#FF4D4D";
      fitFontSize(
        ctx,
        kickerText,
        contentW,
        22,
        16,
        (px) => `700 ${px}px ${bodyFamily}`,
      );
      ctx.fillText(kickerText, contentX, 878, contentW);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#FFFFFF";
    fitFontSize(
      ctx,
      modelHeadline,
      contentW,
      74,
      44,
      (px) => `italic 800 ${px}px ${titleFamily}`,
    );
    ctx.fillText(modelHeadline, contentX, 946, contentW);

    // Barra de ficha técnica com ícones vetoriais (ano | km | câmbio)
    drawPromoSpecsBar(
      ctx,
      specsList,
      { x: contentX, y: 968, width: contentW, height: 66 },
      displayFamily,
      bodyFamily,
    );

    // Ingresso V2 (preço à vista ou MAIS UM ENTREGUE / VENDIDO)
    drawPromoTicketBlock(
      ctx,
      vehicle,
      { x: contentX, y: 1054, width: contentW, height: 144 },
      titleFamily,
      displayFamily,
      bodyFamily,
      isSold,
      296,
      16,
      14,
    );

    // Rodapé institucional
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 22px ${displayFamily}`;
    ctx.fillText(
      isSold
        ? "OBRIGADO PELA CONFIANÇA · PROCURANDO UM ASSIM?"
        : PROMO_TRADE_FINANCE_TEXT,
      W / 2,
      1244,
      contentW,
    );

    ctx.fillStyle = "#D4D4D8";
    ctx.font = `600 20px ${bodyFamily}`;
    ctx.fillText(PROMO_SERVICE_AREAS_TEXT, W / 2, 1280, contentW);

    ctx.fillStyle = "#A1A1AA";
    ctx.font = `500 19px ${bodyFamily}`;
    ctx.fillText(
      `${PROMO_DOMAIN_TEXT}  ·  WhatsApp ${site.whatsappLabel}`,
      W / 2,
      1314,
      contentW,
    );
    return;
  }

  if (kind === "story") {
    renderStoryV2Art(ctx as StoryV2CanvasContext, vehicle, options);
    return;
  }

  // CAPA V2 1080×1080 (1:1 com quadro de foto 4:3 centralizado 760×570)
  ctx.fillStyle = PROMO_BRAND_RED;
  ctx.fillRect(0, 0, W, 10);
  drawDiagonalSlash(ctx, W - 180, 10, 70, 8, 12, PROMO_BRAND_RED_DARK);

  // Cabeçalho: logo à esquerda + selo configurável ou contato à direita
  drawBrandLogo(
    ctx,
    options?.logoImg,
    { x: 60, y: 22, width: 260, height: 50 },
    "left",
  );

  if (badgeText) {
    drawPromoBadgePill(ctx, badgeText, W - 60, 27, 40, 520, titleFamily);
  } else {
    ctx.textAlign = "right";
    ctx.fillStyle = "#D4D4D8";
    ctx.font = `600 19px ${bodyFamily}`;
    ctx.fillText(
      `${PROMO_DOMAIN_TEXT}  ·  WhatsApp ${site.whatsappLabel}`,
      W - 60,
      54,
      620,
    );
  }

  // Quadro 4:3 (760×570) em x = 160, y = 94
  drawPromoPhotoFrame(ctx, spec.photoBox, options?.photoImg, bodyFamily, 18);

  const contentX = 60;
  const contentW = 960;

  // Hierarquia V2: kicker marca · versão + modelo grande em Barlow Condensed ExtraBold Italic
  if (kickerText) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#FF4D4D";
    fitFontSize(
      ctx,
      kickerText,
      contentW,
      20,
      15,
      (px) => `700 ${px}px ${bodyFamily}`,
    );
    ctx.fillText(kickerText, contentX, 704, contentW);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#FFFFFF";
  fitFontSize(
    ctx,
    modelHeadline,
    contentW,
    66,
    40,
    (px) => `italic 800 ${px}px ${titleFamily}`,
  );
  ctx.fillText(modelHeadline, contentX, 762, contentW);

  // Barra de ficha técnica com ícones vetoriais (ano | km | câmbio)
  drawPromoSpecsBar(
    ctx,
    specsList,
    { x: contentX, y: 780, width: contentW, height: 56 },
    displayFamily,
    bodyFamily,
  );

  // Ingresso V2 (preço à vista ou MAIS UM ENTREGUE / VENDIDO)
  drawPromoTicketBlock(
    ctx,
    vehicle,
    { x: contentX, y: 854, width: contentW, height: 120 },
    titleFamily,
    displayFamily,
    bodyFamily,
    isSold,
    284,
    14,
    12,
  );

  // Rodapé institucional
  ctx.textAlign = "center";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 21px ${displayFamily}`;
  ctx.fillText(
    isSold
      ? "OBRIGADO PELA CONFIANÇA · PROCURANDO UM ASSIM?"
      : PROMO_TRADE_FINANCE_TEXT,
    W / 2,
    1012,
    contentW,
  );

  const coverFooter = `${PROMO_SERVICE_AREAS_TEXT}  ·  ${PROMO_DOMAIN_TEXT}  ·  ${site.whatsappLabel}`;
  ctx.fillStyle = "#D4D4D8";
  fitFontSize(
    ctx,
    coverFooter,
    contentW,
    19,
    16,
    (px) => `600 ${px}px ${bodyFamily}`,
  );
  ctx.fillText(coverFooter, W / 2, 1048, contentW);
}

export function renderFeedCard(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  options?: PromoRenderOptions,
): void {
  renderPromoArt(ctx, vehicle, "feed", options);
}

export function renderStoryCard(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  options?: PromoRenderOptions,
): void {
  renderPromoArt(ctx, vehicle, "story", options);
}

export function renderCoverCard(
  ctx: PromoCanvasContext2D,
  vehicle: PromoVehicle,
  options?: PromoRenderOptions,
): void {
  renderPromoArt(ctx, vehicle, "cover", options);
}

// ============================================================================
// Empacotador ZIP local (PKZIP Store — sem dependências externas)
// ============================================================================

export type ZipEntryInput = {
  name: string;
  data: Uint8Array;
};

let crcTableCache: Uint32Array | null = null;

function getCrc32Table(): Uint32Array {
  if (crcTableCache) return crcTableCache;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crcTableCache = table;
  return table;
}

export function crc32(bytes: Uint8Array): number {
  const table = getCrc32Table();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Empacota arquivos já comprimidos (PNG) num arquivo `.zip` padrão (método 0 =
 * STORE, UTF-8), 100% no navegador e sem bibliotecas externas.
 */
export function buildZipArchive(entries: readonly ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => {
    const safeName = entry.name.replace(/^[/\\]+/, "");
    const nameBytes = encoder.encode(safeName);
    const data = entry.data;
    const checksum = crc32(data);
    return { nameBytes, data, checksum };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.data.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const totalSize = localTotal + centralTotal + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Data/hora DOS estável (2026-01-01 12:00:00)
  const dosTime = (12 << 11) | (0 << 5) | 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const utf8Flag = 0x0800;

  const offsets: number[] = [];
  let offset = 0;

  for (const item of prepared) {
    offsets.push(offset);
    // Local file header signature (0x04034b50)
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // version needed (2.0)
    view.setUint16(offset + 6, utf8Flag, true);
    view.setUint16(offset + 8, 0, true); // compression method: 0 = STORE
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.checksum, true);
    view.setUint32(offset + 18, item.data.length, true);
    view.setUint32(offset + 22, item.data.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(item.nameBytes, offset + 30);
    out.set(item.data, offset + 30 + item.nameBytes.length);
    offset += 30 + item.nameBytes.length + item.data.length;
  }

  const centralStart = offset;
  prepared.forEach((item, idx) => {
    // Central directory file header signature (0x02014b50)
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true); // version made by
    view.setUint16(offset + 6, 20, true); // version needed
    view.setUint16(offset + 8, utf8Flag, true);
    view.setUint16(offset + 10, 0, true); // STORE
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.checksum, true);
    view.setUint32(offset + 20, item.data.length, true);
    view.setUint32(offset + 24, item.data.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // extra len
    view.setUint16(offset + 32, 0, true); // comment len
    view.setUint16(offset + 34, 0, true); // disk start
    view.setUint16(offset + 36, 0, true); // internal attrs
    view.setUint32(offset + 38, 0, true); // external attrs
    view.setUint32(offset + 42, offsets[idx], true); // local header offset
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  });

  const centralSize = offset - centralStart;
  // End of central directory record (0x06054b50)
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralSize, true);
  view.setUint32(offset + 16, centralStart, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}
