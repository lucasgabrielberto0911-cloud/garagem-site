import vendidosRecentesData from "@/data/vendidos-recentes.json";
import { formatBrandName } from "@/lib/format";
import { publicPhotoR2Origin } from "@/lib/public-photo-url";
import { isValidInstaLqip } from "@/lib/vendidos-insta";

export type RecentDeliveryImage = {
  width: number;
  height: number;
  widths: number[];
  base: string;
  lqip: string;
};

export type RecentDeliveryVideo = {
  file: string;
  width: number;
  height: number;
  durationSec: number;
  poster: RecentDeliveryImage;
};

export type RecentDeliveryRawItem = {
  id: string;
  month: string;
  brand: string | null;
  model: string | null;
  year: string | null;
  color: string | null;
  city: string | null;
  art: boolean;
  photo: RecentDeliveryImage | null;
  video: RecentDeliveryVideo | null;
};

export type RecentDeliveriesManifest = {
  videoKeyPrefix: string;
  videosLive: boolean;
  items: RecentDeliveryRawItem[];
};

export type RecentDeliveryCardVideo = {
  src: string;
  posterSrc: string;
  width: number;
  height: number;
  durationSec: number;
};

export type RecentDeliveryCardItem = {
  id: string;
  /** Rótulo completo com ano quando existir (ex.: "Ford EcoSport 2018"). */
  label: string;
  /** Nome curto sem ano (ex.: "Ford EcoSport"). */
  shortLabel: string;
  /** Mês formatado por extenso (ex.: "Novembro de 2026"). */
  monthLabel: string;
  /** Cidade da entrega quando existir (ex.: "João Neiva"). */
  city: string | null;
  /** Legenda curta: "Ford EcoSport · Novembro de 2026" (+ " · João Neiva"). */
  caption: string;
  /** Texto alternativo acessível da imagem. */
  alt: string;
  /** Rótulo acessível do botão de play do vídeo. */
  playLabel: string;
  /** true = arte "Mais uma conquista" (não recebe selo VENDIDO extra). */
  art: boolean;
  /** Imagem do card (foto quando existe; pôster do vídeo quando só há vídeo). */
  image: {
    src: string;
    srcSet: string;
    width: number;
    height: number;
    lqip: string | null;
  };
  /** Preenchido apenas quando `videosLive === true` e o item tem vídeo. */
  video: RecentDeliveryCardVideo | null;
};

export const RECENT_DELIVERIES_PAGE_SIZE = 12;
export const RECENT_DELIVERIES_EAGER_COUNT = 4;
export const RECENT_DELIVERIES_HOME_LIMIT = 8;
export const RECENT_DELIVERIES_HOME_MAX_WIDTH = 480;
export const RECENT_DELIVERIES_FICHA_LIMIT = 4;

/** Larguras reais do card em grade (4 cols desktop, 2 cols mobile). */
export const RECENT_DELIVERIES_GRID_SIZES =
  "(min-width: 1440px) 326px, (min-width: 1024px) 22vw, (min-width: 640px) 45vw, 46vw";

/** Larguras reais do card na faixa horizontal da home (scroll-snap mobile, 4 cols desktop). */
export const RECENT_DELIVERIES_STRIP_SIZES =
  "(min-width: 1440px) 326px, (min-width: 1024px) 22vw, (min-width: 640px) 240px, min(68vw, 240px)";

const MONTHS_PT_BR = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

const BRAND_ALIASES: Record<string, string> = {
  vw: "volkswagen",
  gm: "chevrolet",
  gmchevrolet: "chevrolet",
  chevroletgm: "chevrolet",
  mercedes: "mercedesbenz",
};

/**
 * Pares de dois tokens que identificam um modelo distinto do primeiro token.
 * Garante que "Onix" ≠ "Onix Plus", "Corolla" ≠ "Corolla Cross",
 * "Palio" ≠ "Palio Weekend", "Ka" ≠ "Ka Sedan", etc.
 */
