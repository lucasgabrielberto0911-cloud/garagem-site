/**
 * Pipeline único de exibição do anúncio.
 *
 * Versão (texto FIPE), câmbio, WhatsApp e schema.org passam por aqui para
 * não divergir — ex.: HR-V "Automático" na versão e "Manual" no campo.
 */

import {
  brandKey,
  formatCurrencyBRL,
  formatModelName,
  formatNumberBR,
  formatVehicleLabel,
} from "@/lib/format";
import {
  formatCustomerVehicleWhatsAppText,
  site,
  type CustomerWhatsAppVehicleIntent,
} from "@/lib/site";
import {
  withHotLeadAlsoViewed,
  type HotLeadCarInput,
  type HotLeadViewedCar,
} from "@/lib/hot-lead";
import { vehiclePath } from "@/lib/vehicle-slug";
import { sanitizeAccessory } from "@/lib/vehicle-accessories";
import { isSoldOrAwaitingDelivery } from "@/lib/public-stock";

export const MAX_DESTAQUE_BADGES = 3;

export type GearKind =
  | "automatico"
  | "manual"
  | "cvt"
  | "automatizado"
  | "semi";

/**
 * Rótulo público de câmbio.
 *
 * Regra de negócio: o comprador vê apenas "Manual" ou "Automático".
 * CVT, Automatizado e Semi-automático são tratados como Automático
 * em cards, fichas, filtros e assistente.
 */
const GEAR_LABEL: Record<GearKind, string> = {
  automatico: "Automático",
  manual: "Manual",
  cvt: "Automático",
  automatizado: "Automático",
  semi: "Automático",
};

export function collapseWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function foldToken(value: string) {
  return brandKey(value).replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

function tokensOf(value: string) {
  return foldToken(value)
    .split(" ")
    .filter(Boolean);
}

/** Automatico / AUTOMATICO / mecanico → forma acentuada em PT-BR. */
export function applyPtAccents(value: string) {
  return collapseWhitespace(value)
    .replace(/semi[\s-]*automatico/gi, (match) =>
      preserveCap(match, "semi-automático"),
    )
    .replace(/automatico/gi, (match) => preserveCap(match, "automático"))
    .replace(/mecanico/gi, (match) => preserveCap(match, "mecânico"))
    .replace(/hidraulic([oa])/gi, (match, ending: string) =>
      preserveCap(match, `hidráulic${ending.toLowerCase()}`),
    )
    .replace(/eletronic([oa])/gi, (match, ending: string) =>
      preserveCap(match, `eletrônic${ending.toLowerCase()}`),
    );
}

function preserveCap(original: string, replacement: string) {
  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toLocaleUpperCase("pt-BR");
  }
  if (original.charAt(0) === original.charAt(0).toUpperCase()) {
    return replacement.charAt(0).toLocaleUpperCase("pt-BR") + replacement.slice(1);
  }
  return replacement;
}

export function formatTransmissionLabel(value: string) {
  const trimmed = applyPtAccents(collapseWhitespace(value));
  if (!trimmed) return "";
  const kind = inferGearFromText(trimmed);
  if (kind) return GEAR_LABEL[kind];
  return formatModelName(trimmed);
}

/** Grafia canônica de combustível compartilhada entre card e ficha pública. */
export function formatFuelLabel(value: string | null | undefined): string {
  const trimmed = collapseWhitespace(value ?? "");
  if (!trimmed) return "";
  const folded = foldToken(trimmed);
  if (
    folded === "flex" ||
    folded === "flexone" ||
    folded === "bicombustivel" ||
    folded === "bi combustivel" ||
    folded === "alcool gasolina" ||
    folded === "gasolina alcool" ||
    folded === "gasolina etanol" ||
    folded === "etanol gasolina"
  ) {
    return "Flex";
  }
  if (folded === "gasolina") return "Gasolina";
  if (folded === "etanol" || folded === "alcool") return "Etanol";
  if (folded === "diesel") return "Diesel";
  if (folded === "eletrico" || folded === "eletrica" || folded === "100 eletrico") {
    return "Elétrico";
  }
  if (folded === "hibrido" || folded === "hibrida") return "Híbrido";
  if (folded === "gnv") return "GNV";
  return applyPtAccents(trimmed);
}

