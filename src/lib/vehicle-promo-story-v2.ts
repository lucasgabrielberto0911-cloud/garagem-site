import { isSoldOrAwaitingDelivery } from "@/lib/public-stock";
import { site } from "@/lib/site";
import {
  resolvePromoBadgeText,
  shouldHidePromoPrice,
} from "@/lib/vehicle-promo-options";
import {
  drawStoryBrandIcon,
  drawStorySpecIcon,
  type StoryIconDrawContext,
} from "@/lib/vehicle-promo-story-icons";
import {
  formatPromoKm,
  formatPromoYear,
  resolvePromoTransmission,
  sanitizePromoText,
  type PromoCanvasContext2D,
  type PromoImageSource,
  type PromoRenderOptions,
  type PromoVehicle,
} from "@/lib/vehicle-promo-kit";

export const STORY_V2_WIDTH = 1080;
export const STORY_V2_HEIGHT = 1920;

/**
 * Deslocamento vertical para cima aplicado uniformemente a todo o bloco de
 * conteúdo do Story V2 em relação ao layout base do #667:
 * - No layout base (shift = 0): logo em y = 282 (pixels visíveis em 291),
 *   selo em y = 284, domínio em y = 1866 (margem base 54 px).
 * - Com o limite anterior de 32 px (#668): margem topo 250 px (selo 252 / logo
 *   visível 259) e margem base 86 px.
 * - Decisão do Lucas: subir o bloco inteiro até equilibrar as margens visíveis
 *   de cima e de baixo (diferença <= 4 px), mesmo com logo/selo acima de 250 px.
 * - Com 117 px: selo visível em 167 px, logo visível em 174 px (caixa em 165)
 *   e margem base visível em 171 px (diferença de 4 px com selo e 3 px sem selo),
 *   preservando 100% das posições relativas sem cortar o carro (topo útil em 229 px).
 */
export const STORY_V2_CONTENT_SHIFT_UP = 117;

/**
 * Zona segura de texto do Story V2:
 * acompanha o deslocamento vertical do bloco (y = 165..1419 e x >= 40..1040)
 * para manter todo texto essencial (logo, selo, marca/versão, modelo, ficha,
 * ingresso e contatos) contido sem colidir com o carro nem vazar das bordas.
 * O painel de interior (ou base limpa com logo) e o domínio no rodapé ficam
 * abaixo de y = 1419 como elementos puramente visuais (também verificados na
 * auto-checagem).
 */
export const STORY_V2_SAFE_TOP = 282 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_SAFE_BOTTOM = 1536 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_EDGE_MARGIN = 40;
export const STORY_V2_MARGIN_X = 60;
export const STORY_V2_CONTENT_WIDTH = STORY_V2_WIDTH - STORY_V2_MARGIN_X * 2;

export const STORY_V2_LOGO_Y = 282 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_ARRIVAL_TAG_Y = 284 - STORY_V2_CONTENT_SHIFT_UP;

export const STORY_V2_CAR_MAX_WIDTH = 1050;
export const STORY_V2_CAR_TOP_LIMIT = 346 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_CAR_BOTTOM = 1068 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_CARD_RADIUS = 26;
export const STORY_V2_HORIZONTAL_MIN_AR = 1.1;

export const STORY_V2_KICKER_Y = 1112 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_MODEL_Y = 1200 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_SPEC_Y = 1252 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_CONTACT_Y = 1518 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_DETAIL_ACCENT_Y = 1580 - STORY_V2_CONTENT_SHIFT_UP;
export const STORY_V2_FOOTER_DOMAIN_Y = 1866 - STORY_V2_CONTENT_SHIFT_UP;

export const STORY_V2_KICKER_MIN_PX = 22;
export const STORY_V2_MODEL_MIN_PX = 70;

export const STORY_V2_RED = "#F80000";
export const STORY_V2_INK = "#0B0B0D";
export const STORY_V2_ACCENT_RED_TEXT = "#FF4D4D";
export const STORY_V2_ICON_RED = "#FF5A5A";
export const STORY_V2_DOMAIN = "SUAGARAGEM.NET";
export const STORY_V2_DEFAULT_ARRIVAL_TAG = "ACABOU DE CHEGAR";
export const STORY_V2_ARRIVAL_MAX_DAYS = 14;

export const STORY_V2_TICKET = {
  x: STORY_V2_MARGIN_X,
  y: 1276 - STORY_V2_CONTENT_SHIFT_UP,
  width: STORY_V2_CONTENT_WIDTH,
  height: 178,
  stubWidth: 372,
  radius: 18,
  notchRadius: 16,
} as const;

export const STORY_V2_DETAIL_BOX = {
  x: STORY_V2_MARGIN_X,
  y: 1596 - STORY_V2_CONTENT_SHIFT_UP,
  width: STORY_V2_CONTENT_WIDTH,
  height: 210,
  radius: 26,
} as const;

/** Caixa normalizada (0..1) do veículo na foto principal: [x, y, w, h]. */
export type NormalizedCarBox = readonly [number, number, number, number];

export type StoryV2Rect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type StoryV2HeroMode =
  | "carbox"
  | "fullbleed-horizontal"
  | "framed-card";

export type StoryV2CarPlacement = {
  mode: StoryV2HeroMode;
  scale: number;
  x: number;
  y: number;
  w: number;
  h: number;
  car: StoryV2Rect;
  usedCarBox: boolean;
};

export type StoryV2CoverCrop = {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
};

export type StoryV2TicketGeometry = {
  x: number;
  y: number;
  w: number;
  h: number;
  bodyWidth: number;
  stubX: number;
  stubWidth: number;
  radius: number;
  notchRadius: number;
  perforationY1: number;
  perforationY2: number;
};

export type StoryV2DiagnosticBox = {
  kind: "car" | "text" | "visual";
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
};

export type StoryV2DiagnosticsSink = {
  boxes: StoryV2DiagnosticBox[];
};

export type StoryV2SelfCheckResult = {
  ok: boolean;
  issues: string[];
  car: StoryV2Rect | null;
  maxTextBottom: number;
};

