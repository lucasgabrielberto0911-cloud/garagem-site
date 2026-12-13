/**
 * Análise local (100% no navegador / Canvas 2D, sem IA externa) para o Story V2:
 *
 * 1. Escolha automática da melhor foto interna/painel entre as fotos do anúncio:
 *    prioriza fotos horizontais (adequadas ao banner 960×210) com características
 *    de cabine/painel (tons escuros/neutros na metade inferior, detalhes de
 *    volante/botões/multimídia equilibrados entre esquerda e direita e distância
 *    cromática mínima para a capa externa), penalizando cenas externas (céu,
 *    vegetação, asfalto/piso homogêneo, closes de roda) e retratos.
 *    Só aceita candidata que atinja confiança mínima (`isLikelyInterior` e
 *    `score >= STORY_DETAIL_MIN_CONFIDENCE_SCORE`); caso contrário retorna
 *    `index: null` para usar o cartão institucional com a logo (nunca coloca
 *    uma foto externa qualquer no painel).
 * 2. Sondagem com concorrência limitada, timeout por imagem e teto global
 *    (`runBoundedDetailProbes`), garantindo que imagens lentas nunca travem o
 *    Story em branco.
 * 3. Estimação "contain com margem" da caixa do veículo (`carBox`) em fotos
 *    horizontais com verificação de confiança: aproxima o carro no tamanho do
 *    protótipo V2 sem nunca cortar teto, para-choque ou rodas e retorna `null`
 *    (fallback `fullbleed-horizontal`, que não corta) quando a confiança for baixa.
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

/**
 * Limiares calibrados sobre as 30 fotos reais do estoque (EcoSport, Civic,
 * Versa, Mobi e Biz) para aceitar painéis internos reais e rejeitar fotos
 * externas (frente, traseira, lateral, closes de roda e retratos).
 */
export const STORY_DETAIL_MIN_CONFIDENCE_SCORE = 86;
export const STORY_DETAIL_MIN_ASPECT_RATIO = 0.98;
export const STORY_DETAIL_MIN_DARK_LOWER = 0.33;
export const STORY_DETAIL_MAX_BOTTOM_ASPHALT = 0.32;
export const STORY_DETAIL_MAX_TOP_SKY = 0.45;
export const STORY_DETAIL_MAX_VEGETATION = 0.08;
export const STORY_DETAIL_MIN_MAIN_DISTANCE = 0.26;

/** Limites de tempo e concorrência das sondagens locais de painel. */
export const STORY_DETAIL_PROBE_TIMEOUT_MS = 5_000;
export const STORY_DETAIL_TOTAL_TIMEOUT_MS = 8_000;
export const STORY_DETAIL_PROBE_CONCURRENCY = 3;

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

export type BoundedDetailProbesResult<T> = {
  results: Array<T | undefined>;
  timedOut: boolean;
};

const heroCarBoxMemo = new WeakMap<object, NormalizedCarBox | null>();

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
 * Sempre exclui `mainPhotoIndex` e inclui o índice tradicional de referência.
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

  // Garante que o índice tradicional de painel sempre entre na avaliação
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
 * Executa sondagens assíncronas com concorrência limitada (`concurrency`),
 * timeout individual por item (`perItemTimeoutMs`) e teto global
 * (`totalTimeoutMs`). Nunca deixa a promessa pendente indefinidamente e
 * sempre propaga aborto aos controladores filhos.
 */