export function inferGearFromText(value: string): GearKind | null {
  const text = foldToken(value);
  if (!text) return null;
  if (
    /\bsemi[\s-]*automatic[oa]\b/.test(text) ||
    /\bsemiautomatic[oa]\b/.test(text)
  ) {
    return "semi";
  }
  if (
    /\bcvt\b/.test(text) ||
    /\bxtronic\b/.test(text) ||
    /\be[- ]?cvt\b/.test(text) ||
    /\bi[- ]?cvt\b/.test(text)
  ) {
    return "cvt";
  }
  if (
    /\bautomatizad[oa]\b/.test(text) ||
    /\bdualogic\b/.test(text) ||
    /\bi[- ]?motion\b/.test(text) ||
    /\beasytronic\b/.test(text) ||
    /\bgsr\b/.test(text)
  ) {
    return "automatizado";
  }
  if (
    /\bautomatic[oa]\b/.test(text) ||
    /\bautomatic\b/.test(text) ||
    /(^|[\s/])aut\.(?=\s|$)/.test(text)
  ) {
    return "automatico";
  }
  if (
    /\bmanual\b/.test(text) ||
    /\bmecanico\b/.test(text) ||
    /(^|[\s/])mec\.(?=\s|$)/.test(text) ||
    /(^|[\s/])mec(?=\s|$)/.test(text)
  ) {
    return "manual";
  }
  return null;
}

export function gearsConflict(
  version: string | null | undefined,
  transmission: string | null | undefined,
) {
  const fromVersion = inferGearFromText(version ?? "");
  const fromField = inferGearFromText(transmission ?? "");
  if (!fromVersion || !fromField) return false;
  return isManualFamily(fromVersion) !== isManualFamily(fromField);
}

function isManualFamily(kind: GearKind) {
  return kind === "manual";
}

/**
 * Câmbio canônico para card, ficha, WhatsApp e JSON-LD.
 * Se a versão (FIPE) cita um câmbio e o campo aponta o oposto, a versão ganha.
 * Resultado final é sempre "Manual" ou "Automático" (regra de negócio).
 */
export function resolveTransmission(
  version: string | null | undefined,
  transmission: string | null | undefined,
) {
  const fieldLabel = formatTransmissionLabel(transmission ?? "");
  const fromVersion = inferGearFromText(version ?? "");
  const fromField = inferGearFromText(fieldLabel);

  if (fromVersion && fromField && gearsConflict(version, fieldLabel)) {
    return GEAR_LABEL[fromVersion];
  }
  if (fromVersion) return GEAR_LABEL[fromVersion];
  return fieldLabel || "";
}

export function transmissionConflictAlert(
  version: string | null | undefined,
  transmission: string | null | undefined,
) {
  if (!gearsConflict(version, transmission)) return null;
  const resolved = resolveTransmission(version, transmission);
  const field = formatTransmissionLabel(transmission ?? "") || "—";
  return `Câmbio diverge da versão (${field} × ${resolved})`;
}

export function suggestedTransmission(
  version: string | null | undefined,
  transmission: string | null | undefined,
  allowed?: readonly string[],
) {
  const resolved = resolveTransmission(version, transmission);
  if (!allowed || allowed.length === 0) return resolved;
  const match = allowed.find(
    (option) => foldToken(option) === foldToken(resolved),
  );
  return match ?? resolved;
}

const AUTOMATIC_STORED = [
  "Automático",
  "Automatico",
  "Automática",
  "Automatica",
  "CVT",
  "Xtronic",
  "Automático CVT",
  "Automatico CVT",
  "Automatizado",
  "Automatizada",
  "Semi-automático",
  "Semi-automatico",
  "Semiautomático",
  "Semiautomatico",
  "Semi-automática",
  "Semiautomática",
  "Semi automático",
  "Semi automatico",
] as const;

/**
 * Slug da query `transmission` no estoque.
 * Automático inclui CVT, Xtronic, Automatizado e Semi-automático — para o comprador
 * tudo é automático. Manual fica de fora.
 */
const TRANSMISSION_STORED: Record<GearKind, readonly string[]> = {
  automatico: AUTOMATIC_STORED,
  manual: ["Manual", "Mecânico", "Mecanico", "Mecânica", "Mecanica"],
  cvt: AUTOMATIC_STORED,
  automatizado: AUTOMATIC_STORED,
  semi: AUTOMATIC_STORED,
};

/**
 * Tipo canônico do slug/rótulo de filtro.
 * CVT, automatizado e semi → automatico (regra de negócio).
 */