export type StoryV2CanvasContext = PromoCanvasContext2D &
  StoryIconDrawContext & {
    letterSpacing?: string;
    globalCompositeOperation?: GlobalCompositeOperation;
    shadowColor?: string;
    shadowBlur?: number;
    shadowOffsetX?: number;
    shadowOffsetY?: number;
    imageSmoothingQuality?: ImageSmoothingQuality;
    arcTo?(x1: number, y1: number, x2: number, y2: number, radius: number): void;
    setLineDash?(segments: number[]): void;
    createLinearGradient?(
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ): CanvasGradient;
    measureText?(text: string): {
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

export type StoryV2RenderOptions = Pick<
  PromoRenderOptions,
  | "photoImg"
  | "logoImg"
  | "detailImg"
  | "detailFocus"
  | "carBox"
  | "arrivalTag"
  | "badge"
  | "hook"
  | "storyFontFamily"
  | "storyDisplayFontFamily"
  | "storyBodyFontFamily"
  | "diagnostics"
>;

function isUsableImage(
  img: PromoImageSource | null | undefined,
): img is PromoImageSource {
  return Boolean(
    img &&
      img.complete !== false &&
      Number.isFinite(img.naturalWidth) &&
      Number.isFinite(img.naturalHeight) &&
      img.naturalWidth > 0 &&
      img.naturalHeight > 0,
  );
}

/**
 * Converte uma caixa normalizada (0..1) [x, y, w, h] para pixels da foto.
 * Retorna null se a caixa for inválida ou degenerada.
 */
export function normalizeCarBoxToPixels(
  imgWidth: number,
  imgHeight: number,
  carBox?: NormalizedCarBox | null,
): readonly [number, number, number, number] | null {
  if (!carBox || carBox.length !== 4) return null;
  const [nx, ny, nw, nh] = carBox;
  if (
    !Number.isFinite(nx) ||
    !Number.isFinite(ny) ||
    !Number.isFinite(nw) ||
    !Number.isFinite(nh) ||
    nw <= 0.02 ||
    nh <= 0.02
  ) {
    return null;
  }
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const x0 = Math.max(0, Math.min(1, nx)) * safeW;
  const y0 = Math.max(0, Math.min(1, ny)) * safeH;
  const x1 = Math.max(0, Math.min(1, nx + nw)) * safeW;
  const y1 = Math.max(0, Math.min(1, ny + nh)) * safeH;
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 2 || bh < 2) return null;
  return [x0, y0, bw, bh] as const;
}

/**
 * Calcula posição e escala da foto principal no Story V2:
 * - Com `carBox` normalizada (0..1): centraliza o carro com largura máx. 1050 px
 *   e base fixa em `STORY_V2_CAR_BOTTOM` (y = 951), mantendo topo >= `STORY_V2_CAR_TOP_LIMIT` (y = 229).
 * - Sem `carBox`, foto horizontal (4:3, 3:2, 16:9 — ar > 1.1): sangra em largura
 *   total de 1080 px (sem esfumado lateral), com altura proporcional `1080 / ar`,
 *   topo útil sempre >= `STORY_V2_CAR_TOP_LIMIT` (abaixo do logo/selo) e base em
 *   `STORY_V2_CAR_BOTTOM` (em 4:3, a máscara vertical dissolve o excedente inferior antes dos textos).
 * - Sem `carBox`, foto vertical ou quadrada (3:4, 9:16, 1:1 — ar <= 1.1):
 *   desenha a foto inteira em modo `contain` entre `STORY_V2_CAR_TOP_LIMIT` e
 *   `STORY_V2_CAR_BOTTOM` como cartão nítido com cantos arredondados de 26 px,
 *   moldura fina e sombra sobre o fundo desfocado.
 */
export function computeStoryV2CarPlacement(
  imgWidth: number,
  imgHeight: number,
  carBox?: NormalizedCarBox | null,
): StoryV2CarPlacement {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const maxCarH = STORY_V2_CAR_BOTTOM - STORY_V2_CAR_TOP_LIMIT;
  const pixelBox = normalizeCarBoxToPixels(safeW, safeH, carBox);

  if (pixelBox !== null) {
    const [bx, by, bw, bh] = pixelBox;
    const ar = bw / bh;
    const carW = Math.min(STORY_V2_CAR_MAX_WIDTH, maxCarH * ar);
    const carH = carW / ar;
    const cx = STORY_V2_WIDTH / 2;
    const cy = STORY_V2_CAR_BOTTOM - carH / 2;
    const scale = carW / bw;
    const bcx = bx + bw / 2;
    const bcy = by + bh / 2;

    return {
      mode: "carbox",
      scale,
      x: cx - bcx * scale,
      y: cy - bcy * scale,
      w: safeW * scale,
      h: safeH * scale,
      car: {
        x: cx - carW / 2,
        y: cy - carH / 2,
        w: carW,
        h: carH,
      },
      usedCarBox: true,
    };
  }

  const ar = safeW / safeH;

  if (ar > STORY_V2_HORIZONTAL_MIN_AR) {
    const w = STORY_V2_WIDTH;
    const h = w / ar;
    const scale = w / safeW;
    // Garante que o topo útil da foto horizontal comece sempre em y >= STORY_V2_CAR_TOP_LIMIT
    // (abaixo do logo e do selo em y = 165..219). Em 16:9 e 3:2 a base encosta em
    // STORY_V2_CAR_BOTTOM (951); em 4:3 (h = 810) começa em STORY_V2_CAR_TOP_LIMIT
    // e a máscara inferior dissolve suavemente a borda de chão antes da área de textos.
    const y = Math.max(STORY_V2_CAR_TOP_LIMIT, STORY_V2_CAR_BOTTOM - h);
    const visibleBottom = Math.min(y + h, STORY_V2_CAR_BOTTOM);

    return {
      mode: "fullbleed-horizontal",
      scale,
      x: 0,
      y,
      w,
      h,
      car: {
        x: 0,
        y,
        w,
        h: Math.max(1, visibleBottom - y),
      },
      usedCarBox: false,
    };
  }

  // Foto vertical (3:4, 9:16) ou quadrada (1:1): cartão nítido centralizado
  // em modo contain dentro de STORY_V2_CAR_TOP_LIMIT..STORY_V2_CAR_BOTTOM e margens laterais de 60 px.
  const maxCardW = STORY_V2_CONTENT_WIDTH;
  const scale = Math.min(maxCardW / safeW, maxCarH / safeH);
  const w = safeW * scale;
  const h = safeH * scale;
  const x = (STORY_V2_WIDTH - w) / 2;
  const y = STORY_V2_CAR_TOP_LIMIT + (maxCarH - h) / 2;

  return {
    mode: "framed-card",
    scale,
    x,
    y,
    w,
    h,
    car: { x, y, w, h },
    usedCarBox: false,
  };
}

/** Calcula recorte proporcional `cover` sem distorcer (fundo desfocado e painel). */
export function computeStoryV2CoverCrop(
  imgWidth: number,
  imgHeight: number,
  targetX: number,
  targetY: number,
  targetW: number,
  targetH: number,
  focus: readonly [number, number] = [0.5, 0.5],
  overscan = 1,
): StoryV2CoverCrop {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const scale = Math.max(targetW / safeW, targetH / safeH) * overscan;
  const dw = safeW * scale;
  const dh = safeH * scale;
  const fx = Math.max(0, Math.min(1, focus[0]));
  const fy = Math.max(0, Math.min(1, focus[1]));
  return {
    dx: targetX + (targetW - dw) * fx,
    dy: targetY + (targetH - dh) * fy,
    dw,
    dh,
  };
}

/** Geometria pura do ingresso (corpo branco + canhoto vermelho + picote). */
export function computeStoryV2TicketLayout(): StoryV2TicketGeometry {
  const { x, y, width, height, stubWidth, radius, notchRadius } =
    STORY_V2_TICKET;
  const bodyWidth = width - stubWidth;
  const stubX = x + bodyWidth;
  return {
    x,
    y,
    w: width,
    h: height,
    bodyWidth,
    stubX,
    stubWidth,
    radius,
    notchRadius,
    perforationY1: y + 22,
    perforationY2: y + height - 22,
  };
}

/** Divide o preço em moeda e número formatado em pt-BR (sem centavos). */
export function formatStoryV2PriceParts(price: number): {
  currency: string;
  numberText: string;
  valid: boolean;
} {
  if (!Number.isFinite(price) || price <= 0) {
    return { currency: "", numberText: "CONSULTE", valid: false };
  }
  return {
    currency: "R$",
    numberText: Math.round(price).toLocaleString("pt-BR"),
    valid: true,
  };
}

/**
 * Padrão da foto do painel (interior) no modal:
 * índice 5 se existir (e diferente da principal), senão índice 2,
 * senão a última foto diferente da principal; null se houver <= 1 foto.
 */
export function resolveDefaultDetailPhotoIndex(
  photoCount: number,
  mainPhotoIndex = 0,
): number | null {
  if (!Number.isFinite(photoCount) || photoCount <= 1) return null;
  const total = Math.floor(photoCount);
  const main = Math.max(0, Math.min(total - 1, Math.floor(mainPhotoIndex)));
  if (total > 5 && main !== 5) return 5;
  if (total > 2 && main !== 2) return 2;
  const last = total - 1;
  if (last !== main) return last;
  return last - 1 >= 0 ? last - 1 : null;
}

/**
 * Selo "ACABOU DE CHEGAR" começa ligado apenas se o veículo não estiver
 * vendido e tiver data de entrada/criação <= 14 dias. Sem data, começa desligado.
 */
export function shouldDefaultArrivalTag(
  vehicle:
    | Pick<PromoVehicle, "createdAt" | "stockEnteredAt" | "status">
    | null
    | undefined,
  now: Date = new Date(),
): boolean {
  if (!vehicle || isSoldOrAwaitingDelivery(vehicle.status)) return false;
  const rawDate = vehicle.stockEnteredAt ?? vehicle.createdAt;
  if (!rawDate) return false;
  const entered = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (Number.isNaN(entered.getTime()) || Number.isNaN(now.getTime())) {
    return false;
  }
  const diffMs = now.getTime() - entered.getTime();
  const maxMs = STORY_V2_ARRIVAL_MAX_DAYS * 24 * 60 * 60 * 1000;
  // Tolera pequena diferença de relógio (-1h) sem ativar para datas futuras reais.
  return diffMs >= -3_600_000 && diffMs <= maxMs;
}

// ============================================================================
// Detecção real de `ctx.letterSpacing` + medição e desenho consistentes
// ============================================================================

let cachedBrowserCanvasLetterSpacing: boolean | null = null;
const mockCtxLetterSpacingCache = new WeakMap<object, boolean>();

export function resetLetterSpacingSupportCacheForTests(): void {
  cachedBrowserCanvasLetterSpacing = null;
}

function probeLetterSpacingOnContext(ctx: StoryV2CanvasContext): boolean {
  if (typeof ctx.measureText !== "function") return false;
  if (!("letterSpacing" in ctx)) return false;

  const prevFont = ctx.font;
  const prevSpacing = ctx.letterSpacing;
  try {
    ctx.font = "700 28px sans-serif";
    ctx.letterSpacing = "0px";
    const w0 = ctx.measureText("AAAA").width;
    ctx.letterSpacing = "2px";
    const readBack = ctx.letterSpacing;
    const w2 = ctx.measureText("AAAA").width;
    return (
      readBack === "2px" &&
      Number.isFinite(w0) &&
      Number.isFinite(w2) &&
      w2 - w0 > 3
    );
  } catch {
    return false;
  } finally {
    ctx.font = prevFont;
    try {
      ctx.letterSpacing = prevSpacing ?? "0px";
    } catch {
      // Ignora em contextos que rejeitam restauração
    }
  }
}

/**
 * Detecta suporte nativo a `CanvasRenderingContext2D.letterSpacing` uma única
 * vez no navegador criando um canvas temporário e comprovando que setar `"2px"`
 * lê de volta `"2px"` e aumenta `measureText("AAAA").width`.
 * Em contextos simulados (testes em Node), testa o próprio contexto uma vez.
 */
export function supportsNativeCanvasLetterSpacing(
  ctx: StoryV2CanvasContext,
): boolean {
  const isRealCanvas2d =
    typeof CanvasRenderingContext2D !== "undefined" &&
    ctx instanceof CanvasRenderingContext2D;

  if (isRealCanvas2d) {
    if (cachedBrowserCanvasLetterSpacing !== null) {
      return cachedBrowserCanvasLetterSpacing;
    }
    if (
      typeof document !== "undefined" &&
      typeof document.createElement === "function"
    ) {
      const probeCanvas = document.createElement("canvas");
      const probeCtx = probeCanvas.getContext("2d");
      if (probeCtx) {
        cachedBrowserCanvasLetterSpacing = probeLetterSpacingOnContext(
          probeCtx as unknown as StoryV2CanvasContext,
        );
        return cachedBrowserCanvasLetterSpacing;
      }
    }
    cachedBrowserCanvasLetterSpacing = probeLetterSpacingOnContext(ctx);
    return cachedBrowserCanvasLetterSpacing;
  }

  const cached = mockCtxLetterSpacingCache.get(ctx);
  if (cached !== undefined) return cached;
  const supported = probeLetterSpacingOnContext(ctx);
  mockCtxLetterSpacingCache.set(ctx, supported);
  return supported;
}

function parseFontSizePx(font: string, fallback: number): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : fallback;
}