export async function runBoundedDetailProbes<TItem, TResult>(params: {
  items: readonly TItem[];
  load: (item: TItem, signal: AbortSignal) => Promise<TResult | undefined>;
  perItemTimeoutMs?: number;
  totalTimeoutMs?: number;
  concurrency?: number;
  signal?: AbortSignal;
}): Promise<BoundedDetailProbesResult<TResult>> {
  const {
    items,
    load,
    perItemTimeoutMs = STORY_DETAIL_PROBE_TIMEOUT_MS,
    totalTimeoutMs = STORY_DETAIL_TOTAL_TIMEOUT_MS,
    concurrency = STORY_DETAIL_PROBE_CONCURRENCY,
    signal: parentSignal,
  } = params;

  const results: Array<TResult | undefined> = new Array(items.length).fill(
    undefined,
  );
  if (items.length === 0 || parentSignal?.aborted) {
    return { results, timedOut: false };
  }

  const globalController = new AbortController();
  const childControllers = new Set<AbortController>();
  let timedOut = false;

  const abortAll = () => {
    if (!globalController.signal.aborted) {
      globalController.abort();
    }
    for (const ctrl of childControllers) {
      if (!ctrl.signal.aborted) {
        ctrl.abort();
      }
    }
  };

  const onParentAbort = () => abortAll();
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });

  let totalTimer: ReturnType<typeof setTimeout> | null = null;
  const totalBudgetPromise = new Promise<void>((resolve) => {
    totalTimer = setTimeout(() => {
      timedOut = true;
      abortAll();
      resolve();
    }, Math.max(1, totalTimeoutMs));
  });

  const workerCount = Math.max(
    1,
    Math.min(Math.floor(concurrency), items.length),
  );
  let cursor = 0;

  async function runSingle(index: number): Promise<void> {
    if (globalController.signal.aborted) return;
    const itemController = new AbortController();
    childControllers.add(itemController);

    let itemTimer: ReturnType<typeof setTimeout> | null = null;
    const itemTimeoutPromise = new Promise<undefined>((resolve) => {
      itemTimer = setTimeout(() => {
        timedOut = true;
        if (!itemController.signal.aborted) {
          itemController.abort();
        }
        resolve(undefined);
      }, Math.max(1, perItemTimeoutMs));
    });

    try {
      const value = await Promise.race([
        Promise.resolve()
          .then(() => load(items[index], itemController.signal))
          .catch(() => undefined),
        itemTimeoutPromise,
      ]);
      if (!globalController.signal.aborted && !itemController.signal.aborted) {
        results[index] = value;
      }
    } finally {
      if (itemTimer !== null) clearTimeout(itemTimer);
      childControllers.delete(itemController);
    }
  }

  async function worker(): Promise<void> {
    while (!globalController.signal.aborted) {
      const next = cursor++;
      if (next >= items.length) return;
      await runSingle(next);
    }
  }

  const workersPromise = Promise.all(
    Array.from({ length: workerCount }, () => worker()),
  ).then(() => undefined);

  try {
    await Promise.race([workersPromise, totalBudgetPromise]);
  } finally {
    if (totalTimer !== null) clearTimeout(totalTimer);
    parentSignal?.removeEventListener("abort", onParentAbort);
    abortAll();
  }

  return { results, timedOut };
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
  else if (ar >= STORY_DETAIL_MIN_ASPECT_RATIO) score += 6;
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

  const hasMainRef = Boolean(mainSignature && mainSignature.length > 0);
  const isLikelyInterior =
    ar >= STORY_DETAIL_MIN_ASPECT_RATIO &&
    darkLowerFraction >= STORY_DETAIL_MIN_DARK_LOWER &&
    bottomAsphaltFraction <= STORY_DETAIL_MAX_BOTTOM_ASPHALT &&
    topSkyFraction <= STORY_DETAIL_MAX_TOP_SKY &&
    vegetationFraction <= STORY_DETAIL_MAX_VEGETATION &&
    (!hasMainRef || mainDistance >= STORY_DETAIL_MIN_MAIN_DISTANCE);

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
 * Verifica se a candidata analisada tem confiança mínima para ocupar o painel
 * de interior 960×210 do Story V2.
 */
export function isDetailPhotoConfident(
  analysis: DetailPhotoAnalysis,
  minScore = STORY_DETAIL_MIN_CONFIDENCE_SCORE,
): boolean {
  return analysis.isLikelyInterior && analysis.score >= minScore;
}

/**
 * Seleciona a melhor foto candidata de painel a partir das análises calculadas,
 * exigindo confiança mínima (`isLikelyInterior` e `score >= minScore`) e nunca
 * retornando `mainPhotoIndex`.
 *
 * Se nenhuma candidata parecer interna com confiança suficiente, retorna
 * `{ index: null, focusY: 0.55 }` para que o Story use o cartão institucional
 * com a logo (base composta), NUNCA uma foto externa qualquer no painel.
 */
