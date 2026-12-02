import { COVER_HD_WIDTH, hdCardCompanion, isCardVariantPath, isFramedCardUrl } from "@/lib/cover-frame";
import { galleryPreviewObjectPath } from "@/lib/gallery-preview-path";
import { publicPhotoOriginal } from "@/lib/public-photo-url";
import {
  filterAccessoriesForCategory,
  getFuels,
  isVehicleCategory,
} from "@/lib/vehicle-accessories";
import { formatStockModelLabel } from "@/lib/vehicle-display";

/** Tipos e parsers do estoque — seguro para o bundle do cliente. */

/** O estoque atual cabe na primeira leva; a rolagem infinita atende lotes maiores. */
export const STOCK_PAGE_SIZE = 16;

/**
 * Quantidade de cards carregados cedo na primeira dobra (web.dev/articles/fetch-priority).
 * Celular (2 col): 2 linhas = 4 cards; desktop (4 col): 1ª linha + início da 2ª = 6–8.
 * 6 cobre toda a 1ª dobra móvel e 1,5 linha no desktop sem congestionar 4G lento.
 */
export const STOCK_PRIORITY_COUNT = 6;
/** Home e landings têm hero acima da grade; 4 cards completam a 1ª dobra. */
export const HOME_PRIORITY_COUNT = 4;

export type CardImageLoadingPlan = {
  /** Só o 1º card (LCP) recebe <link rel="preload">. */
  preload: boolean;
  /** Os 2 primeiros cards visíveis sobem com fetchPriority="high". */
  priority: boolean;
  /** Demais cards da 1ª dobra carregam eager com prioridade normal (auto). */
  eager: boolean;
  loading: "eager" | "lazy";
  fetchPriority: "high" | "auto" | "low";
  decoding: "sync" | "async";
};

/**
 * Política de rede da grade de cards:
 * - índice 0: preload + fetchPriority="high" + loading="eager" + decoding="sync"
 * - índice 1 (se priorityCount >= 2): sem preload + fetchPriority="high" + loading="eager"
 * - índices 2..(priorityCount - 1): loading="eager" + fetchPriority="auto" (não "low")
 * - restante: loading="lazy" + fetchPriority="low"
 */
export function cardImageLoadingPlan(index: number, priorityCount: number): CardImageLoadingPlan {
  const safeCount = Math.max(0, Math.floor(priorityCount));
  if (safeCount > 0 && index >= 0 && index < Math.min(2, safeCount)) {
    const isLcp = index === 0;
    return {
      preload: isLcp,
      priority: true,
      eager: false,
      loading: "eager",
      fetchPriority: "high",
      decoding: isLcp ? "sync" : "async",
    };
  }
  if (safeCount > 0 && index >= 0 && index < safeCount) {
    return {
      preload: false,
      priority: false,
      eager: true,
      loading: "eager",
      fetchPriority: "auto",
      decoding: "async",
    };
  }
  return {
    preload: false,
    priority: false,
    eager: false,
    loading: "lazy",
    fetchPriority: "low",
    decoding: "async",
  };
}

/**
 * Prefetch automático da ficha só para os cards da 1ª dobra (`index < priorityCount`).
 * Os demais cards ficam com `prefetch={false}` para não baixar 12+ fichas no scroll.
 */
export function shouldPrefetchCardLink(index: number, priorityCount: number): boolean {
  if (!Number.isFinite(index) || !Number.isFinite(priorityCount)) return false;
  const safeCount = Math.max(0, Math.floor(priorityCount));
  return safeCount > 0 && index >= 0 && index < safeCount;
}

export type VehicleCardPhoto = {
  url: string;
  thumbnailUrl?: string | null;
  /** Prévia borrada inline (data:image/webp;base64,...) gerada no servidor. */
  lqip?: string | null;
};