/**
 * Mede a largura de `str` com `letterSpacingPx` usando exatamente a mesma
 * estratégia de desenho: `ctx.letterSpacing` quando nativamente suportado, ou
 * soma caractere a caractere (`Array.from(str)`) quando não houver suporte.
 */
export function measureStoryV2TextWidth(
  ctx: StoryV2CanvasContext,
  str: string,
  font: string,
  letterSpacingPx = 0,
): number {
  if (!str) return 0;
  ctx.font = font;

  const chars = Array.from(str);
  if (typeof ctx.measureText !== "function") {
    const px = parseFontSizePx(font, 28);
    return (
      chars.length * px * 0.52 +
      Math.max(0, chars.length - 1) * Math.max(0, letterSpacingPx)
    );
  }

  const hasNative = supportsNativeCanvasLetterSpacing(ctx);
  if (letterSpacingPx <= 0 || chars.length <= 1) {
    if (hasNative) {
      ctx.letterSpacing = "0px";
    }
    return ctx.measureText(str).width;
  }

  if (hasNative) {
    ctx.letterSpacing = `${letterSpacingPx}px`;
    const width = ctx.measureText(str).width;
    ctx.letterSpacing = "0px";
    return width;
  }

  // Fallback sem suporte nativo: mesma soma caractere a caractere usada no desenho.
  let total = 0;
  for (let i = 0; i < chars.length; i++) {
    total += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) {
      total += letterSpacingPx;
    }
  }
  return total;
}

/**
 * Desenha `str` com `letterSpacingPx` respeitando `align` e garantindo total
 * paridade entre medição e desenho (usa `ctx.letterSpacing` quando suportado
 * nativamente ou fallback caractere a caractere quando não suportado).
 */
function renderTextWithSpacing(
  ctx: StoryV2CanvasContext,
  str: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: CanvasTextAlign,
  letterSpacingPx = 0,
): { width: number; ascent: number; descent: number } {
  const width = measureStoryV2TextWidth(ctx, str, font, letterSpacingPx);
  const chars = Array.from(str);
  const hasNative = supportsNativeCanvasLetterSpacing(ctx);

  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";

  const metrics = ctx.measureText?.(str);
  const fontPx = parseFontSizePx(font, 28);
  const ascent =
    metrics &&
    typeof metrics.actualBoundingBoxAscent === "number" &&
    metrics.actualBoundingBoxAscent > 0
      ? metrics.actualBoundingBoxAscent
      : fontPx * 0.72;
  const descent =
    metrics && typeof metrics.actualBoundingBoxDescent === "number"
      ? metrics.actualBoundingBoxDescent
      : fontPx * 0.14;

  if (letterSpacingPx <= 0 || chars.length <= 1) {
    ctx.textAlign = align;
    if (hasNative) ctx.letterSpacing = "0px";
    ctx.fillText(str, x, y);
    return { width, ascent, descent };
  }

  if (hasNative) {
    ctx.textAlign = align;
    ctx.letterSpacing = `${letterSpacingPx}px`;
    ctx.fillText(str, x, y);
    ctx.letterSpacing = "0px";
    return { width, ascent, descent };
  }

  // Fallback caractere a caractere mantendo o mesmo alinhamento e largura medida.
  let cursorX =
    align === "center" ? x - width / 2 : align === "right" ? x - width : x;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, y);
    const cw =
      typeof ctx.measureText === "function"
        ? ctx.measureText(ch).width
        : fontPx * 0.52;
    cursorX += cw + letterSpacingPx;
  }
  return { width, ascent, descent };
}

/**
 * Reduz o tamanho da fonte em passos de 2 px até o texto caber em `maxWidth`,
 * considerando `letterSpacingPx` na medição.
 */
export function fitStoryV2FontSize(
  ctx: StoryV2CanvasContext,
  text: string,
  maxWidth: number,
  startPx: number,
  minPx: number,
  buildFont: (px: number) => string,
  letterSpacingPx = 0,
): { font: string; sizePx: number; width: number } {
  let size = startPx;
  let font = buildFont(size);
  let width = measureStoryV2TextWidth(ctx, text, font, letterSpacingPx);
  while (size > minPx && width > maxWidth) {
    size = Math.max(minPx, size - 2);
    font = buildFont(size);
    width = measureStoryV2TextWidth(ctx, text, font, letterSpacingPx);
  }
  return { font, sizePx: size, width };
}

/**
 * Trunca `text` para caber em `maxWidth` adicionando `"…"`, preservando
 * fronteiras de palavra (nunca corta palavra no meio enquanto houver mais de
 * uma palavra; só cai em corte por caractere se a primeira palavra sozinha
 * exceder `maxWidth`).
 */
export function truncateStoryV2TextByWords(
  ctx: StoryV2CanvasContext,
  text: string,
  maxWidth: number,
  font: string,
  letterSpacingPx = 0,
): string {
  const normalized = text.trim();
  if (!normalized) return "";
  if (
    measureStoryV2TextWidth(ctx, normalized, font, letterSpacingPx) <= maxWidth
  ) {
    return normalized;
  }

  const words = normalized.split(/\s+/).filter(Boolean);
  for (let count = words.length - 1; count >= 1; count--) {
    const base = words
      .slice(0, count)
      .join(" ")
      .replace(/[\s·\-–—,;/]+$/u, "")
      .trimEnd();
    if (!base) continue;
    const candidate = `${base}…`;
    if (
      measureStoryV2TextWidth(ctx, candidate, font, letterSpacingPx) <= maxWidth
    ) {
      return candidate;
    }
  }

  // Fallback apenas quando uma única palavra gigante ultrapassa maxWidth
  const chars = Array.from(normalized);
  for (let end = chars.length - 1; end >= 1; end--) {
    const candidate = `${chars.slice(0, end).join("").trimEnd()}…`;
    if (
      measureStoryV2TextWidth(ctx, candidate, font, letterSpacingPx) <= maxWidth
    ) {
      return candidate;
    }
  }
  return chars[0] ?? "";
}