function stockGearKind(value: string): GearKind | null {
  const inferred = inferGearFromText(value);
  if (inferred) {
    return isManualFamily(inferred) ? "manual" : "automatico";
  }
  const exact = foldToken(value);
  if (exact === "automatica" || exact === "automatico" || exact === "automatic") {
    return "automatico";
  }
  if (exact === "mecanica" || exact === "mecanico") return "manual";
  if (
    exact === "semi" ||
    exact === "semiautomatico" ||
    exact === "semi automatico"
  ) {
    return "automatico";
  }
  return null;
}

/** Valor estável na URL: `automatico`, `manual`, `cvt`… */
export function transmissionFilterParam(value?: string | null) {
  const trimmed = collapseWhitespace(value ?? "");
  if (!trimmed) return "";
  return stockGearKind(trimmed) ?? trimmed;
}

/** Rótulo do chip e do WhatsApp. O slug vira “Automático”. */
export function transmissionFilterLabel(value?: string | null) {
  const trimmed = collapseWhitespace(value ?? "");
  if (!trimmed) return "";
  const kind = stockGearKind(trimmed);
  if (kind) return GEAR_LABEL[kind];
  return formatTransmissionLabel(trimmed) || trimmed;
}

/** Grafias que o filtro encontra. Automático pega CVT, Automatizado e Semi. */
function storedTransmissionValues(kind: GearKind) {
  return TRANSMISSION_STORED[kind];
}

/** Grafias gravadas que o slug (ou o rótulo) deve encontrar. */
export function transmissionFilterValues(selected?: string | null) {
  const trimmed = collapseWhitespace(selected ?? "");
  if (!trimmed) return [];
  const kind = stockGearKind(trimmed);
  if (!kind) return [trimmed];
  const values = new Set<string>(storedTransmissionValues(kind));
  const folded = foldToken(trimmed);
  const covered = [...values].some((item) => foldToken(item) === folded);
  if (!covered && folded !== kind) values.add(trimmed);
  return [...values];
}

/** Where de câmbio. Vazio quando o visitante não filtrou. */
export function transmissionWhere(selected?: string | null) {
  const values = transmissionFilterValues(selected);
  if (values.length === 0) return {};
  if (values.length === 1) {
    return {
      transmission: { equals: values[0], mode: "insensitive" as const },
    };
  }
  return {
    OR: values.map((item) => ({
      transmission: { equals: item, mode: "insensitive" as const },
    })),
  };
}

export type TransmissionFilterOption = {
  value: string;
  label: string;
};

/** Opções do select: uma por tipo, com o slug na URL. */
export function transmissionFilterOptions(
  values: readonly string[] | undefined,
  selected?: string | null,
) {
  const options: TransmissionFilterOption[] = [];
  const seen = new Set<string>();

  function push(raw: string, front = false) {
    const value = transmissionFilterParam(raw);
    if (!value) return;
    const key = foldToken(value);
    if (seen.has(key)) return;
    seen.add(key);
    const option = {
      value,
      label: transmissionFilterLabel(raw) || raw,
    };
    if (front) options.unshift(option);
    else options.push(option);
  }

  for (const raw of values ?? []) push(raw);
  if (selected) push(selected, true);
  return options;
}

const FIPE_JUNK = [
  /\bsed\.?/gi,
  /\bhatch\.?/gi,
  /\b\d{1,2}p\b/gi,
  /\b(8|12|16|20|24)v\b/gi,
];

const GEAR_STRIP =
  /\b(semi[\s-]*automático|semiautomático|automático|automatico|automatizado|cvt|manual|mecânico|mecanico)\b/gi;

/**
 * Versão curta para card/ficha: tira lixo FIPE, câmbio (já vai no campo),
 * tokens repetidos do modelo e espaços duplos.
 */
function mostlyUppercase(value: string) {
  const letters = value.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (letters.length < 3) return false;
  const upper = [...letters].filter((ch) => ch === ch.toUpperCase()).length;
  return upper / letters.length >= 0.7;
}