const COMPOUND_DISTINCT_MODELS: Record<string, ReadonlySet<string>> = {
  onix: new Set(["plus", "activ"]),
  corolla: new Set(["cross"]),
  palio: new Set(["weekend"]),
  ka: new Set(["sedan", "plus"]),
  grand: new Set(["siena", "vitara", "cherokee"]),
  c4: new Set(["cactus", "lounge", "pallas", "picasso"]),
  city: new Set(["hatch", "hatchback"]),
  civic: new Set(["si"]),
  fiesta: new Set(["sedan"]),
  santa: new Set(["fe"]),
  land: new Set(["cruiser"]),
};

export function isValidRecentDeliveryLqip(
  value: string | null | undefined,
): value is string {
  return isValidInstaLqip(value);
}

/** Monta o atributo srcset a partir do prefixo e da lista de larguras disponíveis. */
export function buildSrcSet(base: string, widths: readonly number[]): string {
  const uniqueSorted = [...new Set(widths)]
    .filter((w) => Number.isFinite(w) && w > 0)
    .sort((a, b) => a - b);
  return uniqueSorted.map((w) => `${base}-${w}.webp ${w}w`).join(", ");
}

/** Escolhe uma largura intermediária segura para o `src` fallback da imagem. */
export function pickFallbackWidth(widths: readonly number[], preferredMax = 800): number {
  const sorted = [...new Set(widths)]
    .filter((w) => Number.isFinite(w) && w > 0)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return preferredMax;
  const underMax = sorted.filter((w) => w <= preferredMax);
  return underMax.length > 0 ? underMax[underMax.length - 1] : sorted[0];
}

/** Formata "YYYY-MM" para "Novembro de 2026". */
export function formatRecentDeliveryMonth(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) return "";
  const year = match[1];
  const monthIndex = Number(match[2]) - 1;
  const monthName = MONTHS_PT_BR[monthIndex];
  if (!monthName) return "";
  return `${monthName} de ${year}`;
}

