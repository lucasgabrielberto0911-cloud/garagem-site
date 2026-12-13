/**
 * Análise local (100% no navegador / Canvas 2D, sem IA externa) para o Story V2:
 *
 * 1. Escolha automática da melhor foto interna/painel entre as fotos do anúncio:
 *    prioriza fotos horizontais (adequadas ao banner 960×210) com características
 *    de cabine/painel (tons escuros/neutros na metade inferior, detalhes de
 *    volante/botões/multimídia equilibrados entre esquerda e direita e baixa
 *    similaridade com a foto externa principal), penalizando cenas externas
 *    (céu aberto, vegetação, asfalto homogêneo) e fotos verticais.
 * 2. Estimação conservadora da caixa do veículo (`carBox`) em fotos horizontais
 *    para aproximar o carro como no protótipo V2 (base fixa em y = 1068, topo
 *    nítido subindo suavemente por trás da logo/selo) sem nunca cortar teto,
 *    para-choque ou rodas.
 */

import type { PromoImageSource } from "@/lib/vehicle-promo-kit";
import {
  resolveDefaultDetailPhotoIndex,
  STORY_V2_HORIZONTAL_MIN_AR,
  type NormalizedCarBox,
} from "@/lib/vehicle-promo-story-v2";

export const STORY_DETAIL_PROBE_WIDTH = 64;
export const STORY_DETAIL_PROBE_HEIGHT = 48;
export const STORY_CARBOX_PROBE_WIDTH = 96;
export const STORY_CARBOX_PROBE_HEIGHT = 72;
export const STORY_DETAIL_MAX_PROBE_CANDIDATES = 6;
export const STORY_DETAIL_DEFAULT_FOCUS_Y = 0.55;

export type DetailPhotoPixelInput = {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  index: number;
  totalCount: number;
  mainSignature?: Float32Array | null;
};

export type DetailPhotoMetrics = {
  aspectRatio: number;
  darkLowerFraction: number;
  mainDistance: number;
  topSkyFraction: number;
  vegetationFraction: number;
  bottomAsphaltFraction: number;
  meanMidEdge: number;
  leftRightBalance: number;
};

export type DetailPhotoAnalysis = {
  index: number;
  score: number;
  recommendedFocusY: number;
  isLikelyInterior: boolean;
  metrics: DetailPhotoMetrics;
};

export type DetailPhotoSelection = {
  index: number | null;
  focusY: number;
};

export type CarBoxPixelInput = {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isUsableImageSource(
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
 * Define quais índices de foto do anúncio serão inspecionados localmente para
 * escolher o painel interno (sem baixar todas as fotos de anúncios enormes).
 * Sempre exclui `mainPhotoIndex` e inclui o fallback `resolveDefaultDetailPhotoIndex`.
 */
export function resolveDetailProbeIndices(
  photoCount: number,
  mainPhotoIndex = 0,
  maxCandidates = STORY_DETAIL_MAX_PROBE_CANDIDATES,
): number[] {
  if (!Number.isFinite(photoCount) || photoCount <= 1) return [];
  const total = Math.floor(photoCount);
  const main = clamp(Math.floor(mainPhotoIndex), 0, total - 1);
  const limit = Math.max(1, Math.floor(maxCandidates));

  const picked: number[] = [];
  const add = (idx: number | null) => {
    if (idx === null || idx < 0 || idx >= total || idx === main) return;
    if (!picked.includes(idx) && picked.length < limit) {
      picked.push(idx);
    }
  };

  // Garante que o fallback tradicional sempre entre na avaliação
  add(resolveDefaultDetailPhotoIndex(total, main));

  // Nos anúncios da Garagem, fotos de painel/interior costumam estar entre os índices 1..7
  for (let idx = 1; idx < total && picked.length < limit; idx++) {
    add(idx);
  }
  // Caso mainPhotoIndex > 0 e ainda haja vaga, inclui o índice 0 por último
  add(0);

  return picked.sort((a, b) => a - b);
}

/**
 * Assinatura cromática reduzida (grade 8×6 de médias RGB) usada para distinguir
 * fotos internas de repetições externas tiradas no mesmo local que a capa.
 */
export function computePhotoColorSignature(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const cols = 8;
  const rows = 6;
  const grid = new Float32Array(cols * rows * 3);
  const counts = new Float32Array(cols * rows);
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return grid;
  }

  for (let y = 0; y < height; y++) {
    const gy = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++) {
      const gx = Math.min(cols - 1, Math.floor((x * cols) / width));
      const cell = gy * cols + gx;
      const offset = (y * width + x) * 4;
      grid[cell * 3] += rgba[offset];
      grid[cell * 3 + 1] += rgba[offset + 1];
      grid[cell * 3 + 2] += rgba[offset + 2];
      counts[cell]++;
    }
  }

  for (let i = 0; i < cols * rows; i++) {
    const c = Math.max(1, counts[i]);
    grid[i * 3] /= c;
    grid[i * 3 + 1] /= c;
    grid[i * 3 + 2] /= c;
  }

  return grid;
}

