import { formatCurrencyBRL } from "@/lib/format";
import {
  AWAITING_DELIVERY_LABEL,
  isAwaitingDeliveryStatus,
  isSoldOrAwaitingDelivery,
} from "@/lib/public-stock";
import { publicVehicleDescription } from "@/lib/public-vehicle-description";
import {
  absoluteUrl,
  hasPublishablePrice,
  sanitizePublicVehicleText,
  vehicleSchemaBodyType,
} from "@/lib/seo";
import {
  formatCustomerVehicleWhatsAppText,
  site,
  whatsappUrl,
  type SiteConfig,
} from "@/lib/site";
import { isElectricVehicle, vehicleWarrantyNote } from "@/lib/vehicle-conditions";
import { formatVehicleDisplay } from "@/lib/vehicle-display";
import { vehiclePath } from "@/lib/vehicle-slug";

export type VehicleMarkdownInput = {
  id: string;
  category?: string | null;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  km: number;
  price: number;
  fuel: string;
  transmission: string;
  color: string | null;
  description?: string | null;
  engine?: string | null;
  doors?: number | null;
  warranty?: string | null;
  accessories?: readonly string[] | null;
  hasSpareKey?: boolean | null;
  hasManual?: boolean | null;
  hasVideo?: boolean | null;
  status: string;
  historical?: boolean | null;
};

export type BuildVehicleMarkdownOptions = {
  siteConfig?: SiteConfig;
};

const FORBIDDEN_MD_TERM =
  /\b(?:placa|chassis?|renavam|cpf|fipe|parcel\w*|consignad\w*|consigna[cç][aã]o|pre[cç]o\s+de\s+compra|valor\s+de\s+compra|loja\s+f[ií]sica|loja\s+digital|pontos?\s+de\s+venda|hora\s+marcada)\b|\b\d{1,3}\s*x\s*(?:de\s*|sem\s+juros|no\s+cart[aã]o|R\s*\$|\d)|\bentrada\s*(?:de\s*R?\$?\s*[\d.,]+\s*)?\+\s*\d{1,3}\s*x\b/i;

const SOLD_PRICE_SEGMENT =
  /(?:R\s*\$|\bBRL\b|\b(?:pre[cç]o|valor)\s*[:–—-]\s*\d|\bmil\s+reais\b|\b\d{2,3}\.\d{3}(?:,\d{2})?\b(?!\s*(?:km|quil[oô]metros?|rpm)\b))/i;

const EXTRA_CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}\s?\d{2}\b/g;

const ENGINE_SPEC_NOISE =
  /\b\d+(?:[.,]\d+)?\s*(?:cv|hp|cavalos?)\b|\b\d+\s*(?:marchas?|velocidades?)\b/gi;

function normalizeBrandText(value: string): string {
  return value.replace(/\bsua\s+garagem\b/gi, site.name);
}

