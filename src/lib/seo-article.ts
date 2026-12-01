import { absoluteUrl, pageCanonicalPath } from "@/lib/seo";
import { site } from "@/lib/site";

/** Logo público já publicado no AutoDealer (`localBusinessJsonLd`). */
export const ARTICLE_PUBLISHER_LOGO_PATH = "/icons/icon-512.png";
export const ARTICLE_PUBLISHER_LOGO_SIZE = 512;

export type ArticleJsonLdInput = {
  headline: string;
  description: string;
  path: string;
  /** Apenas data ISO real presente no conteúdo; omitir se não houver. */
  datePublished?: string | null;
  /** Apenas data ISO real presente no conteúdo; omitir se não houver. */
  dateModified?: string | null;
  publisherName?: string;
};

export type ArticleOrganizationJsonLd = {
  "@type": "Organization";
  "@id": string;
  name: string;
  url: string;
};

export type ArticlePublisherJsonLd = ArticleOrganizationJsonLd & {
  logo: {
    "@type": "ImageObject";
    url: string;
    width: number;
    height: number;
  };
};

export type ArticleJsonLd = {
  "@context": "https://schema.org";
  "@type": "Article";
  "@id": string;
  mainEntityOfPage: {
    "@type": "WebPage";
    "@id": string;
  };
  isPartOf: {
    "@id": string;
  };
  headline: string;
  description: string;
  url: string;
  inLanguage: "pt-BR";
  author: ArticleOrganizationJsonLd;
  publisher: ArticlePublisherJsonLd;
  datePublished?: string;
  dateModified?: string;
};

const CURRENCY_PRICE_TOKEN = /R\$\s*\d[\d.,]*/gi;
const INSTALLMENT_TOKEN =
  /\b(?:parcelad[oa]s?|parcelas?|parcelamento)\b|\b\d{1,3}\s*x\s*(?:de\s*R?\$?\s*[\d.,]+|sem\s+juros|no\s+cart[aã]o)|\b\d{1,3}\s*x\b(?!\s*\d)|\bentrada\s*(?:de\s*R?\$?\s*[\d.,]+\s*)?\+\s*\d{1,3}\s*x\b/gi;
const FORBIDDEN_SENTENCE_PATTERN =
  /R\$\s*\d|\b(?:parcelad[oa]s?|parcelas?|parcelamento)\b|\b\d{1,3}\s*x\b(?!\s*\d)|\bentrada\s*(?:de\s*R?\$?\s*[\d.,]+\s*)?\+\s*\d{1,3}\s*x\b/i;

const BRAZIL_PLATE_TOKEN = /\b[A-Z]{3}[-\s]?(?:\d{4}|\d[A-Z]\d{2})\b/gi;
const VIN_CHASSIS_TOKEN =
  /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/gi;
const RENAVAM_DIGITS_TOKEN = /\b\d{9,11}\b/g;
const CPF_TOKEN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const PHONE_TOKEN =
  /(?:\+?55[\s.-]?)?(?:\(\d{2}\)|\b\d{2}\b)[\s.-]*9?\d{4}[\s.-]\d{4}\b|\b9\d{4}[-\s]\d{4}\b|\b55\d{10,11}\b/g;
const EMAIL_TOKEN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const ISO_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function stripSensitiveTokens(value: string): string {
  return value
    .replace(CPF_TOKEN, "")
    .replace(EMAIL_TOKEN, "")
    .replace(PHONE_TOKEN, "")
    .replace(BRAZIL_PLATE_TOKEN, "")
    .replace(VIN_CHASSIS_TOKEN, "")
    .replace(RENAVAM_DIGITS_TOKEN, "");
}

function cleanPunctuation(value: string): string {
  return collapseWhitespace(value)
    .replace(/\s+([.,;!?])/g, "$1")
    .replace(/^[\s.,;:–—-]+/, "")
    .trim();
}

/** Remove preço, parcela e dados sensíveis de textos editoriais no JSON-LD. */
export function sanitizeArticleHeadline(raw: string): string {
  return cleanPunctuation(
    stripSensitiveTokens(raw)
      .replace(CURRENCY_PRICE_TOKEN, "")
      .replace(INSTALLMENT_TOKEN, ""),
  );
}

/** Remove frases com preço/parcela e tokens sensíveis da descrição no JSON-LD. */
export function sanitizeArticleDescription(raw: string): string {
  const sentences = raw
    .split(/\r?\n/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((segment) => stripSensitiveTokens(segment).trim())
    .filter(
      (segment) => segment.length > 0 && !FORBIDDEN_SENTENCE_PATTERN.test(segment),
    );
  return cleanPunctuation(sentences.join(" "));
}

function parseIsoDate(value?: string | null): string | undefined {
  const trimmed = (value ?? "").trim();
  if (!trimmed || !ISO_DATE_PATTERN.test(trimmed)) return undefined;
  const [yearStr, monthStr, dayStr] = trimmed.slice(0, 10).split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return undefined;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? undefined : trimmed;
}

/**
 * JSON-LD `Article` para guias editoriais (`/guia/[slug]` e `/guias/[slug]`).
 * Não inventa datas e não inclui preço, parcela nem dados de cliente.
 */
export function articleJsonLd(input: ArticleJsonLdInput): ArticleJsonLd {
  const canonicalPath = pageCanonicalPath(input.path);
  const url = absoluteUrl(canonicalPath);
  const storeName = collapseWhitespace(input.publisherName ?? site.name) || site.name;
  const datePublished = parseIsoDate(input.datePublished);
  const dateModified = parseIsoDate(input.dateModified);

  const organization: ArticleOrganizationJsonLd = {
    "@type": "Organization",
    "@id": absoluteUrl("/#loja"),
    name: storeName,
    url: absoluteUrl("/"),
  };

  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": absoluteUrl(`${canonicalPath}#artigo`),
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    isPartOf: {
      "@id": absoluteUrl("/#website"),
    },
    headline: sanitizeArticleHeadline(input.headline),
    description: sanitizeArticleDescription(input.description),
    url,
    inLanguage: "pt-BR",
    author: organization,
    publisher: {
      ...organization,
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl(ARTICLE_PUBLISHER_LOGO_PATH),
        width: ARTICLE_PUBLISHER_LOGO_SIZE,
        height: ARTICLE_PUBLISHER_LOGO_SIZE,
      },
    },
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
  };
}
