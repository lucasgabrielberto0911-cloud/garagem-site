import { cache } from "react";
import { unstable_cache } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  PHOTO_R2_ORIGIN,
  PHOTO_STORAGE_ORIGIN,
  isPublicPhotoBlob,
  publicPhotoR2Origin,
  validPublicPhotoKey,
} from "@/lib/public-photo-url";
import { resolveSiteLinks, type SiteLink } from "@/lib/site-links";
import {
  FAQ_ITEMS,
  isFaqAnswerReady,
  parseFaqItems,
  publishedFaqItems,
  type FaqItem,
} from "@/lib/faq";
import {
  DEFAULT_GOOGLE_REVIEWS,
  type GoogleReviews,
} from "@/lib/google-reviews";
import {
  DEFAULT_VEHICLE_CONDITIONS,
  STORE_INSPECTION_BODY,
  STORE_WARRANTY,
  neutralizeVehicleCopy,
  isLegacyStoreInspectionCopy,
  isLegacyStoreWarrantyCopy,
  isPlaceholderCopy,
  publicStoreInspectionText,
  publishedConditionItems,
  type ConditionItem,
  type VehicleConditionsContent,
} from "@/lib/vehicle-conditions";

export type SiteContent = {
  google: GoogleReviews;
  faqItems: FaqItem[];
  conditions: VehicleConditionsContent;
  /** Foto original do sócio na Sobre. Vazio = seção sem retrato. */
  founderPhotoUrl: string | null;
  /** Botões da página /links (já com o padrão aplicado quando nada foi salvo). */
  links: SiteLink[];
};

const FOUNDER_PHOTO_BRANDING_MAX_LENGTH = 300;
const FOUNDER_PHOTO_URL_MAX_LENGTH = 500;
const FOUNDER_PHOTO_OBJECT_PREFIX = "/storage/v1/object/public/veiculos/";

export function parseFounderPhotoUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.includes("..") || value.includes("\\")) return null;
  if (value.startsWith("/branding/")) {
    return value.length <= FOUNDER_PHOTO_BRANDING_MAX_LENGTH ? value : null;
  }
  if (value.length > FOUNDER_PHOTO_URL_MAX_LENGTH) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password || url.search || url.hash || url.port) {
      return null;
    }

    const r2Origins = new Set([PHOTO_R2_ORIGIN, publicPhotoR2Origin()]);
    if (r2Origins.has(url.origin)) {
      const parts = url.pathname.slice(1).split("/").map(decodeURIComponent);
      return validPublicPhotoKey(parts) ? `${url.origin}/${parts.join("/")}` : null;
    }

    if (isPublicPhotoBlob(value)) {
      return url.toString();
    }

    if (
      url.origin === PHOTO_STORAGE_ORIGIN &&
      url.pathname.startsWith(FOUNDER_PHOTO_OBJECT_PREFIX)
    ) {
      const parts = url.pathname
        .slice(FOUNDER_PHOTO_OBJECT_PREFIX.length)
        .split("/")
        .map(decodeURIComponent);
      return validPublicPhotoKey(parts)
        ? `${PHOTO_STORAGE_ORIGIN}${FOUNDER_PHOTO_OBJECT_PREFIX}${parts.join("/")}`
        : null;
    }
  } catch {
    return null;
  }
  return null;
}

const EMPTY_SITE_CONTENT: SiteContent = {
  google: DEFAULT_GOOGLE_REVIEWS,
  faqItems: FAQ_ITEMS,
  conditions: DEFAULT_VEHICLE_CONDITIONS,
  founderPhotoUrl: null,
  links: resolveSiteLinks(null),
};

const SITE_CONTENT_SELECT = {
  googleRating: true,
  googleReviewCount: true,
  googleProfileUrl: true,
  faqJson: true,
  conditionsTitle: true,
  conditionsIntro: true,
  conditionsJson: true,
} as const;

function parseGoogle(
  rating: number | null | undefined,
  reviewCount: number | null | undefined,
  profileUrl: string | null | undefined,
): GoogleReviews {
  const safeRating = Number(rating);
  const safeCount = Number(reviewCount);
  return {
    rating:
      Number.isFinite(safeRating) && safeRating > 0
        ? Math.min(5, Math.round(safeRating * 10) / 10)
        : 0,
    reviewCount:
      Number.isFinite(safeCount) && safeCount > 0 ? Math.floor(safeCount) : 0,
    profileUrl: (profileUrl ?? "").trim(),
  };
}

function fallbackIfPlaceholder(value: string, fallback: string) {
  const trimmed = value.trim();
  if (!trimmed || isPlaceholderCopy(trimmed)) return fallback;
  return trimmed;
}

/** Texto antigo do painel que apresentava a checagem interna como documento oficial. */
function soundsLikeOfficialReport(text: string) {
  return /laudo|cautelar/i.test(text);
}

function conditionFallback(item: ConditionItem) {
  const label = item.label.toLocaleLowerCase("pt-BR");
  const direct = DEFAULT_VEHICLE_CONDITIONS.items.find(
    (defaultItem) => defaultItem.label.toLocaleLowerCase("pt-BR") === label,
  );
  if (direct) return direct;
  if (label === "vistoria" || soundsLikeOfficialReport(item.label)) {
    return DEFAULT_VEHICLE_CONDITIONS.items.find(
      (defaultItem) => defaultItem.label === "Vistoria da loja",
    );
  }
  return undefined;
}