export type VehicleCardRecord = {
  id: string;
  category?: string;
  brand: string;
  model: string;
  version: string | null;
  yearModel: number;
  km: number;
  price: number;
  transmission: string;
  fuel: string;
  status: string;
  featured: boolean;
  color?: string | null;
  locationCity?: string | null;
  createdAt: Date | string;
  updatedAt?: Date | string | null;
  /** Preço atual menor que o último registrado (VehiclePriceHistory). */
  /** Valor da queda em R$ (histórico real); ausente = sem queda. */
  priceDrop?: number;
  /** `false` quando o veículo não faz parte do catálogo da Meta (ex.: consignado). */
  catalog?: boolean;
  photos: VehicleCardPhoto[];
};

/**
 * LCP da ficha. O container é max-w-[90rem] com px-8; a coluna da foto é
 * 1.1 / 2.1 do miolo (menos o gap-8). De 1440px para cima isso dá 704px.
 * A foto continua de ponta a ponta no celular.
 */
export const GALLERY_HERO_SIZES =
  "(min-width: 1440px) 704px, (min-width: 1024px) calc((100vw - 96px) * 0.524), 100vw";

/**
 * Card na grade real do site (Container max-w-[90rem] = 1440px):
 * - < 640px: 2 colunas, px-4 (32px) + 1 gap de 10px = 42px -> ~174px em 390px
 *   (o <picture> ainda limita o celular ao 480w para não baixar 960w em 3x)
 * - 640–1023px: 2 colunas, px-6 (48px) + 1 gap de 10px = 58px
 * - 1024–1439px: 4 colunas (lg:grid-cols-4), px-8 (64px) + 3 gaps de 12px = 100px
 * - >= 1440px: (1440 - 100) / 4 = 335px
 */
export const CARD_SIZES =
  "(min-width: 1440px) 335px, (min-width: 1024px) calc((100vw - 100px) / 4), (min-width: 640px) calc((100vw - 58px) / 2), calc((100vw - 42px) / 2)";

const SUPABASE_OBJECT_PUBLIC = "/storage/v1/object/public/";
const SUPABASE_RENDER_PUBLIC = "/storage/v1/render/image/public/";

/** Mesmas medidas do card WebP gerado no upload (image-variants). */
const CARD_RENDER_WIDTH = 480;
const CARD_RENDER_HEIGHT = 360;
/** Retina no desktop; o celular usa a capa 4:3 limitada a 480px. */
const CARD_SHARP_WIDTHS = [720, 960] as const;
/** WebP 75: nítido em cima do arquivo da galeria, sem o peso do q80. */
const CARD_SHARP_QUALITY = "75";
const GALLERY_THUMB_WIDTH = 240;
const GALLERY_THUMB_HEIGHT = 150;
/**
 * Lado maior gravado no upload (image-variants GALLERY_MAX_EDGE).
 * Fica aqui para o bundle do cliente não importar o sharp.
 */
export const GALLERY_FILE_WIDTH = 1280;
/** Celular 2x e desktop 1x da ficha cabem aqui; o 1280 fica para o resto. */
const HERO_NARROW_WIDTH = 800;
const HERO_NARROW_QUALITY = "80";
/** JPG/PNG antigo: teto público. O WebP da galeria não é reencodado. */
const HERO_CAP_WIDTH = 1200;
const HERO_CAP_QUALITY = "80";

type TransformResize = "cover" | "contain";

function cardFrameHeight(width: number) {
  return Math.round((width * CARD_RENDER_HEIGHT) / CARD_RENDER_WIDTH);
}

function canTransform(url: string) {
  return url.includes(SUPABASE_OBJECT_PUBLIC) && !url.includes(SUPABASE_RENDER_PUBLIC);
}

function isCardDerivative(url: string) {
  return isCardVariantPath(url);
}

/**
 * Capa que o admin enquadrou à mão. Os recortes ao vivo (720/960 e o do
 * celular) são sempre centralizados e desfariam a escolha: o card usa só os
 * arquivos gravados com o recorte escolhido (480×360 e, quando há, 960×720).
 */
function framedCoverThumbnail(photos: VehicleCardPhoto[] | undefined) {
  const thumbnail = photos?.[0]?.thumbnailUrl;
  return thumbnail && isFramedCardUrl(thumbnail) ? thumbnail : null;
}