/**
 * Auto-checagem do Story V2 (mesmas regras do protótipo v4 + margens de rodapé):
 * - Nenhum texto sobre o carro
 * - Nenhum texto a menos de 40 px das bordas laterais
 * - Todo texto essencial dentro da zona segura y = STORY_V2_SAFE_TOP..STORY_V2_SAFE_BOTTOM (165..1419)
 * - Nenhum par de textos se sobrepondo
 * - Carro nunca cortado fora de 1080×1920
 * - Domínio visual no rodapé respeita margens laterais (>= 40 px) e nenhum
 *   elemento visual vaza fora da altura 0..1920
 */
export function evaluateStoryV2SelfCheck(
  boxes: readonly StoryV2DiagnosticBox[],
): StoryV2SelfCheckResult {
  const carEntry = boxes.find((b) => b.kind === "car") ?? null;
  const car: StoryV2Rect | null = carEntry
    ? {
        x: Math.round(carEntry.x),
        y: Math.round(carEntry.y),
        w: Math.round(carEntry.w),
        h: Math.round(carEntry.h),
      }
    : null;

  const issues: string[] = [];
  const textBoxes = boxes.filter((b) => b.kind === "text");

  for (const r of textBoxes) {
    if (
      carEntry &&
      r.x < carEntry.x + carEntry.w &&
      r.x + r.w > carEntry.x &&
      r.y < carEntry.y + carEntry.h &&
      r.y + r.h > carEntry.y
    ) {
      issues.push(`TEXTO SOBRE O CARRO: ${r.label}`);
    }
    if (
      r.x < STORY_V2_EDGE_MARGIN ||
      r.x + r.w > STORY_V2_WIDTH - STORY_V2_EDGE_MARGIN
    ) {
      issues.push(
        `texto perto da borda: ${r.label} (${Math.round(r.x)}–${Math.round(r.x + r.w)})`,
      );
    }
    if (r.y < STORY_V2_SAFE_TOP || r.y + r.h > STORY_V2_SAFE_BOTTOM) {
      issues.push(
        `texto fora da zona segura: ${r.label} (${Math.round(r.y)}–${Math.round(r.y + r.h)})`,
      );
    }
  }

  // Confere também margens laterais do domínio visual ("site") no rodapé
  // e garante que nenhum elemento visual vaze verticalmente fora de 0..1920
  for (const v of boxes.filter((b) => b.kind === "visual")) {
    if (v.y < 0 || v.y + v.h > STORY_V2_HEIGHT) {
      issues.push(
        `elemento visual cortado: ${v.label} (${Math.round(v.y)}–${Math.round(v.y + v.h)})`,
      );
    }
    if (
      v.label === "site" &&
      (v.x < STORY_V2_EDGE_MARGIN ||
        v.x + v.w > STORY_V2_WIDTH - STORY_V2_EDGE_MARGIN)
    ) {
      issues.push(
        `rodapé perto da borda: ${v.label} (${Math.round(v.x)}–${Math.round(v.x + v.w)})`,
      );
    }
  }

  for (let i = 0; i < textBoxes.length; i++) {
    for (let j = i + 1; j < textBoxes.length; j++) {
      const a = textBoxes[i];
      const b = textBoxes[j];
      if (
        a.x < b.x + b.w &&
        a.x + a.w > b.x &&
        a.y < b.y + b.h &&
        a.y + a.h > b.y
      ) {
        issues.push(`textos se tocam: ${a.label} × ${b.label}`);
      }
    }
  }

  if (
    carEntry &&
    (carEntry.x < 0 ||
      carEntry.x + carEntry.w > STORY_V2_WIDTH ||
      carEntry.y < 0 ||
      carEntry.y + carEntry.h > STORY_V2_HEIGHT)
  ) {
    issues.push("CARRO CORTADO");
  }

  const maxTextBottom =
    textBoxes.length > 0
      ? Math.max(...textBoxes.map((b) => Math.round(b.y + b.h)))
      : 0;

  return {
    ok: issues.length === 0,
    issues,
    car,
    maxTextBottom,
  };
}

