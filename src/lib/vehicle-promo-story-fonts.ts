/**
 * Carregamento e verificação da fonte Archivo (variável com eixo wdth)
 * para o Canvas 2D do Story V2.
 *
 * O layout do admin aplica a variável CSS `--font-promo-story` e o atributo
 * `data-promo-story-font` com o nome da família gerado por `next/font`.
 * Antes de desenhar o Story, carregamos os pesos/estilos usados e confirmamos
 * via `document.fonts.check(...)` + status real dos FontFaces para nunca
 * exportar PNG com fonte fallback.
 */

export const STORY_FONT_CSS_VARIABLE = "--font-promo-story";
export const STORY_FONT_DATA_ATTR = "data-promo-story-font";
export const STORY_FONT_ERROR_MESSAGE =
  "Fonte do Story não carregou, recarregue a página.";

export type StoryFontFaceLike = {
  family: string;
  style?: string;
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

  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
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

/** Lista de descritores CSS usados no Story V2 (ExtraCondensed Italic + Normal). */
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

function normalizeFamilyName(raw: string): string {
  return raw.replace(/^["']|["']$/g, "").trim().toLowerCase();
}

function hasLoadedFaceMatching(
  loadedGroups: ReadonlyArray<readonly StoryFontFaceLike[]>,
  fonts: StoryFontFaceSetLike,
  expectedFamily: string,
  expectedStyle: "normal" | "italic",
): boolean {
  const target = normalizeFamilyName(expectedFamily);
  const matches = (face: StoryFontFaceLike) => {
    if (face.status !== "loaded") return false;
    if (normalizeFamilyName(face.family) !== target) return false;
    const style = (face.style ?? "normal").toLowerCase();
    return expectedStyle === "italic"
      ? style === "italic" || style === "oblique"
      : style === "normal";
  };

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

  // Confirma que tanto o arquivo normal quanto o itálico realmente carregaram
  // (evita o falso positivo de `document.fonts.check` quando não há @font-face).
  const italicLoaded = hasLoadedFaceMatching(
    loadedGroups,
    fonts,
    family,
    "italic",
  );
  const normalLoaded = hasLoadedFaceMatching(
    loadedGroups,
    fonts,
    family,
    "normal",
  );
  return italicLoaded && normalLoaded;
}

/**
 * Garante que a Archivo (normal + italic + extra-condensed) está carregada
 * antes de desenhar o Story. Em caso de falha, tenta novamente uma vez.
 * Promessas bem-sucedidas ficam em cache; falhas não ficam presas em cache.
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

  if (!family || !fonts || typeof fonts.load !== "function" || typeof fonts.check !== "function") {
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