/** WebP já limitado no upload. Reencodar só amacia e não ganha detalhe. */
function isOptimizedGalleryWebp(url: string) {
  return /\.webp(?:[?#]|$)/i.test(url) && !isCardDerivative(url);
}

/**
 * Recorte leve via Image Transformations do Storage.
 * `format=webp`: sem isso o render devolve JPEG, mais pesado e menos nítido.
 * Sem thumbnailUrl no banco, o card baixava o original (~100–200 KB).
 */
export function supabaseTransformSrc(
  url: string,
  width: number,
  height?: number,
  resize: TransformResize = "cover",
  quality = "65",
) {
  if (!canTransform(url)) return url;
  const hashIndex = url.indexOf("#");
  const hash = hashIndex === -1 ? "" : url.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const path = withoutHash.split("?")[0];
  const render = path.replace(SUPABASE_OBJECT_PUBLIC, SUPABASE_RENDER_PUBLIC);
  const params = new URLSearchParams();
  params.set("width", String(width));
  if (height != null && height > 0) params.set("height", String(height));
  params.set("resize", resize);
  params.set("quality", quality);
  params.set("format", "webp");
  return `${render}?${params.toString()}${hash}`;
}

export function supabaseCardSrc(
  url: string,
  width = CARD_RENDER_WIDTH,
  height = CARD_RENDER_HEIGHT,
) {
  return supabaseTransformSrc(url, width, height, "cover");
}

/** Se o recorte falhar, o <img> volta ao arquivo original. */
export function supabaseOriginalSrc(url: string) {
  const ownOriginal = publicPhotoOriginal(url);
  if (ownOriginal) return ownOriginal;
  if (!url.includes(SUPABASE_RENDER_PUBLIC)) return url;
  return url.split("?")[0].replace(SUPABASE_RENDER_PUBLIC, SUPABASE_OBJECT_PUBLIC);
}

export function coverSrc(photos: VehicleCardPhoto[] | undefined) {
  const photo = photos?.[0];
  if (!photo) return undefined;
  if (photo.thumbnailUrl) return photo.thumbnailUrl;
  return photo.url ? supabaseCardSrc(photo.url) : undefined;
}

/**
 * Um único 480w no celular, para a tela 3x não pedir o recorte 720/960.
 * A miniatura já gravada no upload sai do Storage. O recorte ao vivo
 * (Image Transformations) passa por uma função fria e, medido no ar,
 * atrasou a capa em cerca de 1–2 s no primeiro acesso.
 */
export function coverMobileSrcSet(photos: VehicleCardPhoto[] | undefined) {
  // O celular fica no 480 mesmo com o 960 gravado: mesmo peso e LCP de antes.
  const framed = framedCoverThumbnail(photos);
  if (framed) return `${framed} ${CARD_RENDER_WIDTH}w`;
  const photo = photos?.[0];
  if (!photo?.url || isCardDerivative(photo.url)) return undefined;
  if (photo.thumbnailUrl) return `${photo.thumbnailUrl} ${CARD_RENDER_WIDTH}w`;
  if (!canTransform(photo.url)) return undefined;
  return `${supabaseTransformSrc(photo.url, CARD_RENDER_WIDTH, CARD_RENDER_HEIGHT, "cover", "74")} ${CARD_RENDER_WIDTH}w`;
}

/**
 * 480 da miniatura; 720 e 960 WebP para slots maiores do desktop/tablet.
 * A miniatura sozinha esticava no 3x e no desktop. Na capa enquadrada o 960
 * é o arquivo gravado junto, com o mesmo recorte (nada de recorte ao vivo).
 */
export function coverSrcSet(photos: VehicleCardPhoto[] | undefined) {
  const framed = framedCoverThumbnail(photos);
  if (framed) {
    // Capa enquadrada antiga só tem o 480: sem srcset, usa o `src`.
    const hd = hdCardCompanion(framed);
    return hd ? `${framed} ${CARD_RENDER_WIDTH}w, ${hd} ${COVER_HD_WIDTH}w` : undefined;
  }
  const photo = photos?.[0];
  if (!photo?.url || !canTransform(photo.url) || isCardDerivative(photo.url)) {
    return undefined;
  }
  const small = photo.thumbnailUrl
    ? `${photo.thumbnailUrl} ${CARD_RENDER_WIDTH}w`
    : `${supabaseCardSrc(photo.url)} ${CARD_RENDER_WIDTH}w`;
  const sharp = CARD_SHARP_WIDTHS.map((width) => {
    const src = supabaseTransformSrc(
      photo.url,
      width,
      cardFrameHeight(width),
      "cover",
      CARD_SHARP_QUALITY,
    );
    return `${src} ${width}w`;
  });
  return [small, ...sharp].join(", ");
}

/** Foto da galeria do anúncio: miniatura no strip, preview no slide. */
export type GalleryPhoto = {
  id: string;
  url: string;
  thumbnailUrl?: string | null;
};

export function galleryThumbSrc(photo: GalleryPhoto) {
  if (photo.thumbnailUrl) return photo.thumbnailUrl;
  return photo.url
    ? supabaseTransformSrc(photo.url, GALLERY_THUMB_WIDTH, GALLERY_THUMB_HEIGHT)
    : photo.url;
}

/**
 * Arquivo largo da ficha. O WebP do upload (≤1280) segue direto — um
 * segundo encode não fica mais nítido. JPG/PNG antigo vira WebP a 1200px,
 * para o original da câmera não ser o src padrão.
 */
export function galleryPreviewSrc(photo: GalleryPhoto) {
  const url = photo.url;
  if (!canTransform(url) || isOptimizedGalleryWebp(url)) return url;
  return supabaseTransformSrc(url, HERO_CAP_WIDTH, undefined, "contain", HERO_CAP_QUALITY);
}

/**
 * Preview de 800 px gravado no upload ao lado do `-g800.webp`.
 * O nome `-g800` só é publicado quando esse arquivo já existe.
 */
/** Se o preview de 800 px falhar, a ficha volta ao arquivo de 1280 do mesmo upload. */
export function galleryMasterFromPreviewUrl(url: string) {
  try {
    const parsed = new URL(url, "https://www.suagaragem.net");
    if (!/-g800-preview\.webp$/i.test(parsed.pathname)) return null;
    parsed.pathname = parsed.pathname.replace(/-g800-preview\.webp$/i, "-g800.webp");
    parsed.search = "";
    parsed.hash = "";
    const absolute = parsed.toString();
    if (url.startsWith("/") && parsed.origin === "https://www.suagaragem.net") return parsed.pathname;
    return absolute;
  } catch {
    return null;
  }
}

function storedGalleryPreviewUrl(url: string) {
  try {
    const parsed = new URL(url, "https://www.suagaragem.net");
    const previewPath = galleryPreviewObjectPath(parsed.pathname);
    if (!previewPath) return null;
    parsed.pathname = previewPath;
    parsed.search = "";
    parsed.hash = "";
    return url.startsWith("/") ? parsed.pathname : parsed.toString();
  } catch {
    return null;
  }
}

/** 800 px: arquivo já gravado no R2, ou recorte do Storage quando não há preview. */
function galleryNarrowSrc(url: string) {
  const stored = storedGalleryPreviewUrl(url);
  if (stored) return stored;
  if (!canTransform(url) || isCardDerivative(url)) return null;
  return supabaseTransformSrc(url, HERO_NARROW_WIDTH, undefined, "contain", HERO_NARROW_QUALITY);
}

/**
 * `src` da ficha. O srcset ainda oferece o arquivo de 1280 em telas grandes;
 * se o navegador ignorar o srcset, o padrão é o WebP de 800, não o original.
 */
export function galleryLcpSrc(photo: GalleryPhoto) {
  const url = photo.url;
  if (!url) return galleryPreviewSrc(photo);
  return galleryNarrowSrc(url) ?? galleryPreviewSrc(photo);
}

/**
 * 800px no celular 2x e no desktop 1x; o arquivo da galeria (1280) quando
 * a tela é maior. A miniatura 480 do card não entra: é outro recorte e
 * fica mole na foto grande.
 */
export function galleryPreviewSrcSet(photo: GalleryPhoto) {
  const url = photo.url;
  if (!url || isCardDerivative(url)) return undefined;
  const narrow = galleryNarrowSrc(url);
  if (!narrow) return undefined;
  const wide = galleryPreviewSrc(photo);
  const wideW = wide === url ? GALLERY_FILE_WIDTH : HERO_CAP_WIDTH;
  if (narrow === wide) return undefined;
  return `${narrow} ${HERO_NARROW_WIDTH}w, ${wide} ${wideW}w`;
}

/**
 * No celular o visor é ~100vw. Em tela 3x isso passa de 800 px e o srcset
 * completo escolhe o 1280. O `<source media>` fica só com o candidato de 800.
 * https://web.dev/articles/serve-responsive-images
 */
export function galleryMobileLcpSrcSet(photo: GalleryPhoto) {
  const set = galleryPreviewSrcSet(photo);
  if (!set) return undefined;
  const narrow = set.split(",")[0]?.trim();
  return narrow?.endsWith(` ${HERO_NARROW_WIDTH}w`) ? narrow : undefined;
}

/**
 * Carrega só o slide ativo e os vizinhos. Os `li` continuam no DOM para o
 * snap; as fotos longe não baixam o WebP de 1280px (cota Hobby / 3G).
 */
export function shouldLoadGallerySlide(index: number, active: number) {
  return Math.abs(index - active) <= 1;
}

/** Carrocerias oferecidas como atalho em /estoque (moto já é `category=moto`). */
export const STOCK_BODY_OPTIONS = [
  { value: "suv", label: "SUV" },
  { value: "sedan", label: "Sedan" },
  { value: "hatch", label: "Hatch" },
  { value: "pickup", label: "Picape" },
] as const;

export function normalizeStockBody(value?: string | null) {
  const body = (value ?? "").trim().toLowerCase();
  return STOCK_BODY_OPTIONS.some((option) => option.value === body) ? body : undefined;
}

export type StockFilters = {
  q?: string;
  category?: string;
  /** Carroceria (suv, sedan, hatch, pickup), inferida do modelo. Só vale para carros. */
  body?: string;
  brand?: string;
  /** Modelo do anúncio — o campo `model`, não a versão. */
  model?: string;
  transmission?: string;
  fuel?: string;
  color?: string;
  accessories?: string[];
  hasInspection?: boolean;
  minPrice?: number;
  maxPrice?: number;
  minYear?: number;
  maxYear?: number;
  maxKm?: number;
  /** Cidade física do veículo, entre as opções do admin. */
  city?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
};

/** Parâmetros que estreitam a lista. Ordenação fica de fora. */
export const STOCK_FILTER_KEYS = [
  "q",
  "category",
  "body",
  "brand",
  "model",
  "transmission",
  "fuel",
  "color",
  "accessory",
  "laudo",
  "minPrice",
  "maxPrice",
  "minYear",
  "maxYear",
  "maxKm",
] as const;

export type StockPageResult = {
  vehicles: VehicleCardRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  suggestions?: { query: string; count: number }[];
  error?: string;
};

export const STOCK_SORT_OPTIONS = [
  { value: "destaques", label: "Destaques do dia" },
  { value: "recentes", label: "Mais recentes" },
  { value: "menor-preco", label: "Menor preço" },
  { value: "maior-preco", label: "Maior preço" },
  { value: "menor-km", label: "Menor KM" },
  { value: "mais-novo", label: "Ano mais novo" },
  { value: "nome", label: "Nome (A–Z)" },
] as const;

export type StockSortValue = (typeof STOCK_SORT_OPTIONS)[number]["value"];

/** Compatibilidade com chamadas antigas: cidade não restringe o estoque público. */
export function stockCityFilter(value?: string | null) {
  void value;
  return {};
}

export function stockSortLabel(sort?: string | null) {
  const key = (sort || "destaques").trim();
  const found = STOCK_SORT_OPTIONS.find((option) => option.value === key);
  return found?.label ?? "Destaques do dia";
}

/** Ordenação fora do padrão: a lista precisa da consulta, não do HTML recente. */
export function isActiveStockSort(sort?: string | null) {
  const key = (sort ?? "").trim();
  if (!key || key === "destaques") return false;
  return STOCK_SORT_OPTIONS.some((option) => option.value === key);
}

/** Identifica ordenação diária do estoque (padrão quando vazia ou 'destaques'). */
export function isDailyStockSort(sort?: string | null): boolean {
  const key = (sort ?? "").trim();
  return !key || key === "destaques";
}

/**
 * Marca, modelo, ano, preço, km (e os outros filtros já existentes) ou uma
 * ordem que não seja “destaques”. A página sem query continua estática.
 */
export function stockViewNeedsFetch(
  input: Partial<Record<(typeof STOCK_FILTER_KEYS)[number] | "sort", string | undefined>>,
) {
  if (STOCK_FILTER_KEYS.some((key) => Boolean(input[key]))) return true;
  return isActiveStockSort(input.sort);
}

export type StockOrderBy =
  | Record<string, "asc" | "desc">
  | Array<Record<string, "asc" | "desc">>;

/** Preço, km, ano e nome. Destaques e padrão usam createdAt desc na consulta base. */
export function stockOrderBy(sort?: string | null): StockOrderBy {
  switch ((sort ?? "destaques").trim()) {
    case "menor-preco":
      return { price: "asc" };
    case "maior-preco":
      return { price: "desc" };
    case "menor-km":
      return { km: "asc" };
    case "mais-novo":
      return { yearModel: "desc" };
    case "nome":
      return [{ brand: "asc" }, { model: "asc" }];
    case "destaques":
    case "recentes":
    default:
      return { createdAt: "desc" };
  }
}

export type StockModelOption = {
  brand: string;
  model: string;
  categories?: string[];
};

const MOTO_ONLY_BRANDS = new Set(["yamaha", "kawasaki", "harley", "harley-davidson"]);

/**
 * Ao trocar entre "carro" e "moto", limpa marca, modelo, combustível e opcionais
 * incompatíveis com a nova categoria para evitar filtros contraditórios.
 */
export function sanitizeFiltersForCategory<
  T extends {
    category: string;
    brand: string;
    model: string;
    fuel: string;
    accessory: string;
  },
>(
  current: T,
  nextCategory: string,
  models?: readonly StockModelOption[],
): T {
  const updated: T = { ...current, category: nextCategory };
  // Carroceria só existe para carros.
  if (nextCategory === "moto" && "body" in updated) (updated as { body?: string }).body = "";
  if (!isVehicleCategory(nextCategory)) return updated;

  const allowedFuels = new Set(
    getFuels(nextCategory).map((item) => foldLabel(item)),
  );
  if (updated.fuel && !allowedFuels.has(foldLabel(updated.fuel))) {
    updated.fuel = "";
  }

  if (updated.accessory) {
    const rawParts = updated.accessory
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const strippedParts = rawParts.map((item) =>
      item.replace(/^(?:Conforto|Segurança|Facilidades|Outros opcionais):\s*/i, ""),
    );
    const keptStripped = new Set(
      filterAccessoriesForCategory(strippedParts, nextCategory).map((item) =>
        foldLabel(item),
      ),
    );
    updated.accessory = rawParts
      .filter((item, idx) => keptStripped.has(foldLabel(strippedParts[idx] ?? item)))
      .join(",");
  }

  const hasCategoryInfo = (models ?? []).some(
    (item) => Array.isArray(item.categories) && item.categories.length > 0,
  );
  if (updated.brand) {
    const brandFolded = foldLabel(updated.brand);
    if (hasCategoryInfo) {
      const brandMatchesCategory = (models ?? []).some(
        (item) =>
          foldLabel(item.brand) === brandFolded &&
          (!item.categories?.length || item.categories.includes(nextCategory)),
      );
      if (!brandMatchesCategory) {
        updated.brand = "";
        updated.model = "";
      }
    } else if (nextCategory === "carro" && MOTO_ONLY_BRANDS.has(brandFolded)) {
      updated.brand = "";
      updated.model = "";
    }
  }

  if (updated.model && hasCategoryInfo) {
    const modelFolded = foldLabel(updated.model);
    const modelMatchesCategory = (models ?? []).some(
      (item) =>
        foldLabel(item.model) === modelFolded &&
        (!updated.brand || foldLabel(item.brand) === foldLabel(updated.brand)) &&
        (!item.categories?.length || item.categories.includes(nextCategory)),
    );
    if (!modelMatchesCategory) {
      updated.model = "";
    }
  }

  return updated;
}

function foldLabel(value: string) {
  return value.trim().toLocaleLowerCase("pt-BR");
}

/** Modelos do estoque. Com marca, só os daquela marca. */
export function modelsForBrand(
  models: readonly StockModelOption[] | undefined,
  brand?: string | null,
) {
  const selected = foldLabel(brand ?? "");
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of models ?? []) {
    const name = item.model?.trim();
    if (!name) continue;
    if (selected && foldLabel(item.brand ?? "") !== selected) continue;
    const key = foldLabel(name);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  names.sort((a, b) => a.localeCompare(b, "pt-BR"));
  return names;
}

/** Opções do select, mantendo um modelo da URL que saiu do estoque. */
export function modelFilterOptions(
  models: readonly StockModelOption[] | undefined,
  brand: string | undefined,
  selected: string | undefined,
) {
  const options = modelsForBrand(models, brand);
  const current = (selected ?? "").trim();
  if (!current) return options;
  const canonicalCurrent = foldLabel(formatStockModelLabel(current));
  const exists = options.some(
    (name) => foldLabel(formatStockModelLabel(name)) === canonicalCurrent,
  );
  return exists ? options : [current, ...options];
}

/** Trocar a marca solta o modelo quando ele não pertence à marca nova. */
export function modelAfterBrandChange(
  models: readonly StockModelOption[] | undefined,
  brand: string,
  model: string,
) {
  const current = model.trim();
  if (!current) return "";
  const canonicalCurrent = foldLabel(formatStockModelLabel(current));
  const match = modelsForBrand(models, brand).find(
    (name) => foldLabel(formatStockModelLabel(name)) === canonicalCurrent,
  );
  return match ?? "";
}

function optionalPositiveNumber(value?: string | number) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function pickParam(
  input: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = input[key];
  return Array.isArray(value) ? value[0] : value;
}

function pickParamList(
  input: Record<string, string | string[] | undefined>,
  key: string,
) {
  const value = input[key];
  const parts = Array.isArray(value) ? value : value ? [value] : [];
  const items: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    for (const item of part.split(",")) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const keyName = trimmed.toLocaleLowerCase("pt-BR");
      if (seen.has(keyName)) continue;
      seen.add(keyName);
      items.push(trimmed.slice(0, 80));
    }
  }
  return items.slice(0, 12);
}