/** Distância normalizada (0..1) entre duas assinaturas cromáticas 8×6. */
export function computeColorSignatureDistance(
  a: Float32Array | null | undefined,
  b: Float32Array | null | undefined,
): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0.5;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff += Math.abs(a[i] - b[i]);
  }
  return clamp(diff / (a.length * 110), 0, 1);
}

/**
 * Pontua uma foto candidata para o painel de interior do Story V2 (960×210).
 * Função pura sobre pixels RGBA de baixa resolução (ex.: 64×48).
 */
export function scoreDetailPhotoPixels(
  input: DetailPhotoPixelInput,
): DetailPhotoAnalysis {
  const { rgba, width, height, naturalWidth, naturalHeight, index, mainSignature } =
    input;
  const ar =
    naturalHeight > 0 ? naturalWidth / naturalHeight : width / Math.max(1, height);

  if (width < 4 || height < 4 || rgba.length < width * height * 4) {
    return {
      index,
      score: ar >= 1.15 ? 10 : -30,
      recommendedFocusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
      isLikelyInterior: false,
      metrics: {
        aspectRatio: ar,
        darkLowerFraction: 0,
        mainDistance: 0.5,
        topSkyFraction: 0,
        vegetationFraction: 0,
        bottomAsphaltFraction: 0,
        meanMidEdge: 0,
        leftRightBalance: 0.5,
      },
    };
  }

  const sig = computePhotoColorSignature(rgba, width, height);
  const mainDistance = computeColorSignatureDistance(sig, mainSignature);

  const luma = new Float32Array(width * height);
  const sat = new Float32Array(width * height);

  let topSky = 0;
  let topTotal = 0;
  let greenVeg = 0;
  let darkLow = 0;
  let lowTotal = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const offset = p * 4;
      const r = rgba[offset];
      const g = rgba[offset + 1];
      const b = rgba[offset + 2];

      const yv = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      const sv = maxc > 0 ? (maxc - minc) / maxc : 0;

      luma[p] = yv;
      sat[p] = sv;

      if (y < height * 0.32) {
        topTotal++;
        if (yv > 155 && (b > r + 10 || sv < 0.22)) {
          topSky++;
        }
      }
      if (g > r + 10 && g > b + 6 && yv > 35 && yv < 200) {
        greenVeg++;
      }
      if (y >= height * 0.4 && y <= height * 0.96) {
        lowTotal++;
        if (yv < 92 && sv < 0.4) {
          darkLow++;
        }
      }
    }
  }

  let edgeMid = 0;
  let edgeLeft = 0;
  let edgeRight = 0;
  let edgeMidCount = 0;
  let edgeYWeight = 0;
  let edgeYSum = 0;
  let botUniform = 0;
  let botTotal = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const gx = Math.abs(luma[p + 1] - luma[p - 1]);
      const gy = Math.abs(luma[p + width] - luma[p - width]);
      const mag = gx + gy;

      if (y >= height * 0.25 && y <= height * 0.88) {
        edgeMid += mag;
        edgeMidCount++;
        if (x < width / 2) edgeLeft += mag;
        else edgeRight += mag;
        edgeYWeight += mag;
        edgeYSum += mag * (y / height);
      }

      if (y >= height * 0.78) {
        if (mag < 18 && luma[p] > 75 && luma[p] < 205 && sat[p] < 0.22) {
          botUniform++;
        }
        botTotal++;
      }
    }
  }

  const totalPx = width * height;
  const topSkyFraction = topSky / Math.max(1, topTotal);
  const vegetationFraction = greenVeg / Math.max(1, totalPx);
  const darkLowerFraction = darkLow / Math.max(1, lowTotal);
  const bottomAsphaltFraction = botUniform / Math.max(1, botTotal);
  const meanMidEdge = edgeMid / Math.max(1, edgeMidCount);
  const leftRightBalance =
    Math.min(edgeLeft, edgeRight) / Math.max(1, Math.max(edgeLeft, edgeRight));

  const recommendedFocusY =
    edgeYWeight > 0
      ? Number(clamp(edgeYSum / edgeYWeight, 0.46, 0.6).toFixed(2))
      : STORY_DETAIL_DEFAULT_FOCUS_Y;

  let score = 0;

  // 1. Orientação: painel panorâmico 960×210 exige foto paisagem; retrato perde muito conteúdo
  if (ar >= 1.15) score += 28;
  else if (ar >= 0.98) score += 6;
  else score -= 45;

  // 2. Sinais fortes de cabine / painel frontal
  score += Math.min(44, darkLowerFraction * 70);
  score += Math.min(22, meanMidEdge * 0.45);
  score += leftRightBalance * 20;
  score += mainDistance * 34;

  // 3. Penalidades de foto externa (céu é suavizado quando a metade inferior é cabine escura = para-brisa)
  const effectiveSky =
    topSkyFraction * Math.max(0.25, 1 - darkLowerFraction * 1.4);
  score -= effectiveSky * 50;
  score -= vegetationFraction * 95;
  score -= bottomAsphaltFraction * 45;

  const isLikelyInterior =
    ar >= 0.98 &&
    darkLowerFraction >= 0.25 &&
    bottomAsphaltFraction <= 0.45 &&
    vegetationFraction <= 0.08;

  return {
    index,
    score: Number(score.toFixed(2)),
    recommendedFocusY,
    isLikelyInterior,
    metrics: {
      aspectRatio: Number(ar.toFixed(2)),
      darkLowerFraction: Number(darkLowerFraction.toFixed(3)),
      mainDistance: Number(mainDistance.toFixed(3)),
      topSkyFraction: Number(topSkyFraction.toFixed(3)),
      vegetationFraction: Number(vegetationFraction.toFixed(3)),
      bottomAsphaltFraction: Number(bottomAsphaltFraction.toFixed(3)),
      meanMidEdge: Number(meanMidEdge.toFixed(2)),
      leftRightBalance: Number(leftRightBalance.toFixed(3)),
    },
  };
}

