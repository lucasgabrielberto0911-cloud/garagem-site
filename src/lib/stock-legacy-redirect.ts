import { KNOWN_BRAND_KEYS, brandKey, formatBrandName } from "./format";
import { stockLandingSlug, vehicleModelLandingPath } from "./stock-landings";

const MAX_PARAM_LENGTH = 60;
const MAX_SLUG_TOKENS = 6;
const ALLOWED_VALUE_RE = /^[\p{L}\p{N}\s\-_.']+$/u;
const IGNORED_PLACEHOLDER_SLUGS = new Set([
  "todas",
  "todos",
  "all",
  "qualquer",
  "nenhum",
  "nenhuma",
  "null",
  "undefined",
  "none",
  "any",
]);

function pickQueryParam(
  searchParams: URLSearchParams,
  keys: readonly string[],
): string | null {
  const lowered = new Map<string, string[]>();
  for (const [key, value] of searchParams.entries()) {
    const normalizedKey = key.toLowerCase();
    const list = lowered.get(normalizedKey);
    if (list) {
      list.push(value);
    } else {
      lowered.set(normalizedKey, [value]);
    }
  }

  for (const key of keys) {
    const values = lowered.get(key);
    if (!values) continue;
    for (const raw of values) {
      const trimmed = raw.trim().replace(/\s+/g, " ");
      if (trimmed) return trimmed;
    }
  }
  return null;
}

function cleanQueryValue(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed || trimmed.length > MAX_PARAM_LENGTH) return null;
  if (trimmed.includes("..") || !ALLOWED_VALUE_RE.test(trimmed)) return null;

  const slug = stockLandingSlug(trimmed);
  if (!slug || IGNORED_PLACEHOLDER_SLUGS.has(slug)) return null;
  if (slug.split("-").length > MAX_SLUG_TOKENS) return null;

  return trimmed;
}

function isValidBrandSlug(slug: string): boolean {
  return slug.length >= 2 && /[a-z]/.test(slug);
}

function splitKnownBrandPrefix(value: string): {
  brand: string;
  rest: string;
} | null {
  const tokens = stockLandingSlug(value).split("-").filter(Boolean);
  if (tokens.length === 0) return null;

  if (tokens.length >= 2) {
    for (const pair of [`${tokens[0]} ${tokens[1]}`, `${tokens[0]}-${tokens[1]}`]) {
      if (KNOWN_BRAND_KEYS.has(pair)) {
        return {
          brand: formatBrandName(pair),
          rest: tokens.slice(2).join(" "),
        };
      }
    }
  }

  const first = tokens[0];
  if (KNOWN_BRAND_KEYS.has(first)) {
    return {
      brand: formatBrandName(first),
      rest: tokens.slice(1).join(" "),
    };
  }

  return null;
}

function stripLeadingBrand(brand: string, modelValue: string): string {
  const split = splitKnownBrandPrefix(modelValue);
  if (split && brandKey(split.brand) === brandKey(brand)) {
    return split.rest;
  }

  const brandSlug = stockLandingSlug(brand);
  const modelSlug = stockLandingSlug(modelValue);
  if (!brandSlug || !modelSlug) return "";
  if (modelSlug === brandSlug) return "";
  if (modelSlug.startsWith(`${brandSlug}-`)) {
    return modelSlug.slice(brandSlug.length + 1).replace(/-/g, " ");
  }

  return modelValue;
}

function brandLandingPath(brand: string): string | null {
  const formatted = formatBrandName(brand);
  const slug = stockLandingSlug(formatted);
  if (!isValidBrandSlug(slug)) return null;
  return `/marca/${slug}`;
}

/**
 * Decide o redirecionamento permanente (308) de buscas antigas em `/estoque`
 * (`?marca=`, `?brand=`, `?modelo=`, `?model=`) para as landings `/marca/[slug]`
 * ou `/modelo/[slug]`, sem consultar banco nem inventar marca/modelo.
 *
 * Retorna `null` quando a rota não for exatamente `/estoque` ou quando não
 * houver marca/modelo válidos na query string.
 */
export function resolveStockLegacyRedirect(
  pathname: string,
  searchParams: URLSearchParams,
): string | null {
  if (pathname !== "/estoque") return null;

  const rawBrand = cleanQueryValue(pickQueryParam(searchParams, ["marca", "brand"]));
  const rawModel = cleanQueryValue(pickQueryParam(searchParams, ["modelo", "model"]));

  if (!rawBrand && !rawModel) return null;

  if (rawBrand) {
    const brandSplit = splitKnownBrandPrefix(rawBrand);
    const resolvedBrand = brandSplit ? brandSplit.brand : formatBrandName(rawBrand);
    const resolvedBrandSlug = stockLandingSlug(resolvedBrand);

    if (!isValidBrandSlug(resolvedBrandSlug)) {
      return resolveModelOnly(rawModel);
    }

    if (rawModel) {
      const cleanModel = stripLeadingBrand(resolvedBrand, rawModel);
      if (cleanModel) {
        const modelPath = vehicleModelLandingPath({
          brand: resolvedBrand,
          model: cleanModel,
        });
        if (modelPath) return modelPath;
      }
      return brandLandingPath(resolvedBrand);
    }

    if (brandSplit?.rest) {
      const modelPath = vehicleModelLandingPath({
        brand: brandSplit.brand,
        model: brandSplit.rest,
      });
      if (modelPath) return modelPath;
    }

    return brandLandingPath(resolvedBrand);
  }

  return resolveModelOnly(rawModel);
}

function resolveModelOnly(rawModel: string | null): string | null {
  if (!rawModel) return null;
  const split = splitKnownBrandPrefix(rawModel);
  if (!split || !split.rest) return null;
  return vehicleModelLandingPath({
    brand: split.brand,
    model: split.rest,
  });
}