export function shortVersion(
  version: string | null | undefined,
  model = "",
) {
  let text = applyPtAccents(collapseWhitespace(version ?? ""));
  if (!text) return "";

  text = text.replace(/\bflexpower\b/gi, "Flex");
  for (const pattern of FIPE_JUNK) {
    text = text.replace(pattern, " ");
  }
  text = stripDuplicateTokens(text, model);
  text = collapseRepeatedDisplacement(text);
  text = text.replace(GEAR_STRIP, " ");
  text = collapseWhitespace(text).replace(/^[\s/.,-]+|[\s/.,-]+$/g, "");
  if (mostlyUppercase(text) || /^[a-z]/.test(text)) {
    text = applyPtAccents(formatModelName(text));
  }
  text = text.replace(/\bflexpower\b/gi, "Flex").replace(/\bflex\b/gi, "Flex");
  text = text.replace(/\bSE\s+PLUS\b/gi, "SE Plus").replace(/\b[iI]-vtec\b/gi, "i-VTEC");
  return collapseWhitespace(text);
}

function stripDuplicateTokens(version: string, model: string) {
  const modelTokens = new Set(tokensOf(model));
  if (modelTokens.size === 0) return version;
  return version
    .split(/\s+/)
    .filter((token) => {
      const key = foldToken(token);
      if (!key) return false;
      if (modelTokens.has(key)) return false;
      return true;
    })
    .join(" ");
}

/** “FOX 1.6 BLUEMOTION 1.6 GII” — a mesma cilindrada não aparece duas vezes. */
function collapseRepeatedDisplacement(version: string) {
  const seen = new Set<string>();
  return version
    .split(/\s+/)
    .filter((token) => {
      const key = foldToken(token);
      const match = key.match(/^(\d+[.,]\d+)$/);
      if (!match) return Boolean(key);
      const liters = match[1].replace(",", ".");
      if (seen.has(liters)) return false;
      seen.add(liters);
      return true;
    })
    .join(" ");
}

export function buildVehicleTitle(brand: string, model: string, year?: number) {
  return formatVehicleLabel(brand, model, year);
}

/** Marca + modelo + versão curta sem ano nem preço (ex.: "Honda Civic EXL 2.0 FlexOne"). */
export function buildVehicleShortName(input: {
  brand: string;
  model: string;
  version?: string | null;
}) {
  const title = formatVehicleLabel(input.brand, input.model);
  const version = shortVersion(input.version, input.model);
  return collapseWhitespace(`${title}${version ? ` ${version}` : ""}`);
}

/** Marca + modelo + versão curta + ano, sem "XS XS" / "ALTIS ALTIS". */
export function buildVehicleFullLabel(input: {
  brand: string;
  model: string;
  version?: string | null;
  yearModel: number;
}) {
  const title = formatVehicleLabel(input.brand, input.model);
  const version = shortVersion(input.version, input.model);
  // Versão terminada em número solto ("... Road 2", "... Tipo 3") colaria no ano: usa separador.
  const separator = version && /(?:^|\s)\d{1,2}$/.test(version) ? " · " : " ";
  return collapseWhitespace(`${title}${version ? ` ${version}` : ""}${separator}${input.yearModel}`);
}