/**
 * Seleciona a melhor foto candidata de painel a partir das análises calculadas,
 * nunca retornando `mainPhotoIndex` e usando `fallbackIndex` quando vazio.
 */
export function selectBestDetailPhoto(
  analyses: readonly DetailPhotoAnalysis[],
  mainPhotoIndex: number,
  fallbackIndex: number | null,
): DetailPhotoSelection {
  const valid = analyses.filter((item) => item.index !== mainPhotoIndex);
  if (valid.length === 0) {
    return {
      index: fallbackIndex,
      focusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
    };
  }

  let best = valid[0];
  for (let i = 1; i < valid.length; i++) {
    const candidate = valid[i];
    if (
      candidate.score > best.score ||
      (candidate.score === best.score && candidate.index < best.index)
    ) {
      best = candidate;
    }
  }

  return {
    index: best.index,
    focusY: best.recommendedFocusY,
  };
}

/**
 * Estima de forma conservadora a caixa normalizada `[x, y, w, h]` (0..1) do
 * veículo em fotos horizontais (`ar > 1.1`), comparando cada faixa horizontal
 * com as bordas laterais/topo/base da própria cena.
 *
 * Sempre aplica margem de segurança e limites mínimos (`w >= 0.58`, `h >= 0.44`,
 * `y0 <= 0.30`) para aproximar o veículo no Story V2 sem jamais cortar teto,
 * para-choque ou rodas.
 */