export function mergeConditions(
  title: string | null | undefined,
  intro: string | null | undefined,
  raw: unknown,
): VehicleConditionsContent {
  const items = parseConditionItems(raw);
  const mergedItems = (items ?? DEFAULT_VEHICLE_CONDITIONS.items).map((item) => {
    const fallback = conditionFallback(item);
    if (!fallback || isPlaceholderCopy(fallback.text)) return item;
    const official =
      soundsLikeOfficialReport(item.text) ||
      soundsLikeOfficialReport(item.label);
    if (fallback.label === "Vistoria da loja" || item.label.toLocaleLowerCase("pt-BR") === "vistoria") {
      return {
        label: "Vistoria da loja",
        text: official
          ? STORE_INSPECTION_BODY
          : publicStoreInspectionText(fallbackIfPlaceholder(item.text, fallback.text)),
      };
    }
    return {
      ...item,
      text: neutralizeVehicleCopy(fallbackIfPlaceholder(item.text, fallback.text)),
    };
  });

  const introText = isLegacyStoreWarrantyCopy(intro) ? "" : (intro ?? "");

  return {
    title: neutralizeVehicleCopy(fallbackIfPlaceholder(title ?? "", DEFAULT_VEHICLE_CONDITIONS.title)),
    intro: neutralizeVehicleCopy(fallbackIfPlaceholder(introText, DEFAULT_VEHICLE_CONDITIONS.intro)),
    items: mergedItems,
  };
}

/** Se o painel ainda tiver PREENCHER, usa o texto-base já preenchido (ex.: garantia). */
export function mergeFaqItems(items: FaqItem[]): FaqItem[] {
  return items.map((item) => {
    const fallback = FAQ_ITEMS.find(
      (defaultItem) => defaultItem.question === item.question,
    );
    const legacyWarranty = isLegacyStoreWarrantyCopy(item.answer);
    if (
      fallback &&
      isFaqAnswerReady(fallback.answer) &&
      (legacyWarranty ||
        soundsLikeOfficialReport(item.answer) ||
        /documento oficial/i.test(item.answer) ||
        isLegacyStoreInspectionCopy(item.answer))
    ) {
      return { ...item, answer: fallback.answer };
    }
    if (legacyWarranty) {
      return { ...item, answer: STORE_WARRANTY.body };
    }
    if (isFaqAnswerReady(item.answer)) return item;
    if (fallback && isFaqAnswerReady(fallback.answer)) {
      return { ...item, answer: fallback.answer };
    }
    return item;
  });
}

export function parseConditionItems(raw: unknown): ConditionItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: ConditionItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const label = typeof row.label === "string" ? row.label.trim() : "";
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!label && !text) continue;
    items.push({
      label: (label || "Item").slice(0, 80),
      text: text.slice(0, 500),
    });
  }
  return items.length > 0 ? items : null;
}

type BaseSiteRow = Prisma.SiteSettingsGetPayload<{
  select: typeof SITE_CONTENT_SELECT;
}>;

type OptionalSiteColumns = {
  founderPhotoUrl?: string | null;
  linksJson?: unknown;
};

async function loadSiteSettingsRow() {
  // Colunas novas: o painel funciona antes da migration, tentando do mais
  // completo para o mais antigo.
  const optionalSelects = [
    { founderPhotoUrl: true, linksJson: true },
    { founderPhotoUrl: true },
    {},
  ] as const;
  let lastError: unknown;
  for (const optional of optionalSelects) {
    try {
      return (await prisma.siteSettings.findUnique({
        where: { id: "default" },
        select: { ...SITE_CONTENT_SELECT, ...optional },
      })) as
        | (BaseSiteRow & OptionalSiteColumns)
        | null;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const loadSiteContentCached = unstable_cache(
  async (): Promise<SiteContent> => {
    const row = await loadSiteSettingsRow();

    if (!row) {
      return EMPTY_SITE_CONTENT;
    }

    return {
      google: parseGoogle(
        row.googleRating,
        row.googleReviewCount,
        row.googleProfileUrl,
      ),
      faqItems: mergeFaqItems(parseFaqItems(row.faqJson) ?? FAQ_ITEMS),
      conditions: mergeConditions(
        row.conditionsTitle,
        row.conditionsIntro,
        row.conditionsJson,
      ),
      founderPhotoUrl: parseFounderPhotoUrl(row.founderPhotoUrl ?? null),
      links: resolveSiteLinks(row.linksJson),
    };
  },
  ["public-site-content-v7"],
  // Mesmo piso do site-settings: FAQ, avaliações e condições entram no layout.
  { revalidate: 3600, tags: ["site-settings"] },
);

export const getSiteContent = cache(async (): Promise<SiteContent> => {
  try {
    return await loadSiteContentCached();
  } catch (error) {
    console.error("[site-content] falha ao ler conteúdo do site:", error);
    return EMPTY_SITE_CONTENT;
  }
});

export const getGoogleReviews = cache(async () => {
  const content = await getSiteContent();
  return content.google;
});

export const getPublishedFaq = cache(async () => {
  const content = await getSiteContent();
  return publishedFaqItems(content.faqItems);
});

export const getVehicleConditions = cache(async () => {
  const content = await getSiteContent();
  return content.conditions;
});

export function publishedConditions(content: VehicleConditionsContent) {
  return {
    title: content.title,
    intro: content.intro,
    items: publishedConditionItems(content.items),
  };
}
