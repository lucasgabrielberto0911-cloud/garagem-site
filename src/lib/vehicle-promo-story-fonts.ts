/**
 * Carregamento e verificação da fonte Archivo (variável com eixo wdth)
 * para o Canvas 2D do Story V2.
 *
 * O layout do admin aplica a variável CSS `--font-promo-story` e o atributo
 * `data-promo-story-font` com o nome da família gerado por `next/font`.
 * Antes de desenhar o Story, carregamos os pesos/estilos/larguras usados e
 * confirmamos via `document.fonts.check(...)` + status real dos FontFaces
 * (incluindo `style`, `weight` e `stretch`, cobrindo `extra-condensed` = 62.5%
 * dentro da faixa `62% 125%` gerada pelo `next/font`) para nunca exportar PNG
 * com fonte fallback.
 */

export const STORY_FONT_CSS_VARIABLE = "--font-promo-story";
export const STORY_FONT_DATA_ATTR = "data-promo-story-font";
export const STORY_FONT_ERROR_MESSAGE =
  "Fonte do Story não carregou, recarregue a página.";

/** Valor percentual CSS Fonts 4 de `extra-condensed` (dentro de 62%–125% da Archivo). */
export const EXTRA_CONDENSED_STRETCH_PCT = 62.5;

export type StoryFontFaceLike = {
  family: string;
  style?: string;
  weight?: string;
  stretch?: string;
  status: string;
};

export type StoryFontFaceSetLike = {
  load(font: string, text?: string): Promise<readonly StoryFontFaceLike[]>;
  check(font: string, text?: string): boolean;
  ready: Promise<unknown>;
  [Symbol.iterator]?: () => Iterator<StoryFontFaceLike>;
};

export type StoryFontLoadResult = {
  ok: boolean;
  family: string;
  attempts: number;
};

export type StoryFontRequirement = {
  style: "normal" | "italic";
  weight: number;
  stretchPct: number;
};

const FONT_STRETCH_KEYWORDS: Record<string, number> = {
  "ultra-condensed": 50,
  "extra-condensed": 62.5,
  condensed: 75,
  "semi-condensed": 87.5,
  normal: 100,
  "semi-expanded": 112.5,
  expanded: 125,
  "extra-expanded": 150,
  "ultra-expanded": 200,
};

/**
 * Converte o atributo `face.weight` (ex.: `"100 900"`, `"700"`, `"bold"`, `"normal"`)
 * para uma faixa numérica `[min, max]`.
 */
export function parseFontWeightRange(raw?: string): readonly [number, number] {
  const cleaned = (raw ?? "normal").trim().toLowerCase();
  if (!cleaned || cleaned === "normal") return [400, 400];
  if (cleaned === "bold") return [700, 700];

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const nums = tokens
    .map((t) => {
      if (t === "normal") return 400;
      if (t === "bold") return 700;
      const n = Number(t);
      return Number.isFinite(n) ? n : Number.NaN;
    })
    .filter((n) => Number.isFinite(n));

  if (nums.length === 0) return [400, 400];
  if (nums.length === 1) return [nums[0], nums[0]];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
}

/**
 * Converte o atributo `face.stretch` (ex.: `"62% 125%"`, `"extra-condensed"`, `"normal"`)
 * para uma faixa percentual `[min, max]`.
 */