export function estimateHorizontalCarBoxFromPixels(
  input: CarBoxPixelInput,
): NormalizedCarBox | null {
  const { rgba, width, height, naturalWidth, naturalHeight } = input;
  const ar =
    naturalHeight > 0 ? naturalWidth / naturalHeight : width / Math.max(1, height);
  if (ar <= STORY_V2_HORIZONTAL_MIN_AR) return null;
  if (width < 12 || height < 12 || rgba.length < width * height * 4) {
    return null;
  }

  const avgRGB = (x0: number, y0: number, x1: number, y1: number) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const offset = (y * width + x) * 4;
        r += rgba[offset];
        g += rgba[offset + 1];
        b += rgba[offset + 2];
        n++;
      }
    }
    const denom = Math.max(1, n);
    return [r / denom, g / denom, b / denom] as const;
  };

  const fgMap = new Float32Array(width * height);
  const band = Math.max(2, Math.round(width * 0.0625));

  for (let y = 0; y < height; y++) {
    let lr = 0;
    let lg = 0;
    let lb = 0;
    let rr = 0;
    let rg = 0;
    let rb = 0;
    for (let k = 0; k < band; k++) {
      const lo = (y * width + k) * 4;
      lr += rgba[lo];
      lg += rgba[lo + 1];
      lb += rgba[lo + 2];
      const ro = (y * width + (width - 1 - k)) * 4;
      rr += rgba[ro];
      rg += rgba[ro + 1];
      rb += rgba[ro + 2];
    }
    lr /= band;
    lg /= band;
    lb /= band;
    rr /= band;
    rg /= band;
    rb /= band;

    const edgeDiff =
      (Math.abs(lr - rr) + Math.abs(lg - rg) + Math.abs(lb - rb)) / 3;
    const rowWeight = edgeDiff < 38 ? 1 : 0.45;

    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const r = rgba[offset];
      const g = rgba[offset + 1];
      const b = rgba[offset + 2];
      const dL = (Math.abs(r - lr) + Math.abs(g - lg) + Math.abs(b - lb)) / 3;
      const dR = (Math.abs(r - rr) + Math.abs(g - rg) + Math.abs(b - rb)) / 3;
      fgMap[y * width + x] = Math.min(dL, dR) * rowWeight;
    }
  }

  const topBg = avgRGB(0, 0, width, Math.max(1, Math.floor(height * 0.12)));
  const botBg = avgRGB(
    0,
    Math.min(height - 1, Math.floor(height * 0.9)),
    width,
    height,
  );

  const rowFg = new Float32Array(height);
  const xStart = Math.floor(width * 0.15);
  const xEnd = Math.ceil(width * 0.85);
  const xSpan = Math.max(1, xEnd - xStart);

  for (let y = Math.floor(height * 0.14); y < Math.floor(height * 0.92); y++) {
    let sum = 0;
    for (let x = xStart; x < xEnd; x++) {
      const offset = (y * width + x) * 4;
      const r = rgba[offset];
      const g = rgba[offset + 1];
      const b = rgba[offset + 2];
      const dTop =
        (Math.abs(r - topBg[0]) +
          Math.abs(g - topBg[1]) +
          Math.abs(b - topBg[2])) /
        3;
      const dBot =
        (Math.abs(r - botBg[0]) +
          Math.abs(g - botBg[1]) +
          Math.abs(b - botBg[2])) /
        3;
      sum += fgMap[y * width + x] * 0.75 + Math.min(dTop, dBot) * 0.25;
    }
    rowFg[y] = sum / xSpan;
  }

  let maxRowFg = 0;
  for (let y = 0; y < height; y++) {
    if (rowFg[y] > maxRowFg) maxRowFg = rowFg[y];
  }
  // Cena praticamente uniforme (sem sujeito distinguível): não força recorte
  if (maxRowFg < 6) return null;

  let y0 = Math.floor(height * 0.22);
  for (let y = Math.floor(height * 0.14); y < Math.floor(height * 0.55); y++) {
    if (rowFg[y] > maxRowFg * 0.42) {
      y0 = y;
      break;
    }
  }
  let y1 = Math.floor(height * 0.88);
  for (let y = Math.floor(height * 0.92); y > Math.floor(height * 0.55); y--) {
    if (rowFg[y] > maxRowFg * 0.36) {
      y1 = y;
      break;
    }
  }
  if (y1 <= y0) return null;

  const colFg = new Float32Array(width);
  const ySpan = Math.max(1, y1 - y0 + 1);
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = y0; y <= y1; y++) {
      sum += fgMap[y * width + x];
    }
    colFg[x] = sum / ySpan;
  }

  let maxColFg = 0;
  for (let x = 0; x < width; x++) {
    if (colFg[x] > maxColFg) maxColFg = colFg[x];
  }
  if (maxColFg < 4) return null;

  let x0 = Math.floor(width * 0.08);
  for (let x = Math.floor(width * 0.04); x < Math.floor(width * 0.42); x++) {
    if (colFg[x] > maxColFg * 0.28) {
      x0 = x;
      break;
    }
  }
  let x1 = Math.floor(width * 0.92);
  for (let x = Math.floor(width * 0.96); x > Math.floor(width * 0.58); x--) {
    if (colFg[x] > maxColFg * 0.28) {
      x1 = x;
      break;
    }
  }

  // Margem de segurança conservadora para nunca cortar teto, para-choque ou rodas
  let nx0 = clamp(x0 / width - 0.05, 0.02, 0.32);
  let nx1 = clamp(x1 / width + 0.05, 0.68, 0.98);
  const ny0 = clamp(y0 / height - 0.05, 0.12, 0.3);
  const ny1 = clamp(y1 / height + 0.04, 0.76, 0.94);

  let bw = nx1 - nx0;
  if (bw < 0.58) {
    const cx = (nx0 + nx1) / 2;
    bw = 0.58;
    nx0 = clamp(cx - bw / 2, 0, 1 - bw);
    nx1 = nx0 + bw;
  }
  const bh = Math.max(0.44, ny1 - ny0);

  return [
    Number(nx0.toFixed(3)),
    Number(ny0.toFixed(3)),
    Number((nx1 - nx0).toFixed(3)),
    Number(Math.min(1 - ny0, bh).toFixed(3)),
  ] as const;
}