function truthyFlag(value?: string) {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "sim";
}

/** Interpreta query string do estoque (página, API e rolagem infinita). */
export function parseStockFilters(
  input: Record<string, string | string[] | undefined>,
  options?: { page?: number },
): StockFilters {
  return {
    q: pickParam(input, "q"),
    category: pickParam(input, "category"),
    body: normalizeStockBody(pickParam(input, "body")),
    brand: pickParam(input, "brand"),
    model: pickParam(input, "model"),
    transmission: pickParam(input, "transmission"),
    fuel: pickParam(input, "fuel"),
    color: pickParam(input, "color"),
    accessories: pickParamList(input, "accessory"),
    hasInspection: truthyFlag(pickParam(input, "laudo")),
    minPrice: optionalPositiveNumber(pickParam(input, "minPrice")),
    maxPrice: optionalPositiveNumber(pickParam(input, "maxPrice")),
    minYear: optionalPositiveNumber(pickParam(input, "minYear")),
    maxYear: optionalPositiveNumber(pickParam(input, "maxYear")),
    maxKm: optionalPositiveNumber(pickParam(input, "maxKm")),
    sort: pickParam(input, "sort"),
    page: options?.page ?? Math.max(1, Number(pickParam(input, "page")) || 1),
    pageSize: optionalPositiveNumber(pickParam(input, "pageSize")),
  };
}