function escapeRegex(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Formata versão exibida nos cards do estoque, evitando repetição do modelo e normalizando caixa. */
export function formatCardVersion(
  version: string | null | undefined,
  model = "",
) {
  let text = collapseWhitespace(version ?? "");
  if (!text) return "";
  const modelLower = model.trim().toLowerCase();
  const versionLower = text.toLowerCase();
  if (modelLower) {
    if (modelLower === versionLower) {
      return "";
    }
    const wholeWordEnd = new RegExp(`(?:^|\\s+)${escapeRegex(versionLower)}$`, "i");
    if (wholeWordEnd.test(modelLower)) {
      return "";
    }
  }
  if (/^[a-z]/.test(text)) {
    text = formatModelName(text);
  }
  return text
    .replace(/\bSE\s+PLUS\b/gi, "SE Plus")
    .replace(/\b[iI]-vtec\b/gi, "i-VTEC");
}

export type VehicleWhatsAppIntent = CustomerWhatsAppVehicleIntent;

export type WhatsAppCarPageOrigin =
  | "ficha"
  | "barra fixa"
  | "card do estoque"
  | "home"
  | "favoritos"
  | "chat"
  | "vendidos";

export type WhatsAppCarMessageInput = {
  id?: string | null;
  brand?: string | null;
  model?: string | null;
  version?: string | null;
  /** Fallback quando marca/modelo não vêm separados (ex.: contexto parcial). */
  label?: string | null;
  yearModel?: number | null;
  /** Alias para compatibilidade com objetos que usam `year`. */
  year?: number | null;
  transmission?: string | null;
  /** Preço à vista em R$ (nunca parcela). Omitido automaticamente quando vendido. */
  price?: number | null;
  status?: string | null;
  sold?: boolean;
  reserved?: boolean;
  path?: string | null;
  isMoto?: boolean;
  category?: string | null;
  intent?: VehicleWhatsAppIntent;
  topic?: string | null;
  /** Domínio base da URL absoluta; padrão `site.url` (https://www.suagaragem.net). */
  origin?: string;
  /** Origem curta da página exibida entre colchetes no fim (ex.: "card do estoque", "ficha", "home"). */
  pageOrigin?: WhatsAppCarPageOrigin | (string & {}) | null;
  /** Slug explícito do veículo atual (para não duplicar em `alsoViewed`). */
  slug?: string | null;
  /** Outros carros vistos recentemente no navegador (até 2 incluídos após o carro atual, sem vendidos e sem preço). */
  alsoViewed?: readonly (HotLeadViewedCar | HotLeadCarInput)[] | null;
};

/** Formata a tag curta de origem da página no fim da mensagem (`[origem: ficha]`). */
export function formatWhatsAppPageOriginTag(pageOrigin?: string | null): string {
  const unwrapped = collapseWhitespace(pageOrigin ?? "")
    .replace(/^\[?\s*origem\s*:\s*/i, "")
    .replace(/\]+$/, "")
    .replace(/[\[\]\r\n]+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
  const clean = unwrapped || "site";
  return `[origem: ${clean}]`;
}

/**
 * Helper centralizado para todas as mensagens pré-preenchidas do WhatsApp sobre um veículo.
 * Inclui marca/modelo/versão, ano, preço à vista em R$ (exceto vendido), link absoluto da ficha
 * em `https://www.suagaragem.net/...` e a origem curta da página entre colchetes no fim.
 */
export function buildWhatsAppCarMessage(input: WhatsAppCarMessageInput): string {
  const normalizedStatus = (input.status ?? "").trim().toLowerCase();
  const isSold = Boolean(input.sold) || isSoldOrAwaitingDelivery(normalizedStatus);
  const isReserved =
    !isSold && (Boolean(input.reserved) || normalizedStatus === "reservado");
  const isMoto =
    input.isMoto ?? (input.category ?? "").trim().toLowerCase() === "moto";

  const rawYear = input.yearModel ?? input.year ?? null;
  const validYear =
    typeof rawYear === "number" &&
    Number.isInteger(rawYear) &&
    rawYear >= 1900 &&
    rawYear <= 2100
      ? rawYear
      : null;

  const brand = collapseWhitespace(input.brand ?? "");
  const model = collapseWhitespace(input.model ?? "");

  let label = "";
  if (brand || model) {
    if (validYear !== null) {
      label = collapseWhitespace(
        buildVehicleFullLabel({
          brand,
          model,
          version: input.version,
          yearModel: validYear,
        }),
      );
    } else {
      const title = formatVehicleLabel(brand, model);
      const ver = shortVersion(input.version, model);
      label = collapseWhitespace(`${title}${ver ? ` ${ver}` : ""}`);
    }
  } else {
    const baseLabel = collapseWhitespace(input.label ?? "");
    label =
      baseLabel && validYear && !baseLabel.includes(String(validYear))
        ? `${baseLabel} ${validYear}`
        : baseLabel;
  }
  const usableLabel = label && !/^\d{4}$/.test(label) ? label : "";

  const price = input.price;
  const priceLabel =
    !isSold &&
    typeof price === "number" &&
    Number.isFinite(price) &&
    price > 0
      ? formatCurrencyBRL(price)
      : "";

  const line = formatCustomerVehicleWhatsAppText({
    intent: input.intent ?? "interest",
    label: usableLabel,
    priceLabel,
    isMoto,
    sold: isSold,
    reserved: isReserved,
    topic: input.topic,
  });

  const baseOrigin =
    (input.origin ?? site.url).trim().replace(/\/+$/, "") || site.url;
  const rawPath = (input.path ?? "").trim();
  const id = (input.id ?? "").trim();

  let absoluteFichaUrl: string;
  if (/^https?:\/\//i.test(rawPath)) {
    absoluteFichaUrl = rawPath;
  } else if (rawPath) {
    absoluteFichaUrl = `${baseOrigin}${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}`;
  } else if (id && (brand || model)) {
    const computedPath = vehiclePath({
      id,
      brand: brand || "veiculo",
      model,
      yearModel: validYear ?? 0,
      version: input.version,
    });
    absoluteFichaUrl = `${baseOrigin}${computedPath}`;
  } else {
    absoluteFichaUrl = `${baseOrigin}/estoque`;
  }

  const baseMessage = [
    line,
    absoluteFichaUrl,
    formatWhatsAppPageOriginTag(input.pageOrigin),
  ].join("\n");

  if (!input.alsoViewed || input.alsoViewed.length === 0) {
    return baseMessage;
  }

  return withHotLeadAlsoViewed(baseMessage, input.alsoViewed, {
    id,
    slug: input.slug,
    path: rawPath || undefined,
    link: absoluteFichaUrl,
  });
}

export function formatVehicleWhatsAppMessage(input: {
  brand: string;
  model: string;
  version?: string | null;
  yearModel: number;
  transmission?: string | null;
  price?: number | null;
  status?: string;
  path?: string;
  isMoto?: boolean;
  intent?: VehicleWhatsAppIntent;
  topic?: string | null;
  /** Ignorado: o pré-preenchido usa o wordmark “Garagem”. */
  siteName?: string;
  origin?: string;
  pageOrigin?: WhatsAppCarPageOrigin | (string & {}) | null;
}) {
  const label = collapseWhitespace(buildVehicleFullLabel(input));
  const usableLabel = label && !/^\d{4}$/.test(label) ? label : "";
  const isSold = isSoldOrAwaitingDelivery(input.status);
  const isReserved = input.status === "reservado";
  const price = input.price;
  const priceLabel =
    !isSold && typeof price === "number" && Number.isFinite(price) && price > 0
      ? formatCurrencyBRL(price)
      : "";
  const line = formatCustomerVehicleWhatsAppText({
    intent: input.intent ?? "interest",
    label: usableLabel,
    priceLabel,
    isMoto: input.isMoto,
    sold: isSold,
    reserved: isReserved,
    topic: input.topic,
  });

  const lines = [line];
  const path = (input.path ?? "").trim();
  if (path) {
    const origin = (input.origin ?? site.url).replace(/\/$/, "");
    lines.push(`${origin}${path.startsWith("/") ? path : `/${path}`}`);
  }
  if (input.pageOrigin) {
    lines.push(formatWhatsAppPageOriginTag(input.pageOrigin));
  }
  return lines.join("\n");
}

export function collapseDuplicateAccessories(items: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const value = sanitizeAccessory(raw);
    if (!value) continue;
    const key = foldToken(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

export function featuredBadgeIds<
  T extends { id: string; featured?: boolean; status?: string | null },
>(vehicles: T[], limit = MAX_DESTAQUE_BADGES) {
  const ids = new Set<string>();
  if (limit <= 0) return ids;
  for (const vehicle of vehicles) {
    if (!vehicle.featured) continue;
    if (vehicle.status && vehicle.status !== "disponivel") continue;
    ids.add(vehicle.id);
    if (ids.size >= limit) break;
  }
  return ids;
}

/**
 * Cores de vitrine: um rótulo canônico.
 * HR-V no estoque vinha como Grafite no campo e Cinza na ficha/descrição.
 */
const COLOR_CANONICAL: Record<string, string> = {
  grafite: "Cinza",
  "cinza grafite": "Cinza",
  "cinza-grafite": "Cinza",
  gray: "Cinza",
  grey: "Cinza",
  cinza: "Cinza",
  prata: "Prata",
  silver: "Prata",
  branco: "Branco",
  branca: "Branco",
  white: "Branco",
  preto: "Preto",
  preta: "Preto",
  black: "Preto",
  vermelho: "Vermelho",
  vermelha: "Vermelho",
  red: "Vermelho",
  azul: "Azul",
  blue: "Azul",
  verde: "Verde",
  green: "Verde",
  dourado: "Dourado",
  dourada: "Dourado",
  bege: "Bege",
  marrom: "Marrom",
  vinho: "Vinho",
  laranja: "Laranja",
  amarelo: "Amarelo",
  amarela: "Amarelo",
};

/** Modelos equivalentes no estoque que devem compartilhar um único rótulo/filtro. */
export const MODEL_CANONICAL: Record<string, string> = {
  "fazer 250": "Fazer 250",
  "fazer fz25": "Fazer 250",
  "fazer fz-25": "Fazer 250",
  "fazer fz 25": "Fazer 250",
  fz25: "Fazer 250",
  "fz-25": "Fazer 250",
  "fz 25": "Fazer 250",
};

/** Prefixos/modelos de moto inequívocos compartilhados entre chat e parser de slug. */
export const MOTO_MODEL_PREFIXES = new Set([
  "biz", "bros", "titan", "twister", "crosser", "xre", "factor", "fazer",
  "pcx", "nmax", "cg", "fan", "pop", "cb", "fz15", "fz25", "lander", "xtz",
  "ninja", "z300", "z400", "mt03", "mt07", "r3",
]);

export const MOTO_NAME_HINT =
  /\b(biz|bros|titan|twister|crosser|xre|factor|fazer|pcx|nmax|n max|scooter|scooters|motoca|motocicleta|cg(?:\s?\d{2,3})?|fan(?:\s?\d{2,3})?|pop(?:\s?\d{2,3})?|cb(?:\s?\d{2,3})?|fz15|fz25|lander|xtz|ninja|z300|z400|mt03|mt07|r3|yamaha|kawasaki|harley)\b/i;

/** Regras de carroceria por modelo trabalhadas pela loja (compartilhadas com o feed da Meta e fallback de slugs). */
export const CATALOG_BODY_RULES: Array<{ style: string; pattern: RegExp }> = [
  {
    style: "WAGON",
    pattern: /weekend|spacefox|\bsw\b|perua|parati|variant/,
  },
  {
    style: "PICKUP",
    pattern:
      /saveiro|strada|montana|oroch|hilux|ranger|\bs[- ]?10\b|amarok|toro|frontier|\bl200\b|pickup|caminhon/,
  },
  {
    style: "SUV",
    pattern:
      /hr-?v|pulse|kicks|nivus|creta|compass|tracker|t-?cross|renegade|duster|ecosport|captur|tucson|sportage|\bsw4\b|pajero|outlander|rav4|cr-?v|\bsuv\b|crossover/,
  },
  {
    style: "SEDAN",
    pattern:
      /hb20s|prisma|siena|civic|corolla|lancer|voyage|logan|onix plus|cronos|city\b|virtus|jetta|sentra|cruze|cobalt|versa|sedan/,
  },
  {
    style: "HATCHBACK",
    pattern:
      /\bmobi\b|palio|\bhb20\b|argo|\bonix\b|\bgol\b|\bfox\b|\bup\b|\bka\b|\buno\b|celta|corsa|sandero|\bfit\b|march|\bpolo\b|etios|hatch/,
  },
];

/** Lista limpa de tokens de modelos de carro das regras do catálogo (sem termos genéricos nem regex). */
export const CATALOG_CAR_MODEL_TOKENS: readonly string[] = [
  "spacefox", "parati", "variant",
  "saveiro", "strada", "montana", "oroch", "hilux", "ranger", "s10", "amarok", "toro", "frontier", "l200",
  "hrv", "pulse", "kicks", "nivus", "creta", "compass", "tracker", "tcross", "renegade", "duster", "ecosport",
  "captur", "tucson", "sportage", "sw4", "pajero", "outlander", "rav4", "crv",
  "hb20s", "prisma", "siena", "civic", "corolla", "lancer", "voyage", "logan", "cronos", "city",
  "virtus", "jetta", "sentra", "cruze", "cobalt", "versa",
  "mobi", "palio", "hb20", "argo", "onix", "gol", "fox", "up", "ka", "uno",
  "celta", "corsa", "sandero", "fit", "march", "polo", "etios",
];

export function formatStockModelLabel(model: string | null | undefined) {
  const trimmed = collapseWhitespace(model ?? "");
  if (!trimmed) return "";
  const key = foldToken(trimmed);
  if (MODEL_CANONICAL[key]) return MODEL_CANONICAL[key];
  return formatModelName(trimmed);
}

/** Valores gravados que devem cair no mesmo filtro de modelo. */
export function modelFilterValues(selected: string) {
  const trimmed = collapseWhitespace(selected);
  if (!trimmed) return [];
  const canonical = formatStockModelLabel(trimmed);
  const aliases = Object.entries(MODEL_CANONICAL)
    .filter(([, label]) => foldToken(label) === foldToken(canonical))
    .map(([key]) => key);
  const unique = new Set<string>([canonical, trimmed, ...aliases]);
  return [...unique].filter(Boolean);
}

export function modelWhere(selected: string | null | undefined) {
  const value = collapseWhitespace(selected ?? "");
  if (!value) return {};
  const values = modelFilterValues(value);
  if (values.length <= 1) {
    return { model: { equals: values[0] ?? value, mode: "insensitive" as const } };
  }
  return {
    OR: values.map((item) => ({
      model: { equals: item, mode: "insensitive" as const },
    })),
  };
}

export function colorKey(value: string) {
  return foldToken(value);
}

export function formatColorLabel(color: string | null | undefined) {
  const trimmed = collapseWhitespace(color ?? "");
  if (!trimmed) return "";
  const key = colorKey(trimmed);
  if (COLOR_CANONICAL[key]) return COLOR_CANONICAL[key];
  const firstToken = key.split(/[\s/-]+/)[0];
  if (firstToken && COLOR_CANONICAL[firstToken]) {
    return COLOR_CANONICAL[firstToken];
  }
  if (/\bgrafite\b/.test(key) || /\bcinza\b/.test(key)) return "Cinza";
  return formatModelName(applyPtAccents(trimmed));
}

/** Valores gravados que devem cair no mesmo chip/filtro do rótulo canônico. */
export function colorFilterValues(selected: string) {
  const canonical = formatColorLabel(selected);
  if (!canonical) return [];
  const aliases = Object.entries(COLOR_CANONICAL)
    .filter(([, label]) => foldToken(label) === foldToken(canonical))
    .map(([key]) => key);
  const unique = new Set<string>([canonical, selected, ...aliases]);
  return [...unique].filter(Boolean);
}

export function colorWhere(selected: string | null | undefined) {
  const value = collapseWhitespace(selected ?? "");
  if (!value) return {};
  const values = colorFilterValues(value);
  const conditions: Array<{
    color: {
      equals?: string;
      startsWith?: string;
      contains?: string;
      mode: "insensitive";
    };
  }> = values.flatMap((item) => [
    { color: { equals: item, mode: "insensitive" as const } },
    { color: { startsWith: `${item} `, mode: "insensitive" as const } },
    { color: { startsWith: `${item}-`, mode: "insensitive" as const } },
    { color: { startsWith: `${item}/`, mode: "insensitive" as const } },
  ]);
  if (foldToken(formatColorLabel(value)) === "cinza") {
    conditions.push({ color: { contains: "grafite", mode: "insensitive" as const } });
  }
  return {
    OR: conditions,
  };
}

export function formatUpdatedAt(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `Atualizado em ${date.toLocaleDateString("pt-BR")}`;
}

export type VehicleDisplayInput = {
  id: string;
  brand: string;
  model: string;
  version?: string | null;
  yearModel: number;
  transmission: string;
  fuel?: string | null;
  km?: number;
  price?: number;
  color?: string | null;
  category?: string;
  status?: string;
  featured?: boolean;
  updatedAt?: Date | string | null;
};

export type VehicleDisplay = {
  title: string;
  titleWithYear: string;
  version: string;
  transmission: string;
  fuel: string;
  transmissionConflict: boolean;
  fullLabel: string;
  color: string;
  path: string;
  metaParts: string[];
};

export function formatVehicleDisplay(vehicle: VehicleDisplayInput): VehicleDisplay {
  const title = formatVehicleLabel(vehicle.brand, vehicle.model);
  const titleWithYear = formatVehicleLabel(
    vehicle.brand,
    vehicle.model,
    vehicle.yearModel,
  );
  const version = shortVersion(vehicle.version, vehicle.model);
  const transmission = resolveTransmission(
    vehicle.version,
    vehicle.transmission,
  );
  const fuel = formatFuelLabel(vehicle.fuel);
  const color = formatColorLabel(vehicle.color);
  const fullLabel = buildVehicleFullLabel(vehicle);
  const metaParts = [
    String(vehicle.yearModel),
    vehicle.km != null ? `${formatNumberBR(vehicle.km)} km` : "",
    transmission,
    color,
  ].filter(Boolean);

  return {
    title,
    titleWithYear,
    version,
    transmission,
    fuel,
    transmissionConflict: gearsConflict(vehicle.version, vehicle.transmission),
    fullLabel,
    color,
    path: vehiclePath(vehicle),
    metaParts,
  };
}