function traceRoundedRect(
  ctx: StoryV2CanvasContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

/**
 * Fallback de contorno do ingresso com entalhes semicirculares quando não há
 * canvas offscreen disponível (ex.: mocks unitários em Node).
 */
function traceTicketPath(
  ctx: StoryV2CanvasContext,
  t: StoryV2TicketGeometry,
) {
  if (
    typeof ctx.moveTo !== "function" ||
    typeof ctx.lineTo !== "function" ||
    typeof ctx.arc !== "function" ||
    typeof ctx.arcTo !== "function" ||
    typeof ctx.closePath !== "function"
  ) {
    traceRoundedRect(ctx, t.x, t.y, t.w, t.h, t.radius);
    return;
  }

  const { x, y, w, h, radius: r, stubX: bx, notchRadius: nr } = t;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(bx - nr, y);
  ctx.arc(bx, y, nr, Math.PI, 0, true);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(bx + nr, y + h);
  ctx.arc(bx, y + h, nr, 0, Math.PI, true);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/**
 * Desenha corpo + canhoto + picote + entalhes vazados do ingresso.
 * No navegador, compõe o ingresso num canvas offscreen usando `destination-out`
 * nos semicírculos do picote e desenha o resultado sobre o canvas principal:
 * os entalhes mostram a cor/degradê real do fundo naquele ponto (sem sombra
 * preta interna sujando o entalhe) e o PNG final permanece 100% opaco.
 */
function drawTicketShell(
  ctx: StoryV2CanvasContext,
  ticket: StoryV2TicketGeometry,
  isSold: boolean,
) {
  const canUseOffscreen =
    typeof document !== "undefined" &&
    typeof document.createElement === "function";

  if (canUseOffscreen) {
    const oc = document.createElement("canvas");
    oc.width = ticket.w;
    oc.height = ticket.h;
    const octx = oc.getContext("2d");
    if (octx) {
      octx.save();
      octx.beginPath();
      octx.roundRect(0, 0, ticket.w, ticket.h, ticket.radius);
      octx.clip();

      const bodyGrad = octx.createLinearGradient(0, 0, 0, ticket.h);
      if (isSold) {
        bodyGrad.addColorStop(0, "#27272A");
        bodyGrad.addColorStop(1, "#18181B");
      } else {
        bodyGrad.addColorStop(0, "#FFFFFF");
        bodyGrad.addColorStop(1, "#E9E9EC");
      }
      octx.fillStyle = bodyGrad;
      octx.fillRect(0, 0, ticket.bodyWidth, ticket.h);

      const stubGrad = octx.createLinearGradient(0, 0, 0, ticket.h);
      stubGrad.addColorStop(0, "#FF1F1F");
      stubGrad.addColorStop(1, "#C80000");
      octx.fillStyle = stubGrad;
      octx.fillRect(ticket.bodyWidth, 0, ticket.stubWidth, ticket.h);

      // Entalhes semicirculares vazados no offscreen (mostram o fundo real ao compor)
      octx.globalCompositeOperation = "destination-out";
      octx.beginPath();
      octx.arc(ticket.bodyWidth, 0, ticket.notchRadius, 0, Math.PI * 2);
      octx.arc(ticket.bodyWidth, ticket.h, ticket.notchRadius, 0, Math.PI * 2);
      octx.fill();
      octx.restore();

      // Picote tracejado vertical no offscreen
      octx.save();
      octx.strokeStyle = isSold
        ? "rgba(255,255,255,0.28)"
        : "rgba(11,11,13,0.35)";
      octx.setLineDash([8, 8]);
      octx.lineWidth = 3;
      octx.beginPath();
      octx.moveTo(ticket.bodyWidth, ticket.perforationY1 - ticket.y);
      octx.lineTo(ticket.bodyWidth, ticket.perforationY2 - ticket.y);
      octx.stroke();
      octx.setLineDash([]);
      octx.restore();

      // Compõe o ingresso pronto sobre o fundo real com sombra externa suave
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.48)";
      ctx.shadowBlur = 28;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(oc, ticket.x, ticket.y, ticket.w, ticket.h);
      ctx.restore();
      return;
    }
  }

  // Fallback para ambientes sem canvas offscreen (testes unitários em Node)
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.48)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = isSold ? "#27272A" : "#FFFFFF";
  traceTicketPath(ctx, ticket);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(ticket.x, ticket.y, ticket.w, ticket.h);
  }
  ctx.restore();

  ctx.save();
  traceTicketPath(ctx, ticket);
  ctx.clip();

  if (typeof ctx.createLinearGradient === "function") {
    const bodyGrad = ctx.createLinearGradient(
      0,
      ticket.y,
      0,
      ticket.y + ticket.h,
    );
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
  ctx.fillRect(ticket.x, ticket.y, ticket.bodyWidth, ticket.h);

  if (typeof ctx.createLinearGradient === "function") {
    const stubGrad = ctx.createLinearGradient(
      0,
      ticket.y,
      0,
      ticket.y + ticket.h,
    );
    stubGrad.addColorStop(0, "#FF1F1F");
    stubGrad.addColorStop(1, "#C80000");
    ctx.fillStyle = stubGrad;
  } else {
    ctx.fillStyle = STORY_V2_RED;
  }
  ctx.fillRect(ticket.stubX, ticket.y, ticket.stubWidth, ticket.h);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = isSold ? "rgba(255,255,255,0.28)" : "rgba(11,11,13,0.35)";
  ctx.setLineDash?.([8, 8]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo?.(ticket.stubX, ticket.perforationY1);
  ctx.lineTo?.(ticket.stubX, ticket.perforationY2);
  ctx.stroke?.();
  ctx.setLineDash?.([]);
  ctx.restore();
}

function fillVerticalGradient(
  ctx: StoryV2CanvasContext,
  y0: number,
  y1: number,
  stops: ReadonlyArray<readonly [number, string]>,
) {
  if (typeof ctx.createLinearGradient === "function") {
    const grad = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = stops[stops.length - 1]?.[1] ?? "rgba(8,8,10,0.85)";
  }
  ctx.fillRect(0, y0, STORY_V2_WIDTH, y1 - y0);
}

function drawBlurredCover(
  ctx: StoryV2CanvasContext,
  img: PromoImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  blurPx = 46,
  brightness = 0.5,
) {
  const crop = computeStoryV2CoverCrop(
    img.naturalWidth,
    img.naturalHeight,
    x,
    y,
    w,
    h,
    [0.5, 0.5],
    1.1,
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.filter = `blur(${blurPx}px) brightness(${brightness}) saturate(1.1)`;
  ctx.drawImage(
    img as HTMLImageElement,
    crop.dx,
    crop.dy,
    crop.dw,
    crop.dh,
  );
  ctx.filter = "none";
  ctx.restore();
}

/**
 * Desenha a foto principal em modo `carbox` ou `fullbleed-horizontal`:
 * - Sempre largura total ou panorama (SEM esfumado lateral!).
 * - Esfumado apenas no topo e na base para fundir suavemente no fundo desfocado
 *   e na vinheta inferior.
 */
function drawFeatheredHero(
  ctx: StoryV2CanvasContext,
  img: PromoImageSource,
  p: StoryV2CarPlacement,
) {
  const canUseOffscreen =
    typeof document !== "undefined" &&
    typeof document.createElement === "function";

  if (!canUseOffscreen) {
    ctx.save();
    ctx.filter = "none";
    ctx.drawImage(img as HTMLImageElement, p.x, p.y, p.w, p.h);
    ctx.restore();
    return;
  }

  const oc = document.createElement("canvas");
  oc.width = STORY_V2_WIDTH;
  oc.height = STORY_V2_HEIGHT;
  const octx = oc.getContext("2d");
  if (!octx) {
    ctx.save();
    ctx.filter = "none";
    ctx.drawImage(img as HTMLImageElement, p.x, p.y, p.w, p.h);
    ctx.restore();
    return;
  }

  octx.imageSmoothingQuality = "high";
  octx.drawImage(img as HTMLImageElement, p.x, p.y, p.w, p.h);

  octx.globalCompositeOperation = "destination-in";

  if (p.mode === "carbox") {
    // Esfumado vertical de 240 px fiel ao V2 original
    const top = Math.max(0, p.y);
    const bot = Math.min(STORY_V2_HEIGHT, p.y + p.h);
    const spanY = Math.max(1, bot - top);
    const fy = Math.min(0.45, 240 / spanY);
    const gradY = octx.createLinearGradient(0, top, 0, bot);
    gradY.addColorStop(0, "rgba(0,0,0,0)");
    gradY.addColorStop(fy, "rgba(0,0,0,1)");
    gradY.addColorStop(1 - fy, "rgba(0,0,0,1)");
    gradY.addColorStop(1, "rgba(0,0,0,0)");
    octx.fillStyle = gradY;
    octx.fillRect(0, 0, STORY_V2_WIDTH, STORY_V2_HEIGHT);
  } else {
    // Modo fullbleed-horizontal sem carBox: largura total 1080 px, SEM esfumado
    // lateral. Esfumado suave apenas no topo (p.y) e na base (encerrando antes
    // da linha do kicker caso a foto 4:3 avance além de y = 1068).
    const top = Math.max(0, p.y);
    const naturalBot = Math.min(STORY_V2_HEIGHT, p.y + p.h);
    const maskBot = Math.min(naturalBot, STORY_V2_CAR_BOTTOM + 16);
    const spanY = Math.max(1, maskBot - top);
    const featherTop = Math.min(56, Math.round(spanY * 0.1));
    const featherBot =
      naturalBot > STORY_V2_CAR_BOTTOM + 4
        ? 56
        : Math.min(72, Math.round(spanY * 0.12));

    const tTop = Math.min(0.35, featherTop / spanY);
    const tBotStart = Math.max(tTop + 0.1, 1 - featherBot / spanY);
    const tBotMid = Math.min(0.97, tBotStart + (1 - tBotStart) * 0.45);

    const gradY = octx.createLinearGradient(0, top, 0, maskBot);
    gradY.addColorStop(0, "rgba(0,0,0,0)");
    gradY.addColorStop(tTop, "rgba(0,0,0,1)");
    gradY.addColorStop(tBotStart, "rgba(0,0,0,1)");
    gradY.addColorStop(tBotMid, "rgba(0,0,0,0.75)");
    gradY.addColorStop(1, "rgba(0,0,0,0)");
    octx.fillStyle = gradY;
    octx.fillRect(0, 0, STORY_V2_WIDTH, STORY_V2_HEIGHT);
  }

  ctx.save();
  ctx.filter = "none";
  ctx.drawImage(oc, 0, 0, STORY_V2_WIDTH, STORY_V2_HEIGHT);
  ctx.restore();
}

/**
 * Desenha foto vertical (3:4, 9:16) ou quadrada (1:1) sem `carBox` como cartão
 * nítido centralizado com cantos arredondados de 26 px, moldura fina branca
 * translúcida e sombra suave (zero esfumado lateral, zero corte/distorção).
 */
function drawFramedCardHero(
  ctx: StoryV2CanvasContext,
  img: PromoImageSource,
  p: StoryV2CarPlacement,
) {
  const r = STORY_V2_CARD_RADIUS;

  // Sombra externa do cartão
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = "#000000";
  traceRoundedRect(ctx, p.x, p.y, p.w, p.h, r);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(p.x, p.y, p.w, p.h);
  }
  ctx.restore();

  // Foto inteira (contain) nítida dentro do recorte arredondado
  ctx.save();
  traceRoundedRect(ctx, p.x, p.y, p.w, p.h, r);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "none";
  ctx.drawImage(img as HTMLImageElement, p.x, p.y, p.w, p.h);
  ctx.restore();

  // Moldura fina branca translúcida
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.48)";
  ctx.lineWidth = 2.5;
  traceRoundedRect(ctx, p.x, p.y, p.w, p.h, r);
  ctx.stroke?.();
  ctx.restore();
}