export function selectBestDetailPhoto(
  analyses: readonly DetailPhotoAnalysis[],
  mainPhotoIndex: number,
  minScore = STORY_DETAIL_MIN_CONFIDENCE_SCORE,
): DetailPhotoSelection {
  const confident = analyses.filter(
    (item) =>
      item.index !== mainPhotoIndex && isDetailPhotoConfident(item, minScore),
  );
  if (confident.length === 0) {
    return {
      index: null,
      focusY: STORY_DETAIL_DEFAULT_FOCUS_Y,
    };
  }

  let best = confident[0];
  for (let i = 1; i < confident.length; i++) {
    const candidate = confident[i];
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
 * Estima a caixa normalizada `[x, y, w, h]` (0..1) do veículo em fotos
 * horizontais (`ar > 1.1`) usando lógica "contain com margem" e filtro de
 * confiança:
 * - Exige piso/asfalto relativamente limpo na borda inferior (rejeita fotos
 *   internas, closes e cenas muito poluídas).
 * - Segmenta o componente conectado central acima do fundo lateral/topo,
 *   descartando artefatos conectados às bordas (linhas de horizonte, árvores),
 *   apara apenas sombras planas no asfalto e preserva o teto/rack.
 * - Aplica margem de segurança em todos os lados para nunca cortar o carro.
 * - Quando a confiança for baixa (carro muito pequeno/distante, cena uniforme,
 *   showroom com carros encostados nas laterais ou proporção incompatível),
 *   retorna `null` para o Story V2 usar o layout `fullbleed-horizontal` (que
 *   nunca corta o veículo).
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

  // 1. Uniformidade do piso/asfalto na borda inferior (5,5% de baixo):
  //    cenas internas, closes de roda e faixas de pedestre têm alta variação -> fallback seguro (null)
  const botRows = Math.max(3, Math.round(height * 0.055));
  let br = 0;
  let bg = 0;
  let bb = 0;
  let bn = 0;
  for (let y = height - botRows; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      br += rgba[o];
      bg += rgba[o + 1];
      bb += rgba[o + 2];
      bn++;
    }
  }
  const safeBn = Math.max(1, bn);
  br /= safeBn;
  bg /= safeBn;
  bb /= safeBn;

  let botVar = 0;
  for (let y = height - botRows; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      botVar +=
        (Math.abs(rgba[o] - br) +
          Math.abs(rgba[o + 1] - bg) +
          Math.abs(rgba[o + 2] - bb)) /
        3;
    }
  }
  botVar /= safeBn;
  if (botVar > 18) return null;

  // 2. Distância cromática por faixa horizontal em relação às bordas esquerda/direita
  const band = Math.max(2, Math.round(width * 0.0625));
  const fg = new Float32Array(width * height);
  const luma = new Float32Array(width * height);
  const sat = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    let lr = 0;
    let lg = 0;
    let lb = 0;
    let rr = 0;
    let rg = 0;
    let rb = 0;
    for (let k = 0; k < band; k++) {
      const lo = (y * width + k) * 4;
      const ro = (y * width + (width - 1 - k)) * 4;
      lr += rgba[lo];
      lg += rgba[lo + 1];
      lb += rgba[lo + 2];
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
    const rowWeight = edgeDiff < 32 ? 1 : edgeDiff < 58 ? 0.65 : 0.3;

    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const o = p * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      luma[p] = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxc = Math.max(r, g, b);
      const minc = Math.min(r, g, b);
      sat[p] = maxc > 0 ? (maxc - minc) / maxc : 0;

      const dL = (Math.abs(r - lr) + Math.abs(g - lg) + Math.abs(b - lb)) / 3;
      const dR = (Math.abs(r - rr) + Math.abs(g - rg) + Math.abs(b - rb)) / 3;
      fg[p] = Math.min(dL, dR) * rowWeight;
    }
  }

  const gradX = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      gradX[p] = Math.abs(luma[p + 1] - luma[p - 1]);
    }
  }

  // 3. Suavização 3×3 para remover ruído fino (cerca, fios, reflexos isolados)
  const smooth = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += fg[(y + dy) * width + (x + dx)];
        }
      }
      smooth[y * width + x] = sum / 9;
    }
  }

  let peak = 0;
  for (let y = Math.floor(height * 0.2); y < Math.ceil(height * 0.88); y++) {
    for (let x = Math.floor(width * 0.15); x < Math.ceil(width * 0.85); x++) {
      if (smooth[y * width + x] > peak) peak = smooth[y * width + x];
    }
  }
  // Cena uniforme ou sem contraste suficiente de sujeito: retorna null (sem recorte)
  if (peak < 18) return null;

  const thresh = Math.max(15, peak * 0.29);
  const mask = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (smooth[y * width + x] >= thresh) mask[y * width + x] = 1;
    }
  }

  // 4. Remove regiões conectadas às bordas (horizontes, árvores, postes laterais)
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let qh = 0;
  let qt = 0;
  const pushBorder = (x: number, y: number) => {
    const idx = y * width + x;
    if (mask[idx] === 1 && !visited[idx]) {
      visited[idx] = 1;
      queue[qt++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    pushBorder(x, 1);
    pushBorder(x, height - 2);
  }
  for (let y = 0; y < height; y++) {
    pushBorder(1, y);
    pushBorder(width - 2, y);
  }
  while (qh < qt) {
    const idx = queue[qh++];
    const x = idx % width;
    const y = (idx - x) / width;
    mask[idx] = 0;
    if (x > 1) pushBorder(x - 1, y);
    if (x < width - 2) pushBorder(x + 1, y);
    if (y > 1) pushBorder(x, y - 1);
    if (y < height - 2) pushBorder(x, y + 1);
  }

  // 5. Rotulação de componentes conectados com semente na zona central do veículo
  const labels = new Int32Array(width * height);
  let nextLabel = 1;
  const comps: Array<{
    lbl: number;
    area: number;
    coreArea: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];
  const coreX0 = Math.floor(width * 0.25);
  const coreX1 = Math.ceil(width * 0.75);
  const coreY0 = Math.floor(height * 0.32);
  const coreY1 = Math.ceil(height * 0.82);

  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const start = y * width + x;
      if (mask[start] !== 1 || labels[start] !== 0) continue;
      const lbl = nextLabel++;
      qh = 0;
      qt = 0;
      labels[start] = lbl;
      queue[qt++] = start;
      let area = 0;
      let coreArea = 0;
      let minX = width;
      let maxX = 0;
      let minY = height;
      let maxY = 0;
      while (qh < qt) {
        const idx = queue[qh++];
        const px = idx % width;
        const py = (idx - px) / width;
        area++;
        if (px >= coreX0 && px < coreX1 && py >= coreY0 && py < coreY1) {
          coreArea++;
        }
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        const nbs = [idx - 1, idx + 1, idx - width, idx + width];
        for (const nb of nbs) {
          if (mask[nb] === 1 && labels[nb] === 0) {
            labels[nb] = lbl;
            queue[qt++] = nb;
          }
        }
      }
      comps.push({ lbl, area, coreArea, minX, maxX, minY, maxY });
    }
  }

  comps.sort((a, b) => b.coreArea - a.coreArea);
  if (comps.length === 0 || comps[0].coreArea < 30) {
    return null;
  }

  const main = comps[0];
  const kept = new Set<number>([main.lbl]);
  let minX = main.minX;
  let maxX = main.maxX;
  let minY = main.minY;
  let maxY = main.maxY;
  let totalArea = main.area;

  for (let i = 1; i < comps.length; i++) {
    const c = comps[i];
    if (
      c.coreArea >= 12 &&
      c.area >= 16 &&
      c.minX <= maxX + width * 0.12 &&
      c.maxX >= minX - width * 0.12 &&
      c.minY <= maxY + height * 0.12 &&
      c.maxY >= minY - height * 0.12
    ) {
      kept.add(c.lbl);
      minX = Math.min(minX, c.minX);
      maxX = Math.max(maxX, c.maxX);
      minY = Math.min(minY, c.minY);
      maxY = Math.max(maxY, c.maxY);
      totalArea += c.area;
    }
  }

  // 6. Apara apenas linhas de sombra projetada no asfalto abaixo dos pneus
  //    (horizontalmente lisas, neutras e mais fracas que o corpo do veículo)
  while (maxY > minY + 12) {
    let rowCount = 0;
    let sumGradX = 0;
    let sumSat = 0;
    let rowMaxSmooth = 0;
    for (let x = minX; x <= maxX; x++) {
      const p = maxY * width + x;
      if (kept.has(labels[p])) {
        rowCount++;
        sumGradX += gradX[p];
        sumSat += sat[p];
        if (smooth[p] > rowMaxSmooth) rowMaxSmooth = smooth[p];
      }
    }
    const avgGx = rowCount > 0 ? sumGradX / rowCount : 0;
    const avgSat = rowCount > 0 ? sumSat / rowCount : 0;
    const isShadowRow =
      rowCount === 0 ||
      (avgGx < 13 && avgSat < 0.18 && rowMaxSmooth < peak * 0.72);
    if (isShadowRow) maxY--;
    else break;
  }

  // Expande até 3 linhas acima caso rack/teto fique logo acima da suavização 3×3
  let roofSteps = 0;
  while (minY > 3 && roofSteps < 3) {
    let strongRoof = 0;
    const roofX0 = minX + Math.floor((maxX - minX) * 0.1);
    const roofX1 = maxX - Math.floor((maxX - minX) * 0.1);
    for (let x = roofX0; x <= roofX1; x++) {
      const p = (minY - 1) * width + x;
      if (smooth[p] >= thresh && fg[p] >= Math.max(thresh, peak * 0.34)) {
        strongRoof++;
      }
    }
    if (strongRoof >= 2) {
      minY--;
      roofSteps++;
    } else {
      break;
    }
  }

  // Apara pontas fracas de sombra/reflexo nas laterais sem tocar no para-choque
  while (maxX > minX + 16) {
    let colCount = 0;
    let colMaxFg = 0;
    for (let y = minY; y <= maxY; y++) {
      const p = y * width + maxX;
      if (kept.has(labels[p])) {
        colCount++;
        if (fg[p] > colMaxFg) colMaxFg = fg[p];
      }
    }
    if (
      colCount < Math.max(3, (maxY - minY + 1) * 0.22) &&
      colMaxFg < peak * 0.48
    ) {
      maxX--;
    } else {
      break;
    }
  }
  while (minX < maxX - 16) {
    let colCount = 0;
    let colMaxFg = 0;
    for (let y = minY; y <= maxY; y++) {
      const p = y * width + minX;
      if (kept.has(labels[p])) {
        colCount++;
        if (fg[p] > colMaxFg) colMaxFg = fg[p];
      }
    }
    if (
      colCount < Math.max(3, (maxY - minY + 1) * 0.22) &&
      colMaxFg < peak * 0.48
    ) {
      minX++;
    } else {
      break;
    }
  }

  const rawX0 = minX / width;
  const rawX1 = (maxX + 1) / width;
  const rawY0 = minY / height;
  const rawY1 = (maxY + 1) / height;
  const rawW = rawX1 - rawX0;
  const rawH = rawY1 - rawY0;
  const fillRatio =
    totalArea / Math.max(1, (maxX - minX + 1) * (maxY - minY + 1));
  const boxAr = (rawW * naturalWidth) / Math.max(1, rawH * naturalHeight);

  // 7. Portões de confiança: se a detecção for parcial, distante, quase tela cheia
  //    ou com proporção incompatível, devolve null (layout fullbleed-horizontal sem corte)
  if (rawW < 0.34 || rawW > 0.86 || rawH < 0.3 || rawH > 0.82) {
    return null;
  }
  if (boxAr < 0.9 || boxAr > 2.4) {
    return null;
  }
  if (fillRatio < 0.35) {
    return null;
  }

  // 8. "Contain com margem": folga equilibrada nas 4 bordas para garantir zero corte
  //    mantendo a largura do veículo fiel ao protótipo V2 (~1020–1050 px)
  const padX = 0.012;
  const padTop = 0.022;
  const padBot = 0.008;
  const nx0 = clamp(rawX0 - padX, 0, 0.45);
  const nx1 = clamp(rawX1 + padX, 0.55, 1);
  const ny0 = clamp(rawY0 - padTop, 0.04, 0.5);
  const ny1 = clamp(rawY1 + padBot, 0.55, 0.98);

  return [
    Number(nx0.toFixed(3)),
    Number(ny0.toFixed(3)),
    Number((nx1 - nx0).toFixed(3)),
    Number((ny1 - ny0).toFixed(3)),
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
 * foto principal horizontal (memoizada por instância de imagem para evitar
 * reprocessamento ao alternar selo/painel).
 */
export function analyzeStoryHeroCarBox(
  img: PromoImageSource | null | undefined,
): NormalizedCarBox | null {
  if (!isUsableImageSource(img)) return null;
  if (heroCarBoxMemo.has(img)) {
    return heroCarBoxMemo.get(img) ?? null;
  }
  const rgba = sampleImageToRgba(
    img,
    STORY_CARBOX_PROBE_WIDTH,
    STORY_CARBOX_PROBE_HEIGHT,
  );
  if (!rgba) return null;
  const result = estimateHorizontalCarBoxFromPixels({
    rgba,
    width: STORY_CARBOX_PROBE_WIDTH,
    height: STORY_CARBOX_PROBE_HEIGHT,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
  });
  heroCarBoxMemo.set(img, result);
  return result;
}

/**
 * Wrapper de alto nível para o navegador: escolhe automaticamente a melhor foto
 * de painel/interior entre candidatas já carregadas em baixa resolução.
 * Retorna `{ index: null }` se nenhuma candidata passar na confiança mínima.
 */
export function pickBestStoryDetailPhoto(params: {
  mainImg?: PromoImageSource | null;
  candidates: ReadonlyArray<{
    index: number;
    img: PromoImageSource | null | undefined;
  }>;
  totalCount: number;
  mainPhotoIndex: number;
  minScore?: number;
}): DetailPhotoSelection {
  const {
    mainImg,
    candidates,
    totalCount,
    mainPhotoIndex,
    minScore = STORY_DETAIL_MIN_CONFIDENCE_SCORE,
  } = params;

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

  return selectBestDetailPhoto(analyses, mainPhotoIndex, minScore);
}