function cleanSingleLine(value: string): string {
  return value
    .replace(/\r?\n+/g, " ")
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeInlineValue(
  raw: string | null | undefined,
  opts: { sold?: boolean; stripEngineNoise?: boolean } = {},
): string {
  if (!raw) return "";
  let text = normalizeBrandText(raw).replace(EXTRA_CPF_PATTERN, "");
  text = sanitizePublicVehicleText(text);
  if (opts.stripEngineNoise) {
    text = text.replace(ENGINE_SPEC_NOISE, "").replace(/^[\s/.,()-]+|[\s/.,()-]+$/g, "");
  }
  text = cleanSingleLine(text);
  if (!text) return "";
  if (FORBIDDEN_MD_TERM.test(text)) return "";
  if (opts.sold && SOLD_PRICE_SEGMENT.test(text)) return "";
  return text;
}

function sanitizeVersionForLabel(raw: string | null | undefined, sold: boolean): string | null {
  if (!raw) return null;
  const cleaned = raw
    .split(/\s+/)
    .map((token) => {
      const stripped = sanitizePublicVehicleText(normalizeBrandText(token)).replace(
        EXTRA_CPF_PATTERN,
        "",
      );
      if (!stripped) return "";
      if (FORBIDDEN_MD_TERM.test(stripped)) return "";
      if (sold && SOLD_PRICE_SEGMENT.test(stripped)) return "";
      return stripped;
    })
    .filter(Boolean)
    .join(" ")
    .trim();
  return cleaned || null;
}

function sanitizeMarkdownDescription(
  raw: string | null | undefined,
  sold: boolean,
): string | null {
  const base = publicVehicleDescription(raw ?? null, sold);
  if (!base) return null;

  const kept: string[] = [];
  for (const line of base.split(/\r?\n/)) {
    for (const rawSegment of line.split(/(?<=[.!?])\s+/)) {
      let segment = normalizeBrandText(rawSegment).replace(EXTRA_CPF_PATTERN, "");
      segment = sanitizePublicVehicleText(segment);
      segment = cleanSingleLine(segment);
      if (!segment) continue;
      if (FORBIDDEN_MD_TERM.test(segment)) continue;
      if (sold && (SOLD_PRICE_SEGMENT.test(segment) || /\bgarantia\b/i.test(segment))) {
        continue;
      }
      kept.push(segment);
    }
  }

  if (kept.length === 0) return null;
  return kept.join(" ").replace(/\s+([.,;!?])/g, "$1").trim();
}

function sanitizeAccessories(
  items: readonly string[] | null | undefined,
  sold: boolean,
): string[] {
  if (!items || items.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const clean = sanitizeInlineValue(item, { sold });
    if (!clean) continue;
    if (sold && /\bgarantia\b/i.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function safeWarrantyText(
  rawWarranty: string | null | undefined,
  electric = false,
): string {
  const clean = sanitizeInlineValue(rawWarranty);
  if (clean) return vehicleWarrantyNote(clean, { electric });
  return vehicleWarrantyNote(null, { electric });
}

function formatYearLabel(year: number, yearModel: number): string {
  if (year && year !== yearModel) return `${year}/${yearModel}`;
  return String(yearModel || year);
}

/**
 * Gera a ficha pública limpa de um veículo em Markdown para agentes/bots de IA.
 * Nunca inclui `locationCity`, placa, chassi, RENAVAM, CPF, FIPE, parcela ou consignado.
 * Em veículos vendidos ou aguardando entrega, omite preço e garantia.
 */
export function buildVehicleMarkdown(
  vehicle: VehicleMarkdownInput,
  opts: BuildVehicleMarkdownOptions = {},
): string {
  const config = opts.siteConfig ?? site;
  const sold = isSoldOrAwaitingDelivery(vehicle.status);
  const awaitingDelivery = isAwaitingDeliveryStatus(vehicle.status);
  const reserved = vehicle.status === "reservado";
  const priceOk = !sold && hasPublishablePrice(vehicle.price);
  const safeVersion = sanitizeVersionForLabel(vehicle.version, sold);

  const display = formatVehicleDisplay({
    id: vehicle.id,
    brand: vehicle.brand,
    model: vehicle.model,
    version: safeVersion,
    yearModel: vehicle.yearModel,
    color: vehicle.color,
    transmission: vehicle.transmission,
  });

  const label =
    sanitizeInlineValue(display.fullLabel, { sold }) ||
    sanitizeInlineValue(`${vehicle.brand} ${vehicle.model} ${vehicle.yearModel}`, { sold }) ||
    "Veículo seminovo";

  const heading = sold
    ? `# ${label} (vendido)`
    : reserved
      ? `# ${label} (reservado)`
      : `# ${label}`;

  const statusLabel = awaitingDelivery
    ? AWAITING_DELIVERY_LABEL
    : sold
      ? "Vendido"
      : reserved
        ? "Reservado"
        : "Disponível";

  const canonicalUrl = absoluteUrl(vehiclePath(vehicle));
  const stockUrl = absoluteUrl("/estoque");
  const kmValue = Number.isFinite(vehicle.km) ? Math.max(0, Math.round(vehicle.km)) : 0;
  const transmission = sanitizeInlineValue(display.transmission, { sold });
  const fuel = sanitizeInlineValue(vehicle.fuel, { sold });
  const color = sanitizeInlineValue(display.color, { sold });
  const engine = sanitizeInlineValue(vehicle.engine, { sold, stripEngineNoise: true });
  const bodyType = vehicleSchemaBodyType({
    category: vehicle.category,
    brand: vehicle.brand,
    model: vehicle.model,
    version: safeVersion,
  });
  const description = sanitizeMarkdownDescription(vehicle.description, sold);
  const accessories = sanitizeAccessories(vehicle.accessories, sold);
  const waMessage = formatCustomerVehicleWhatsAppText({
    intent: sold ? "similar" : "interest",
    label,
    priceLabel: priceOk ? formatCurrencyBRL(vehicle.price) : null,
    isMoto: vehicle.category === "moto",
    sold,
    reserved,
  });
  const waLink = whatsappUrl(waMessage, { bare: true });

  const lines: string[] = [heading, ""];

  if (sold) {
    lines.push(
      `> Este veículo já foi vendido${awaitingDelivery ? " e aguarda entrega" : ""}. Confira as opções disponíveis em [Estoque atual](${stockUrl}).`,
      "",
    );
  }

  lines.push("## Dados principais", `- Status: ${statusLabel}`);
  if (priceOk) {
    lines.push(`- Preço: ${formatCurrencyBRL(vehicle.price)}`);
  }
  lines.push(`- Ano: ${formatYearLabel(vehicle.year, vehicle.yearModel)}`);
  lines.push(`- Quilometragem: ${kmValue.toLocaleString("pt-BR")} km`);
  if (transmission) lines.push(`- Câmbio: ${transmission}`);
  if (fuel) lines.push(`- Combustível: ${fuel}`);
  if (color) lines.push(`- Cor: ${color}`);
  if (bodyType) lines.push(`- Carroceria: ${bodyType}`);
  if (engine) lines.push(`- Motor: ${engine}`);
  if (vehicle.category !== "moto" && vehicle.doors && vehicle.doors > 0) {
    lines.push(`- Portas: ${vehicle.doors}`);
  }
  if (!sold) {
    lines.push(`- Garantia: ${safeWarrantyText(vehicle.warranty, isElectricVehicle(vehicle))}`);
  }
  if (vehicle.hasSpareKey) lines.push("- Chave reserva: Sim");
  if (vehicle.hasManual) lines.push("- Manual do proprietário: Sim");
  if (!sold && vehicle.hasVideo) lines.push("- Vídeo: Disponível sob pedido pelo WhatsApp");

  if (accessories.length > 0) {
    lines.push("", "## Opcionais", ...accessories.map((item) => `- ${item}`));
  }

  if (description) {
    lines.push("", "## Descrição", description);
  }

  lines.push(
    "",
    "## Links e atendimento",
    `- Ficha canônica: ${canonicalUrl}`,
    `- Estoque disponível: ${stockUrl}`,
    `- WhatsApp (${config.name}): ${config.whatsappLabel} — [Iniciar conversa](${waLink})`,
    `- Horário: ${config.hours}`,
    "- Área de atendimento: Linhares, Aracruz e Grande Vitória (ES). Combinamos o atendimento pelo WhatsApp.",
    "",
  );

  return lines.join("\n");
}