export function parseFontStretchRange(raw?: string): readonly [number, number] {
  const cleaned = (raw ?? "normal").trim().toLowerCase();
  if (!cleaned) return [100, 100];

  const parseToken = (token: string): number => {
    if (token in FONT_STRETCH_KEYWORDS) {
      return FONT_STRETCH_KEYWORDS[token];
    }
    if (token.endsWith("%")) {
      const n = Number(token.slice(0, -1));
      return Number.isFinite(n) ? n : Number.NaN;
    }
    const n = Number(token);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const nums = tokens.map(parseToken).filter((n) => Number.isFinite(n));

  if (nums.length === 0) return [100, 100];
  if (nums.length === 1) return [nums[0], nums[0]];
  return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
}

/**
 * Extrai a família primária de uma lista CSS (ex.: `'__Archivo_12ab', '__Archivo_Fallback_12ab'`
 * -> `"__Archivo_12ab"`), evitando cair no fallback ao chamar `document.fonts.load/check`.
 */
export function extractPrimaryFontFamily(fontFamilyList: string): string {
  const first = fontFamilyList.split(",")[0]?.trim() ?? "";
  if (!first) return "";
  const unquoted = first.replace(/^["']|["']$/g, "").trim();
  if (!unquoted) return "";
  return /\s/.test(unquoted) ? `"${unquoted}"` : unquoted;
}

/**
 * Lê no DOM a família real da Archivo injetada pelo layout do admin.
 * Funciona mesmo quando o modal é montado em portal direto em `document.body`.
 */
export function resolveStoryFontFamilyFromDom(
  doc?: Pick<Document, "querySelector" | "documentElement"> | null,
): string {
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : null);
  if (!targetDoc) return "";

  const host = targetDoc.querySelector?.(`[${STORY_FONT_DATA_ATTR}]`) as
    | (Element & { getAttribute(name: string): string | null })
    | null;

  const fromAttr = host?.getAttribute(STORY_FONT_DATA_ATTR)?.trim() ?? "";
  if (fromAttr) return extractPrimaryFontFamily(fromAttr);

  if (
    typeof window !== "undefined" &&
    typeof window.getComputedStyle === "function"
  ) {
    const el = host ?? targetDoc.documentElement;
    if (el) {
      const fromVar = window
        .getComputedStyle(el)
        .getPropertyValue(STORY_FONT_CSS_VARIABLE)
        .trim();
      if (fromVar) return extractPrimaryFontFamily(fromVar);
    }
  }

  return "";
}

/**
 * Lista de descritores CSS usados no Story V2 (ExtraCondensed Italic + Normal).
 * `extra-condensed` equivale a `62.5%` na especificação CSS Fonts 4, dentro da
 * faixa `font-stretch: 62% 125%` gerada pelo `next/font/google` para `Archivo`
 * com `axes: ["wdth"]`.
 */
export function buildStoryV2FontDescriptors(family: string): string[] {
  const safeFamily = extractPrimaryFontFamily(family);
  if (!safeFamily) return [];
  return [
    `italic 900 extra-condensed 100px ${safeFamily}`,
    `italic 800 extra-condensed 40px ${safeFamily}`,
    `italic 900 32px ${safeFamily}`,
    `700 34px ${safeFamily}`,
    `800 28px ${safeFamily}`,
  ];
}

export const STORY_V2_FONT_REQUIREMENTS: readonly StoryFontRequirement[] = [
  { style: "italic", weight: 900, stretchPct: EXTRA_CONDENSED_STRETCH_PCT },
  { style: "italic", weight: 800, stretchPct: EXTRA_CONDENSED_STRETCH_PCT },
  { style: "normal", weight: 700, stretchPct: 100 },
  { style: "normal", weight: 800, stretchPct: 100 },
];

function normalizeFamilyName(raw: string): string {
  return raw.replace(/^["']|["']$/g, "").trim().toLowerCase();
}

/**
 * Confere se um `FontFace` carregado cobre a família, o estilo (`normal`/`italic`),
 * o peso (`weight`) e a largura (`stretch`) exigidos pelo Story V2.
 */
export function faceMatchesStoryFontRequirement(
  face: StoryFontFaceLike,
  expectedFamily: string,
  req: StoryFontRequirement,
): boolean {
  if (face.status !== "loaded") return false;
  if (normalizeFamilyName(face.family) !== normalizeFamilyName(expectedFamily)) {
    return false;
  }

  const style = (face.style ?? "normal").toLowerCase();
  const styleOk =
    req.style === "italic"
      ? style === "italic" || style === "oblique"
      : style === "normal";
  if (!styleOk) return false;

  const [wMin, wMax] = parseFontWeightRange(face.weight);
  if (req.weight < wMin || req.weight > wMax) return false;

  const [sMin, sMax] = parseFontStretchRange(face.stretch);
  // Pequena tolerância (0.05%) para arredondamentos de serialização do browser
  if (req.stretchPct < sMin - 0.05 || req.stretchPct > sMax + 0.05) {
    return false;
  }

  return true;
}

function hasLoadedFaceMatching(
  loadedGroups: ReadonlyArray<readonly StoryFontFaceLike[]>,
  fonts: StoryFontFaceSetLike,
  expectedFamily: string,
  req: StoryFontRequirement,
): boolean {
  const matches = (face: StoryFontFaceLike) =>
    faceMatchesStoryFontRequirement(face, expectedFamily, req);

  for (const group of loadedGroups) {
    if (group.some(matches)) return true;
  }
  if (typeof fonts[Symbol.iterator] === "function") {
    for (const face of fonts as Iterable<StoryFontFaceLike>) {
      if (matches(face)) return true;
    }
  }
  return false;
}

const storyFontCache = new Map<string, Promise<StoryFontLoadResult>>();

export function resetStoryFontCacheForTests(): void {
  storyFontCache.clear();
}

async function attemptStoryFontLoad(
  family: string,
  fonts: StoryFontFaceSetLike,
): Promise<boolean> {
  const descriptors = buildStoryV2FontDescriptors(family);
  if (descriptors.length === 0) return false;

  const sample = "GARAGEM R$ 126.900 ATÉ 60X";
  const loadedGroups = await Promise.all(
    descriptors.map((desc) => fonts.load(desc, sample)),
  );
  await fonts.ready;

  const allChecked = descriptors.every((desc) => fonts.check(desc, sample));
  if (!allChecked) return false;

  // Confirma que faces carregadas realmente cobrem style, weight (700/800/900)
  // e stretch (100% e extra-condensed 62.5%), evitando falso positivo de
  // `document.fonts.check` quando não há @font-face ou quando falta o eixo wdth.
  return STORY_V2_FONT_REQUIREMENTS.every((req) =>
    hasLoadedFaceMatching(loadedGroups, fonts, family, req),
  );
}

/**
 * Garante que a Archivo (normal + italic + pesos 700..900 + extra-condensed)
 * está carregada antes de desenhar/baixar o Story. Em caso de falha, tenta
 * novamente uma vez. Sucessos ficam em cache; falhas não ficam presas em cache.
 */
export function ensureStoryV2FontLoaded(
  rawFamily: string,
  fontsApi?: StoryFontFaceSetLike | null,
): Promise<StoryFontLoadResult> {
  const family = extractPrimaryFontFamily(rawFamily);
  const fonts =
    fontsApi ??
    (typeof document !== "undefined"
      ? (document.fonts as unknown as StoryFontFaceSetLike | undefined)
      : undefined);

  if (
    !family ||
    !fonts ||
    typeof fonts.load !== "function" ||
    typeof fonts.check !== "function"
  ) {
    return Promise.resolve({ ok: false, family, attempts: 0 });
  }

  const cached = storyFontCache.get(family);
  if (cached) return cached;

  const pending = (async (): Promise<StoryFontLoadResult> => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const ok = await attemptStoryFontLoad(family, fonts);
        if (ok) {
          return { ok: true, family, attempts: attempt };
        }
      } catch {
        // Segue para a segunda tentativa (ou falha controlada na última)
      }
    }
    storyFontCache.delete(family);
    return { ok: false, family, attempts: 2 };
  })();

  storyFontCache.set(family, pending);
  return pending;
}