/**
 * Extrai pixels RGBA reduzidos de uma imagem usando canvas offscreen no browser.
 * Retorna `null` em SSR, mocks sem canvas ou erro de segurança.
 */
export function sampleImageToRgba(
  img: PromoImageSource | null | undefined,
  targetWidth: number,
  targetHeight: number,
): Uint8ClampedArray | null {
  if (!isUsableImageSource(img)) return null;
  if (
    typeof document === "undefined" ||
    typeof document.createElement !== "function"
  ) {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img as HTMLImageElement, 0, 0, targetWidth, targetHeight);
    return ctx.getImageData(0, 0, targetWidth, targetHeight).data;
  } catch {
    return null;
  }
}

/**
 * Wrapper de alto nível para o navegador: estima a `carBox` conservadora da
 * foto principal horizontal para aproximar o carro no Story V2.
 */
export function analyzeStoryHeroCarBox(
  img: PromoImageSource | null | undefined,
): NormalizedCarBox | null {
  if (!isUsableImageSource(img)) return null;
  const rgba = sampleImageToRgba(
    img,
    STORY_CARBOX_PROBE_WIDTH,
    STORY_CARBOX_PROBE_HEIGHT,
  );
  if (!rgba) return null;
  return estimateHorizontalCarBoxFromPixels({
    rgba,
    width: STORY_CARBOX_PROBE_WIDTH,
    height: STORY_CARBOX_PROBE_HEIGHT,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
  });
}

/**
 * Wrapper de alto nível para o navegador: escolhe automaticamente a melhor foto
 * de painel/interior entre candidatas já carregadas em baixa resolução.
 */
export function pickBestStoryDetailPhoto(params: {
  mainImg?: PromoImageSource | null;
  candidates: ReadonlyArray<{
    index: number;
    img: PromoImageSource | null | undefined;
  }>;
  totalCount: number;
  mainPhotoIndex: number;
  fallbackIndex: number | null;
}): DetailPhotoSelection {
  const { mainImg, candidates, totalCount, mainPhotoIndex, fallbackIndex } =
    params;

  const mainRgba = sampleImageToRgba(
    mainImg,
    STORY_DETAIL_PROBE_WIDTH,
    STORY_DETAIL_PROBE_HEIGHT,
  );
  const mainSignature = mainRgba
    ? computePhotoColorSignature(
        mainRgba,
        STORY_DETAIL_PROBE_WIDTH,
        STORY_DETAIL_PROBE_HEIGHT,
      )
    : null;

  const analyses: DetailPhotoAnalysis[] = [];
  for (const item of candidates) {
    if (item.index === mainPhotoIndex || !isUsableImageSource(item.img)) {
      continue;
    }
    const rgba = sampleImageToRgba(
      item.img,
      STORY_DETAIL_PROBE_WIDTH,
      STORY_DETAIL_PROBE_HEIGHT,
    );
    if (!rgba) continue;
    analyses.push(
      scoreDetailPhotoPixels({
        rgba,
        width: STORY_DETAIL_PROBE_WIDTH,
        height: STORY_DETAIL_PROBE_HEIGHT,
        naturalWidth: item.img.naturalWidth,
        naturalHeight: item.img.naturalHeight,
        index: item.index,
        totalCount,
        mainSignature,
      }),
    );
  }

  return selectBestDetailPhoto(analyses, mainPhotoIndex, fallbackIndex);
}