function drawCoverPanel(
  ctx: StoryV2CanvasContext,
  img: PromoImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  focus: readonly [number, number] = [0.5, 0.5],
) {
  // Sombra suave sob a moldura
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#000000";
  traceRoundedRect(ctx, x, y, w, h, radius);
  if (typeof ctx.fill === "function") {
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();

  // Foto em recorte cover proporcional com cantos arredondados
  const crop = computeStoryV2CoverCrop(
    img.naturalWidth,
    img.naturalHeight,
    x,
    y,
    w,
    h,
    focus,
    1,
  );
  ctx.save();
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "none";
  ctx.drawImage(img as HTMLImageElement, crop.dx, crop.dy, crop.dw, crop.dh);
  ctx.restore();

  // Moldura fina
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2.5;
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.stroke?.();
  ctx.restore();
}

function resolveRequiredStoryFamilies(options?: StoryV2RenderOptions): {
  displayFamily: string;
  bodyFamily: string;
} {
  const base = options?.storyFontFamily?.trim() ?? "";
  const displayFamily = options?.storyDisplayFontFamily?.trim() || base;
  const bodyFamily = options?.storyBodyFontFamily?.trim() || base;
  if (!displayFamily || !bodyFamily) {
    throw new Error(
      "storyFontFamily obrigatória para renderizar o Story V2 sem fallback.",
    );
  }
  return { displayFamily, bodyFamily };
}

function resolveArrivalTagText(
  badge: PromoRenderOptions["badge"] | PromoRenderOptions["arrivalTag"],
  isSold: boolean,
): string {
  return resolvePromoBadgeText(badge, isSold, sanitizePromoText);
}

/**
 * Renderiza o Story/Status (1080×1920) no visual V2 ("Ingresso + panorama").
 * Exige `options.storyFontFamily` resolvida (nunca renderiza com fallback silencioso).
 */
export function renderStoryV2Art(
  ctx: StoryV2CanvasContext,
  vehicle: PromoVehicle,
  options?: StoryV2RenderOptions,
): void {
  const { displayFamily, bodyFamily } = resolveRequiredStoryFamilies(options);
  const W = STORY_V2_WIDTH;
  const H = STORY_V2_HEIGHT;
  const MX = STORY_V2_MARGIN_X;
  const isSold = shouldHidePromoPrice(vehicle.status, options?.hook);
  const sink = options?.diagnostics;

  const dispFont = (px: number, weight = 900) =>
    `italic ${weight} extra-condensed ${px}px ${displayFamily}`;
  const sansFont = (px: number, weight = 600) =>
    `${weight} ${px}px ${bodyFamily}`;

  const record = (
    kind: StoryV2DiagnosticBox["kind"],
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
  ) => {
    sink?.boxes.push({ kind, x, y, w, h, label });
  };

  const drawTrackedText = (
    str: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: CanvasTextAlign = "left",
    label?: string,
    letterSpacingPx = 0,
    boxKind: StoryV2DiagnosticBox["kind"] = "text",
  ): number => {
    const { width, ascent, descent } = renderTextWithSpacing(
      ctx,
      str,
      x,
      y,
      font,
      color,
      align,
      letterSpacingPx,
    );
    const x0 =
      align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    record(boxKind, x0, y - ascent, width, ascent + descent, label ?? str);
    return width;
  };

  ctx.imageSmoothingQuality = "high";
  ctx.filter = "none";
  ctx.fillStyle = STORY_V2_INK;
  ctx.fillRect(0, 0, W, H);

  // 1. Foto principal: fundo desfocado + carro em destaque
  if (isUsableImage(options?.photoImg)) {
    const placement = computeStoryV2CarPlacement(
      options.photoImg.naturalWidth,
      options.photoImg.naturalHeight,
      options.carBox,
    );
    if (placement.mode === "framed-card") {
      // Foto vertical/quadrada: fundo desfocado forte e escurecido + cartão nítido
      drawBlurredCover(ctx, options.photoImg, 0, 0, W, H, 54, 0.42);
      drawFramedCardHero(ctx, options.photoImg, placement);
    } else {
      drawBlurredCover(ctx, options.photoImg, 0, 0, W, H, 46, 0.5);
      drawFeatheredHero(ctx, options.photoImg, placement);
    }
    record(
      "car",
      placement.car.x,
      placement.car.y,
      placement.car.w,
      placement.car.h,
      "carro",
    );
  } else {
    ctx.fillStyle = "#16161A";
    ctx.fillRect(
      MX,
      360 - STORY_V2_CONTENT_SHIFT_UP,
      STORY_V2_CONTENT_WIDTH,
      690,
    );
    ctx.fillStyle = "#A1A1AA";
    ctx.font = sansFont(28, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Foto do veículo", W / 2, 705 - STORY_V2_CONTENT_SHIFT_UP);
  }

  // 2. Vinhetas superior e inferior (escurecimento suave abaixo do carro)
  fillVerticalGradient(ctx, 0, 420 - STORY_V2_CONTENT_SHIFT_UP, [
    [0, "rgba(8,8,10,0.72)"],
    [0.6, "rgba(8,8,10,0.26)"],
    [1, "rgba(8,8,10,0)"],
  ]);
  fillVerticalGradient(ctx, 1000 - STORY_V2_CONTENT_SHIFT_UP, H, [
    [0, "rgba(8,8,10,0)"],
    [0.12, "rgba(8,8,10,0.5)"],
    [0.28, "rgba(8,8,10,0.86)"],
    [0.55, "rgba(8,8,10,0.95)"],
    [1, "rgba(8,8,10,0.92)"],
  ]);

  // 3. Topo da zona segura: logo "Garagem" (y=165) + selo opcional à direita (y=167)
  let logoWidth = 0;
  if (isUsableImage(options?.logoImg)) {
    const logoH = 54;
    logoWidth = Math.min(
      420,
      (options.logoImg.naturalWidth * logoH) / options.logoImg.naturalHeight,
    );
    ctx.save();
    ctx.filter = "none";
    ctx.drawImage(
      options.logoImg as HTMLImageElement,
      MX,
      STORY_V2_LOGO_Y,
      logoWidth,
      logoH,
    );
    ctx.restore();
    record("text", MX, STORY_V2_LOGO_Y, logoWidth, logoH, "logo");
  }

  const tagText = resolveArrivalTagText(
    options?.badge ?? options?.arrivalTag,
    isSold,
  );
  if (tagText) {
    const chipH = 50;
    const chipY = STORY_V2_ARRIVAL_TAG_Y;
    const maxChipWidth =
      STORY_V2_CONTENT_WIDTH - (logoWidth > 0 ? logoWidth + 24 : 0);
    const padX = chipH * 0.9;
    const fittedTag = fitStoryV2FontSize(
      ctx,
      tagText,
      Math.max(120, maxChipWidth - padX),
      Math.round(chipH * 0.78),
      24,
      (px) => dispFont(px, 800),
      1.5,
    );
    const finalTag = truncateStoryV2TextByWords(
      ctx,
      tagText,
      Math.max(120, maxChipWidth - padX),
      fittedTag.font,
      1.5,
    );
    const tw = measureStoryV2TextWidth(ctx, finalTag, fittedTag.font, 1.5);
    const chipW = tw + padX;
    const chipX = W - MX - chipW;

    ctx.fillStyle = STORY_V2_RED;
    traceRoundedRect(ctx, chipX, chipY, chipW, chipH, 6);
    if (typeof ctx.fill === "function") {
      ctx.fill();
    } else {
      ctx.fillRect(chipX, chipY, chipW, chipH);
    }

    renderTextWithSpacing(
      ctx,
      finalTag,
      chipX + chipW / 2,
      chipY + chipH * 0.76,
      fittedTag.font,
      "#FFFFFF",
      "center",
      1.5,
    );
    record("text", chipX, chipY, chipW, chipH, finalTag);
  }

  // 4. Hierarquia textual (margem 60 px): marca · versão, modelo, ficha com ícones
  const cleanBrand = sanitizePromoText(vehicle.brand).toLocaleUpperCase("pt-BR");
  const cleanModel = sanitizePromoText(vehicle.model).toLocaleUpperCase("pt-BR");
  const cleanVersion = sanitizePromoText(vehicle.version).toLocaleUpperCase("pt-BR");

  const kickerSeparator = "  ·  ";
  const kickerRaw = [cleanBrand, cleanVersion].filter(Boolean).join(kickerSeparator);
  if (kickerRaw) {
    // Mínimo de 22 px: primeiro tenta espaçamento 4 px (28..22), depois 2 px (24..22);
    // se ainda passar da margem, trunca a versão por palavras com "…".
    let kickerSpacing = 4;
    let fittedKicker = fitStoryV2FontSize(
      ctx,
      kickerRaw,
      STORY_V2_CONTENT_WIDTH,
      28,
      STORY_V2_KICKER_MIN_PX,
      (px) => sansFont(px, 800),
      kickerSpacing,
    );
    if (fittedKicker.width > STORY_V2_CONTENT_WIDTH) {
      kickerSpacing = 2;
      fittedKicker = fitStoryV2FontSize(
        ctx,
        kickerRaw,
        STORY_V2_CONTENT_WIDTH,
        24,
        STORY_V2_KICKER_MIN_PX,
        (px) => sansFont(px, 800),
        kickerSpacing,
      );
    }

    let kickerText = kickerRaw;
    if (fittedKicker.width > STORY_V2_CONTENT_WIDTH) {
      if (cleanBrand && cleanVersion) {
        const prefix = `${cleanBrand}${kickerSeparator}`;
        const prefixW = measureStoryV2TextWidth(
          ctx,
          prefix,
          fittedKicker.font,
          kickerSpacing,
        );
        const availVersionW = STORY_V2_CONTENT_WIDTH - prefixW;
        if (availVersionW > 60) {
          const truncatedVersion = truncateStoryV2TextByWords(
            ctx,
            cleanVersion,
            availVersionW,
            fittedKicker.font,
            kickerSpacing,
          );
          kickerText = `${prefix}${truncatedVersion}`;
        } else {
          kickerText = truncateStoryV2TextByWords(
            ctx,
            kickerRaw,
            STORY_V2_CONTENT_WIDTH,
            fittedKicker.font,
            kickerSpacing,
          );
        }
      } else {
        kickerText = truncateStoryV2TextByWords(
          ctx,
          kickerRaw,
          STORY_V2_CONTENT_WIDTH,
          fittedKicker.font,
          kickerSpacing,
        );
      }
    }

    drawTrackedText(
      kickerText,
      MX,
      STORY_V2_KICKER_Y,
      fittedKicker.font,
      STORY_V2_ACCENT_RED_TEXT,
      "left",
      "marca-versao",
      kickerSpacing,
    );
  }

  const modelRaw = cleanModel || cleanBrand;
  if (modelRaw) {
    const maxModelW = STORY_V2_CONTENT_WIDTH - 8;
    const fittedModel = fitStoryV2FontSize(
      ctx,
      modelRaw,
      maxModelW,
      108,
      STORY_V2_MODEL_MIN_PX,
      (px) => dispFont(px, 900),
    );
    const modelText = truncateStoryV2TextByWords(
      ctx,
      modelRaw,
      maxModelW,
      fittedModel.font,
    );
    drawTrackedText(
      modelText,
      MX - 4,
      STORY_V2_MODEL_Y,
      fittedModel.font,
      "#FFFFFF",
      "left",
      "modelo",
    );
  }

  // Linha de ficha (ano | km | câmbio) — sanitização defensiva também na transmissão
  const yearText = formatPromoYear(vehicle);
  const kmText = formatPromoKm(vehicle.km);
  const transmission = sanitizePromoText(
    resolvePromoTransmission(vehicle.version, vehicle.transmission),
  );
  const specItems: Array<{ icon: "cal" | "gauge" | "gear"; text: string }> = [
    { icon: "cal", text: yearText },
    { icon: "gauge", text: kmText },
    ...(transmission ? [{ icon: "gear" as const, text: transmission }] : []),
  ];

  let specFontSize = 30;
  let specIconSize = 34;
  let specGap = 30;
  const computeSpecWidths = (fontPx: number, ip: number, gap: number) => {
    const f = sansFont(fontPx, 700);
    const ws = specItems.map(
      (it) => ip + 12 + measureStoryV2TextWidth(ctx, it.text, f),
    );
    const total =
      ws.reduce((acc, v) => acc + v, 0) +
      (gap * 2 + 2) * Math.max(0, specItems.length - 1);
    return { f, ws, total };
  };
  let specLayout = computeSpecWidths(specFontSize, specIconSize, specGap);
  while (specLayout.total > STORY_V2_CONTENT_WIDTH && specFontSize > 22) {
    specFontSize -= 2;
    specIconSize = Math.max(26, specIconSize - 2);
    specGap = Math.max(16, specGap - 3);
    specLayout = computeSpecWidths(specFontSize, specIconSize, specGap);
  }

  let specX = MX;
  const specY = STORY_V2_SPEC_Y;
  specItems.forEach((item, index) => {
    drawStorySpecIcon(
      ctx,
      item.icon,
      specX,
      specY - specIconSize + 6,
      specIconSize,
      STORY_V2_ICON_RED,
      item.icon === "gear" ? item.text.slice(0, 1) : "",
      displayFamily,
    );
    drawTrackedText(
      item.text,
      specX + specIconSize + 12,
      specY,
      specLayout.f,
      "#FFFFFF",
      "left",
      `ficha-${item.icon}`,
    );
    specX += specLayout.ws[index];
    if (index < specItems.length - 1) {
      specX += specGap;
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.fillRect(specX, specY - 28, 2, 36);
      specX += specGap + 2;
    }
  });

  // 5. Ingresso (960×178 em y=1159): corpo branco (ou escuro se vendido) + canhoto vermelho
  const ticket = computeStoryV2TicketLayout();
  drawTicketShell(ctx, ticket, isSold);

  // Conteúdo do corpo do ingresso (Preço à vista ou VENDIDO sem preço)
  if (isSold) {
    drawTrackedText(
      "VEÍCULO",
      ticket.x + 34,
      ticket.y + 44,
      sansFont(26, 800),
      STORY_V2_ACCENT_RED_TEXT,
      "left",
      "status-rotulo",
      6,
    );
    const soldFitted = fitStoryV2FontSize(
      ctx,
      "VENDIDO",
      ticket.bodyWidth - 68,
      118,
      72,
      (px) => dispFont(px, 900),
    );
    drawTrackedText(
      "VENDIDO",
      ticket.x + 34,
      ticket.y + ticket.h - 26,
      soldFitted.font,
      "#FFFFFF",
      "left",
      "vendido",
    );
  } else {
    const price = formatStoryV2PriceParts(vehicle.price);
    if (price.valid) {
      drawTrackedText(
        "À VISTA",
        ticket.x + 34,
        ticket.y + 44,
        sansFont(27, 800),
        STORY_V2_RED,
        "left",
        "a-vista",
        7,
      );
      const curFont = dispFont(56, 900);
      const curW = measureStoryV2TextWidth(ctx, price.currency, curFont);
      const availNumW = ticket.bodyWidth - 34 - 34 - curW - 12;
      const fittedNum = fitStoryV2FontSize(
        ctx,
        price.numberText,
        availNumW,
        138,
        60,
        (px) => dispFont(px, 900),
      );
      const baseY =
        ticket.y +
        ticket.h -
        24 -
        Math.max(0, (116 - fittedNum.sizePx) * 0.3);
      const curY = baseY - fittedNum.sizePx * 0.72 + 56 * 0.72;

      drawTrackedText(
        price.currency,
        ticket.x + 34,
        curY,
        curFont,
        STORY_V2_RED,
        "left",
        "R$",
      );
      drawTrackedText(
        price.numberText,
        ticket.x + 34 + curW + 12,
        baseY,
        fittedNum.font,
        STORY_V2_INK,
        "left",
        "preço",
      );
    } else {
      drawTrackedText(
        "VALOR",
        ticket.x + 34,
        ticket.y + 44,
        sansFont(27, 800),
        STORY_V2_RED,
        "left",
        "valor-rotulo",
        7,
      );
      const consultFitted = fitStoryV2FontSize(
        ctx,
        "CONSULTE",
        ticket.bodyWidth - 68,
        112,
        68,
        (px) => dispFont(px, 900),
      );
      drawTrackedText(
        "CONSULTE",
        ticket.x + 34,
        ticket.y + ticket.h - 26,
        consultFitted.font,
        STORY_V2_INK,
        "left",
        "consulte",
      );
    }
  }

  // Conteúdo do canhoto vermelho (troca + financiamento em até 60x, sem parcela)
  const stubContentX = ticket.stubX + 30;
  const stubInnerW = ticket.stubWidth - 60;
  drawStorySpecIcon(ctx, "swap", stubContentX, ticket.y + 28, 32, "#FFFFFF");
  const swapText = "ACEITAMOS TROCA";
  const fittedSwap = fitStoryV2FontSize(
    ctx,
    swapText,
    stubInnerW - 44,
    28,
    21,
    (px) => sansFont(px, 800),
  );
  drawTrackedText(
    swapText,
    stubContentX + 46,
    ticket.y + 54,
    fittedSwap.font,
    "#FFFFFF",
    "left",
    "troca",
  );

  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillRect(stubContentX, ticket.y + 78, stubInnerW, 2);

  const finLabel = "FINANCIAMOS EM";
  const fittedFinLabel = fitStoryV2FontSize(
    ctx,
    finLabel,
    stubInnerW,
    25,
    20,
    (px) => sansFont(px, 800),
  );
  drawTrackedText(
    finLabel,
    stubContentX,
    ticket.y + 110,
    fittedFinLabel.font,
    "#FFFFFF",
    "left",
    "financiamento-rotulo",
  );
  drawTrackedText(
    "ATÉ 60X",
    stubContentX,
    ticket.y + 166,
    dispFont(50, 900),
    "#FFFFFF",
    "left",
    "financiamento-prazo",
  );

  // 6. Contatos (y=1401, dentro da zona segura <= 1419): @suagaragem1 e WhatsApp
  const instaText = site.instagram;
  const whatsText = site.whatsappLabel;
  let contactFontPx = 34;
  let badgeSize = 42;
  let contactGap = 64;
  const computeContacts = (fontPx: number, s: number, gap: number) => {
    const f = sansFont(fontPx, 700);
    const wa = measureStoryV2TextWidth(ctx, instaText, f);
    const wb = measureStoryV2TextWidth(ctx, whatsText, f);
    const total = s + 14 + wa + gap + s + 14 + wb;
    return { f, wa, wb, total };
  };
  let contactLayout = computeContacts(contactFontPx, badgeSize, contactGap);
  while (contactLayout.total > STORY_V2_CONTENT_WIDTH && contactFontPx > 24) {
    contactFontPx -= 2;
    badgeSize = Math.max(34, badgeSize - 2);
    contactGap = Math.max(28, contactGap - 8);
    contactLayout = computeContacts(contactFontPx, badgeSize, contactGap);
  }

  const contactY = STORY_V2_CONTACT_Y;
  let contactX = (W - contactLayout.total) / 2;
  const drawContactDot = (cx: number) => {
    ctx.fillStyle = STORY_V2_RED;
    ctx.beginPath();
    ctx.arc?.(
      cx + badgeSize / 2,
      contactY - 12,
      badgeSize / 2 + 2,
      0,
      Math.PI * 2,
    );
    ctx.fill?.();
  };

  drawContactDot(contactX);
  drawStoryBrandIcon(
    ctx,
    "instagram",
    contactX + badgeSize * 0.2,
    contactY - 12 - badgeSize * 0.3,
    badgeSize * 0.6,
    "#FFFFFF",
  );
  drawTrackedText(
    instaText,
    contactX + badgeSize + 14,
    contactY,
    contactLayout.f,
    "#FFFFFF",
    "left",
    "instagram",
  );

  contactX += badgeSize + 14 + contactLayout.wa + contactGap;
  drawContactDot(contactX);
  drawStoryBrandIcon(
    ctx,
    "whatsapp",
    contactX + badgeSize * 0.2,
    contactY - 12 - badgeSize * 0.3,
    badgeSize * 0.6,
    "#FFFFFF",
  );
  drawTrackedText(
    whatsText,
    contactX + badgeSize + 14,
    contactY,
    contactLayout.f,
    "#FFFFFF",
    "left",
    "whatsapp",
  );

  // 7. Base visual abaixo da zona segura (> 1419):
  //    Com foto de painel: filete vermelho + panorama 960×210 + site.
  //    Sem foto de painel: base limpa V3 (filete centralizado + logo + site).
  //    O domínio "SUAGARAGEM.NET" é medido com o espaçamento aplicado para
  //    garantir que sempre cabe confortavelmente dentro das margens laterais.
  const drawFooterDomain = (y: number) => {
    let domainSpacing = 8;
    let fittedDomain = fitStoryV2FontSize(
      ctx,
      STORY_V2_DOMAIN,
      STORY_V2_CONTENT_WIDTH,
      26,
      18,
      (px) => sansFont(px, 700),
      domainSpacing,
    );
    if (fittedDomain.width > STORY_V2_CONTENT_WIDTH) {
      domainSpacing = 4;
      fittedDomain = fitStoryV2FontSize(
        ctx,
        STORY_V2_DOMAIN,
        STORY_V2_CONTENT_WIDTH,
        24,
        18,
        (px) => sansFont(px, 700),
        domainSpacing,
      );
    }
    const centerX = W / 2 + (supportsNativeCanvasLetterSpacing(ctx) ? domainSpacing / 2 : 0);
    drawTrackedText(
      STORY_V2_DOMAIN,
      centerX,
      y,
      fittedDomain.font,
      "rgba(255,255,255,0.55)",
      "center",
      "site",
      domainSpacing,
      "visual",
    );
  };

  if (isUsableImage(options?.detailImg)) {
    const panel = STORY_V2_DETAIL_BOX;
    ctx.fillStyle = STORY_V2_RED;
    ctx.fillRect(MX, STORY_V2_DETAIL_ACCENT_Y, 120, 5);
    drawCoverPanel(
      ctx,
      options.detailImg,
      panel.x,
      panel.y,
      panel.width,
      panel.height,
      panel.radius,
      options.detailFocus ?? [0.5, 0.55],
    );
    record("visual", panel.x, panel.y, panel.width, panel.height, "painel");
    drawFooterDomain(STORY_V2_FOOTER_DOMAIN_Y);
  } else {
    // Sem foto de painel (anúncio com 1 foto ou "Sem painel"):
    // ocupa a mesma caixa visual 960×210 com cartão institucional escuro,
    // moldura fina, filete vermelho e logo centralizada para evitar vazio grande.
    const panel = STORY_V2_DETAIL_BOX;
    ctx.fillStyle = STORY_V2_RED;
    ctx.fillRect(MX, STORY_V2_DETAIL_ACCENT_Y, 120, 5);

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    if (typeof ctx.createLinearGradient === "function") {
      const cardGrad = ctx.createLinearGradient(
        0,
        panel.y,
        0,
        panel.y + panel.height,
      );
      cardGrad.addColorStop(0, "#17171C");
      cardGrad.addColorStop(1, "#0F0F13");
      ctx.fillStyle = cardGrad;
    } else {
      ctx.fillStyle = "#141418";
    }
    traceRoundedRect(
      ctx,
      panel.x,
      panel.y,
      panel.width,
      panel.height,
      panel.radius,
    );
    if (typeof ctx.fill === "function") {
      ctx.fill();
    } else {
      ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
    }
    ctx.restore();

    // Acento vermelho discreto dentro do cartão + moldura fina translúcida
    ctx.save();
    traceRoundedRect(
      ctx,
      panel.x,
      panel.y,
      panel.width,
      panel.height,
      panel.radius,
    );
    ctx.clip();
    ctx.fillStyle = STORY_V2_RED;
    ctx.fillRect(panel.x, panel.y, 8, panel.height);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    traceRoundedRect(
      ctx,
      panel.x,
      panel.y,
      panel.width,
      panel.height,
      panel.radius,
    );
    ctx.stroke?.();
    ctx.restore();

    if (isUsableImage(options?.logoImg)) {
      const baseLogoH = 82;
      const baseLogoW = Math.min(
        panel.width - 140,
        (options.logoImg.naturalWidth * baseLogoH) /
          options.logoImg.naturalHeight,
      );
      const actualH =
        (baseLogoW * options.logoImg.naturalHeight) /
        options.logoImg.naturalWidth;
      const bx = panel.x + (panel.width - baseLogoW) / 2;
      const by = panel.y + (panel.height - actualH) / 2;
      ctx.save();
      ctx.filter = "none";
      ctx.drawImage(
        options.logoImg as HTMLImageElement,
        bx,
        by,
        baseLogoW,
        actualH,
      );
      ctx.restore();
      record("visual", bx, by, baseLogoW, actualH, "logo-base");
    }
    record("visual", panel.x, panel.y, panel.width, panel.height, "painel-base");
    drawFooterDomain(STORY_V2_FOOTER_DOMAIN_Y);
  }
}