/** Nome curto sem ano (ex.: "Ford EcoSport", "Volkswagen", "Veículo entregue"). */
export function formatRecentDeliveryShortLabel(
  item: Pick<RecentDeliveryRawItem, "brand" | "model">,
): string {
  const parts = [item.brand?.trim(), item.model?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "Veículo entregue";
}

/** Rótulo com ano quando presente (ex.: "Ford EcoSport 2018" ou "Ford EcoSport"). */
export function formatRecentDeliveryLabel(
  item: Pick<RecentDeliveryRawItem, "brand" | "model" | "year">,
): string {
  const base = formatRecentDeliveryShortLabel(item);
  const year = item.year?.trim();
  if (!year || base === "Veículo entregue") return base;
  return `${base} ${year}`;
}

/**
 * Legenda curta padronizada:
 * "Ford EcoSport · Novembro de 2026" (+ " · João Neiva" quando houver cidade).
 */
export function formatRecentDeliveryCaption(
  item: Pick<RecentDeliveryRawItem, "brand" | "model" | "month" | "city">,
): string {
  const parts = [
    formatRecentDeliveryShortLabel(item),
    formatRecentDeliveryMonth(item.month),
    item.city?.trim() || null,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** Texto alternativo acessível da foto/pôster da entrega. */
export function formatRecentDeliveryAlt(
  item: Pick<RecentDeliveryRawItem, "brand" | "model" | "year">,
): string {
  const label = formatRecentDeliveryLabel(item);
  if (label === "Veículo entregue") {
    return "Veículo entregue a cliente da Garagem";
  }
  return `${label} entregue a cliente da Garagem`;
}

/** Rótulo acessível do botão de play do vídeo. */
export function formatRecentDeliveryPlayLabel(
  item: Pick<RecentDeliveryRawItem, "brand" | "model">,
): string {
  const shortLabel = formatRecentDeliveryShortLabel(item);
  if (shortLabel === "Veículo entregue") {
    return "Assistir vídeo da entrega";
  }
  return `Assistir vídeo da entrega do ${shortLabel}`;
}

/** Formata duração em segundos para "0:38" ou "1:05". */
export function formatVideoDuration(durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return "";
  const total = Math.round(durationSec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

const SAFE_VIDEO_FILE_PATTERN = /^[a-z0-9][a-z0-9._-]*\.mp4$/i;
const SAFE_VIDEO_PREFIX_SEGMENT = /^[a-z0-9][a-z0-9._-]*$/i;

/**
 * Monta a URL pública do vídeo no Cloudflare R2 (resolvida no servidor).
 * Valida `file` (`/^[a-z0-9][a-z0-9._-]*\.mp4$/i`, sem `..` nem barra) e `videoKeyPrefix`.
 * Retorna `null` se qualquer parte for inválida (o item é exibido sem vídeo).
 */
export function buildRecentDeliveryVideoUrl(
  videoKeyPrefix: string,
  file: string,
  r2Origin: string = publicPhotoR2Origin(),
): string | null {
  if (
    typeof file !== "string" ||
    file.includes("..") ||
    file.includes("/") ||
    file.includes("\\") ||
    !SAFE_VIDEO_FILE_PATTERN.test(file)
  ) {
    return null;
  }

  if (
    typeof videoKeyPrefix !== "string" ||
    videoKeyPrefix.includes("..") ||
    videoKeyPrefix.includes("\\")
  ) {
    return null;
  }

  const trimmedPrefix = videoKeyPrefix.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmedPrefix) return null;

  const prefixSegments = trimmedPrefix.split("/");
  if (
    prefixSegments.some(
      (segment) =>
        !segment ||
        segment.includes("..") ||
        !SAFE_VIDEO_PREFIX_SEGMENT.test(segment),
    )
  ) {
    return null;
  }

  const cleanOrigin = r2Origin.trim().replace(/\/+$/, "");
  if (!cleanOrigin) return null;
  try {
    const parsed = new URL(cleanOrigin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
  } catch {
    return null;
  }

  return `${cleanOrigin}/${prefixSegments.join("/")}/${encodeURIComponent(file)}`;
}

/**
 * Override exclusivo para a suíte E2E local (`E2E_TEST=1`), lido apenas no servidor.
 * Fora de `E2E_TEST=1` (produção, preview da Vercel, dev e unit tests) retorna sempre `false`.
 * Pode ser desligado explicitamente em E2E com `E2E_RECENT_DELIVERIES_VIDEOS_LIVE=0`.
 */
export function isE2eVideosLiveOverrideEnabled(): boolean {
  if (process.env.E2E_TEST !== "1") return false;
  if (process.env.VERCEL === "1") return false;
  if (process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE === "0") return false;
  return true;
}

function stripDiacriticsLower(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Normaliza marca para chave compacta (minúsculas, sem acento/pontuação/espaços). */
export function normalizeDeliveryBrand(brand: string | null | undefined): string | null {
  if (!brand?.trim()) return null;
  const canonical = formatBrandName(brand);
  const compact = stripDiacriticsLower(canonical).replace(/[^a-z0-9]/g, "");
  if (!compact) return null;
  return BRAND_ALIASES[compact] ?? compact;
}

/**
 * Normaliza o modelo para comparação entre entregas e fichas do estoque.
 * - Unifica grafias com/sem hífen ou espaço ("HR-V" = "HRV", "EcoSport" = "Eco Sport").
 * - Mantém distinção entre submodelos ("HB20" ≠ "HB20S" ≠ "HB20X", "Onix" ≠ "Onix Plus").
 * - Ignora sufixos de versão/motor ("Corolla XEi 2.0" → "corolla", "Fox MSI" → "fox").
 */
export function normalizeDeliveryModel(
  model: string | null | undefined,
  brand?: string | null,
): string | null {
  if (!model?.trim()) return null;
  let folded = stripDiacriticsLower(model);

  // Unifica modelos com hífen/espaço variável antes de tokenizar.
  folded = folded
    .replace(/\bhr[\s-]*v\b/g, " hrv ")
    .replace(/\bcr[\s-]*v\b/g, " crv ")
    .replace(/\bwr[\s-]*v\b/g, " wrv ")
    .replace(/\bt[\s-]*cross\b/g, " tcross ")
    .replace(/\beco[\s-]*sport\b/g, " ecosport ")
    .replace(/\bair[\s-]*cross\b/g, " aircross ")
    .replace(/\bcross[\s-]*fox\b/g, " crossfox ")
    .replace(/\bspace[\s-]*fox\b/g, " spacefox ")
    .replace(/\bhb[\s-]*20[\s-]*s\b/g, " hb20s ")
    .replace(/\bhb[\s-]*20[\s-]*x\b/g, " hb20x ")
    .replace(/\bhb[\s-]*20\b/g, " hb20 ")
    .replace(/\bka\s*\+/g, " ka plus ");

  const tokens = folded
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return null;

  // Remove prefixo redundante da marca quando o cadastro repete a marca no campo model.
  const normBrand = normalizeDeliveryBrand(brand);
  if (normBrand && tokens.length > 1 && tokens[0] === normBrand) {
    tokens.shift();
  }

  const first = tokens[0];
  const second = tokens[1];
  const compoundSeconds = COMPOUND_DISTINCT_MODELS[first];
  if (second && compoundSeconds?.has(second)) {
    return `${first}${second}`;
  }

  return first;
}

/** Chave normalizada `marca:modelo` para casamento exato por modelo. */
export function normalizeDeliveryVehicleKey(
  brand: string | null | undefined,
  model: string | null | undefined,
): string | null {
  const normBrand = normalizeDeliveryBrand(brand);
  const normModel = normalizeDeliveryModel(model, brand);
  if (!normBrand || !normModel) return null;
  return `${normBrand}:${normModel}`;
}

/** Verifica se uma entrega recente casa com a marca e o modelo de um veículo da ficha. */
export function matchesRecentDeliveryModel(
  delivery: Pick<RecentDeliveryRawItem, "brand" | "model">,
  vehicle: { brand: string | null | undefined; model: string | null | undefined },
): boolean {
  // Item sem modelo confirmado nunca casa com ficha de modelo.
  if (!delivery.model?.trim()) return false;
  const deliveryKey = normalizeDeliveryVehicleKey(delivery.brand, delivery.model);
  const vehicleKey = normalizeDeliveryVehicleKey(vehicle.brand, vehicle.model);
  if (!deliveryKey || !vehicleKey) return false;
  return deliveryKey === vehicleKey;
}

/** Lê o manifesto estático versionado no repositório. */
export function getRecentDeliveriesManifest(): RecentDeliveriesManifest {
  return vendidosRecentesData as RecentDeliveriesManifest;
}

/** Resolve um item cru do manifesto para o formato pronto enviado ao cliente. */
export function resolveRecentDeliveryItem(
  item: RecentDeliveryRawItem,
  options: {
    videosLive: boolean;
    videoKeyPrefix: string;
    r2Origin?: string;
    omitLqip?: boolean;
    maxWidth?: number;
  },
): RecentDeliveryCardItem | null {
  const visual = item.photo ?? item.video?.poster ?? null;
  if (!visual) return null;

  const sortedWidths = [...new Set(visual.widths)]
    .filter((w) => Number.isFinite(w) && w > 0)
    .sort((a, b) => a - b);
  const maxWidth =
    typeof options.maxWidth === "number" &&
    Number.isFinite(options.maxWidth) &&
    options.maxWidth > 0
      ? options.maxWidth
      : undefined;
  const cappedWidths = maxWidth
    ? sortedWidths.filter((w) => w <= maxWidth)
    : sortedWidths;
  const effectiveWidths =
    cappedWidths.length > 0
      ? cappedWidths
      : sortedWidths.length > 0
        ? [sortedWidths[0]]
        : visual.widths;

  const fallbackWidth = pickFallbackWidth(effectiveWidths, maxWidth ?? 800);
  const src = `${visual.base}-${fallbackWidth}.webp`;
  const srcSet = buildSrcSet(visual.base, effectiveWidths);
  const lqip =
    !options.omitLqip && isValidRecentDeliveryLqip(visual.lqip)
      ? visual.lqip
      : null;

  let video: RecentDeliveryCardVideo | null = null;
  if (options.videosLive && item.video) {
    const videoSrc = buildRecentDeliveryVideoUrl(
      options.videoKeyPrefix,
      item.video.file,
      options.r2Origin,
    );
    if (videoSrc) {
      const posterWidth = pickFallbackWidth(item.video.poster.widths, 720);
      video = {
        src: videoSrc,
        posterSrc: `${item.video.poster.base}-${posterWidth}.webp`,
        width: item.video.width,
        height: item.video.height,
        durationSec: item.video.durationSec,
      };
    }
  }

  return {
    id: item.id,
    label: formatRecentDeliveryLabel(item),
    shortLabel: formatRecentDeliveryShortLabel(item),
    monthLabel: formatRecentDeliveryMonth(item.month),
    city: item.city?.trim() || null,
    caption: formatRecentDeliveryCaption(item),
    alt: formatRecentDeliveryAlt(item),
    playLabel: formatRecentDeliveryPlayLabel(item),
    art: Boolean(item.art),
    image: {
      src,
      srcSet,
      width: visual.width,
      height: visual.height,
      lqip,
    },
    video,
  };
}

/** Retorna entregas recentes já resolvidas (da mais recente para a mais antiga). */
export function getRecentDeliveries(options?: {
  limit?: number;
  eagerCount?: number;
  maxWidth?: number;
  manifest?: RecentDeliveriesManifest;
  r2Origin?: string;
}): RecentDeliveryCardItem[] {
  const manifest = options?.manifest ?? getRecentDeliveriesManifest();
  const videosLive =
    manifest.videosLive ||
    (options?.manifest ? false : isE2eVideosLiveOverrideEnabled());
  const r2Origin = options?.r2Origin ?? publicPhotoR2Origin();
  const eagerCount = Math.max(0, Math.trunc(options?.eagerCount ?? 0));
  const rawItems =
    typeof options?.limit === "number"
      ? manifest.items.slice(0, Math.max(0, Math.trunc(options.limit)))
      : manifest.items;

  const resolved: RecentDeliveryCardItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const card = resolveRecentDeliveryItem(rawItems[i], {
      videosLive,
      videoKeyPrefix: manifest.videoKeyPrefix,
      r2Origin,
      omitLqip: i < eagerCount,
      maxWidth: options?.maxWidth,
    });
    if (card) resolved.push(card);
  }
  return resolved;
}

/** Retorna até `limit` entregas recentes do mesmo modelo de um veículo da ficha. */
export function getRecentDeliveriesForVehicle(
  vehicle: { brand: string | null | undefined; model: string | null | undefined },
  options?: {
    limit?: number;
    manifest?: RecentDeliveriesManifest;
    r2Origin?: string;
  },
): RecentDeliveryCardItem[] {
  const manifest = options?.manifest ?? getRecentDeliveriesManifest();
  const videosLive =
    manifest.videosLive ||
    (options?.manifest ? false : isE2eVideosLiveOverrideEnabled());
  const r2Origin = options?.r2Origin ?? publicPhotoR2Origin();
  const limit = Math.max(
    0,
    Math.trunc(options?.limit ?? RECENT_DELIVERIES_FICHA_LIMIT),
  );
  if (limit === 0) return [];

  const matched: RecentDeliveryCardItem[] = [];
  for (const raw of manifest.items) {
    if (!matchesRecentDeliveryModel(raw, vehicle)) continue;
    const card = resolveRecentDeliveryItem(raw, {
      videosLive,
      videoKeyPrefix: manifest.videoKeyPrefix,
      r2Origin,
    });
    if (card) matched.push(card);
    if (matched.length >= limit) break;
  }
  return matched;
}

/** Mensagem acessível para região aria-live="polite" após carregar mais entregas. */
export function formatRecentDeliveriesLoadedAnnouncement(added: number): string {
  const safeAdded = Math.max(0, Math.trunc(added));
  if (safeAdded === 0) return "";
  if (safeAdded === 1) return "Mais 1 entrega recente carregada";
  return `Mais ${safeAdded} entregas recentes carregadas`;
}
