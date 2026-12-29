import { chatCriteria, combinedChatRanking, chatPickLimit } from "./chat-multicriterio";
import { prisma } from "@/lib/prisma";
import { isMissingColumnError } from "@/lib/prisma-errors";
import { formatModelName } from "@/lib/format";
import {
  joinNameAndMotor,
  parseEngineDisplacementLiters,
  typicalConsumptionRange,
} from "@/lib/chat-consumption";
import { MOTO_NAME_HINT, shortVersion } from "@/lib/vehicle-display";
import { DOSSIER_CHIP_LABELS } from "@/lib/vehicle-dossier";
import { relatedVehicleScore } from "@/lib/related-vehicles";
import { officialWarrantyDetail } from "@/lib/chat-warranty";
import {
  GREETING_TEMPLATES,
  EMPTY_STOCK_REPLIES,
  SOLD_VEHICLE_REPLIES,
} from "@/lib/chat-replies";
import {
  CHAT_WHATSAPP_URL,
  chatRankMode,
  engineDisplacementLiters,
  formatChatPrice,
  hasNamedStrongEngine,
  isPowerQuery,
  isChatSelectionQuery,
  parseBodyStyleFilter,
  parseCheapIntent,
  parseDeliveryIntent,
  parseEconomyIntent,
  parseFamilyIntent,
  parsePriceLimit,
  parseStarterIntent,
  powerRankKey,
  rankByPower,
  rankChatVehicles,
  stockEngineLabel,
  vehicleBodyStyle,
  type ChatBodyStyle,
  type ChatRankMode,
  type ChatStockLine,
  type ChatStockPromptOpts,
} from "@/lib/chat-prompt";
import {
  isChatPing,
  isFipeQuestion,
  isOffScopeMessage,
} from "@/lib/chat-guard";
import { isAnaphoricVehicleFollowUp } from "@/lib/chat-text";
import type { ChatTurn } from "@/lib/chat-gemini";
import { WHATSAPP_MESSAGES, whatsappUrl } from "@/lib/site";
import {
  parseChatSearchRanges,
  chatSearchOrder,
  chatSearchResets,
  parseChatDisplacementFilter,
  asksForMoreChatVehicles,
} from "@/lib/chat-search-filters";
import {
  findVehicleSpec,
  specCityKmL,
  specMaxCv,
} from "@/lib/chat-specs";

/** Batch size. Search reads every available listing; only a shortlist goes to the model. */
export const CHAT_STOCK_TAKE = 80;

/** Linhas no prompt do Gemini — Hobby Functions / payload enxuto. */
export const CHAT_PROMPT_STOCK_LIMIT = 16;

export { MOTO_NAME_HINT };

export function chatStockAtCap(count: number, take = CHAT_STOCK_TAKE) {
  return count >= take;
}

/**
 * Campos públicos do bot. `id` fica só no servidor para amarrar o lead.
 * NUNCA incluir fipePrice (nem placa, compra, custos).
 */
export const CHAT_VEHICLE_SELECT = {
  id: true,
  brand: true,
  model: true,
  version: true,
  yearModel: true,
  km: true,
  price: true,
  color: true,
  transmission: true,
  fuel: true,
  category: true,
  engine: true,
  doors: true,
  accessories: true,
  hasSpareKey: true,
  hasManual: true,
  hasVideo: true,
  photos: {
    orderBy: { order: "asc" as const },
    take: 1,
    select: { url: true, thumbnailUrl: true },
  },
} as const;

export { CHAT_WHATSAPP_URL };

export type ChatVehicleRecord = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  yearModel: number;
  km: number;
  price: number;
  color: string | null;
  transmission: string;
  fuel: string;
  category?: string;
  bodyStyle?: string;
  locationCity?: string | null;
  engine?: string | null;
  doors?: number | null;
  accessories?: string[];
  hasSpareKey?: boolean | null;
  hasManual?: boolean | null;
  hasVideo?: boolean | null;
  /** Só uso interno (desempate): nunca vai para o prompt nem para a resposta. */
  consigned?: boolean;
  photos?: Array<{ url: string; thumbnailUrl?: string | null }>;
};

export function toChatStockLine(vehicle: ChatVehicleRecord): ChatStockLine {
  return {
    brand: vehicle.brand,
    model: vehicle.model,
    version: vehicle.version,
    year: vehicle.yearModel,
    km: vehicle.km,
    price: vehicle.price,
    color: vehicle.color,
    transmission: vehicle.transmission,
    fuel: vehicle.fuel,
    category: vehicle.category ?? "carro",
    engine: vehicle.engine ?? null,
    doors: vehicle.doors ?? null,
    accessories: vehicle.accessories ?? [],
    hasSpareKey: !!vehicle.hasSpareKey,
    hasManual: !!vehicle.hasManual,
    hasVideo: !!vehicle.hasVideo,
  };
}

export async function loadChatStock(): Promise<ChatVehicleRecord[]> {
  const read = async (historical: boolean) => {
    const rows: ChatVehicleRecord[] = [];
    let cursor: string | undefined;
    while (true) {
      const page = await prisma.vehicle.findMany({
        where: {
          status: "disponivel",
          ...(historical ? { historical: false } : {}),
        },
        orderBy: { id: "asc" },
        take: CHAT_STOCK_TAKE,
        select: CHAT_VEHICLE_SELECT,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      rows.push(...page);
      if (page.length < CHAT_STOCK_TAKE) return rows;
      cursor = page[page.length - 1]!.id;
    }
  };
  let rows: ChatVehicleRecord[];
  try {
    rows = await read(true);
  } catch (error) {
    if (!isMissingColumnError(error, "historical")) throw error;
    rows = await read(false);
  }
  // O select público não expõe `consigned`; o desempate "estoque próprio primeiro" usa uma consulta à parte.
  try {
    const consigned = await prisma.vehicle.findMany({
      where: { status: "disponivel", consigned: true },
      select: { id: true },
    });
    const ids = new Set(consigned.map(row => row.id));
    if (ids.size) rows = rows.map(row => (ids.has(row.id) ? { ...row, consigned: true } : row));
  } catch (error) {
    if (!isMissingColumnError(error, "consigned")) throw error;
  }
  return rows;
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compactAlnum(value: string) {
  return normalize(value).replace(/ /g, "");
}

/** Distância de edição ≤ 1: onixx→onix, civc→civic. */
export function isEditDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let shorter = a;
  let longer = b;
  if (a.length > b.length) {
    shorter = b;
    longer = a;
  }
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (shorter.length === longer.length) {
      i += 1;
      j += 1;
    } else {
      j += 1;
    }
  }
  if (i < shorter.length || j < longer.length) edits += 1;
  return edits <= 1;
}

/** “carros até 70 mil” não mistura moto; “moto até 15 mil” / “tem biz” não mistura carro. */
export function parseVehicleCategoryFilter(
  mensagem: string,
): "carro" | "moto" | null {
  const folded = normalize(mensagem);
  const wantsMoto =
    /\b(moto|motos|motocicleta|motoca|scooter)\b/.test(folded) ||
    MOTO_NAME_HINT.test(folded);
  const wantsCar = /\b(carro|carros|hatch|sedan|suv|pickup|picape|caminhonete|perua|wagon)\b/.test(
    folded,
  );
  if (wantsMoto && !wantsCar) return "moto";
  if (wantsCar && !wantsMoto) return "carro";
  return null;
}

/** Na faixa de preço, o padrão da loja é carro — moto só se o visitante pedir. */
export function resolveChatCategory(mensagem: string): "carro" | "moto" | null {
  return (
    parseVehicleCategoryFilter(mensagem) ??
    (parsePriceLimit(mensagem) != null || isChatSelectionQuery(mensagem) || asksForTurbo(mensagem) || parseChatDisplacementFilter(mensagem) != null
      ? "carro"
      : null)
  );
}

export function filterStockByCategory(
  stock: ChatVehicleRecord[],
  mensagem: string,
) {
  const category = resolveChatCategory(mensagem);
  return stock.filter((vehicle) => (vehicle.category ?? "carro") === (category ?? "carro"));
}

export function foldedTransmission(value: string) {
  return normalize(value);
}

export function parseTransmissionFilter(
  mensagem: string,
): "automatico" | "manual" | null {
  // "piloto automático" e "ar digital automático" são opcionais, não câmbio.
  const folded = normalize(mensagem).replace(/\bpiloto automatic\w*|\bar(?:[- ]?condicionado)?(?: digital)? automatic\w*/g, " ");
  const auto =
    /\b(automatic[oa]s?|automatic|automtico|automtatico|autmatico|autimatico|cvt)\b/.test(
      folded,
    );
  const manual = /\b(manual|manuais)\b/.test(folded);
  if (auto && !manual) return "automatico";
  if (manual && !auto) return "manual";
  return null;
}

export function filterStockByTransmission(
  stock: ChatVehicleRecord[],
  mensagem: string,
) {
  const geared = filterStockByGear(stock, mensagem);
  // "tem câmbio CVT?": os que trazem CVT na ficha (câmbio ou versão, ex. Xtronic); sem nenhum, os automáticos.
  if (/\bcvt\b/.test(normalize(mensagem))) {
    const cvt = geared.filter((vehicle) => /\b(cvt|xtronic)\b/.test(normalize(`${vehicle.transmission ?? ""} ${vehicle.version ?? ""}`)));
    if (cvt.length) return cvt;
  }
  return geared;
}

function filterStockByGear(
  stock: ChatVehicleRecord[],
  mensagem: string,
) {
  const wanted = parseTransmissionFilter(mensagem);
  if (!wanted) return stock;
  return stock.filter((vehicle) => {
    const value = normalize(vehicle.transmission ?? "");
    // Semiautomático (Biz) não é câmbio automático.
    if (wanted === "automatico") return /automatic|cvt/.test(value) && !/semi/.test(value);
    return /manual/.test(value) && !/automatic/.test(value);
  });
}

export function hasChatStockFilter(mensagem: string) {
  return (
    asksForTurbo(mensagem) ||
    parseChatDisplacementFilter(mensagem) != null ||
    parseTransmissionFilter(mensagem) != null ||
    parsePriceLimit(mensagem) != null ||
    parseVehicleCategoryFilter(mensagem) != null ||
    Object.keys(parseChatSearchRanges(mensagem)).length > 0 ||
    parseBodyStyleFilter(mensagem) != null
  );
}

/** Só sinais escritos no motor ou na versão da ficha, sem deduzir pelo modelo. */
export function asksForTurbo(value: string) {
  return /\b(?:turbo|biturbo|tsi|tfsi|tb|t[- ]?gdi|t200|t270|thp|t[- ]?jet|ecoboost)\b|\b[1-6][.,]\d\s*t\b/i.test(value);
}

function filterStockByEngine(stock: ChatVehicleRecord[], mensagem: string) {
  const liters = parseChatDisplacementFilter(mensagem);
  const turbo = asksForTurbo(mensagem);
  return stock.filter(vehicle => {
    const ficha = `${vehicle.engine ?? ""} ${vehicle.version ?? ""}`;
    return (liters == null || parseChatDisplacementFilter(ficha) === liters) && (!turbo || asksForTurbo(ficha));
  });
}

function filterStockByBody(stock: ChatVehicleRecord[], mensagem: string) {
  const style = parseBodyStyleFilter(mensagem);
  if (!style) return stock;
  const styles = /\bou\b/.test(normalize(mensagem))
    ? mensagem.split(/\bou\b/i).map(parseBodyStyleFilter).filter(Boolean)
    : [style];
  return stock.filter((vehicle) => styles.includes(vehicleBodyStyle(vehicle)));
}

function filterStockByPrice(stock: ChatVehicleRecord[], mensagem: string) {
  const limit = parsePriceLimit(mensagem);
  if (limit == null) return stock;
  return stock.filter((vehicle) => vehicle.price <= limit);
}

export function applyChatStockFilters(
  stock: ChatVehicleRecord[],
  mensagem: string,
) {
  let next = filterStockByTransmission(
    filterStockByCategory(stock, mensagem),
    mensagem,
  );
  if (parseBodyStyleFilter(mensagem)) {
    next = filterStockByBody(next, mensagem);
  }
  next = filterStockByEngine(next, mensagem);
  const criteria = chatCriteria(mensagem);
  const combinedCheap = criteria.cheap && (criteria.power || criteria.economy || criteria.space);
  if (parseCheapIntent(mensagem) && !combinedCheap) {
    const modelPool = singleMentionedModelPool(next, mensagem);
    if (modelPool) next = modelPool;
    if (parsePriceLimit(mensagem) == null) {
      const cap = cheapPriceCap(next);
      if (cap != null) {
        next = next.filter((vehicle) => vehicle.price <= cap);
      }
    }
  }
  const ranges = parseChatSearchRanges(mensagem);
  next = next.filter(
    (vehicle) =>
      (ranges.minYear == null || vehicle.yearModel >= ranges.minYear) &&
      (ranges.maxYear == null || vehicle.yearModel <= ranges.maxYear) &&
      (ranges.maxKm == null || vehicle.km <= ranges.maxKm) &&
      (ranges.minPrice == null || vehicle.price >= ranges.minPrice),
  );
  return next;
}

/** Filtro da pergunta sem o critério que esvaziou — para sugerir similares. */
export function relaxChatStockFilters(
  stock: ChatVehicleRecord[],
  mensagem: string,
) {
  const withGear = filterStockByPrice(
    filterStockByTransmission(filterStockByCategory(stock, mensagem), mensagem),
    mensagem,
  );
  if (parseBodyStyleFilter(mensagem) && withGear.length > 0) return withGear;
  const withoutGear = filterStockByPrice(
    filterStockByCategory(stock, mensagem),
    mensagem,
  );
  if (withoutGear.length > 0 && parseTransmissionFilter(mensagem)) {
    return withoutGear;
  }
  const categoryOnly = filterStockByCategory(stock, mensagem);
  if (categoryOnly.length > 0) return categoryOnly;
  return stock;
}

export function cheapPriceCap(stock: ChatVehicleRecord[]): number | null {
  if (stock.length === 0) return null;
  const sorted = [...stock].sort((a, b) => a.price - b.price);
  const cheapest = sorted[0]!.price;
  const soft = Math.round(cheapest * 1.35);
  let cap = cheapest;
  for (const vehicle of sorted.slice(0, 3)) {
    if (vehicle.price <= soft) cap = Math.max(cap, vehicle.price);
  }
  return cap;
}

const MODEL_MODIFIER_PREFIX = /^(?:grand|gran|new|novo|nova)$/;

function modelMatchNeedles(model: string) {
  const full = normalize(model);
  const compact = compactAlnum(model);
  const words = full.split(" ").filter(Boolean);
  const first = words.find((token) => /[a-z]/.test(token) && (token.length >= 3 || token === "ka" || token === "cg"));
  const needles = [full];
  if (compact.length >= 3) {
    needles.push(compact);
  }
  if (first && first !== full && !(words.length > 1 && MODEL_MODIFIER_PREFIX.test(first))) {
    needles.push(first);
  }
  return [...new Set(needles.filter((item) => item.length >= 3 || item === "ka" || item === "cg"))];
}

function messageMentionsModel(mensagem: string, model: string) {
  const folded = normalize(mensagem);
  const compactMsg = compactAlnum(mensagem);
  // "a CG tem partida elétrica?", "Ford Ka": sigla ou modelo de 2 letras ("CG 160 Start", "Ka Sedan", "Ka").
  const head = normalize(model).split(" ");
  if (head.length > 0 && /^(?:ka|cg)$/.test(head[0]!) && new RegExp(`\\b${head[0]}\\b`).test(folded)) {
    return true;
  }
  for (const needle of modelMatchNeedles(model)) {
    if (needle.includes(" ") ? folded.includes(needle) : new RegExp(`\\b${needle}\\b`).test(folded)) {
      return true;
    }
    if (!needle.includes(" ") && compactMsg.includes(needle) && needle.length >= 3) {
      return true;
    }
  }
  const compactModel = compactAlnum(model);
  if (compactModel.length >= 4) {
    const words = normalize(model).split(" ").filter(Boolean);
    const first = compactAlnum(model.split(/[\s./-]+/)[0] ?? "");
    const allowFirstPrefixEdit =
      first.length >= 4 && !(words.length > 1 && MODEL_MODIFIER_PREFIX.test(first));
    for (const token of compactMsg
      ? normalize(mensagem).split(" ").flatMap((part) => {
          const compact = compactAlnum(part);
          return compact.length >= 4 ? [compact] : [];
        })
      : []) {
      if (isEditDistanceAtMostOne(token, compactModel)) return true;
      if (allowFirstPrefixEdit && isEditDistanceAtMostOne(token, first)) return true;
    }
  }
  return false;
}

function mentionedModelGroups<T extends { model: string }>(stock: T[], mensagem: string) {
  const models = new Map<string, T[]>();
  const foldedMsg = normalize(mensagem);
  for (const vehicle of stock) {
    if (!messageMentionsModel(mensagem, vehicle.model)) continue;
    // "quero um sedan" não cita o "Ka Sedan": com palavra de carroceria no nome, precisa da outra palavra.
    const words = normalize(vehicle.model).split(/[^a-z0-9]+/).filter(Boolean);
    if (words.length > 1 && words.some(word => parseBodyStyleFilter(word))) {
      const head = words.find(word => !parseBodyStyleFilter(word));
      if (head && !new RegExp(`(?:^|[^a-z0-9])${head}(?:$|[^a-z0-9])`).test(foldedMsg)) continue;
    }
    const model = normalize(vehicle.model);
    const list = models.get(model) ?? [];
    list.push(vehicle);
    models.set(model, list);
  }
  // "Palio Weekend", "BIZ 125", "HB20S" escritos por inteiro: o irmão de nome mais curto sai.
  const folded = ` ${normalize(mensagem).replace(/[^a-z0-9]+/g, " ")} `;
  const spaced = (model: string) => model.replace(/[^a-z0-9]+/g, " ").trim();
  const written = [...models.keys()].filter(model => spaced(model) && folded.includes(` ${spaced(model)} `));
  for (const model of [...models.keys()]) {
    const longer = written.find(other => other !== model && spaced(other).startsWith(spaced(model)) && spaced(other).length > spaced(model).length);
    if (longer && !folded.replaceAll(` ${spaced(longer)} `, " ").includes(` ${spaced(model)} `)) models.delete(model);
  }
  // "HB20 ou Mobi": o HB20S (só parecido, não escrito) não entra quando o HB20 foi escrito.
  for (const model of [...models.keys()]) {
    if (written.includes(model)) continue;
    const shorter = written.find(other => other !== model && spaced(model).startsWith(spaced(other)));
    if (shorter) models.delete(model);
  }
  return models;
}

/** Um único modelo citado (ex.: “hb20 baratinho”) — não mistura irmão de outra família. */
export function singleMentionedModelPool<T extends { model: string }>(
  stock: T[],
  mensagem: string,
): T[] | null {
  const models = mentionedModelGroups(stock, mensagem);
  if (models.size !== 1) return null;
  return [...models.values()][0] ?? null;
}

/** Dois ou três modelos nomeados (“HB20 ou Onix”, “Pulse vs Argo”). */
export function mentionedModelPools(
  stock: ChatVehicleRecord[],
  mensagem: string,
): ChatVehicleRecord[][] {
  const models = mentionedModelGroups(stock, mensagem);
  return [...models.values()].filter((group) => group.length > 0);
}

function pickFromModelGroup(group: ChatVehicleRecord[]) {
  return [...group].sort((a, b) => Number(!!a.consigned) - Number(!!b.consigned) || a.price - b.price || a.km - b.km)[0] ?? null;
}

export function pickComparedModelVehicles(
  stock: ChatVehicleRecord[],
  mensagem: string,
  limit = 3,
): ChatVehicleRecord[] {
  const groups = mentionedModelPools(stock, mensagem);
  // “Civic 2020 ou 2015”: duas unidades da mesma família também são comparação.
  if (groups.length === 1 && asksToCompareModels(mensagem)) {
    const years = [...new Set(mensagem.match(/\b(?:19|20)\d{2}\b/g) ?? [])];
    if (years.length >= 2) {
      const units = years.flatMap(year => {
        const unit = pickFromModelGroup(groups[0]!.filter(vehicle => vehicle.yearModel === Number(year)));
        return unit ? [unit] : [];
      }).slice(0, limit);
      return units.length >= 2 ? units : [];
    }
  }
  if (groups.length === 1 && asksToCompareModels(mensagem)) {
    const sides = normalize(mensagem).split(/\s+(?:ou|versus|vs|e)\s+/);
    const units = sides.flatMap(side => {
      const tokens = side.split(" ").filter(token => token.length >= 3 && !WAITLIST_STOP.test(token));
      const rows = groups[0]!.filter(vehicle => tokens.some(token => normalize(vehicle.version ?? "").split(" ").includes(token)));
      const unit = rows.length === 1 ? rows[0] : null;
      return unit ? [unit] : [];
    });
    const unique = [...new Map(units.map(vehicle => [vehicle.id, vehicle])).values()];
    if (unique.length >= 2) return unique.slice(0, limit);
  }
  if (groups.length < 2) return [];
  const picks: ChatVehicleRecord[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    // Cada lado conserva seu próprio motor/versão, sem filtrar o outro modelo.
    const side = mensagem.split(/\s+(?:ou|versus|vs|e)\s+|[,;:]/i).find(part => mentionedModelPools(group, part).length > 0) ?? mensagem;
    const liters = parseChatDisplacementFilter(side);
    const narrowed = group.filter(vehicle => liters == null || parseChatDisplacementFilter(`${vehicle.engine ?? ""} ${vehicle.version ?? ""} ${vehicle.model}`) === liters);
    const vehicle = pickFromModelGroup(narrowed);
    if (!vehicle || seen.has(vehicle.id)) continue;
    seen.add(vehicle.id);
    picks.push(vehicle);
    if (picks.length >= limit) break;
  }
  return picks.length >= 2 ? picks : [];
}

/** Opcional de um carro do estoque citado pelo nome, fora da ficha dele
 * ("O City EXL 2018 tem airbags laterais?"): só quando o nome (e o ano/versão,
 * se houver mais de uma unidade) aponta para UMA unidade. Senão, null.
 */
export function namedUnitForEquipment(
  stock: ChatVehicleRecord[],
  mensagem: string,
): ChatVehicleRecord | null {
  if (!asksAboutEquipment(mensagem)) return null;
  const pool = resolveNamedModelPool(stock, mensagem);
  if (!pool?.length) return null;
  // Ficha sem nenhum opcional cadastrado não é base para dizer "não consta": segue o fluxo antigo.
  const filled = (unit: ChatVehicleRecord) => (unit.accessories ?? []).length > 0 ? unit : null;
  if (pool.length === 1) return filled(pool[0]!);
  const folded = normalize(mensagem);
  const years: string[] = folded.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  let narrowed = years.length ? pool.filter(vehicle => years.includes(String(vehicle.yearModel))) : pool;
  const engines: string[] = mensagem.match(/\b\d[.,]\d\b/g)?.map(value => value.replace(",", ".")) ?? [];
  if (narrowed.length > 1 && engines.length) {
    const byEngine = narrowed.filter(vehicle => engines.some(engine => `${vehicle.engine ?? ""} ${vehicle.version ?? ""}`.replace(/,/g, ".").includes(engine)));
    if (byEngine.length) narrowed = byEngine;
  }
  if (narrowed.length > 1) {
    const byTrim = narrowed.filter(vehicle => {
      const trim = normalize(vehicle.version ?? "").split(" ")[0] ?? "";
      return /^[a-z]{2,}$/.test(trim) && new RegExp(`\\b${trim}\\b`).test(folded);
    });
    if (byTrim.length) narrowed = byTrim;
  }
  return narrowed.length === 1 ? filled(narrowed[0]!) : null;
}

/** Modelos citados de verdade: "sedan" sozinho não cita o "Ka Sedan" (precisa do "Ka"). */
function namedModelPools(stock: ChatVehicleRecord[], mensagem: string) {
  const folded = normalize(mensagem);
  return mentionedModelPools(stock, mensagem).filter(pool => {
    const words = normalize(pool[0]?.model ?? "").split(/[^a-z0-9]+/).filter(Boolean);
    if (!words.some(word => parseBodyStyleFilter(word))) return true;
    const head = words.find(word => !parseBodyStyleFilter(word));
    return !head || new RegExp(`(?:^|[^a-z0-9])${head}(?:$|[^a-z0-9])`).test(folded);
  });
}

/** Um modelo citado. "HB20" também casa o HB20S: fica o modelo escrito por inteiro, se for um só. */
function resolveNamedModelPool(stock: ChatVehicleRecord[], mensagem: string): ChatVehicleRecord[] | null {
  const folded = normalize(mensagem);
  const named = namedModelPools(stock, mensagem);
  if (named.length === 1) return named[0]!;
  if (named.length < 2) return null;
  const whole = named.filter(pool => {
    const model = normalize(pool[0]?.model ?? "").replace(/[^a-z0-9]+/g, " ").trim();
    return model && new RegExp(`(?:^|[^a-z0-9])${model.replace(/ /g, "[^a-z0-9]*")}(?:$|[^a-z0-9])`).test(folded);
  });
  return whole.length === 1 ? whole[0]! : null;
}

export function matchFocusedVehicle(
  mensagem: string,
  stock: ChatVehicleRecord[],
  preferredVehicleId?: string,
): ChatVehicleRecord | null {
  if (stock.length === 0) return null;
  const mentioned = singleMentionedModelPool(stock, mensagem);
  if (
    preferredVehicleId &&
    isAnaphoricVehicleFollowUp(mensagem) &&
    !mentioned
  ) {
    return stock.find((vehicle) => vehicle.id === preferredVehicleId) ?? null;
  }
  const pool = mentioned ?? stock;
  const matched = matchInterestVehicle(
    mensagem,
    pool,
    mentioned ? 1 : 2,
    preferredVehicleId,
  );
  if (matched) return matched;
  if (mentioned?.length === 1) return mentioned[0]!;
  if (mentioned && mentioned.length > 1) {
    const withRange = mentioned.find((vehicle) =>
      typicalConsumptionRange({
        fuel: vehicle.fuel,
        engine: vehicle.engine,
        version: vehicle.version,
        category: vehicle.category ?? "carro",
      }),
    );
    return withRange ?? mentioned[0]!;
  }
  return matchInterestVehicle(mensagem, stock, 1, preferredVehicleId);
}

export function chatPromptStockOpts(mensagem: string): ChatStockPromptOpts {
  return {
    consumption: asksAboutConsumption(mensagem),
    equipment:
      asksAboutEquipment(mensagem) || asksAboutNamedGear(mensagem),
  };
}

/** Recorte enxuto do estoque para o prompt — não manda 80 fichas completas. */
export function selectVehiclesForChatPrompt(
  stock: ChatVehicleRecord[],
  mensagem: string,
  activeVehicle?: ChatVehicleRecord,
  limit = CHAT_PROMPT_STOCK_LIMIT,
): ChatVehicleRecord[] {
  if (stock.length === 0) return [];
  const mode = chatRankMode(mensagem);
  const guided =
    mode === "power" ||
    mode === "family" ||
    mode === "starter" ||
    mode === "economy";
  const narrow = (rows: ChatVehicleRecord[]) => {
    let next = rows;
    const geared = filterStockByTransmission(next, mensagem);
    if (parseTransmissionFilter(mensagem) && geared.length > 0) next = geared;
    const styled = filterStockByBody(next, mensagem);
    if (parseBodyStyleFilter(mensagem) && styled.length > 0) next = styled;
    const cap = parsePriceLimit(mensagem);
    if (cap != null) {
      const priced = next.filter((vehicle) => vehicle.price <= cap);
      if (priced.length > 0) next = priced;
    }
    return guided ? rankChatVehicles(next, mensagem) : next;
  };
  const compared = pickComparedModelVehicles(stock, mensagem);
  if (compared.length >= 2) {
    const rows = guided ? narrow(compared) : compared;
    return uniqueChatVehicles([activeVehicle, ...rows], limit);
  }
  const mentioned = mentionedModelGroups(stock, mensagem);
  if (mentioned.size > 0) {
    const rows = guided
      ? narrow([...mentioned.values()].flat())
      : [...mentioned.values()].flat();
    return uniqueChatVehicles([activeVehicle, ...rows], limit);
  }
  const focused = matchFocusedVehicle(mensagem, stock, activeVehicle?.id);
  if (
    focused &&
    (asksAboutConsumption(mensagem) ||
      asksAboutEquipment(mensagem) ||
      asksAboutNamedGear(mensagem) ||
      asksAboutKm(mensagem) ||
      asksAboutAvailability(mensagem))
  ) {
    return uniqueChatVehicles([activeVehicle, focused], limit);
  }
  const filtered = matchedChatStock(mensagem, stock);
  const pool = filtered.length > 0 ? filtered : stock;
  const sorted = guided
    ? rankChatVehicles(pool, mensagem)
    : parsePriceLimit(mensagem) != null || parseCheapIntent(mensagem)
      ? [...pool].sort((a, b) => a.price - b.price)
      : pool;
  return uniqueChatVehicles([activeVehicle, ...sorted], limit);
}

function uniqueChatVehicles(
  rows: Array<ChatVehicleRecord | undefined>,
  limit: number,
) {
  const seen = new Set<string>();
  const next: ChatVehicleRecord[] = [];
  for (const vehicle of rows) {
    if (!vehicle || seen.has(vehicle.id)) continue;
    seen.add(vehicle.id);
    next.push(vehicle);
    if (next.length >= limit) break;
  }
  return next;
}

/** Casa o texto do interesse com um anúncio do estoque, se der. */
export function matchInterestVehicle(
  interest: string | undefined,
  stock: ChatVehicleRecord[],
  minScore = 2,
  preferredVehicleId?: string,
) {
  const needle = normalize(interest ?? "");
  if (!needle || stock.length === 0) return null;

  let best: ChatVehicleRecord | null = null;
  let bestScore = 0;

  for (const vehicle of stock) {
    const hay = normalize(
      `${vehicle.brand} ${vehicle.model} ${vehicle.version ?? ""} ${vehicle.yearModel}`,
    );
    let score = 0;
    for (const part of needle.split(" ").filter((token) => token.length >= 3)) {
      if (hay.includes(part)) score += 1;
    }
    const compactNeedle = compactAlnum(interest ?? "");
    const compactHay = compactAlnum(
      `${vehicle.brand} ${vehicle.model} ${vehicle.version ?? ""} ${vehicle.yearModel}`,
    );
    const compactModel = compactAlnum(vehicle.model);
    if (compactModel.length >= 3 && compactNeedle.includes(compactModel)) {
      score += 3;
    }
    if (compactModel.length >= 4) {
      for (const token of needle.split(" ").map((part) => compactAlnum(part)).filter((part) => part.length >= 4)) {
        if (isEditDistanceAtMostOne(token, compactModel)) score += 3;
      }
    }
    if (compactHay && compactNeedle && compactHay.includes(compactNeedle) && compactNeedle.length >= 4) {
      score += 2;
    }
    const model = normalize(vehicle.model);
    const brand = normalize(vehicle.brand);
    const version = normalize(vehicle.version ?? "");
    if (model.length >= 3 && needle.includes(model)) score += 2;
    if (brand.length >= 3 && needle.includes(brand)) score += 1;
    for (const part of needle.split(" ").filter((token) => token.length >= 4)) {
      if (version.includes(part)) score += 2;
    }
    if (hay.includes(needle)) score += 3;
    if (preferredVehicleId && vehicle.id === preferredVehicleId) {
      if (needle.includes(model) || (brand && needle.includes(brand))) {
        score += 3;
      }
    }
    // Empate (ex.: só "Civic"): a unidade própria vem antes da consignada.
    const ownWinsTie = score === bestScore && !!best?.consigned && !vehicle.consigned;
    if (score > bestScore || (score > 0 && ownWinsTie)) {
      best = vehicle;
      bestScore = score;
    }
  }

  return bestScore >= minScore ? best : null;
}

const GENERIC_STOCK_TOKEN =
  /^(tem|vende|vendem|estoque|carro|carros|modelo|marca|ano|seminovo|preco|valor|qual|quanto|quais|ate|mil|forte|fortes|motorizado|motorizada|potente|potentes|pegada|torque|esportivo|esportiva|familia|familiar|espacoso|espacosa|economico|economica|hatch|sedan|suv|pickup|picape|perua|primeiro|primeira|cidade|aplicativo|uber)$/;

export function formatVehicleLine(vehicle: ChatVehicleRecord) {
  const version = shortVersion(vehicle.version, vehicle.model);
  return `${vehicle.brand} ${vehicle.model}${version ? ` ${version}` : ""} ${vehicle.yearModel} · ${vehicle.km.toLocaleString("pt-BR")} km · R$ ${vehicle.price.toLocaleString("pt-BR")}`;
}

/** “Civic EXL 2020” / “Lancer 2.0 2014”: nome curto da linha do ranking (km e preço ficam nos cards). */
export function rankLineName(vehicle: ChatVehicleRecord) {
  const model = formatModelName(vehicle.model || vehicle.brand).trim();
  if (/^biz$/i.test(model) && /110i/i.test(vehicle.version ?? "")) return `Biz 110i ${vehicle.yearModel}`;
  const first = shortVersion(vehicle.version, vehicle.model).split(" ")[0] ?? "";
  const trim = /^[a-z]/i.test(first) && !/^(flex|flexone|fire|evo|automatic[oa]|manual|completo)$/i.test(first)
    ? first
    : /^\d\.\d$/.test(first)
      ? first
      : "";
  return `${model}${trim ? ` ${trim}` : ""} ${vehicle.yearModel}`.trim();
}

/** Frase curta + uma linha por carro só com o dado pedido. O chat desenha as linhas “• ” como lista. */
export function formatRankList(lead: string, rows: Array<{ name: string; value?: string | null }>) {
  const lines = rows.map((row) => `• ${row.name}${row.value ? ` — ${row.value}` : ""}`);
  return `${lead}\n${lines.join("\n")}`;
}

export function talkName(vehicle: ChatVehicleRecord) {
  const name = formatModelName(vehicle.model || vehicle.brand).trim();
  const article = (vehicle.category ?? "carro") === "moto" ? "a" : "o";
  const labeled = `${article} ${name}`;
  return {
    name,
    labeled,
    cap: labeled.charAt(0).toUpperCase() + labeled.slice(1),
  };
}

function formatChatKm(km: number) {
  if (km >= 10_000) return `${Math.round(km / 1000)} mil km`;
  return `${km.toLocaleString("pt-BR")} km`;
}

/** "Automático" → "automática" para moto; câmbio sem gênero (CVT, manual) fica como está. */
function spokenTransmission(vehicle: ChatVehicleRecord) {
  const text = (vehicle.transmission ?? "").trim().toLowerCase();
  if (!text) return "";
  const spoken = text.replace(/\bcvt\b/g, "CVT");
  return (vehicle.category ?? "carro") === "moto" ? spoken.replace(/o$/, "a") : spoken;
}

/** Um anúncio em frase falada, sem o prefixo de busca. */
function spokenListing(vehicle: ChatVehicleRecord) {
  const gear = spokenTransmission(vehicle);
  return `${talkName(vehicle).cap} ${vehicle.yearModel} está com ${formatChatKm(vehicle.km)}${gear ? `, é ${gear}` : ""} e sai por ${formatChatPrice(vehicle.price)}.`;
}

function isAutomaticVehicle(vehicle: ChatVehicleRecord) {
  // Semiautomático (Biz, embreagem automática) não é câmbio automático.
  const value = normalize(vehicle.transmission ?? "");
  return /automatic|cvt/.test(value) && !/semi/.test(value);
}

function isManualVehicle(vehicle: ChatVehicleRecord) {
  const value = normalize(vehicle.transmission ?? "");
  return /manual/.test(value) && !/automatic/.test(value);
}

function joinPtNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} e ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export function hasConsumptionFigures(text: string) {
  return /\d+\s*[–\-]\s*\d+\s*km\s*\/?\s*l/i.test(text);
}

export function consumptionReplyLooksBroken(text: string) {
  const trimmed = text.trim();
  const folded = normalize(trimmed);
  if (/fica\s+nenhum desses/.test(folded)) return true;
  if (/catalogo fica\s*(nenhum desses|este usado)/.test(folded)) return true;
  if (
    /faixa t[ií]pica de catalogo fica\s*$/i.test(trimmed) ||
    /catalogo fica\s*$/.test(folded)
  ) {
    return true;
  }
  if (
    /(consumo|catalogo|faixa tipica)/.test(folded) &&
    !hasConsumptionFigures(trimmed) &&
    /\bfica\b/.test(folded)
  ) {
    return true;
  }
  if (!hasConsumptionFigures(trimmed)) {
    if (
      /faixa t[ií]pica de catalogo/.test(folded) &&
      !/\d+\s*[–\-]\s*\d+/.test(trimmed)
    ) {
      return true;
    }
    if (
      (/^(para o|para a)\b/.test(folded) ||
        (/^(no|na)\b/.test(folded) &&
          /\b(motor|flex|catalogo|consumo)\b/.test(folded))) &&
      trimmed.length < 180 &&
      !/nao tenho faixa|nao foi medido|whatsapp|wa\.me/.test(folded)
    ) {
      return true;
    }
  }
  return false;
}

const MEASURED_DISCLAIMER = "Este usado não foi medido na loja.";
const MEASURED_DISCLAIMER_PLURAL =
  "Nenhum desses usados foi medido na loja.";

export function formatFocusedConsumptionReply(vehicle: ChatVehicleRecord) {
  const named = talkName(vehicle);
  const range = typicalConsumptionRange({
    fuel: vehicle.fuel,
    engine: vehicle.engine,
    version: vehicle.version,
    category: vehicle.category ?? "carro",
  });
  if (!range?.kmL || range.label === "elétrico") {
    if (range?.label === "elétrico") {
      return `Para ${named.labeled}, o catálogo não fala em km/l — é elétrico (autonomia da bateria). ${MEASURED_DISCLAIMER}`;
    }
    return `Não tenho faixa de catálogo na ficha d${named.labeled} — a loja não mediu este usado. Se quiser, o consultor confirma no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  }
  const subject = joinNameAndMotor(named.labeled, range.label);
  const gas = range.gasolineKmL ?? range.kmL;
  if (range.ethanolKmL) {
    return `Para ${subject}, a faixa típica de catálogo fica ${gas} na cidade na gasolina e ${range.ethanolKmL} no álcool. ${MEASURED_DISCLAIMER}`;
  }
  return `Para ${subject}, a faixa típica de catálogo fica ${gas} na cidade. ${MEASURED_DISCLAIMER}`;
}

const ACCESSORY_CATEGORY_PREFIX_RE =
  /^(?:conforto(?:\s+e\s+conveni[eê]ncia)?|seguran[cç]a|tecnologia|facilidades?|outros?(?:\s+opcionais|\s+itens)?|exterior|interior|multim[ií]dia|performance|desempenho|est[eé]tica|visual|som(?:\s+e\s+multim[ií]dia)?|conveni[eê]ncia|conectividade|ilumina[cç][aã]o|acabamento|bancos?|c[aâ]mbio(?:\s+e\s+dire[cç][aã]o)?|dire[cç][aã]o|itens?\s+de\s+s[eé]rie|opcionais?|equipamentos?|destaques?|extras?|geral|acess[oó]rios?)\s*:\s*/i;

const GENERIC_STORE_ACCESSORY_RE =
  /^(?:aceita(?:mos)?\s+troca|troca\s+com\s+troco|financia(?:mos|mento)|em\s+at[eé]\s+\d+x|pronta\s+entrega|consulte\s+condi[cç][oõ]es|aceita\s+carta\s+de\s+cr[eé]dito|cons[oó]rcio|pego\s+seu\s+usado|laudo\s+cautelar|ipva\s+pago|licenciado|documenta[cç][aã]o\s+em\s+dia|garantia(?:\s+de\s+f[aá]brica|\s+da\s+loja)?|revisad[oa](?:\s+em\s+concession[aá]ria)?|[uú]nic[oa]\s+don[oa]|manual\s+e\s+chave\s+reserva|chave\s+reserva|todo\s+revisado|impec[aá]vel|extra|nov[oa]|super\s+conservad[oa]|sem\s+detalhes|estado\s+de\s+zero|periciad[oa])$/i;

const PROSE_FORBIDDEN_ACCESSORY_RE =
  /parcelas?\b|r\$|entrada\s+de|\b\d+\s*(?:cv|cavalos?)\b|\b\d+\s*marchas?\b/i;

const ACCESSORY_TOKEN_CASING: Readonly<Record<string, string>> = {
  abs: "ABS",
  ebd: "EBD",
  esp: "ESP",
  esc: "ESC",
  asr: "ASR",
  tcs: "TCS",
  isofix: "ISOFIX",
  gps: "GPS",
  led: "LED",
  drl: "DRL",
  cvt: "CVT",
  usb: "USB",
  bluetooth: "Bluetooth",
  apple: "Apple",
  carplay: "CarPlay",
  android: "Android",
  auto: "Auto",
  "4x4": "4x4",
  awd: "AWD",
  fwd: "FWD",
  rwd: "RWD",
  tft: "TFT",
  hd: "HD",
  hdmi: "HDMI",
  "wi-fi": "Wi-Fi",
  wifi: "Wi-Fi",
  nfc: "NFC",
  tpms: "TPMS",
  hud: "HUD",
  acc: "ACC",
  aeb: "AEB",
  lka: "LKA",
  bsm: "BSM",
  hsa: "HSA",
  hdc: "HDC",
  hhc: "HHC",
  "am/fm": "AM/FM",
  mp3: "MP3",
  dvd: "DVD",
  cd: "CD",
  keyless: "Keyless",
  "start/stop": "Start/Stop",
  mylink: "MyLink",
  uconnect: "Uconnect",
  sync: "SYNC",
  media: "Media",
  nav: "Nav",
};

/** Remove prefixos crus de categoria ("Conforto:", "Segurança:", etc.) do início do opcional. */
export function stripAccessoryCategoryPrefix(value: string): string {
  let clean = value.replace(/\s+/g, " ").trim();
  while (ACCESSORY_CATEGORY_PREFIX_RE.test(clean)) {
    clean = clean.replace(ACCESSORY_CATEGORY_PREFIX_RE, "").trim();
  }
  return clean;
}

/** Formata o nome de um acessório para fluir bem no meio de uma frase em português. */
export function formatAccessoryForProse(value: string): string {
  const clean = stripAccessoryCategoryPrefix(value);
  if (!clean) return "";
  const words = clean.split(/\s+/);
  return words
    .map((word, index) => {
      const match = word.match(/^([("'[\]]*)(.*?)([)"'[\],.;:]*)$/);
      if (!match) return word;
      const [, leading = "", core = "", trailing = ""] = match;
      const lower = core.toLowerCase();
      const mapped = ACCESSORY_TOKEN_CASING[lower];
      if (mapped) return `${leading}${mapped}${trailing}`;
      if (index === 0) {
        if (/^[A-Z0-9/]{2,}$/.test(core)) return `${leading}${core}${trailing}`;
        if (/^[A-ZÀ-Ú][a-zà-ú-]+$/.test(core)) {
          return `${leading}${core.charAt(0).toLowerCase()}${core.slice(1)}${trailing}`;
        }
      }
      return `${leading}${core}${trailing}`;
    })
    .join(" ");
}

/** Limpa, filtra itens de loja e deduplica acessórios para uso em prosa corrida. */
export function cleanChatAccessoriesForProse(items: string[], limit = 2): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const stripped = stripAccessoryCategoryPrefix(raw);
    if (!stripped || stripped.length < 2 || stripped.length >= 55) continue;
    if (/^(?:nas? |nos? |dianteiros? |traseiros? |completo$|completa$|com |e )/i.test(stripped)) continue;
    if (GENERIC_STORE_ACCESSORY_RE.test(stripped)) continue;
    if (PROSE_FORBIDDEN_ACCESSORY_RE.test(stripped)) continue;
    const key = normalize(stripped);
    if (!key || seen.has(key)) continue;
    const formatted = formatAccessoryForProse(stripped);
    if (!formatted) continue;
    seen.add(key);
    out.push(formatted);
    if (out.length >= limit) break;
  }
  return out;
}

/** Descarta fragmentos de importação; preserva rótulos completos sem despejar descrições longas. */
export function normalizeChatAccessories(items: string[]) {
  return [...new Set(items.map(value => stripAccessoryCategoryPrefix(value))
    .filter(value => value.length >= 2 && !/^(?:nas? |nos? |dianteiros? |traseiros? |completo$|completa$|com |e )/i.test(value))
    .map(value => value.replace(/\s+(?:com função|com funcao|com sistema|nas? \d|nos? \d).*$/i, "")))];
}

/**
 * Dicionário de sinônimos dos opcionais: [rótulo, pergunta do cliente, item cadastrado na ficha].
 * O chat consulta a ficha por aqui antes de responder: item que está na ficha nunca é negado.
 * Ordem importa só para exibição; cada pergunta pode casar mais de um item.
 */
const EQUIPMENT_ITEMS = [
  ["troca de marchas no volante (paddle shift)", /borboletas?|paddle|\baletas?\b|\bshift\b|(?:troca\w*|passa\w*|muda\w*)\s+(?:a |as |de )?marchas?\s+(?:no|pelo|atras do) volante|marchas? no volante/, /paddle|borboleta|\baletas?\b|marchas?\b.{0,30}\bvolante|volante\b.{0,30}\b(?:paddle|marchas?)/],
  ["Apple CarPlay / Android Auto", /carplay|car play|android auto|espelh\w*/, /carplay|android auto|espelhamento/],
  ["central multimídia", /multimidia|\bcentral\b|\btela\b(?!.{0,12}\b(?:painel|tft)\b)/, /^(?!.*ar[- ]?condicionado).*?(?:multimidia|carplay|android auto|central (?:de )?(?:midia|entretenimento)|tela (?:touch|sensivel)|media ?nav|mylink|my link|uconnect|intellilink|\bsync\b|\bgps\b)/],
  ["teto solar", /teto solar|teto panoramico|sunroof|\btem teto\b(?! de)/, /teto solar|teto panoramico|teto de vidro|sunroof/],
  ["airbags", /air ?bags?|bolsas? de ar/, /air ?bags?|bolsas? (?:de ar|inflaveis)/],
  ["freios ABS", /\babs\b/, /\babs\b|antitravamento|anti ?bloqueio/],
  ["controle de estabilidade", /controle de (?:estabilidade|tracao)|\besp\b|\bvsa\b/, /controle (?:eletronico )?de (?:estabilidade|tracao)|\b(?:esp|esc|vdc|vsc|vsa)\b/],
  ["câmera de ré", /cameras?/, /camera/],
  ["piloto automático adaptativo (ACC)", /adaptativo|\bacc\b/, /adaptativo|\bacc\b/],
  ["piloto automático", /piloto automatic\w*|controle de cruzeiro|cruise|\bacc\b/, /piloto automatico|cruise control|controle de (?:cruzeiro|velocidade)/],
  ["direção elétrica", /direcao (?:eletrica|eletroassistida)/, /direcao (?:eletrica|eletroassistida)|direcao eletrica progressiva/],
  ["direção hidráulica", /direcao hidraulica/, /direcao hidraulica/],
  ["ar-condicionado digital", /\bar(?:[- ]?condicionado)? (?:e |eh )?(?:digital|automatico)|dual zone|climatizador digital/, /\bar(?:[- ]?condicionado)? digital|dual zone|climatiz\w* digital/],
  ["ar-condicionado", /ar[- ]?condicionado|\btem ar\b|climatizador/, /ar[- ]?condicionado|\bar digital\b|climatiz/],
  ["sensor de estacionamento", /sensor(?:es)? de (?:estacionamento|re|re)|sensor(?:es)? (?:traseiros?|de marcha a re)/, /sensor(?:es)? de (?:estacionamento|re)\b/],
  ["bancos de couro", /bancos?\b.{0,20}couro|^(?!.*volante).*\bcouro\b/, /\bbancos?\b.*\bcouro\b/],
  ["vidros elétricos", /vidros? eletricos?/, /vidros? eletricos?/],
  ["travas elétricas", /travas? eletricas?/, /travas? eletricas?/],
  ["retrovisores elétricos", /retrovisor(?:es)? eletricos?/, /retrovisor(?:es)? eletricos?/],
  ["bluetooth", /bluetooth/, /bluetooth/],
  ["entrada USB", /\busb\b/, /\busb\b/],
  ["rodas de liga leve", /rodas? de liga|liga leve/, /rodas? de liga/],
  ["partida por botão", /keyless|partida (?:por|no|com) botao|botao de partida|chave presencial|start ?stop/, /keyless|partida (?:por|no) botao|chave presencial|smart entry/],
  ["ISOFIX", /isofix|cadeirinha/, /isofix/],
  ["partida elétrica", /partida eletrica|arranque eletrico/, /partida eletrica/],
  ["painel digital", /painel\b.{0,12}digital|velocimetro digital|\btft\b/, /painel\b.{0,40}digital|velocimetro digital|\btft\b/],
  ["freios CBS (combinados)", /\bcbs\b|freios?\b.{0,8}combinad\w*|frenagem combinada/, /\bcbs\b|freios? combinad|frenagem combinada/],
  ["faróis de neblina", /neblina|farol de milha|farois de milha/, /neblina/],
  ["faróis de LED", /farol de led|farois (?:de |em |full )?led|\bled\b/, /farois? (?:de |em |full )?led|\bled\b/],
  ["acendimento automático dos faróis", /sensor crepuscular|farol automatico|farois automaticos|acendimento automatico/, /crepuscular|acendimento automatico/],
  ["sensor de chuva", /sensor de chuva|limpador automatico/, /sensor de chuva/],
  ["freio de estacionamento eletrônico", /freio de mao eletronico|freio (?:de estacionamento )?eletronico|brake hold|\bepb\b/, /freio de estacionamento eletronico|\bepb\b|brake hold/],
  ["monitoramento de pressão dos pneus", /pressao dos pneus|\btpms\b/, /pressao dos pneus|\btpms\b/],
  ["alarme", /\balarme\b/, /\balarme\b/],
  ["computador de bordo", /computador de bordo/, /computador de bordo/],
  ["volante multifuncional", /volante multifuncional|comandos? no volante/, /volante multifuncional|comandos?\b.{0,20}volante|volante\b.{0,20}comandos/],
] as const;

function askedEquipment(mensagem: string) {
  const folded = normalize(mensagem);
  return EQUIPMENT_ITEMS.filter(([label, question]) => question.test(folded) && !(label === "piloto automático" && /adaptativo|\bacc\b/.test(folded)) && !(label === "ar-condicionado" && /ar digital|dual zone|climatizador digital|ar[- ]?condicionado (?:digital|automatico)/.test(folded)));
}

/** Confere no texto cru da ficha: a limpeza de exibição corta "… com ABS e EBD". */
function unitHasEquipment(vehicle: ChatVehicleRecord, data: RegExp) {
  return (vehicle.accessories ?? []).some(value => data.test(normalize(value)));
}

/** Quantidade e posição precisam aparecer nos próprios itens de airbag da ficha. */
function requestedAirbagDetail(mensagem: string) {
  const text = normalize(mensagem);
  if (!/air ?bags?/.test(text)) return null;
  const count = text.match(/\b(\d+|dois|quatro|seis|oito|dez)\s+air ?bags?\b/);
  const words: Record<string, number> = { dois: 2, quatro: 4, seis: 6, oito: 8, dez: 10 };
  const n = count ? words[count[1]!] ?? Number(count[1]) : null;
  const positions = ([
    ["frontais", /\bfronta(?:l|is)\b/],
    ["laterais", /\blatera(?:l|is)\b/],
    ["de cortina", /\bcortinas?\b/],
  ] as const).filter(([, re]) => re.test(text));
  if (n == null && !positions.length) return null;
  return {
    label: `${n == null ? "" : `${n} `}airbags${positions.length ? ` ${positions.map(([label]) => label).join(" e ")}` : ""}`,
    data: [...(n == null ? [] : [new RegExp(`\\b(?:${n}|${Object.keys(words).find(word => words[word] === n) ?? n})\\s+air ?bags?\\b`)]), ...positions.map(([, re]) => re)],
  };
}

function unitHasAirbagDetail(vehicle: ChatVehicleRecord, detail: NonNullable<ReturnType<typeof requestedAirbagDetail>>) {
  const items = (vehicle.accessories ?? []).map(normalize).filter(value => /air ?bags?/.test(value));
  return detail.data.every(re => items.some(value => re.test(value)));
}

function airbagDetailFallback(vehicles: ChatVehicleRecord[], label: string, stock: ChatVehicleRecord[]) {
  const picks = vehicles.slice(0, 3);
  const names = picks.map(vehicle => chatUnitName(vehicle, stock, true)).join(", ");
  return {
    reply: `As fichas não detalham ${label}; o consultor confirma pelo WhatsApp.${names ? ` ${names} ${picks.length === 1 ? "tem airbags na ficha e está" : "têm airbags na ficha e estão"} aqui.` : ""}`,
    vehicles: picks,
  };
}

const pluralEquipment = (names: string[]) =>
  names.length > 1 || /^(?:(?:[2-9]|\d{2,})\b|airbags\b|freios\b|bancos\b|vidros\b|rodas\b|sensores\b)/i.test(names[0] ?? "");

const joinEquipment = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;

/** Nome da unidade que a diferencia de outra igual no estoque: "Civic EXL 2020". */
export function chatUnitName(vehicle: ChatVehicleRecord, stock: ChatVehicleRecord[] = [], withYear = false) {
  const name = formatModelName(vehicle.model || vehicle.brand).trim();
  const same = stock.filter(other => other.id !== vehicle.id && normalize(other.model) === normalize(vehicle.model));
  if (!same.length && !withYear) return name;
  const trimOf = (unit: ChatVehicleRecord) => (unit.version ?? "").trim().split(/\s+/)[0] ?? "";
  const trim = trimOf(vehicle);
  const showTrim = same.length > 0 && /^[a-z]{2,}$/i.test(trim) &&
    same.some(other => normalize(trimOf(other)) !== normalize(trim)) &&
    !normalize(name).split(" ").includes(normalize(trim));
  const label = showTrim ? `${name} ${trim.length <= 4 ? trim.toUpperCase() : trim.charAt(0).toUpperCase() + trim.slice(1).toLowerCase()}` : name;
  return `${label} ${vehicle.yearModel}`;
}

/** Item longo da ficha vira rótulo curto: "Câmbio borboleta (Paddle Shift) atrás…" → "Câmbio borboleta". */
function shortAccessory(value: string) {
  const base = stripAccessoryCategoryPrefix(value).split(/\s*[(,;:]/)[0]!.trim();
  if (base.length <= 28) return base;
  const words = base.split(/\s+/);
  let out = "";
  for (const word of words) {
    if ((out ? `${out} ${word}` : word).length > 28) break;
    out = out ? `${out} ${word}` : word;
  }
  return out.replace(/\s+(?:de|do|da|dos|das|com|em|e|para|no|na)$/i, "");
}

/**
 * Opcional no estoque inteiro ("quais carros têm airbag?") ou num modelo com mais de
 * uma unidade ("o Civic tem câmera de ré?"): responde pela ficha de cada unidade.
 * Só para os itens de EQUIPMENT_ITEMS; o resto segue o fluxo normal.
 */
/** Motivo de card confirmado somente pelos opcionais cadastrados nesta unidade. */
export function confirmedEquipmentReason(vehicle: ChatVehicleRecord, mensagem: string): string | null {
  const asked = askedEquipment(mensagem);
  const detail = requestedAirbagDetail(mensagem);
  if (!asked.length || !asked.every(([, , data]) => unitHasEquipment(vehicle, data)) ||
      (detail && !unitHasAirbagDetail(vehicle, detail))) return null;
  const labels = asked.map(([label]) => label === "airbags" && detail ? detail.label : label);
  return `${joinEquipment([...new Set(labels)])} na ficha`;
}

export function equipmentAcrossStockReply(
  stock: ChatVehicleRecord[],
  mensagem: string,
): { reply: string; vehicles: ChatVehicleRecord[] } | null {
  const folded = normalize(mensagem);
  const asked = askedEquipment(mensagem);
  if (!asked.length || !asksAboutEquipment(mensagem)) return null;
  if (/\b(esse|essa|este|esta|dele|dela|nele|nela|desse|dessa|deste|desta)\b/.test(folded)) return null;
  const resolved = resolveNamedModelPool(stock, mensagem);
  const pools = resolved ? [resolved] : namedModelPools(stock, mensagem);
  const airbagDetail = requestedAirbagDetail(mensagem);
  const labels = asked.map(([label]) => label === "airbags" && airbagDetail ? airbagDetail.label : label);
  const items = joinEquipment([...new Set(labels)]);
  const m = pluralEquipment(labels) ? "m" : "";
  const hasGeneric = (vehicle: ChatVehicleRecord) => asked.every(([, , data]) => unitHasEquipment(vehicle, data));
  const has = (vehicle: ChatVehicleRecord) => hasGeneric(vehicle) && (!airbagDetail || unitHasAirbagDetail(vehicle, airbagDetail));
  if (pools.length === 1) {
    const pool = pools[0]!;
    if (pool.length < 2 || namedUnitForEquipment(stock, mensagem)) return null;
    // Algum carro sem nada na ficha, ou pergunta que já aponta uma unidade (ano/motor): fluxo antigo.
    if (pool.some(unit => !(unit.accessories ?? []).length)) return null;
    if (/\b(?:19|20)\d{2}\b|\b\d[.,]\d\b/.test(folded)) return null;
    if (airbagDetail && !pool.some(has)) return airbagDetailFallback(pool.filter(hasGeneric), airbagDetail.label, stock);
    const limit = Math.min(chatPickLimit(mensagem), 3);
    const poolWithItem = pool.filter(has);
    const poolWithout = pool.filter(unit => !has(unit));
    let units: ChatVehicleRecord[];
    if (poolWithItem.length > 0 && poolWithout.length > 0) {
      if (limit === 2) {
        units = [poolWithItem[0]!, poolWithout[0]!].sort((a, b) => a.yearModel - b.yearModel);
      } else {
        const pickWith = poolWithItem.slice(0, 2);
        const pickWithout = poolWithout.slice(0, 3 - pickWith.length);
        units = [...pickWith, ...pickWithout].sort((a, b) => a.yearModel - b.yearModel);
      }
    } else {
      units = [...pool].sort((a, b) => a.yearModel - b.yearModel).slice(0, limit);
    }
    const withItem = units.filter(has);
    const without = units.filter(unit => !has(unit));
    const names = (list: ChatVehicleRecord[]) => joinEquipment(list.map(unit => chatUnitName(unit, stock, true)));
    const model = formatModelName(units[0]!.model || units[0]!.brand).trim();
    const confirm = `Pra não te passar informação errada, o vendedor confirma pelas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`;
    if (!without.length) {
      return { reply: `Temos ${units.length} ${model} e, na ficha dos ${units.length === 2 ? "dois" : units.length}, consta${m} ${items}: ${names(units)}. Qualquer detalhe, o vendedor mostra nas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`, vehicles: units };
    }
    if (!withItem.length) {
      return { reply: `Na ficha dos nossos ${model} (${names(units)}) não consta${m} ${items}. ${confirm}`, vehicles: units };
    }
    return { reply: `Temos ${units.length} ${model}: na ficha do ${names(withItem)} consta${m} ${items}; na do ${names(without)}, não aparece${m}. ${confirm}`, vehicles: [...withItem, ...without] };
  }
  if (pools.length > 1) return null;
  // Estoque inteiro: cara de busca ("quais", "carros com", "algum") ou outro filtro, e nenhum modelo citado.
  // Filtro de verdade (câmbio, preço, ano/km, carroceria); "carros"/"motos" sozinho é só a categoria.
  const filtered =
    asksForTurbo(mensagem) ||
    parseChatDisplacementFilter(mensagem) != null ||
    parseTransmissionFilter(mensagem) != null ||
    parsePriceLimit(mensagem) != null ||
    Object.keys(equipmentRanges(mensagem)).length > 0 ||
    parseBodyStyleFilter(mensagem) != null;
  if (!filtered && !/\b(quais|qual|que carros?|algum|alguma|carros?|modelos?|veiculos?|opcoes|estoque|motos?)\b/.test(folded)) return null;
  // Critério subjetivo sem filtro objetivo (econômico, família…) fica com a busca normal, que sabe ranquear.
  // Diesel o filtro não lê: não arrisca. Econômico, barato, família etc. ordenam os que têm o item.
  if (/\bdiesel\b/.test(folded)) return null;
  // Ano citado que o filtro não entendeu: não arrisca ignorar o ano.
  const yearRange = equipmentRanges(mensagem);
  if (/\b(?:19|20)\d{2}\b/.test(folded) && yearRange.minYear == null && yearRange.maxYear == null) return null;
  const wantsMoto = resolveChatCategory(mensagem) === "moto" || /\bmotos?\b/.test(folded);
  const base = stock.filter(vehicle => ((vehicle.category ?? "carro") === "moto") === wantsMoto);
  const extraYear = equipmentRanges(mensagem).minYear;
  // "o mais barato": é ordem, não recorte. O recorte confere a ficha de TODOS os carros do filtro.
  const filterText = mensagem.replace(/\b(?:mais |bem )?(?:barat[oa]s?|baratinh[oa]s?|em conta|preco baixo|valor baixo|pechincha|promocao)\b/gi, " ");
  const scope = (filtered ? filterStockByPrice(applyChatStockFilters(base, filterText), mensagem) : base)
    .filter(vehicle => extraYear == null || vehicle.yearModel >= extraYear);
  if (!scope.length) {
    if (!filtered) return null;
    // Nada com esses filtros: diz isso e mostra o mais perto que tem o item (mesma carroceria/câmbio, se houver).
    const phraseEmpty = describeEquipmentScope(mensagem, wantsMoto);
    const sameKind = filterStockByTransmission(parseBodyStyleFilter(mensagem) ? filterStockByBody(base, mensagem) : base, mensagem).filter(has);
    const pool = (sameKind.length ? sameKind : base.filter(has)).sort((a, b) => a.price - b.price || b.yearModel - a.yearModel);
    const near = pool[0];
    const nearText = near
      ? ` Com ${items} na ficha, o mais perto é ${talkName(near).labeled.split(" ")[0]} ${chatUnitName(near, base, true)} (R$ ${near.price.toLocaleString("pt-BR")}).`
      : "";
    return {
      reply: `No estoque de agora não temos ${phraseEmpty.one}.${nearText} Se quiser, o consultor te avisa quando chegar: ${CHAT_WHATSAPP_URL}`,
      vehicles: pool.slice(0, 3),
    };
  }
  const mode = chatRankMode(mensagem);
  const byYear = scope.filter(has).sort((a, b) => b.yearModel - a.yearModel || a.price - b.price);
  const found = rankEquipmentFound(byYear, mensagem, mode);
  const phrase = describeEquipmentScope(mensagem, wantsMoto);
  if (!found.length && airbagDetail) {
    const generic = scope.filter(hasGeneric).sort((a, b) => b.yearModel - a.yearModel || a.price - b.price);
    return airbagDetailFallback(generic, airbagDetail.label, stock);
  }
  // Só nega quando a ficha de TODOS os carros do recorte foi checada (nenhuma vazia).
  const unchecked = scope.filter(unit => !(unit.accessories ?? []).length);
  if (!found.length && unchecked.length) {
    return {
      reply: `Pra ${phrase.many} com ${items}, o vendedor confirma rapidinho pelas fotos ou no WhatsApp: nem todas as fichas listam os opcionais. ${CHAT_WHATSAPP_URL}`,
      vehicles: scope.slice(0, 3),
    };
  }
  if (!found.length) {
    if (!filtered) {
      return { reply: `No estoque de agora, nenhum${wantsMoto ? "a" : ""} ${phrase.one} tem ${items} cadastrado${m ? "s" : ""} na ficha. Se quiser, o consultor te avisa quando chegar: ${CHAT_WHATSAPP_URL}`, vehicles: [] };
    }
    // Com filtro: diz o que há no filtro e mostra o mais perto que tem o item, sem esconder o estoque.
    const near = base.filter(has).sort((a, b) => a.price - b.price || b.yearModel - a.yearModel)[0];
    const nearText = near
      ? ` Com ${items} na ficha, o mais perto é ${talkName(near).labeled.split(" ")[0]} ${chatUnitName(near, base, true)} (R$ ${near.price.toLocaleString("pt-BR")}).`
      : "";
    return {
      reply: `${phrase.feminine ? "Nas" : "Nos"} ${phrase.many} do estoque, ${items} não aparece${m} na ficha.${nearText} ${scope.length === 1 ? `Quer ver ${phrase.feminine ? "a" : "o"} ${phrase.one} que temos?` : `Quer ver ${phrase.feminine ? "as" : "os"} ${scope.length} ${phrase.many} que temos?`}`,
      vehicles: [...(near ? [near] : []), ...scope].slice(0, 3),
    };
  }
  // Lista curta: só a contagem e os 3 cards de destaque, sem enumerar nomes.
  const count = found.length === 1 ? `1 ${phrase.one}` : `${found.length} ${phrase.many}`;
  const rankedNote: Partial<Record<ChatRankMode, string>> = {
    economy: "os mais econômicos",
    cheap: "os mais em conta",
    price: "os mais em conta",
    family: "os que mais combinam com família",
    starter: "os que mais combinam com primeiro carro",
    power: "os mais fortes",
  };
  const highlight = found.length === 1
    ? "separei aqui pra você"
    : found.length > 3 && rankedNote[mode]
      ? `separei ${rankedNote[mode]}`
      : found.length <= 3 ? "separei aqui" : "separei os destaques";
  return {
    reply: `Temos ${count} com ${items} na ficha, ${highlight}. Quer que eu filtre por preço ou tipo?`,
    vehicles: found.slice(0, 3),
  };
}

/** Ordem dos carros com o opcional: pelo pedido (econômico, barato, família) ou do mais novo. */
function rankEquipmentFound(rows: ChatVehicleRecord[], mensagem: string, mode: ChatRankMode) {
  if (rows.length < 2 || mode === "default") return rows;
  if (mode === "cheap" || mode === "price") return [...rows].sort((a, b) => a.price - b.price || b.yearModel - a.yearModel);
  if (mode === "economy") {
    const specs = rows.map(vehicle => findVehicleSpec(vehicle));
    if (specs.every(spec => spec && specCityKmL(spec) != null)) {
      return rows
        .map((vehicle, index) => ({ vehicle, kml: specCityKmL(specs[index]!)! }))
        .sort((a, b) => b.kml - a.kml || a.vehicle.price - b.vehicle.price)
        .map(item => item.vehicle);
    }
  }
  return rankChatVehicles(rows, mensagem);
}

/** Faixas da busca, incluindo "2020 pra cima" / "2018 em diante", que o filtro geral não lê. */
function equipmentRanges(mensagem: string) {
  const ranges = { ...parseChatSearchRanges(mensagem) };
  const up = normalize(mensagem).match(/\b((?:19|20)\d{2})\s*(?:pra cima|para cima|ou mais novos?|em diante|ou acima)\b/);
  if (up && ranges.minYear == null) ranges.minYear = Number(up[1]);
  return ranges;
}

/** "SUVs automáticos até R$ 60.000": o recorte da busca em palavras, no singular e no plural. */
function describeEquipmentScope(mensagem: string, moto: boolean) {
  const body = moto ? null : parseBodyStyleFilter(mensagem);
  const nouns: Record<string, [string, string, boolean]> = {
    suv: ["SUV", "SUVs", false],
    sedan: ["sedã", "sedãs", false],
    hatch: ["hatch", "hatches", false],
    pickup: ["picape", "picapes", true],
    wagon: ["perua", "peruas", true],
  };
  const [one, many, feminine] = body ? nouns[body]! : moto ? ["moto", "motos", true] : ["carro", "carros", false];
  const gear = parseTransmissionFilter(mensagem);
  const gearOne = gear === "automatico" ? (feminine ? "automática" : "automático") : gear === "manual" ? "manual" : "";
  const gearMany = gear === "automatico" ? (feminine ? "automáticas" : "automáticos") : gear === "manual" ? "manuais" : "";
  const extras: string[] = [];
  const limit = parsePriceLimit(mensagem);
  if (limit != null) extras.push(`até R$ ${limit.toLocaleString("pt-BR")}`);
  const ranges = equipmentRanges(mensagem);
  if (ranges.minPrice != null) extras.push(`acima de R$ ${ranges.minPrice.toLocaleString("pt-BR")}`);
  if (ranges.minYear != null) extras.push(`a partir de ${ranges.minYear}`);
  if (ranges.maxYear != null) extras.push(`até ${ranges.maxYear}`);
  if (ranges.maxKm != null) extras.push(`com até ${ranges.maxKm.toLocaleString("pt-BR")} km`);
  const tail = extras.length ? ` ${extras.join(" ")}` : "";
  return {
    one: `${one}${gearOne ? ` ${gearOne}` : ""}${tail}`,
    many: `${many}${gearMany ? ` ${gearMany}` : ""}${tail}`,
    feminine,
  };
}

export function formatFocusedEquipmentReply(
  vehicle: ChatVehicleRecord,
  mensagem: string,
  stock: ChatVehicleRecord[] = [],
) {
  const folded = normalize(mensagem);
  const named = { ...talkName(vehicle), name: chatUnitName(vehicle, stock) };
  const desse = (vehicle.category ?? "carro") === "moto" ? "dessa" : "desse";
  const items = normalizeChatAccessories(vehicle.accessories ?? []);
  // Presença confere no texto cru da ficha; "items" (limpo) é só para exibir.
  const raw = (vehicle.accessories ?? []).map(value => value.trim()).filter(Boolean);
  const asked = askedEquipment(mensagem);
  // Ficha sem opcionais listados: nada a negar; o vendedor confirma.
  const asksAir = /ar condicionado|arcondicionado|\btem ar\b|\bar[- ]condicionado\b/.test(folded);
  if (raw.length === 0 && (asked.length || asksAir)) {
    return `A ficha ${desse} ${named.name} ainda não lista os opcionais. O vendedor confirma rapidinho pelas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  }
  if (asked.length) {
    const listed = (values: string[]) => {
      const names = [...new Set(values)];
      return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
    };
    // Airbags: usa o item cadastrado ("6 Air Bags", "Airbags frontais"), que traz quantidade e posição.
    const present = asked.flatMap(([label, , data]) => {
      const item = raw.find(value => data.test(normalize(value)));
      if (!item) return [];
      // Quando a ficha usa outro nome ("Media Nav", "teto panorâmico", "VDC"), diz o nome da ficha.
      // O texto do chat não pode perder a palavra no polimento (que confere o nome na ficha).
      if (label !== "airbags") {
        // Rótulo do chat quando a palavra-chave dele está no item ("… com ABS e EBD" → "freios ABS").
        // CarPlay dentro de "Central multimídia 7\" com GPS, Apple CarPlay e Android Auto": cita o que a ficha diz.
        if (label === "Apple CarPlay / Android Auto") {
          const folded = normalize(item);
          return [[/carplay/.test(folded) && "Apple CarPlay", /android auto/.test(folded) && "Android Auto", /espelhamento/.test(folded) && "espelhamento de celular"].filter(Boolean).join(" e ")];
        }
        const keyword = ({ "freios ABS": /\babs\b/, "câmera de ré": /camera/, "controle de estabilidade": /estabilidade|tracao/, "teto solar": /teto solar/, "bancos de couro": /couro/, "troca de marchas no volante (paddle shift)": /paddle|borboleta|aleta|marchas?/ } as Record<string, RegExp>)[label];
        const short = shortAccessory(item);
        const lower = (text: string) => /^(?:multimidia|central|camera|freios?|controle|teto|sistema|kit|tela|bolsas?|sensor(?:es)?|vidros?|bancos?|piloto|direcao|rodas?|partida|chave|ar)\b/.test(normalize(text)) ? text.replace(/^./, c => c.toLowerCase()) : text;
        // A ficha detalha o próprio item ("Sensor de estacionamento traseiro"): usa o texto dela.
        if (normalize(short).startsWith(normalize(label)) && short.length > label.length) return [lower(short)];
        if (normalize(item).includes(normalize(label)) || keyword?.test(normalize(item))) return [label];
        return [lower(short)];
      }
      const text = item.trim().replace(/air ?bag(s?)/i, (_, plural: string) => `airbag${plural}`);
      return [/^airbags?\b/i.test(text) ? text.replace(/^./, c => c.toLowerCase()) : text];
    });
    const absent = asked
      .filter(([, , data]) => !raw.some(value => data.test(normalize(value))))
      .map(([label]) => label);
    // "Tem direção elétrica?" e a ficha diz hidráulica: responde o que tem, sem só negar.
    if (absent.length === 1 && !present.length && absent[0] === "direção elétrica" && raw.some(value => /direcao hidraulica/.test(normalize(value)))) {
      return `Na ficha ${desse} ${named.name} consta direção hidráulica (não a elétrica). Qualquer detalhe, o vendedor mostra nas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`;
    }
    // Posição pedida (laterais, cortina, frontais) que o item da ficha não cita: não afirma.
    const airbagItems = raw.filter(value => /air ?bags?|bolsas? (?:de ar|inflaveis)/.test(normalize(value)));
    const positions = ([
      ["frontais", /\bfronta(?:l|is)\b/],
      ["laterais", /\blatera(?:l|is)\b/],
      ["de cortina", /\bcortinas?\b/],
    ] as const).filter(([, re]) => re.test(folded));
    const unconfirmed = airbagItems.length
      ? positions.filter(([, re]) => !airbagItems.some(value => re.test(normalize(value)))).map(([label]) => label)
      : [];
    const detail = requestedAirbagDetail(mensagem);
    const unconfirmedCount = detail && /^\d/.test(detail.label) && !airbagItems.some(value => detail.data[0]!.test(normalize(value)));
    const plural = (names: string[]) => pluralEquipment(names);
    // Lista curta: rótulos curtos, no máximo 3.
    const extras = [...new Set(items
      .filter(value => !asked.some(([, , data]) => data.test(normalize(value))))
      .map(shortAccessory)
      .filter(value => value.length >= 3))]
      .slice(0, 3);
    const parts: string[] = [];
    if (present.length) {
      parts.push(`${unconfirmed.length || unconfirmedCount ? "Na" : "Sim, na"} ficha ${desse} ${named.name} consta${plural(present) ? "m" : ""} ${listed(present)}.`);
    }
    if (unconfirmed.length) parts.push(`A ficha não detalha se há airbags ${listed(unconfirmed)}.`);
    if (unconfirmedCount) parts.push(`A ficha não detalha ${detail.label}.`);
    if (absent.length) {
      parts.push(
        present.length
          ? `${listed(absent).replace(/^./, c => c.toUpperCase())} não aparece${plural(absent) ? "m" : ""} na ficha.`
          : `Na ficha ${desse} ${named.name} não consta${plural(absent) ? "m" : ""} ${listed(absent)}.`,
      );
      if (extras.length) parts.push(`Os itens cadastrados incluem ${extras.join(", ")}.`);
    }
    parts.push(
      absent.length || unconfirmed.length || unconfirmedCount
        ? `Pra não te passar informação errada, o vendedor confirma pelas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`
        : `Qualquer detalhe, o vendedor mostra nas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`,
    );
    return parts.join(" ");
  }

  if (
    /ar condicionado|arcondicionado|\btem ar\b|\bar[- ]condicionado\b/.test(
      folded,
    )
  ) {
    const has = raw.some((item) => {
      const key = normalize(item).replace(/\s+/g, "");
      return (
        key.includes("arcondicionado") ||
        key.includes("climatiz") ||
        key === "ar" ||
        /\bar\b/.test(normalize(item))
      );
    });
    if (has) {
      return `Sim — ${named.labeled} tem ar-condicionado na ficha. Se quiser conferir no detalhe, o consultor confirma no WhatsApp: ${CHAT_WHATSAPP_URL}`;
    }
    return `Na ficha d${named.labeled} não está escrito ar-condicionado. O consultor confirma no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  }

  if (/\b(automatico|automatica|cvt)\b/.test(folded) && !/\bmanual\b/.test(folded)) {
    if (isAutomaticVehicle(vehicle)) {
      return `Sim, ${named.labeled} é ${spokenTransmission(vehicle)}.`;
    }
    return `${named.cap} é ${spokenTransmission(vehicle)}.`;
  }

  if (/\bmanual\b/.test(folded) && !/\b(automatico|cvt)\b/.test(folded)) {
    if (isManualVehicle(vehicle)) {
      return `Sim, ${named.labeled} é ${spokenTransmission(vehicle)}.`;
    }
    return `${named.cap} é ${spokenTransmission(vehicle)}.`;
  }

  if (items.length === 0) {
    return `A ficha ${desse} ${named.name} ainda não lista os opcionais. O vendedor confirma rapidinho pelas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  }
  return formatFichaSummary(vehicle, stock);
}

/** Grupos do resumo da ficha ("o que ele tem?"), na ordem de exibição. */
const FICHA_GROUPS: Array<[string, RegExp]> = [
  ["Conforto", /\bar\b|ar[- ]?condicionado|climatiz|couro|bancos?|piloto|cruise|vidros?|travas?|retrovisor|teto|freio de estacionamento|brake hold|assento|porta-objetos|ergonom/],
  ["Tecnologia", /multimidia|carplay|android auto|media ?nav|bluetooth|\busb\b|\bgps\b|\bsom\b|\bradio\b|\btela\b|painel|computador de bordo|keyless|chave presencial|partida (?:eletrica|no|por)|tomada|velocimetro|hdmi/],
  ["Segurança", /air ?bags?|bolsas?|\babs\b|\bebd\b|estabilidade|tracao|camera|sensor|isofix|alarme|\bcbs\b|freios?|frenagem|pressao dos pneus|tpms|imobilizador|cintos?|trava de guidao|protecao|rampa/],
  ["Câmbio e direção", /paddle|borboleta|marchas?|direcao|volante/],
  ["Visual", /farol|farois|\bled\b|\bdrl\b|rodas?|lanternas?|grade|mascara|para-choques|barras? de teto/],
];

/** Rótulo curto e legível de um item da ficha para o resumo (sem cortar no meio da ideia). */
function fichaSummaryLabel(item: string) {
  let short = stripAccessoryCategoryPrefix(item).split(/\s*[(;:]/)[0]!.replace(/\s+/g, " ").trim();
  if (short.length > 50) {
    // Item longo: fica o núcleo antes do "com …" ("Freios ABS com distribuição…" → "Freios ABS").
    const core = short.split(/\s+com\s+/i)[0]!.split(",")[0]!.trim();
    short = core.length >= 8 ? core : short.split(",")[0]!.trim();
    if (short.length > 50) {
      let out = "";
      for (const word of short.split(" ")) {
        if ((out ? `${out} ${word}` : word).length > 44) break;
        out = out ? `${out} ${word}` : word;
      }
      short = out;
    }
    short = short.replace(/(?:\s+(?:de|do|da|dos|das|com|em|e|para|no|na|nas|nos|\d+\S*))+$/i, "");
  }
  const folded = normalize(item);
  const extra = /carplay/.test(folded) && !/carplay/.test(normalize(short)) ? " com CarPlay" : /paddle/.test(folded) && !/paddle|marchas?/.test(normalize(short)) ? " com paddle shift" : "";
  const label = `${short}${extra}`;
  // Minúscula no começo, menos sigla ("ABS", "ISOFIX") e nome próprio de sistema ("Media Nav").
  return /^[A-ZÀ-Ú][a-zà-ú]/.test(label) && !/^(?:Media|Apple|Keyless|Isofix)\b/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;
}

/**
 * "O que ele tem?" na página do carro: resumo organizado dos destaques DESSA ficha.
 * Só itens cadastrados; nada de outro carro nem do modelo em geral.
 */
export function formatFichaSummary(vehicle: ChatVehicleRecord, stock: ChatVehicleRecord[] = []) {
  const moto = (vehicle.category ?? "carro") === "moto";
  const desse = moto ? "dessa" : "desse";
  const name = chatUnitName(vehicle, stock, true);
  const raw = [...new Set((vehicle.accessories ?? []).map(value => value.replace(/\s+/g, " ").trim()).filter(value => value.length >= 2))];
  if (!raw.length) {
    return `A ficha ${desse} ${name} ainda não detalha os opcionais. O consultor confirma tudo pelas fotos ou no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  }
  // Cada item entra no primeiro grupo que casar; no máximo 6 por grupo, para caber no celular.
  // Borboleta/paddle vai para "Câmbio e direção" mesmo dentro de "Volante em couro com … paddle shift".
  const gearIndex = FICHA_GROUPS.findIndex(([group]) => group === "Câmbio e direção");
  const visualIndex = FICHA_GROUPS.findIndex(([group]) => group === "Visual");
  const groupOf = (item: string) =>
    /paddle|borboleta|marchas?\b.{0,30}volante/.test(normalize(item)) ? gearIndex
      : /^(?:farol|farois)\b/.test(normalize(item)) ? visualIndex
      : FICHA_GROUPS.findIndex(([, re]) => re.test(normalize(item)));
  const lines: string[] = [];
  FICHA_GROUPS.forEach(([group], index) => {
    const labels = [...new Set(raw.filter(item => groupOf(item) === index).map(fichaSummaryLabel))].slice(0, 6);
    if (labels.length) lines.push(`• ${group}: ${labels.join(", ")}`);
  });
  const rest = raw.filter(item => groupOf(item) < 0).slice(0, 3).map(fichaSummaryLabel);
  if (rest.length) lines.push(`• Outros: ${rest.join(", ")}`);
  const total = raw.length;
  const intro = total >= 12
    ? `${moto ? "A" : "O"} ${name} vem bem equipad${moto ? "a" : "o"}: são ${total} itens na ficha. Os destaques:`
    : `Na ficha ${desse} ${name} constam:`;
  return `${intro}\n${lines.join("\n")}\nQuer ver de perto? Agende uma visita ou fale com o consultor no WhatsApp: ${CHAT_WHATSAPP_URL}`;
}

/** Tira "troca(r) de marcha(s)" do texto: é o câmbio/borboleta, não troca de veículo. */
export function withoutGearShiftWords(text: string) {
  return text.replace(/\btroca\w*\s+(?:a |as |de |da |das )?marchas?\b/gi, " ");
}

/** Pergunta geral sobre os itens do carro em tela ("o que ele tem?", "quais os opcionais dele?"). */
export function asksForFichaSummary(mensagem: string): boolean {
  const folded = normalize(mensagem);
  if (askedEquipment(mensagem).length) return false;
  // Pedido de outros carros, preço, defeito, documentos etc. não é resumo de ficha.
  if (/\b(carros|motos|estoque|opcoes|outros?|outras?|parecid\w*|barat\w*|ate \d+|de carro|defeitos?|problemas?|ruim|revis\w*|document\w*|garantia|multas?|ipva|km|quilomet\w*|consumo|gasta|preco|valor|parcela\w*|entrada|financ\w*|cor|motor|potencia|cavalos|troca|trocar)\b/.test(folded)) return false;
  return (
    /\b(equipamentos?|opcionais|opcional|acessorios|itens|equipad[oa]|complet[oa]|recursos)\b/.test(folded) ||
    /\b(?:o que|oque|que)\s+(?:mais\s+)?(?:(?:ele|ela|(?:esse|essa|este|esta|o|a)(?:\s+(?:carro|moto|veiculo))?)\s+)?(?:tem|vem|traz)\b/.test(folded) ||
    /\b(?:o que|oque)\s+(?:mais\s+)?vem\s+n(?:ele|ela|esse|essa|este|esta)\b/.test(folded) ||
    /\b(?:vem|tem) com o que\b|\btem o que\b/.test(folded)
  );
}

function formatConsumptionCompare(vehicles: ChatVehicleRecord[]) {
  const rows = vehicles
    .map((vehicle) => {
      const range = typicalConsumptionRange({
        fuel: vehicle.fuel,
        engine: vehicle.engine,
        version: vehicle.version,
        category: vehicle.category ?? "carro",
      });
      if (!range?.kmL) return null;
      return {
        name: talkName(vehicle).name,
        label: range.label,
        kmL: range.kmL,
        ethanolKmL: range.ethanolKmL ?? null,
        liters: parseEngineDisplacementLiters(
          vehicle.engine,
          vehicle.version,
          vehicle.category ?? "carro",
        ),
      };
    })
    .filter(
      (
        row,
      ): row is {
        name: string;
        label: string;
        kmL: string;
        ethanolKmL: string | null;
        liters: number | null;
      } => row != null,
    )
    .sort((a, b) => (a.liters ?? 99) - (b.liters ?? 99));

  if (rows.length === 0) {
    return `Não tenho faixa de catálogo na ficha desses usados. ${MEASURED_DISCLAIMER_PLURAL}`;
  }
  if (rows.length === 1) {
    const row = rows[0]!;
    const ethanol = row.ethanolKmL
      ? ` gasolina / ${row.ethanolKmL} álcool`
      : "";
    return `Na cidade, o consumo de catálogo fica por aí: ${row.label} ~${row.kmL}${ethanol}. ${MEASURED_DISCLAIMER_PLURAL}`;
  }

  const groups: {
    names: string[];
    label: string;
    kmL: string;
    ethanolKmL: string | null;
  }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (
      last &&
      last.kmL === row.kmL &&
      last.label === row.label &&
      last.ethanolKmL === row.ethanolKmL
    ) {
      last.names.push(row.name);
      continue;
    }
    groups.push({
      names: [row.name],
      label: row.label,
      kmL: row.kmL,
      ethanolKmL: row.ethanolKmL,
    });
  }
  const bits = groups.map((group) => {
    const motor = group.label.replace(/\s*flex$/i, "");
    const ethanol = group.ethanolKmL
      ? ` gasolina / ${group.ethanolKmL} álcool`
      : "";
    const subject = joinNameAndMotor(joinPtNames(group.names), motor);
    return `${subject} ~${group.kmL}${ethanol}`;
  });
  return `Na cidade, o consumo de catálogo fica por aí: ${bits.join(" · ")}. ${MEASURED_DISCLAIMER_PLURAL}`;
}

/** Identifica se o visitante perguntou especificamente sobre consumo / economia de combustível. */
export function asksAboutConsumption(mensagem: string): boolean {
  const folded = normalize(mensagem);
  if (
    /\b(consumo|km\s*l|kml|quanto faz|beb\w*|gasta|gasto|litros?|autonomia)\b/.test(
      folded,
    )
  ) {
    return true;
  }
  if (!/\b(economico|economica|economia)\b/.test(folded)) return false;
  if (/\b(e|eh)\s+econom/.test(folded)) return true;
  if (parsePriceLimit(mensagem) != null) return false;
  if (/\b(quero|procuro|mostrar|mostra|opcao|opcoes)\b/.test(folded)) return false;
  return true;
}

export function asksAboutEquipment(mensagem: string): boolean {
  const folded = normalize(mensagem);
  return askedEquipment(mensagem).length > 0 || /\b(ar condicionado|arcondicionado|multimidia|bluetooth|direcao|air ?bags?|abs|couro|teto solar|sensor|camera|vidros? eletricos?|piloto|acessorios?|opcionais|equipado|isofix|keyless)\b/.test(
    folded,
  );
}

export function asksAboutNamedGear(mensagem: string): boolean {
  const folded = normalize(mensagem).replace(/\bpiloto automatic\w*|\bar(?:[- ]?condicionado)?(?: digital)? automatic\w*/g, " ");
  if (isChatSelectionQuery(mensagem)) return false;
  if (
    /\b(tem|e|eh|possui)\s+(automatico|automatica|manual|cvt)\b/.test(folded)
  ) {
    return true;
  }
  if (/\b(cambio|transmissao)\b/.test(folded)) return true;
  if (
    /\b(automatico|automatica|cvt|manual)\b/.test(folded) &&
    /\b(e|eh|tem|qual|quais|desse|dessa|deste|desta|nele|nela|esse|essa|este|esta)\b/.test(
      folded,
    )
  ) {
    return true;
  }
  return /\b(manual ou auto|auto ou manual|automatico ou manual|manual ou automatico)\b/.test(
    folded,
  );
}

/** Diferença automático vs manual no estoque (não “esse é automático?”). */
export function asksAboutTransmissionCompare(mensagem: string): boolean {
  const folded = normalize(mensagem);
  const hasAuto = /\b(automatico|automatica|cvt)\b/.test(folded);
  const hasManual = /\bmanual(?:is)?\b/.test(folded);
  if (!hasAuto || !hasManual) return false;
  if (
    /\b(diferenc\w*|vs|versus|estoque atual|no estoque|do estoque)\b/.test(
      folded,
    )
  ) {
    return true;
  }
  return /\b(automatico ou manual|manual ou automatico|auto ou manual|manual ou auto)\b/.test(
    folded,
  );
}

export function asksAboutKm(mensagem: string): boolean {
  const folded = normalize(mensagem);
  // “Tenho um Gol com 120 mil km” informa o km do carro dele; não pergunta o do anúncio.
  if (/\b(tenho|tinha|meu|minha|meus|minhas|possuo)\b/.test(folded) && /\d/.test(folded)) {
    return false;
  }
  if (asksAboutConsumption(mensagem)) return false;
  if (asksAboutListedFacts(mensagem)) return false;
  return /\b(km|quilometragem|rodado|rodagem|quanto tem de km|quantos km)\b/.test(
    folded,
  );
}

export function asksAboutAvailability(mensagem: string): boolean {
  const folded = normalize(mensagem);
  if (/\bamanha\b/.test(folded)) return false;
  return /\b(ainda tem|ainda esta|ainda ta|tem ainda|ainda vende|ja vendeu|ja foi vendido|esse carro ainda|essa moto ainda|ainda esta no estoque|tem no estoque agora|esta disponivel|ta disponivel|disponivel ainda|ainda esta a venda|ainda ta a venda|tem esse (carro|modelo|ai)|essa unidade ainda)\b/.test(
    folded,
  );
}

export function asksToCompareModels(mensagem: string): boolean {
  const folded = normalize(mensagem);
  if (
    /\b(compar|vs|versus|qual dos dois|qual o melhor|melhor que)\b/.test(folded)
  ) {
    return true;
  }
  if (/\bdiferen/.test(folded) && !asksAboutTransmissionCompare(mensagem)) {
    return true;
  }
  return /\sou\s|\bentre (?!(?:os|as) (?:dois|duas|tres)\b|eles\b|elas\b|esses\b|essas\b|estes\b|estas\b)\S+.*\se\s/.test(folded);
}

/** “qual o melhor?” / “compara” sem dois modelos — não despeja o estoque. */
export function asksWhichTwoToCompare(mensagem: string): boolean {
  const folded = normalize(mensagem);
  if (/\b(vs|versus)\b/.test(folded) || /\sou\s/.test(folded)) return false;
  if (waitlistInterestBits(mensagem).length >= 2) return false;
  return /\b(compar|qual dos dois|qual o melhor)\b/.test(folded);
}

export function asksAboutListedFacts(mensagem: string): boolean {
  const folded = normalize(mensagem);
  return /\b(preco|valor|quanto custa)\b/.test(folded);
}

export function formatFocusedKmReply(vehicle: ChatVehicleRecord) {
  const named = talkName(vehicle);
  return `${named.cap} nesta unidade está com ${formatChatKm(vehicle.km)} no hodômetro.`;
}

export function equipmentReplyLooksBroken(text: string) {
  const trimmed = text.trim();
  const folded = normalize(trimmed);
  if (!trimmed) return true;
  if (/[.!?]$/.test(trimmed) && trimmed.length >= 40) return false;
  if (/^(o|a|para o|para a)\b/.test(folded) && trimmed.length < 80) return true;
  if (/, ?dire[cç][aã]o$/i.test(trimmed)) return true;
  if (/\b(tem|possui)\b/.test(folded) && !/[.!?]$/.test(trimmed) && trimmed.length < 140) {
    return true;
  }
  return false;
}

export function formatAvailabilityReply(
  vehicle: ChatVehicleRecord | null | undefined,
  opts: { sold?: boolean } = {},
) {
  if (opts.sold) {
    return SOLD_VEHICLE_REPLIES.unitUnavailable;
  }
  if (!vehicle) {
    return CHAT_AVAILABILITY_ASK_REPLY;
  }
  const named = talkName(vehicle);
  return `Sim — ${named.labeled} ${vehicle.yearModel} ainda está no estoque (${formatChatPrice(vehicle.price)}). Confirma no WhatsApp antes de fechar, das 8h às 23h: ${CHAT_WHATSAPP_URL}`;
}

export function isFocusedVehicleFactQuestion(
  mensagem: string,
  stock: ChatVehicleRecord[] = [],
  preferredVehicleId?: string,
): boolean {
  if (isChatSelectionQuery(mensagem)) return false;
  const consumption = asksAboutConsumption(mensagem);
  const equipment = asksAboutEquipment(mensagem);
  const geared = asksAboutNamedGear(mensagem);
  const km = asksAboutKm(mensagem);
  const availability = asksAboutAvailability(mensagem);
  if (!consumption && !equipment && !geared && !km && !availability) {
    return false;
  }
  const mentioned = stock.length
    ? singleMentionedModelPool(stock, mensagem)
    : null;
  if (parsePriceLimit(mensagem) != null && !mentioned) return false;
  if (stock.length === 0) {
    return Boolean(preferredVehicleId && availability);
  }
  if (availability && preferredVehicleId && !mentioned) return true;
  if (
    !mentioned &&
    !preferredVehicleId &&
    !isAnaphoricVehicleFollowUp(mensagem)
  )
    return false;
  return matchFocusedVehicle(mensagem, stock, preferredVehicleId) != null;
}

function describePowerRow(vehicle: ChatVehicleRecord, motor: string | null) {
  const named = talkName(vehicle);
  if (motor) {
    return `${named.cap} está com motor ${motor}, ${formatChatKm(vehicle.km)}, ${formatChatPrice(vehicle.price)}.`;
  }
  return `${named.cap} sai por ${formatChatPrice(vehicle.price)}, com ${formatChatKm(vehicle.km)}.`;
}

function gearWord(vehicles: ChatVehicleRecord[]) {
  if (vehicles.length === 0) return null;
  if (vehicles.every(isAutomaticVehicle)) {
    return vehicles.length > 1 ? "automáticos" : "automático";
  }
  if (vehicles.every(isManualVehicle)) {
    return vehicles.length > 1 ? "manuais" : "manual";
  }
  return null;
}

function joinClauses(clauses: string[]) {
  if (clauses.length <= 1) return clauses[0] ?? "";
  if (clauses.length === 2) return `${clauses[0]} e ${clauses[1]}`;
  return `${clauses.slice(0, -1).join(", ")} e ${clauses[clauses.length - 1]}`;
}

/** Compara os escolhidos pelo motor da ficha. Sem cv inventado e sem “mais em conta”. */
function formatPowerCompare(vehicles: ChatVehicleRecord[]) {
  const ranked = rankByPower(vehicles, "");
  const rows = ranked.map((vehicle) => ({
    vehicle,
    motor: stockEngineLabel(vehicle),
    key: powerRankKey(vehicle),
  }));
  const anyMotor = rows.some((row) => row.motor);
  if (!anyMotor) {
    const bits = joinClauses(
      rows.map((row) => {
        const named = talkName(row.vehicle);
        return `${named.labeled} tem ${formatChatKm(row.vehicle.km)} e sai por ${formatChatPrice(row.vehicle.price)}`;
      }),
    );
    return `A ficha não traz cilindrada destes, então não invento qual é o mais forte. ${bits}.`;
  }

  const topKey = rows[0]!.key;
  const tied = rows.filter((row) => row.key === topKey);
  const rest = rows.filter((row) => row.key !== topKey);

  if (tied.length >= 2) {
    const motors = [...new Set(tied.map((row) => row.motor).filter(Boolean))];
    const names = joinPtNames(tied.map((row) => talkName(row.vehicle).name));
    const shared = motors.length === 1 ? motors[0] : null;
    const gear = gearWord(tied.map((row) => row.vehicle));
    const gearBit = gear ? `, todos ${gear}` : "";
    const open = shared
      ? `${names} cabem neste recorte com motor ${shared}${gearBit}.`
      : `${names} empatam no motor mais forte deste recorte${gearBit}.`;
    const details = tied.map((row) => {
      const named = talkName(row.vehicle);
      const motorExtra = !shared && row.motor ? `, motor ${row.motor}` : "";
      return `${named.cap} sai por ${formatChatPrice(row.vehicle.price)}, com ${formatChatKm(row.vehicle.km)}${motorExtra}.`;
    });
    const cheapest = [...tied].sort(
      (a, b) => a.vehicle.price - b.vehicle.price || a.vehicle.km - b.vehicle.km,
    )[0]!;
    const lowestKm = [...tied].sort(
      (a, b) => a.vehicle.km - b.vehicle.km || a.vehicle.price - b.vehicle.price,
    )[0]!;
    const tradeoff =
      cheapest.vehicle.id === lowestKm.vehicle.id
        ? ` ${talkName(cheapest.vehicle).cap} junta o menor preço e a menor quilometragem deste motor.`
        : ` O menor preço neste motor é ${talkName(cheapest.vehicle).labeled}. Quem tem menos km no grupo é ${talkName(lowestKm.vehicle).labeled}.`;
    const others = rest.length
      ? ` ${joinClauses(rest.map((row) => describePowerRow(row.vehicle, row.motor).replace(/\.$/, "")))}.`
      : "";
    return `${open} ${details.join(" ")}${tradeoff}${others}`;
  }

  const hero = rows[0]!;
  const heroName = talkName(hero.vehicle);
  const gender = (hero.vehicle.category ?? "carro") === "moto" ? "a" : "o";
  const gear = gearWord([hero.vehicle]);
  const lead = hero.motor
    ? `${heroName.cap} é ${gender} mais forte da lista — motor ${hero.motor}${gear ? `, ${gear}` : ""}, ${formatChatKm(hero.vehicle.km)}, ${formatChatPrice(hero.vehicle.price)}.`
    : `${heroName.cap} entra na frente neste recorte — ${formatChatKm(hero.vehicle.km)}, ${formatChatPrice(hero.vehicle.price)}.`;
  if (rows.length === 1) return lead;
  const others = joinClauses(
    rows.slice(1).map((row) => {
      const named = talkName(row.vehicle);
      const motor = row.motor ? `motor ${row.motor}, ` : "";
      return `${named.labeled} tem ${motor}${formatChatKm(row.vehicle.km)} e sai por ${formatChatPrice(row.vehicle.price)}`;
    }),
  );
  return `${lead} ${others.charAt(0).toUpperCase()}${others.slice(1)}.`;
}

const BODY_SPOKEN: Record<string, string> = {
  suv: "SUV",
  sedan: "sedan",
  hatch: "hatch",
  pickup: "picape",
  wagon: "perua",
};

function formatFamilyCompare(vehicles: ChatVehicleRecord[]) {
  const ranked = rankChatVehicles(vehicles, "carro para família");
  const top = ranked[0];
  if (!top) return "";
  const anyDoors = vehicles.some(
    (vehicle) => vehicle.doors != null && vehicle.doors > 0,
  );
  const anyBody = vehicles.some((vehicle) => vehicleBodyStyle(vehicle));
  if (!anyDoors && !anyBody) {
    const prices = joinClauses(
      ranked.map(
        (vehicle) =>
          `${talkName(vehicle).cap} sai por ${formatChatPrice(vehicle.price)}`,
      ),
    );
    return `A ficha não traz portas destes, então não invento porta-malas. ${prices}.`;
  }
  const topBody = vehicleBodyStyle(top);
  const facts: string[] = [];
  if (topBody) facts.push(BODY_SPOKEN[topBody] ?? topBody);
  if (top.doors != null && top.doors > 0) facts.push(`${top.doors} portas`);
  const gear = gearWord([top]);
  if (gear) facts.push(gear);
  const motor = stockEngineLabel(top);
  if (motor) facts.push(`motor ${motor}`);
  const factBit = facts.length ? ` — ${facts.join(", ")}` : "";
  const lead = `${talkName(top).cap} é o mais espaçoso da lista${factBit}, ${formatChatKm(top.km)}, ${formatChatPrice(top.price)}.`;
  const rest = ranked.slice(1);
  if (rest.length === 0) return lead;
  const others = joinClauses(
    rest.map((vehicle) => {
      const bits: string[] = [];
      const body = vehicleBodyStyle(vehicle);
      if (body) bits.push(BODY_SPOKEN[body] ?? body);
      if (vehicle.doors != null && vehicle.doors > 0) {
        bits.push(`${vehicle.doors} portas`);
      }
      const extra = bits.length ? ` (${bits.join(", ")})` : "";
      return `${talkName(vehicle).labeled} sai por ${formatChatPrice(vehicle.price)}${extra}`;
    }),
  );
  return `${lead} ${others.charAt(0).toUpperCase()}${others.slice(1)}.`;
}

function formatStarterCompare(vehicles: ChatVehicleRecord[]) {
  const ranked = rankChatVehicles(vehicles, "primeiro carro");
  const top = ranked[0];
  if (!top) return "";
  const body = vehicleBodyStyle(top);
  const gear = gearWord([top]);
  const motor = stockEngineLabel(top);
  const hints = [
    body ? (BODY_SPOKEN[body] ?? body) : null,
    gear,
    motor ? `motor ${motor}` : null,
  ].filter(Boolean);
  const hint = hints.length ? `, ${hints.join(", ")}` : "";
  const lead = `Para começar a dirigir ou usar na cidade, eu priorizaria ${talkName(top).labeled} ${top.yearModel}${hint}, com ${formatChatKm(top.km)}, por ${formatChatPrice(top.price)}.`;
  const rest = ranked.slice(1);
  if (rest.length === 0) return lead;
  const others = joinClauses(
    rest.map(
      (vehicle) =>
        `${talkName(vehicle).labeled} fica em ${formatChatPrice(vehicle.price)}`,
    ),
  );
  return `${lead} ${others.charAt(0).toUpperCase()}${others.slice(1)}.`;
}

function formatDeliveryCompare(vehicles: ChatVehicleRecord[]) {
  const cg = vehicles.find((vehicle) => /\bcg\s*160\b/.test(normalize(vehicle.model)));
  const biz = vehicles.find((vehicle) => /\bbiz\b/.test(normalize(vehicle.model)));
  if (cg) {
    return `Para entregas, eu começaria pela ${talkName(cg).name}: robustez para a rotina com carga e manutenção simples${biz ? "; a BIZ também é uma opção prática para rodar com economia" : ""}.`;
  }
  return "Para entregas, estas são opções para buscar economia no dia a dia e manutenção simples.";
}

/** Diferenças de modelo com dados da base; opcionais continuam restritos à ficha da unidade. */
export function formatModelDifferenceReply(vehicles: ChatVehicleRecord[]) {
  const picks = vehicles.slice(0, 2);
  const differences = picks.map((vehicle) => {
    const body = vehicleBodyStyle(vehicle);
    const spec = findVehicleSpec(vehicle);
    const trunk = spec?.portaMalas != null
      ? `, com porta-malas de referência de ${spec.aprox ? "cerca de " : ""}${spec.portaMalas} litros`
      : "";
    return `o ${formatModelName(vehicle.model)}${body ? ` é ${BODY_SPOKEN[body]}` : ` tem câmbio ${spokenTransmission(vehicle)}`}${trunk}`;
  });
  const units = picks.map((vehicle) => `${formatModelName(vehicle.model)} ${vehicle.yearModel} por ${formatChatPrice(vehicle.price)}`);
  return `${differences.join("; ").replace(/^o /, "O ")}. Na Garagem, temos ${units.join(" e ")}.`;
}

function formatEconomyCompare(vehicles: ChatVehicleRecord[]) {
  const ranked = rankChatVehicles(vehicles, "carro econômico");
  const top = ranked[0];
  if (!top) return "";
  const motor = stockEngineLabel(top);
  const gear = gearWord([top]);
  const motorBit = motor ? `motor ${motor}` : "a ficha não traz cilindrada";
  const gearBit = gear ? `, ${gear}` : "";
  const lead = `${talkName(top).cap} é o de motor menor da lista — ${motorBit}${gearBit}, ${formatChatKm(top.km)}, ${formatChatPrice(top.price)}.`;
  const rest = ranked.slice(1);
  if (rest.length === 0) return lead;
  const others = joinClauses(
    rest.map((vehicle) => {
      const label = stockEngineLabel(vehicle);
      return label
        ? `${talkName(vehicle).labeled} tem motor ${label} e sai por ${formatChatPrice(vehicle.price)}`
        : `${talkName(vehicle).labeled} sai por ${formatChatPrice(vehicle.price)}`;
    }),
  );
  return `${lead} ${others.charAt(0).toUpperCase()}${others.slice(1)}.`;
}

/** Comparação por força: frase curta + “• carro — motor”. */
function formatPowerCompareList(vehicles: ChatVehicleRecord[]) {
  const specs = vehicles.map((v) => findVehicleSpec(v));
  if (specs.every(Boolean)) {
    const rows = vehicles
      .map((v, index) => ({ v, spec: specs[index]!, cv: specMaxCv(specs[index]!) }))
      .sort((a, b) => b.cv - a.cv || a.v.price - b.v.price);
    const top = rows[0]!;
    const tie = rows.filter((row) => row.cv === top.cv).length > 1;
    const lead = tie
      ? "Pela ficha de fábrica, empatam em potência:"
      : `Pela ficha de fábrica, ${talkName(top.v).labeled} é o mais forte:`;
    return formatRankList(
      lead,
      rows.map((row) => ({
        name: rankLineName(row.v),
        value: `motor ${stockEngineLabel(row.v) ?? row.spec.motor.split(",")[0]?.trim() ?? row.spec.motor}`,
      })),
    );
  }
  const ranked = rankByPower(vehicles, "");
  if (!ranked.some((v) => stockEngineLabel(v))) return formatPowerCompare(vehicles);
  const top = ranked[0]!;
  const tie = ranked.filter((v) => powerRankKey(v) === powerRankKey(top)).length > 1;
  return formatRankList(
    tie ? "Pelo motor da ficha, empatam:" : `Pelo motor da ficha, ${talkName(top).labeled} é o mais forte:`,
    ranked.map((v) => ({ name: rankLineName(v), value: stockEngineLabel(v) ? `motor ${stockEngineLabel(v)}` : null })),
  );
}

/** Comparação por economia: km/l do Inmetro quando todos têm ficha; senão, o motor. */
function formatEconomyCompareList(vehicles: ChatVehicleRecord[]) {
  const specs = vehicles.map((v) => findVehicleSpec(v));
  if (specs.every((spec) => spec && specCityKmL(spec) != null)) {
    const rows = vehicles
      .map((v, index) => ({ v, kml: specCityKmL(specs[index]!)! }))
      .sort((a, b) => b.kml - a.kml || a.v.price - b.v.price);
    return formatRankList(
      `Pelo Inmetro (cidade, gasolina), ${talkName(rows[0]!.v).labeled} é o mais econômico:`,
      rows.map((row) => ({ name: rankLineName(row.v), value: `${String(row.kml).replace(".", ",")} km/l` })),
    );
  }
  const ranked = rankChatVehicles(vehicles, "carro econômico");
  if (!ranked.some((v) => stockEngineLabel(v))) return formatEconomyCompare(vehicles);
  return formatRankList(
    `${talkName(ranked[0]!).cap} é o de motor menor, o que costuma gastar menos:`,
    ranked.map((v) => ({ name: rankLineName(v), value: stockEngineLabel(v) ? `motor ${stockEngineLabel(v)}` : null })),
  );
}

/** Comparação por espaço: litros de porta-malas da ficha; senão, carroceria e portas. */
function formatFamilyCompareList(vehicles: ChatVehicleRecord[]) {
  const specs = vehicles.map((v) => findVehicleSpec(v));
  if (specs.every((spec) => spec?.portaMalas)) {
    const rows = vehicles
      .map((v, index) => ({ v, liters: specs[index]!.portaMalas! }))
      .sort((a, b) => b.liters - a.liters || a.v.price - b.v.price);
    return formatRankList(
      `Pela ficha de fábrica, ${talkName(rows[0]!.v).labeled} é o mais espaçoso:`,
      rows.map((row) => ({ name: rankLineName(row.v), value: `${row.liters.toLocaleString("pt-BR")} L de porta-malas` })),
    );
  }
  const ranked = rankChatVehicles(vehicles, "carro para família");
  const describe = (v: ChatVehicleRecord) => {
    const bits: string[] = [];
    const body = vehicleBodyStyle(v);
    if (body) bits.push(BODY_SPOKEN[body] ?? body);
    if (v.doors != null && v.doors > 0) bits.push(`${v.doors} portas`);
    return bits.join(", ") || null;
  };
  if (!ranked.some(describe)) return formatFamilyCompare(vehicles);
  return formatRankList(
    `${talkName(ranked[0]!).cap} é o mais espaçoso da lista:`,
    ranked.map((v) => ({ name: rankLineName(v), value: describe(v) })),
  );
}

/** Compara os 2–3 anúncios da tela com dados reais. Consumo só se solicitado. */
export function compareChatStockPicks(
  vehicles: ChatVehicleRecord[],
  opts: {
    withLeadin?: boolean;
    includeConsumption?: boolean;
    power?: boolean;
    intent?: ChatRankMode;
  } = {},
) {
  if (vehicles.length === 0) return "";
  const intent = opts.intent ?? (opts.power ? "power" : "default");
  if (intent === "delivery") return formatDeliveryCompare(vehicles);
  if ((intent === "power" || opts.power) && vehicles.length >= 2) {
    const body = opts.includeConsumption
      ? `${formatPowerCompareList(vehicles)}\n\n${formatConsumptionCompare(vehicles)}`
      : formatPowerCompareList(vehicles);
    if (opts.withLeadin === false) return body;
    return `Vou te ajudar a escolher.\n\n${body}`;
  }
  if (
    (intent === "family" || intent === "starter" || intent === "economy") &&
    vehicles.length >= 2
  ) {
    const body =
      intent === "family"
        ? formatFamilyCompareList(vehicles)
        : intent === "starter"
          ? formatStarterCompare(vehicles)
          : formatEconomyCompareList(vehicles);
    const withConsumption =
      opts.includeConsumption && body
        ? `${body}\n\n${formatConsumptionCompare(vehicles)}`
        : body;
    if (!withConsumption) return "";
    if (opts.withLeadin === false) return withConsumption;
    return `Vou te ajudar a escolher.\n\n${withConsumption}`;
  }
  if (vehicles.length === 1) {
    const vehicle = vehicles[0]!;
    const base = spokenListing(vehicle);
    if (opts.includeConsumption) {
      return `${base}\n\n${formatFocusedConsumptionReply(vehicle)}`;
    }
    return base;
  }

  const cheapest = vehicles.reduce((best, vehicle) =>
    vehicle.price < best.price ? vehicle : best,
  );
  const lowestKm = vehicles.reduce((best, vehicle) =>
    vehicle.km < best.km ? vehicle : best,
  );
  const newest = vehicles.reduce((best, vehicle) =>
    vehicle.yearModel > best.yearModel ? vehicle : best,
  );
  const minPrice = cheapest.price;
  const maxPrice = Math.max(...vehicles.map((vehicle) => vehicle.price));
  const tiedCheap = vehicles.filter((vehicle) => vehicle.price === minPrice);
  const uniqueCheap = tiedCheap.length === 1;
  const allSamePrice = minPrice === maxPrice;
  const hasKmSpread = vehicles.some((vehicle) => vehicle.km !== lowestKm.km);
  const hasYearSpread = vehicles.some(
    (vehicle) => vehicle.yearModel !== newest.yearModel,
  );
  const autos = vehicles.filter(isAutomaticVehicle);
  const manuals = vehicles.filter(isManualVehicle);
  const mixed = autos.length > 0 && manuals.length > 0;
  const auto = autos[0];
  const autoOnly = autos.length <= 1;

  // Uma linha por carro com o ponto forte dele, sem número: km e preço já estão nos cards.
  const traits = new Map<string, string[]>(vehicles.map((vehicle) => [vehicle.id, []]));
  const add = (vehicle: ChatVehicleRecord, trait: string) => traits.get(vehicle.id)?.push(trait);
  if (!allSamePrice && uniqueCheap) add(cheapest, "mais em conta");
  if (hasKmSpread && vehicles.filter((vehicle) => vehicle.km === lowestKm.km).length === 1) add(lowestKm, "menos km");
  if (hasYearSpread && vehicles.filter((vehicle) => vehicle.yearModel === newest.yearModel).length === 1) add(newest, "mais novo");
  if (mixed && autoOnly && auto) add(auto, "automático, mais conforto no trânsito");
  for (const vehicle of vehicles) {
    const list = traits.get(vehicle.id)!;
    if (list.length) continue;
    const body = vehicleBodyStyle(vehicle);
    const motor = stockEngineLabel(vehicle);
    const gear = isAutomaticVehicle(vehicle) ? "automático" : null;
    list.push([body ? BODY_SPOKEN[body] ?? body : null, motor ? `motor ${motor}` : null, gear].filter(Boolean).join(", ") || "boa opção também");
  }
  const lead = `${vehicles.length === 2 ? "Os dois são" : "São"} ótimas escolhas, cada um tem seu ponto forte:`;
  const list = formatRankList(
    lead,
    vehicles.map((vehicle) => ({ name: rankLineName(vehicle), value: traits.get(vehicle.id)!.slice(0, 2).join(" e ") })),
  );
  const body = opts.includeConsumption
    ? `${list}\n\n${formatConsumptionCompare(vehicles)}`
    : list;
  if (opts.withLeadin === false) return body;
  return body;
}

function foldReply(value: string) {
  return normalize(value);
}

function looksTruncatedReply(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return !/[.!?]$/.test(trimmed);
}

export function replyAlreadyCompares(
  reply: string,
  vehicles: ChatVehicleRecord[],
) {
  const remainder = reply
    .split("\n")
    .filter((line) => !(/·/.test(line) && /R\$/.test(line)))
    .join(" ");
  const folded = foldReply(remainder);
  if (/consumo|km\/l|catalogo|faixa tipica/.test(folded)) return true;
  if (vehicles.length === 1) {
    const vehicle = vehicles[0]!;
    const model = normalize(vehicle.model);
    const brand = normalize(vehicle.brand);
    if (folded.includes(model) || folded.includes(brand)) {
      return true;
    }
    return false;
  }
  if (vehicles.length < 2) return false;
  const mentioned = vehicles.filter((vehicle) =>
    folded.includes(normalize(vehicle.model)),
  ).length;
  return (
    mentioned >= 2 &&
    /(mais em conta|menos km|menor km|mais novo|entre ess|compar|conforto)/.test(
      folded,
    )
  );
}

function chatListIntro(reply: string) {
  const remainder = reply
    .split("\n")
    .filter((line) => !(/·/.test(line) && /R\$/.test(line)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!remainder) return "";
  const first = (remainder.split(/(?<=[.!?:])\s+/)[0] ?? "")
    .replace(/:+$/, "")
    .trim();
  if (!first || first.length > 180) return "";
  const folded = foldReply(first);
  if (
    /consumo|km\/l|catalogo|entre ess|mais em conta|menos km|conforto|medido|^temos |separei \d|otimas opcoes|^aqui estao|vou te ajudar/.test(
      folded,
    )
  ) {
    return "";
  }
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

/** Mesma pergunta, mesma frase. Orçamentos diferentes não repetem o mesmo jeito de falar. */
function spokenVariant(seed: number, lines: readonly string[]) {
  return lines[Math.abs(Math.trunc(seed)) % lines.length] ?? lines[0]!;
}

function powerBudgetSeed(budget: number) {
  return Math.floor(budget / 1000);
}

/** Recorte da pergunta quando o modelo começa com “Separei 3 / ótimas opções”. */
export function chatFilterIntro(mensagem: string) {
  const budget = parsePriceLimit(mensagem);
  const gear = parseTransmissionFilter(mensagem);
  const category = parseVehicleCategoryFilter(mensagem);
  const ceiling = budget != null ? `até ${formatChatPrice(budget)}` : "";
  const power = isPowerQuery(mensagem);
  const mode = chatRankMode(mensagem);
  const body = parseBodyStyleFilter(mensagem);
  const bodyLabel =
    body === "suv"
      ? "SUVs"
      : body === "sedan"
        ? "sedans"
        : body === "hatch"
          ? "hatches"
          : body === "pickup"
            ? "picapes"
            : body === "wagon"
              ? "peruas"
              : "";
  const intentLabel =
    mode === "family"
      ? "mais espaçosos"
      : mode === "starter"
        ? "para primeiro carro"
        : mode === "economy"
          ? "de motor menor"
          : "";

  if (power && bodyLabel && gear === "automatico" && budget != null) {
    const price = formatChatPrice(budget);
    return spokenVariant(powerBudgetSeed(budget), [
      `${bodyLabel} automáticos até ${price}: eu começo pelo motor maior.`,
      `Até ${price}, nos ${bodyLabel} automáticos, o motor maior sai na frente.`,
    ]);
  }
  if (!power && intentLabel && gear === "automatico" && ceiling) {
    return bodyLabel
      ? `Olha só: ${bodyLabel} automáticos ${intentLabel} ${ceiling} no estoque agora.`
      : `Olha só: automáticos ${intentLabel} ${ceiling} no estoque agora.`;
  }
  if (!power && mode === "starter" && ceiling && gear !== "automatico") {
    const gearLabel = gear === "manual" ? "manuais " : "";
    return bodyLabel
      ? `Olha só: ${bodyLabel} ${gearLabel}para primeiro carro ${ceiling} no estoque agora.`
      : `Olha só: ${gearLabel}para primeiro carro, ${ceiling} no estoque agora.`;
  }
  if (!power && intentLabel && ceiling) {
    return bodyLabel
      ? `Olha só: ${bodyLabel} ${intentLabel} ${ceiling} no estoque agora.`
      : `Olha só: os ${intentLabel} ${ceiling} no estoque agora.`;
  }
  if (!power && bodyLabel && gear === "automatico" && ceiling) {
    return `Olha só: ${bodyLabel} automáticos ${ceiling} no estoque agora.`;
  }
  if (!power && bodyLabel && ceiling) {
    return `Olha só: ${bodyLabel} ${ceiling} no estoque agora.`;
  }
  if (!power && mode === "starter") {
    return "Olha só: opções para primeiro carro no estoque agora.";
  }
  if (!power && intentLabel) {
    return `Olha só: os ${intentLabel} do estoque agora.`;
  }
  if (!power && bodyLabel) {
    return `Olha só: ${bodyLabel} do estoque agora.`;
  }

  if (power && gear === "automatico" && budget != null) {
    const price = formatChatPrice(budget);
    if (category === "moto") {
      return spokenVariant(powerBudgetSeed(budget), [
        `Nas motos automáticas até ${price}, eu começo pela cilindrada maior.`,
        `Até ${price} nas automáticas, a cilindrada maior vem primeiro.`,
      ]);
    }
    return spokenVariant(powerBudgetSeed(budget), [
      `Até ${price} no automático, eu começo por quem tem o motor maior.`,
      `Automático até ${price}: o motor maior vem primeiro, e o preço a gente compara entre eles.`,
      `Pra automático até ${price}, eu iria primeiro no de motor maior.`,
      `Nesse automático até ${price}, deixo na frente o de motor maior.`,
    ]);
  }
  if (power && gear === "manual" && budget != null) {
    const price = formatChatPrice(budget);
    return spokenVariant(powerBudgetSeed(budget), [
      `No manual até ${price}, eu começo pelo motor maior.`,
      `Até ${price} no manual, o motor maior entra na frente.`,
    ]);
  }
  if (power && category === "moto" && budget != null) {
    const price = formatChatPrice(budget);
    return spokenVariant(powerBudgetSeed(budget), [
      `Nas motos até ${price}, eu começo pela cilindrada maior.`,
      `Até ${price}, nas motos, a cilindrada maior vem primeiro.`,
    ]);
  }
  if (power && budget != null) {
    const price = formatChatPrice(budget);
    return spokenVariant(powerBudgetSeed(budget), [
      `Até ${price}, eu começo pelo motor maior.`,
      `Nesse teto de ${price}, o motor maior vem primeiro.`,
    ]);
  }
  if (power && gear === "automatico") {
    return spokenVariant(mensagem.length, [
      "Nos automáticos, eu começo pelo motor maior.",
      "Se for automático, o de motor maior sai na frente.",
    ]);
  }
  if (power) {
    return spokenVariant(mensagem.length, [
      "Eu começo pelo motor maior, e o preço a gente vê entre eles.",
      "O motor maior vem primeiro; o preço entra na comparação.",
    ]);
  }

  if (gear === "automatico" && ceiling) {
    return category === "moto"
      ? `Olha só: motos automáticas ${ceiling} no estoque agora.`
      : `Olha só: automáticos ${ceiling} no estoque agora.`;
  }
  if (gear === "manual" && ceiling) {
    return `Olha só: manuais ${ceiling} no estoque agora.`;
  }
  if (category === "moto" && ceiling) {
    return `Olha só: motos ${ceiling} no estoque agora.`;
  }
  if (category === "carro" && ceiling) {
    return `Olha só: carros ${ceiling} no estoque agora.`;
  }
  if (ceiling) {
    return `Olha só: ${ceiling} no estoque agora.`;
  }
  if (gear === "automatico") return "Olha só: automáticos do estoque agora.";
  if (gear === "manual") return "Olha só: manuais do estoque agora.";
  return "";
}

function powerAsideSentence(
  heroes: ChatVehicleRecord[],
  mensagem: string,
  stock: ChatVehicleRecord[],
) {
  if (!isPowerQuery(mensagem)) return "";
  const heroIds = new Set(heroes.map((vehicle) => vehicle.id));
  const aside = matchedChatStock(mensagem, stock)
    .filter((vehicle) => !heroIds.has(vehicle.id))
    .filter((vehicle) => (vehicle.category ?? "carro") !== "moto")
    .filter((vehicle) => {
      const liters = engineDisplacementLiters(vehicle);
      if (hasNamedStrongEngine(vehicle)) return false;
      return liters == null || liters < 1.8;
    })
    .sort((a, b) => a.price - b.price || a.km - b.km)[0];
  if (!aside) return "";
  const motor = stockEngineLabel(aside);
  const motorBit = motor ? `motor ${motor}` : "motor menor";
  const floor = Math.min(...heroes.map((vehicle) => vehicle.price));
  const lead = [...heroes].sort((a, b) => a.price - b.price || a.km - b.km)[0]!;
  const named = talkName(aside);
  if (aside.price < floor) {
    return ` Se a prioridade virar só o preço, ${named.labeled} tem ${motorBit} e sai por ${formatChatPrice(aside.price)}, abaixo do ${talkName(lead).name}.`;
  }
  return ` ${named.cap} tem ${motorBit} e sai por ${formatChatPrice(aside.price)}. Não fica mais barato que ${talkName(lead).labeled} e o motor é menor, então eu não começaria por ele.`;
}

function replyMentionsModel(reply: string, model: string) {
  const needle = normalize(model);
  if (needle.length < 2) return -1;
  return foldReply(reply).indexOf(needle);
}

/** Resposta do modelo que já abre pelo motor maior, com preço real e sem handoff. */
function powerReplyIsUsable(reply: string, vehicles: ChatVehicleRecord[]) {
  const trimmed = reply.trim();
  if (!trimmed || looksTruncatedReply(trimmed) || isIncompleteStockReply(trimmed)) {
    return false;
  }
  if (/^beleza\b/i.test(trimmed) || /mais fortes que cabem/i.test(trimmed)) {
    return false;
  }
  if (/whatsapp|wa\.me/i.test(trimmed)) return false;
  if (/mais em conta/i.test(trimmed)) return false;
  const ficha = vehicles
    .map((vehicle) => `${vehicle.engine ?? ""} ${vehicle.version ?? ""}`)
    .join(" ");
  for (const match of trimmed.matchAll(/\b(\d+)\s*cv\b/gi)) {
    const token = match[1];
    if (!new RegExp(`\\b${token}\\s*cv\\b`, "i").test(ficha)) return false;
  }
  const ranked = rankByPower(vehicles, "");
  const top = ranked[0];
  if (!top) return false;
  const topAt = replyMentionsModel(trimmed, top.model);
  if (topAt < 0) return false;
  const topKey = powerRankKey(top);
  for (const vehicle of ranked) {
    if (powerRankKey(vehicle) === topKey) continue;
    const at = replyMentionsModel(trimmed, vehicle.model);
    if (at >= 0 && at < topAt) return false;
  }
  const price = Math.round(top.price).toLocaleString("pt-BR");
  return (
    trimmed.includes(price) || trimmed.includes(String(Math.round(top.price)))
  );
}

/** Comparação sempre dos cards na tela — o modelo não pode falar de outro carro. */
export function enrichChatStockReply(
  reply: string,
  vehicles: ChatVehicleRecord[],
  mensagem = "",
  stock: ChatVehicleRecord[] = vehicles,
  /** Falso em conversa que não é busca: nada de anexar comparação do estoque. */
  allowCompare = true,
) {
  if (vehicles.length === 0) return reply;
  if (
    looksLikeMissingModelReply(reply) ||
    /nessa combinacao/.test(foldReply(reply))
  ) {
    return reply;
  }
  const wantsConsumption = asksAboutConsumption(mensagem);
  const focusedFact = isFocusedVehicleFactQuestion(
    mensagem,
    vehicles,
    vehicles.length === 1 ? vehicles[0]?.id : undefined,
  );
  if (
    wantsConsumption &&
    vehicles.length === 1 &&
    (consumptionReplyLooksBroken(reply) || !hasConsumptionFigures(reply))
  ) {
    return formatFocusedConsumptionReply(vehicles[0]!);
  }
  if (focusedFact) {
    const focused =
      vehicles.length === 1
        ? vehicles[0]!
        : (matchFocusedVehicle(mensagem, vehicles) ?? vehicles[0]!);
    if (wantsConsumption) {
      if (
        vehicles.length > 1 ||
        consumptionReplyLooksBroken(reply) ||
        !hasConsumptionFigures(reply)
      ) {
        return formatFocusedConsumptionReply(focused);
      }
      if (!/medido/.test(foldReply(reply))) {
        const closed = /[.!?]$/.test(reply.trim())
          ? reply.trim()
          : `${reply.trim()}.`;
        return `${closed} ${MEASURED_DISCLAIMER}`;
      }
      return reply;
    }
    if (asksAboutEquipment(mensagem) || asksAboutNamedGear(mensagem)) {
      if (
        vehicles.length > 1 ||
        equipmentReplyLooksBroken(reply) ||
        looksTruncatedReply(reply)
      ) {
        return formatFocusedEquipmentReply(focused, mensagem, stock);
      }
      return reply;
    }
    if (asksAboutKm(mensagem)) {
      if (vehicles.length > 1 || looksTruncatedReply(reply) || !/\bkm\b/i.test(reply)) {
        return formatFocusedKmReply(focused);
      }
      return reply;
    }
    if (asksAboutAvailability(mensagem)) {
      return formatAvailabilityReply(focused);
    }
  }
  if (!allowCompare) return reply;
  if (vehicles.length >= 2) {
    const mode = chatRankMode(mensagem);
    const power = mode === "power";
    const mentionsShown = vehicles.some(
      (vehicle) => replyMentionsModel(reply, vehicle.model) >= 0,
    );
    if (
      looksLikeShortlistFollowUp(mensagem) &&
      mentionsShown &&
      !/whatsapp|wa\.me/i.test(reply)
    ) {
      return reply.trim();
    }
    if (power && powerReplyIsUsable(reply, vehicles)) {
      return reply.trim();
    }
    const guided =
      power || mode === "family" || mode === "starter" || mode === "economy";
    const intro = guided
      ? chatFilterIntro(mensagem) || chatListIntro(reply)
      : chatListIntro(reply) || chatFilterIntro(mensagem);
    const compare = compareChatStockPicks(vehicles, {
      withLeadin: !intro,
      includeConsumption: wantsConsumption,
      power,
      intent: mode,
    });
    if (!compare) return reply;
    const aside = power ? powerAsideSentence(vehicles, mensagem, stock) : "";
    return intro ? `${intro.trim()}\n\n${compare}${aside}` : `${compare}${aside}`;
  }
  if (replyAlreadyCompares(reply, vehicles)) {
    if (
      wantsConsumption &&
      (consumptionReplyLooksBroken(reply) || !hasConsumptionFigures(reply))
    ) {
      return formatFocusedConsumptionReply(vehicles[0]!);
    }
    if (wantsConsumption && !/medido/.test(foldReply(reply))) {
      const closed = /[.!?]$/.test(reply.trim())
        ? reply.trim()
        : `${reply.trim()}.`;
      return `${closed} ${MEASURED_DISCLAIMER}`;
    }
    return reply;
  }

  const foldedMsg = foldReply(mensagem);
  const foldedReply = foldReply(reply);
  const isPolicyOrService =
    /troca|financi|parcela|cartao|garantia|contato|vendedor|consultor|video|avaliacao/.test(
      foldedMsg,
    ) ||
    /troca|financi|parcela|cartao|garantia|consultor/.test(foldedReply);

  if (isPolicyOrService) {
    return reply;
  }

  const extra = compareChatStockPicks(vehicles, {
    includeConsumption: wantsConsumption,
  });
  if (!extra) return reply;
  return `${reply.trim()}\n\n${extra}`;
}

export function isIncompleteStockReply(reply: string) {
  const text = reply.trim();
  if (!text) return true;
  if (/R\$\s*\.?$/.test(text)) return true;
  if (/:\s*$/.test(text)) return true;
  const pricedCars = (text.match(/·\s*R\$\s*\d/g) ?? []).length;
  if (
    /op[cç][oõ]es|no estoque|no momento|cabem no orcamento|cabem no orçamento/i.test(
      text,
    ) &&
    pricedCars < 2
  ) {
    return true;
  }
  return false;
}

export function listStockByBudget(
  mensagem: string,
  stock: ChatVehicleRecord[],
) {
  const limit = parsePriceLimit(mensagem);
  if (limit == null) return null;
  const mode = chatRankMode(mensagem);
  const power = mode === "power";
  const guided =
    power || mode === "family" || mode === "starter" || mode === "economy";
  let matches = applyChatStockFilters(stock, mensagem).filter(
    (vehicle) => vehicle.price <= limit,
  );
  if (guided) {
    const mentioned = singleMentionedModelPool(matches, mensagem);
    if (mentioned) matches = mentioned;
    matches = rankChatVehicles(matches, mensagem);
  } else {
    matches.sort((a, b) => a.price - b.price);
  }
  const ceiling = `R$ ${limit.toLocaleString("pt-BR")}`;
  if (matches.length === 0) {
    return (
      emptyFilterReply(mensagem, stock) ??
      `Nessa faixa até ${ceiling} ainda não tem anúncio agora. Sem estresse: posso olhar outra faixa com você, ou um consultor te ajuda no WhatsApp: ${CHAT_WHATSAPP_URL}`
    );
  }
  const picks = matches.slice(0, 3);
  const cheapestId = [...picks].sort((a, b) => a.price - b.price)[0]?.id;
  const minPickPrice = [...picks].sort((a, b) => a.price - b.price)[0]?.price;
  const uniqueCheap =
    picks.filter((vehicle) => vehicle.price === minPickPrice).length === 1;
  const lowestKmId = [...picks].sort((a, b) => a.km - b.km)[0]?.id;
  const strongestId = picks[0]?.id;
  const lines = picks.map((vehicle) => {
    const bits: string[] = [];
    if (power && vehicle.id === strongestId && stockEngineLabel(vehicle)) {
      bits.push("mais forte");
    } else if (mode === "family" && vehicle.id === strongestId) {
      bits.push("mais espaço");
    } else if (mode === "starter" && vehicle.id === strongestId) {
      bits.push("para começar");
    } else if (
      mode === "economy" &&
      vehicle.id === strongestId &&
      stockEngineLabel(vehicle)
    ) {
      bits.push("menor motor");
    } else if (!guided && uniqueCheap && vehicle.id === cheapestId) {
      bits.push("mais em conta");
    }
    if (vehicle.id === lowestKmId) bits.push("menor km");
    if (/automatic/.test(normalize(vehicle.transmission))) bits.push("automático");
    const why = bits.length ? ` — ${bits.join(", ")}` : "";
    return `${formatVehicleLine(vehicle)}${why}`;
  });
  const wantsConsumption = asksAboutConsumption(mensagem);
  const lead = power
    ? `Beleza — até ${ceiling}, estes são os mais fortes que cabem agora.`
    : mode === "family"
      ? `Beleza — até ${ceiling}, estes são os mais espaçosos que cabem agora.`
      : mode === "starter"
        ? `Beleza — até ${ceiling}, estes servem para um primeiro carro.`
        : mode === "economy"
          ? `Beleza — até ${ceiling}, estes são os de motor menor que cabem agora.`
          : `Beleza — até ${ceiling}, estes aqui fazem sentido pra começar.`;
  return `${lead}\n${lines.join("\n")}\n\n${compareChatStockPicks(picks, { withLeadin: false, includeConsumption: wantsConsumption, power, intent: mode })}`;
}

export function listStockByPower(mensagem: string, stock: ChatVehicleRecord[]) {
  if (!isPowerQuery(mensagem) || parsePriceLimit(mensagem) != null) return null;
  if (singleMentionedModelPool(stock, mensagem)) return null;
  const matches = rankByPower(applyChatStockFilters(stock, mensagem), mensagem);
  if (matches.length === 0) return null;
  const picks = matches.slice(0, 3);
  const lines = picks.map((vehicle) => formatVehicleLine(vehicle));
  const wantsConsumption = asksAboutConsumption(mensagem);
  return `Beleza — estes são os mais fortes que achei agora.\n${lines.join("\n")}\n\n${compareChatStockPicks(picks, { withLeadin: false, includeConsumption: wantsConsumption, power: true })}`;
}

export function listStockByIntent(
  mensagem: string,
  stock: ChatVehicleRecord[],
) {
  const mode = chatRankMode(mensagem);
  if (mode !== "family" && mode !== "starter" && mode !== "economy") return null;
  if (parsePriceLimit(mensagem) != null) return null;
  if (singleMentionedModelPool(stock, mensagem)) return null;
  const matches = rankChatVehicles(
    applyChatStockFilters(stock, mensagem),
    mensagem,
  );
  if (matches.length === 0) return null;
  const picks = matches.slice(0, 3);
  const lines = picks.map((vehicle) => formatVehicleLine(vehicle));
  const lead =
    mode === "family"
      ? "Beleza — estes são os mais espaçosos que achei agora."
      : mode === "starter"
        ? "Beleza — estes servem para um primeiro carro."
        : "Beleza — estes são os de motor menor que achei agora.";
  return `${lead}\n${lines.join("\n")}\n\n${compareChatStockPicks(picks, { withLeadin: false, intent: mode })}`;
}

export function listStockByBody(mensagem: string, stock: ChatVehicleRecord[]) {
  if (!parseBodyStyleFilter(mensagem)) return null;
  if (parsePriceLimit(mensagem) != null) return null;
  const mode = chatRankMode(mensagem);
  if (
    mode === "power" ||
    mode === "family" ||
    mode === "starter" ||
    mode === "economy" ||
    mode === "cheap"
  ) {
    return null;
  }
  if (singleMentionedModelPool(stock, mensagem)) return null;
  const matches = [...applyChatStockFilters(stock, mensagem)].sort(
    (a, b) => a.price - b.price,
  );
  if (matches.length === 0) return null;
  const picks = matches.slice(0, 3);
  const lines = picks.map((vehicle) => formatVehicleLine(vehicle));
  return `Beleza — olha o que tem nessa carroceria agora.\n${lines.join("\n")}\n\n${compareChatStockPicks(picks, { withLeadin: false })}`;
}

export function listStockByCheap(mensagem: string, stock: ChatVehicleRecord[]) {
  if (!parseCheapIntent(mensagem) || parsePriceLimit(mensagem) != null) {
    return null;
  }
  const matches = applyChatStockFilters(stock, mensagem).sort(
    (a, b) => a.price - b.price,
  );
  if (matches.length === 0) return null;
  const picks = matches.slice(0, 3);
  const lines = picks.map((vehicle) => formatVehicleLine(vehicle));
  const wantsConsumption = asksAboutConsumption(mensagem);
  return `Beleza — olha as opções mais em conta que achei agora.\n${lines.join("\n")}\n\n${compareChatStockPicks(picks, { withLeadin: false, includeConsumption: wantsConsumption })}`;
}

export function findSimilarVehicles(
  mensagem: string,
  stock: ChatVehicleRecord[],
  limit = 3,
): ChatVehicleRecord[] {
  const category = parseVehicleCategoryFilter(mensagem);
  const mentioned = singleMentionedModelPool(stock, mensagem);
  const mentionedIds = new Set((mentioned ?? []).map((vehicle) => vehicle.id));
  const pool = applyChatStockFilters(stock, mensagem)
    .filter((vehicle) => !mentionedIds.has(vehicle.id))
    .filter((vehicle) =>
      category ? (vehicle.category ?? "carro") === category : true,
    )
    .sort((a, b) => a.price - b.price);
  return pool.slice(0, limit);
}

export function similarAfterEmptyFilter(
  mensagem: string,
  stock: ChatVehicleRecord[],
  limit = 3,
): ChatVehicleRecord[] {
  const folded = normalize(mensagem);
  const motoTalk = resolveChatCategory(mensagem) === "moto" || isMotoQuery(mensagem) || /\b(motos?|cg|cb|biz|pop|fan|titan|xre|bros|fazer|factor|lander|nmax|pcx|ninja|hornet|twister|crosser|xtz|yamaha|suzuki|kawasaki|harley|scooter|cilindradas|cc)\b/.test(folded);
  if (motoTalk) {
    const alts = findMotoAlternatives(mensagem, stock, limit);
    if (alts && alts.picks.length > 0) return alts.picks;
  }
  const floor = parseChatSearchRanges(mensagem).minPrice;
  const ceiling = parsePriceLimit(mensagem);
  stock = stock.filter(vehicle => (floor == null || vehicle.price >= floor) && (ceiling == null || vehicle.price <= ceiling));
  const mentioned = singleMentionedModelPool(stock, mensagem);
  const mentionedIds = new Set((mentioned ?? []).map((vehicle) => vehicle.id));
  const sameKind = (vehicle: ChatVehicleRecord) => ((vehicle.category ?? "carro") === "moto") === motoTalk;
  const relaxed = relaxChatStockFilters(stock, mensagem);
  const kind = relaxed.filter(sameKind);
  const liters = parseChatDisplacementFilter(mensagem);
  if (asksForTurbo(mensagem) || liters != null) {
    const geared = filterStockByTransmission(kind, mensagem);
    const pool = geared.length ? geared : kind;
    const styled = filterStockByBody(pool, mensagem);
    const nearby = styled.length ? styled : pool;
    if (liters == null) return rankByPower(nearby).slice(0, limit);
    const distance = (vehicle: ChatVehicleRecord) => {
      const engine = parseChatDisplacementFilter(`${vehicle.engine ?? ""} ${vehicle.version ?? ""}`);
      return engine == null ? Infinity : Math.abs(engine - liters);
    };
    return [...nearby].sort((a, b) => distance(a) - distance(b) || a.price - b.price).slice(0, limit);
  }
  // Modelo que não temos: parecidos são da mesma carroceria (Corolla → sedãs; picape → SUVs), mais novos primeiro.
  const asked = motoTalk ? null : parseBodyStyleFilter(mensagem) ?? askedModelBody(mensagem);
  const bodies = asked === "pickup" ? ["pickup", "suv"] : asked ? [asked] : [];
  const sameBody = bodies.length ? kind.filter((vehicle) => bodies.includes(vehicleBodyStyle(vehicle) ?? "")) : [];
  if (sameBody.length) {
    return sameBody
      .filter((vehicle) => !mentionedIds.has(vehicle.id))
      .sort((a, b) => b.yearModel - a.yearModel || a.price - b.price)
      .slice(0, limit);
  }
  return kind
    .filter((vehicle) => !mentionedIds.has(vehicle.id))
    .sort((a, b) => a.price - b.price)
    .slice(0, limit);
}

const WAITLIST_STOP =
  /^(entre|disponiveis|valores|precos|modelos|superior|partir|quem|filho|filhos|filha|filhas|esposa|marido|mulher|namorada|mae|pai|pessoas|bagagem|bagagens|criancas|cadeirinha|bebe|menos|abaixo|acima|valor|preco|faixa|barata|baratas|baratos|baratinha|baratinhos|baratinhas|cambio|cambios|marcha|marchas|transmissao|embreagem|tem|temos|vende|vendem|quero|procuro|mostrar|mostra|ver|me|os|as|uns|um|uma|de|do|da|dos|das|no|na|em|por|com|ate|ainda|disponivel|anuncio|estoque|carro|carros|moto|motos|automaticos?|automaticas?|manual|cvt|mil|k|reais|voces|voce|qual|quais|esse|essa|este|esta|ai|agora|verdade|entao|chegou|chegar|sim|nao|mais|barato|baratinho|maximo|familia|familiar|espacoso|espacosa|grande|grandes|amplo|ampla|amplos|amplas|economico|economica|hatch|hatchs|sedan|sedans|suv|suvs|pickup|picape|picapes|caminhonete|perua|peruas|primeiro|primeira|cidade|aplicativo|uber|portas|porta|malas|lugares|vcs|vc|ces|mano|mana|cara|top|algum|alguma|alguns|algumas|bom|boa|bons|boas|legal|show|massa|conto|contos|pila|pilas|real|amanha|manha|tarde|noite|hoje|dia|semana|sabado|domingo|olhada|dar|pode|posso|consigo|preciso|gostaria|queria|saber|pra|para|que|tipo|algo|bem|muito|seminovo|seminovos|usado|usados|novo|nova|novos|novas|recente|recentes|veiculo|veiculos|opcao|opcoes|ter|tenho|vcs?|tbm|tambem|ainda|aqui|loja|garagem|aracruz|vitoria|linhares|serra|vila|velha|guarapari|cariacica|colatina|cachoeiro|espirito|santo|regiao|cidade|boa|noite|dia|tarde|oi|ola|sem|grana|dinheiro|apertado|algo|coisa)$/;

const INTENT_SEEK_NOISE =
  /^(forte|fortes|rapido|rapida|rapidos|veloz|arranque|potente|potentes|motorizado|motorizada|pegada|torque|esportivo|esportiva|familia|familiar|espacoso|espacosa|grande|grandes|amplo|ampla|amplos|amplas|economico|economica|hatch|sedan|suv|pickup|picape|perua|primeiro|primeira|cidade|aplicativo|uber)$/;

const PROFILE_SEEK_NOISE =
  /^(meu|minha|meus|minhas|sua|esposa|filha|mulher|namorada|mae|aprendendo|aprender|dirigir|tirou|carteira|cnh|habilitacao|entregador|entregadores|motoboy|ifood|trabalhar|trabalho|entrega|entregas)$/;

function waitlistInterestBits(mensagem: string) {
  return normalize(mensagem)
    .split(" ")
    .filter(
      (token) =>
        token.length >= 3 &&
        !WAITLIST_STOP.test(token) &&
        !PROFILE_SEEK_NOISE.test(token) &&
        !/^(turbo|biturbo|tsi|tfsi|tgdi|t200|t270|thp|tjet|ecoboost|motor|melhor|custo|beneficio)$/.test(token) &&
        !/^\d+$/.test(token),
    );
}

/** “automático até R$ 40.000” — texto humano pro WhatsApp da lista de espera. */
export function formatChatWaitlistQuery(mensagem: string) {
  const bits: string[] = [];
  const named = waitlistInterestBits(mensagem);
  if (named.length > 0) {
    bits.push(named.slice(0, 3).join(" "));
  }
  const category = parseVehicleCategoryFilter(mensagem);
  const gear = parseTransmissionFilter(mensagem);
  const limit = parsePriceLimit(mensagem);
  const minPrice = parseChatSearchRanges(mensagem).minPrice;
  if (category === "moto" && !/\bmoto\b/.test(bits.join(" "))) bits.push("moto");
  if (category === "carro" && !/\bcarro\b/.test(bits.join(" "))) {
    bits.push("carro");
  }
  if (gear === "automatico" && !named.includes("automatico")) {
    bits.push(category === "moto" ? "automática" : "automático");
  }
  if (gear === "manual" && !named.includes("manual")) bits.push("manual");
  if (minPrice != null && limit != null) bits.push(`de ${formatChatPrice(minPrice)} a ${formatChatPrice(limit)}`);
  else if (limit != null) bits.push(`até ${formatChatPrice(limit)}`);
  else if (minPrice != null) bits.push(`a partir de ${formatChatPrice(minPrice)}`);
  if (parseCheapIntent(mensagem) && limit == null) bits.push("mais em conta");
  if (isPowerQuery(mensagem) && !bits.some((bit) => /\bforte\b/.test(bit))) {
    bits.push("forte");
  }
  if (parseFamilyIntent(mensagem) && !bits.some((bit) => /famil/.test(bit))) {
    bits.push("família");
  }
  if (parseStarterIntent(mensagem) && !bits.some((bit) => /primeiro/.test(bit))) {
    bits.push("primeiro carro");
  }
  if (parseEconomyIntent(mensagem) && !bits.some((bit) => /econom/.test(bit))) {
    bits.push("econômico");
  }
  const body = parseBodyStyleFilter(mensagem);
  if (body && !bits.some((bit) => bit.includes(body === "wagon" ? "perua" : body))) {
    bits.push(body === "wagon" ? "perua" : body);
  }
  return bits.join(" ").replace(/\s+/g, " ").trim();
}

function explicitRank(mensagem: string): ChatRankMode | null {
  const mode = chatRankMode(mensagem);
  if (mode === "price" || mode === "default") return null;
  return mode;
}

/** “e o de menos km?” — continua no recorte, não zera a sessão. */
export function looksLikeShortlistFollowUp(mensagem: string) {
  return /\b(entre esses|entre estes|desses|deles|qual deles|qual eu levo|qual voce levaria|o de menos km|qual tem menos km|quem tem menos km|qual o mais novo|qual e o mais novo|o mais novo deles)\b/.test(
    normalize(mensagem),
  );
}

/**
 * Pergunta nova e geral (“qual o mais econômico?”, “quero mais forte”): sem “desses/nele/e o…”,
 * não herda faixa de preço, câmbio, ano nem km de perguntas anteriores.
 */
export function isFreshGeneralRankQuestion(mensagem: string) {
  const folded = normalize(mensagem);
  if (isAnaphoricVehicleFollowUp(mensagem) || looksLikeShortlistFollowUp(mensagem)) return false;
  if (/\b(desses|destes|desse|deste|deles|nele|nela|neles|dele|dela|dentre|entre eles|entre elas|dos dois|das duas|mesma faixa|mesmo valor|mesmo orcamento|ainda|tambem)\b/.test(folded)) return false;
  if (/^(?:e|mas|so|agora)\b/.test(folded) || /\bcompar\w*/.test(folded)) return false;
  return explicitRank(mensagem) != null || parseEconomyIntent(mensagem);
}

function skipsChatMemory(mensagem: string) {
  if (!mensagem.trim()) return true;
  if (isOffScopeMessage(mensagem) || isFipeQuestion(mensagem) || isChatPing(mensagem)) {
    return true;
  }
  if (isChatSelectionQuery(mensagem)) return false;
  if (chatPolicyShortcut(mensagem)) return true;
  if (looksLikeShortlistFollowUp(mensagem)) return false;
  if (
    asksAboutKm(mensagem) ||
    asksAboutEquipment(mensagem) ||
    asksAboutAvailability(mensagem) ||
    asksAboutNamedGear(mensagem) ||
    asksAboutConsumption(mensagem)
  ) {
    return true;
  }
  return false;
}

/**
 * Assunto novo na mesma conversa (outra categoria, financiamento, uso do carro ou
 * um modelo que a loja não tem): nenhum filtro dito antes continua valendo.
 * Seguimentos explícitos ("desses", "e o de menos km?", "mais opções") nunca contam como assunto novo.
 */
export function startsNewChatTopic(
  mensagem: string,
  rememberedCategory: "carro" | "moto" | null,
) {
  if (
    isAnaphoricVehicleFollowUp(mensagem) ||
    looksLikeShortlistFollowUp(mensagem) ||
    asksForMoreChatVehicles(mensagem)
  ) {
    return false;
  }
  const folded = normalize(mensagem);
  const category = parseVehicleCategoryFilter(mensagem);
  if (category && category !== (rememberedCategory ?? "carro")) return true;
  if (/\b(\d{1,2}\s*x|\d{1,2} (?:vezes|parcelas)|parcel\w*|financ\w*|entrada|prestac\w*|simul\w*)\b/.test(folded)) return true;
  if (/\b(uber|99 ?pop|aplicativo|app de transporte|familia|familiar|porta ?malas?|viajar|viagens?|trabalho|entregas?)\b/.test(folded)) return true;
  // "Tem Onyx?": pergunta de modelo sem nenhum filtro próprio.
  const ask = folded.match(/^(?:(?:voces?|vcs?) )?(?:tem|tinha|trabalha(?:m)? com|vende(?:m)?)\s+(?:um |uma |o |a )?([a-z][a-z0-9-]+)/);
  if (
    ask &&
    !hasChatStockFilter(mensagem) &&
    !/^(?:algum|alguma|alguns|algumas|outro|outra|outros|outras|mais|ai|ainda|esse|essa|esses|essas|mesmo|mesma|disponivel|carro|carros|moto|motos|veiculo|veiculos|opcao|opcoes|modelo|modelos|barato|baratos|economico|economicos|novo|nova|novos|novas)$/.test(ask[1]!)
  ) {
    return true;
  }
  return false;
}

const RANK_WORD: Partial<Record<ChatRankMode, string>> = {
  power: "forte",
  family: "família",
  starter: "primeiro carro",
  delivery: "moto para entregas",
  economy: "econômico",
  cheap: "barato",
};

/**
 * Junta orçamento, câmbio, intenção e modelo já ditos pelo visitante.
 * Histórico vazio (Nova conversa) não herda nada. Não lê o texto do assistente.
 */
export function scopeChatMessage(
  mensagem: string,
  historico: Array<Pick<ChatTurn, "role" | "content">>,
  stock: ChatVehicleRecord[],
) {
  const current = mensagem.trim();
  if (skipsChatMemory(current)) return current;
  // Modelo escrito agora redefine o assunto; só valem os filtros desta mensagem.
  if (mentionedModelGroups(stock, current).size > 0) return current;
  const priorCategory = historico
    .filter((turn) => turn.role === "user")
    .map((turn) => parseVehicleCategoryFilter(turn.content))
    .reduce<"carro" | "moto" | null>((last, next) => next ?? last, null);
  // Outro assunto (moto, parcelas, uso, modelo que não temos): começa do zero.
  if (startsNewChatTopic(current, priorCategory)) return current;
  const prior = historico
    .filter((turn) => turn.role === "user" && turn.content.trim())
    .map((turn) => turn.content.trim());
  if (prior.length === 0) return current;

  let price: number | null = null;
  let gear: "automatico" | "manual" | null = null;
  let body: ReturnType<typeof parseBodyStyleFilter> = null;
  let category: "carro" | "moto" | null = null;
  let rank: ChatRankMode | null = null;
  const rememberedRanges: ReturnType<typeof parseChatSearchRanges> = {};
  const modelNames: string[] = [];
  let technicalIdentity = false;

  for (const text of prior) {
    const resets = chatSearchResets(text);
    if (resets.price) {
      price = null;
      delete rememberedRanges.minPrice;
    }
    if (resets.gear) gear = null;
    if (resets.year) {
      delete rememberedRanges.minYear;
      delete rememberedRanges.maxYear;
    }
    if (resets.km) delete rememberedRanges.maxKm;
    const folded = normalize(text);
    const directTechnical = /\b(cvs?|cavalos|potencia|torque|consumo|ficha tecnica|marchas?|0 a 100|autonomia|aceleracao)\b/.test(folded) &&
      mentionedModelGroups(stock, text).size > 0 && !isChatSelectionQuery(text);
    const yearChoice: boolean = technicalIdentity && /^(?:o |a |ano |de )?(?:19|20)\d{2}[?!., ]*$/.test(folded);
    const ranges = parseChatSearchRanges(text);
    if (directTechnical || yearChoice) {
      delete ranges.minYear;
      delete ranges.maxYear;
    }
    technicalIdentity = directTechnical || yearChoice;
    Object.assign(rememberedRanges, ranges);
    const nextPrice = parsePriceLimit(text);
    if (nextPrice != null) price = nextPrice;
    const nextGear = parseTransmissionFilter(text);
    if (nextGear) gear = nextGear;
    const nextBody = parseBodyStyleFilter(text);
    if (nextBody) body = nextBody;
    const nextCategory = parseVehicleCategoryFilter(text);
    if (nextCategory) category = nextCategory;
    const nextRank = explicitRank(text);
    if (nextRank) rank = nextRank;
    const groups = mentionedModelGroups(stock, text);
    if (groups.size > 0) {
      modelNames.length = 0;
      for (const group of groups.values()) {
        const name = group[0]?.model;
        if (name && !modelNames.includes(name)) modelNames.push(name);
      }
    }
  }

  const append: string[] = [];
  const foldedCurrent = normalize(current);
  const fresh = isFreshGeneralRankQuestion(current);
  const resets = chatSearchResets(current);
  const more = asksForMoreChatVehicles(current);
  const clearPrice = resets.price || fresh || (!isAnaphoricVehicleFollowUp(current) && !more);
  const clearGear = resets.gear || fresh;
  const clearYear = resets.year || fresh;
  const clearKm = resets.km || fresh;
  if (!clearPrice && parsePriceLimit(current) == null && price != null) {
    append.push(
      price % 1000 === 0
        ? `até ${price / 1000} mil`
        : `até ${formatChatPrice(price)}`,
    );
  }
  if (!clearGear && parseTransmissionFilter(current) == null && gear) {
    append.push(gear === "automatico" ? "automático" : "manual");
  }
  if (parseBodyStyleFilter(current) == null && body) {
    append.push(body === "wagon" ? "perua" : body);
  }
  if (parseVehicleCategoryFilter(current) == null && category) {
    append.push(category);
  }
  const currentRank = explicitRank(current);
  if (currentRank == null && rank) {
    const word = RANK_WORD[rank];
    if (word) append.push(word);
  }
  const currentModels = mentionedModelGroups(stock, current);
  const freshInventory = /\b(?:agora|na verdade)\b/.test(foldedCurrent) &&
    parseTransmissionFilter(current) != null && parsePriceLimit(current) != null &&
    !isAnaphoricVehicleFollowUp(current);
  const currentRanges = parseChatSearchRanges(current);
  if (
    !clearYear &&
    currentRanges.minYear == null &&
    rememberedRanges.minYear != null
  )
    append.push(`a partir de ${rememberedRanges.minYear}`);
  if (
    !clearYear &&
    currentRanges.maxYear == null &&
    rememberedRanges.maxYear != null
  )
    append.push(`até ${rememberedRanges.maxYear}`);
  if (!clearKm && currentRanges.maxKm == null && rememberedRanges.maxKm != null)
    append.push(`até ${rememberedRanges.maxKm} km`);
  if (
    !clearPrice &&
    currentRanges.minPrice == null &&
    rememberedRanges.minPrice != null
  )
    append.push(`a partir de R$ ${rememberedRanges.minPrice}`);
  if (
    currentModels.size === 0 &&
    !freshInventory &&
    !stock.some((v) => foldedCurrent.includes(normalize(v.brand))) &&
    (parseVehicleCategoryFilter(current) == null ||
      parseVehicleCategoryFilter(current) === category) &&
    parseBodyStyleFilter(current) == null &&
    (!isChatSelectionQuery(current) || isAnaphoricVehicleFollowUp(current) || more) &&
    modelNames.length > 0
  ) {
    append.push(modelNames.slice(0, 3).join(" "));
  }
  if (append.length === 0) return current;
  return `${current} ${append.join(" ")}`.replace(/\s+/g, " ").trim();
}

/** Continua no recorte já dito: menos km, mais novo ou qual levar. Sem WhatsApp. */
export function formatShortlistFollowUp(
  mensagem: string,
  stock: ChatVehicleRecord[],
): string | null {
  if (!looksLikeShortlistFollowUp(mensagem)) return null;
  const pool = matchedChatStock(mensagem, stock);
  if (pool.length === 0) return null;
  const ranked = rankChatVehicles(pool, mensagem).slice(0, 3);
  const folded = normalize(mensagem);
  const lowestKm = [...ranked].sort(
    (a, b) => a.km - b.km || a.price - b.price,
  )[0];
  const newest = [...ranked].sort(
    (a, b) => b.yearModel - a.yearModel || a.km - b.km,
  )[0];
  if (!lowestKm || !newest) return null;

  if (/menos km|menor km/.test(folded)) {
    const others = ranked.filter((vehicle) => vehicle.id !== lowestKm.id);
    const motor = stockEngineLabel(lowestKm);
    const motorBit = motor ? `, motor ${motor}` : "";
    const otherBit = others.length
      ? ` ${joinClauses(
          others.map(
            (vehicle, index) =>
              `${index === 0 ? talkName(vehicle).cap : talkName(vehicle).labeled} está com ${formatChatKm(vehicle.km)}`,
          ),
        )}.`
      : "";
    return `Entre os que separei, ${talkName(lowestKm).labeled} tem menos km: ${formatChatKm(lowestKm.km)}${motorBit}, ${formatChatPrice(lowestKm.price)}.${otherBit}`;
  }

  if (/mais novo/.test(folded)) {
    const motor = stockEngineLabel(newest);
    const motorBit = motor ? `, motor ${motor}` : "";
    return `Entre os que separei, ${talkName(newest).labeled} é o mais novo: ${newest.yearModel}${motorBit}, ${formatChatKm(newest.km)}, ${formatChatPrice(newest.price)}.`;
  }

  const top = ranked[0];
  if (!top) return null;
  const motor = stockEngineLabel(top);
  const mode = chatRankMode(mensagem);
  const reason =
    mode === "power"
      ? "É o motor maior que cabe neste recorte."
      : mode === "family"
        ? "É o mais espaçoso deste recorte."
        : mode === "starter"
          ? "É o que eu usaria para começar neste recorte."
          : mode === "economy"
            ? "É o de motor menor deste recorte."
            : "É o que eu abriria neste recorte.";
  const kmNote =
    mode === "power" && lowestKm.id !== top.id
      ? ` ${talkName(lowestKm).cap} tem menos km (${formatChatKm(lowestKm.km)}), se a rodagem pesar mais.`
      : "";
  return `Eu levaria ${talkName(top).labeled}${motor ? `, motor ${motor}` : ""}, ${formatChatKm(top.km)}, ${formatChatPrice(top.price)}. ${reason}${kmNote}`;
}

export function chatWaitlistWhatsAppUrl(mensagem: string) {
  const query = formatChatWaitlistQuery(mensagem);
  return whatsappUrl(WHATSAPP_MESSAGES.wanted(query || undefined), {
    campaign: "chat",
  });
}

export const MOTO_CATALOG_REF_PRICES: Record<string, number> = {
  cg: 17000,
  "cg 160": 17000,
  fan: 16500,
  titan: 18000,
  start: 16000,
  cargo: 16000,
  biz: 15000,
  "biz 125": 15500,
  "biz 110": 14000,
  pop: 11000,
  "pop 110": 11000,
  bros: 21000,
  "bros 160": 21000,
  xre: 24000,
  "xre 190": 21000,
  "xre 300": 26000,
  sahara: 32000,
  twister: 22000,
  "cb 300": 23000,
  "cb 500": 34900,
  fazer: 22000,
  "fazer 250": 22000,
  "fazer 150": 16000,
  factor: 14500,
  "factor 150": 14500,
  "factor 125": 13000,
  lander: 25000,
  crosser: 19000,
  nmax: 18000,
  pcx: 18000,
  elite: 13000,
  fluo: 14000,
  neo: 12000,
  ninja: 30000,
};

export function isMotoQuery(message: string): boolean {
  const folded = normalize(message);
  return (
    parseVehicleCategoryFilter(message) === "moto" ||
    /\b(motos?|motocicletas?|scooter|scooters|motoca|cilindradas?|cc)\b/.test(folded) ||
    MOTO_NAME_HINT.test(folded)
  );
}

export function getMotoReferencePrice(
  message: string,
  stock: ChatVehicleRecord[],
): number {
  const limit = parsePriceLimit(message);
  const minPrice = parseChatSearchRanges(message).minPrice;
  if (limit != null && minPrice != null) {
    return Math.round((limit + minPrice) / 2);
  }
  if (limit != null) return limit;
  if (minPrice != null) return minPrice;

  const folded = normalize(message);
  const motosInStock = stock.filter((v) => (v.category ?? "") === "moto");

  for (const moto of motosInStock) {
    const motoModel = normalize(moto.model);
    if (folded.includes(motoModel) || motoModel.split(" ").some((part) => part.length >= 3 && folded.includes(part))) {
      return moto.price;
    }
  }

  for (const [key, price] of Object.entries(MOTO_CATALOG_REF_PRICES)) {
    if (new RegExp(`\\b${key}\\b`, "i").test(folded)) {
      return price;
    }
  }

  if (motosInStock.length > 0) {
    return Math.round(motosInStock.reduce((acc, m) => acc + m.price, 0) / motosInStock.length);
  }
  return 17000;
}

export function findMotoAlternatives(
  message: string,
  stock: ChatVehicleRecord[],
  limit = 3,
): { reply: string; picks: ChatVehicleRecord[]; policy: string } | null {
  const motos = stock.filter((v) => (v.category ?? "") === "moto");
  if (motos.length === 0) return null;

  const requestedGear = parseTransmissionFilter(message);
  const refPrice = getMotoReferencePrice(message, stock);

  // Faixa ±20% do preço de referência
  const minBand = Math.round(refPrice * 0.8);
  const maxBand = Math.round(refPrice * 1.2);
  let inBand = motos.filter((m) => m.price >= minBand && m.price <= maxBand);
  if (inBand.length === 0) {
    inBand = [...motos].sort((a, b) => Math.abs(a.price - refPrice) - Math.abs(b.price - refPrice) || a.price - b.price);
  }

  let picks: ChatVehicleRecord[] = [];
  let isGearFallback = false;

  if (requestedGear === "automatico") {
    const autoMotos = inBand.filter((m) => /semi|auto|cvt/i.test(m.transmission ?? ""));
    if (autoMotos.length > 0) {
      picks = autoMotos;
    } else {
      const manualMotos = inBand.filter((m) => !/semi|auto|cvt/i.test(m.transmission ?? "") || /manual/i.test(m.transmission ?? ""));
      picks = manualMotos.length > 0 ? manualMotos : inBand;
      isGearFallback = true;
    }
  } else if (requestedGear === "manual") {
    const manualMotos = inBand.filter((m) => !/semi|auto|cvt/i.test(m.transmission ?? "") || /manual/i.test(m.transmission ?? ""));
    picks = manualMotos.length > 0 ? manualMotos : inBand;
  } else {
    picks = inBand;
  }

  picks = picks.slice(0, limit);
  if (picks.length === 0) return null;

  const waitlistUrl = chatWaitlistWhatsAppUrl(message);
  const priceLimit = parsePriceLimit(message);
  const motoLabel = requestedGear === "automatico" ? "Moto automática" : requestedGear === "manual" ? "Moto manual" : "Moto";
  let intro = "";

  if (isGearFallback) {
    intro = "Moto automática (scooter) não temos no estoque agora, mas separei alternativas manuais na mesma faixa de preço (±20%) para você conhecer:";
  } else if (priceLimit != null && !motos.some((m) => m.price <= priceLimit)) {
    intro = `${motoLabel} até ${formatChatPrice(priceLimit)} não temos no estoque agora, mas separei opções próximas na mesma faixa de valor:`;
  } else {
    const tokens = waitlistInterestBits(message).filter((t) => !INTENT_SEEK_NOISE.test(t));
    const askedModel = tokens.length > 0 ? tokens[0] : null;
    if (askedModel && !motos.some((m) => normalize(m.model).includes(askedModel))) {
      intro = "Esse modelo não temos disponível no estoque agora, mas separei ótimas alternativas na mesma faixa de preço (±20%):";
    } else {
      intro = "Não temos exatamente essa combinação no estoque agora, mas separei alternativas próximas na mesma faixa de preço:";
    }
  }

  const listing = picks.map(formatVehicleLine).join("\n");
  const whatsappCta = `Se preferir, o consultor anota e te avisa no WhatsApp assim que entrar uma opção exatamente como você procura: ${waitlistUrl}`;
  const question = picks.length === 1 ? "Quer conhecer melhor essa moto?" : "Qual dessas motos você quer conhecer melhor?";

  const reply = `${intro}\n\n${listing}\n\n${whatsappCta}\n\n${question}`;
  return { reply, picks, policy: "inventory-alternatives" };
}

/** Actual inventory search, with deterministic filters before prose generation. */
export function searchChatInventory(
  message: string,
  stock: ChatVehicleRecord[],
) {
  let pool = matchedChatStock(message, stock);
  const named = mentionedModelGroups(stock, message);
  if (named.size) {
    const ids = new Set([...named.values()].flat().map((v) => v.id));
    pool = pool.filter((v) => ids.has(v.id));
    const wanted = new Set(normalize(message).split(" "));
    const markers = new Set(
      [...named.values()]
        .flat()
        .flatMap((v) => normalize(v.version ?? "").split(" "))
        .filter(
          (token) =>
            token.length >= 3 &&
            !/^(flex|flexone|automatico|automatica|manual|completo|completa)$/.test(
              token,
            ) &&
            wanted.has(token),
        ),
    );
    if (markers.size)
      pool = pool.filter((v) =>
        [...markers].every((marker) =>
          normalize(v.version ?? "")
            .split(" ")
            .includes(marker),
        ),
      );
  }
  const brands = [...new Set(stock.map((v) => normalize(v.brand)))].filter(
    (brand) =>
      normalize(message).includes(brand) ||
      (brand === "volkswagen" && /\bvw\b/.test(normalize(message))),
  );
  if (brands.length)
    pool = pool.filter((v) => brands.includes(normalize(v.brand)));
  if (/\b(custo[\s-]*beneficio|carro bom|bom carro|bons carros|carros bons|bom e barato|boa opcao)\b/.test(normalize(message))) {
    // Preço por novidade do ano, com acréscimo proporcional à quilometragem.
    const oldestYear = Math.min(...pool.map(vehicle => vehicle.yearModel));
    const score = (vehicle: ChatVehicleRecord) => vehicle.price * (1 + vehicle.km / 100_000) / (1 + vehicle.yearModel - oldestYear);
    const ranked = [...pool].sort((a, b) => score(a) - score(b) || a.price - b.price);
    if (!ranked.length) return null;
    return {
      picks: ranked.slice(0, chatPickLimit(message)),
      candidates: ranked,
      reply: "Separei os melhores custos-benefícios da Garagem, equilibrando preço, ano mais recente e menor quilometragem.",
    };
  }
  // Combina as preferências antes dos atalhos de critério único.
  const combined = combinedChatRanking(pool, message);
  if (combined) return combined;
  // Recomendação geral prioriza os mais novos do recorte.
  const wantsBest = /\b(qual (?:e |eh )?o melhor|melhor(?:es)? carros?|melhores|recomendam|recomenda|indicam|indica|top)\b/.test(normalize(message)) &&
    (chatRankMode(message) === "default" || chatRankMode(message) === "price") && mentionedModelGroups(stock, message).size === 0;
  const order = chatSearchOrder(message) ?? (wantsBest ? "year" : null);
  const bySpec = (rows: ChatVehicleRecord[]) => {
    // Ordena pelos cv conhecidos mesmo quando alguma unidade não tem ficha.
    // Sem ficha, conserva a posição do ranking de motor, sem inventar potência.
    const fallback = rankChatVehicles(rows, message);
    const known = rows.flatMap(v => {
      const spec = findVehicleSpec(v);
      return spec ? [{ v, cv: specMaxCv(spec) }] : [];
    })
      .sort((a, b) => b.cv - a.cv || a.v.price - b.v.price)
      .map((item) => item.v);
    if (known.length < 2) return null;
    const knownIds = new Set(known.map(v => v.id));
    let index = 0;
    return fallback.map(v => knownIds.has(v.id) ? known[index++]! : v);
  };
  const byEconomy = (rows: ChatVehicleRecord[]) => {
    // Com ficha de todos, "econômico" vira km/l do Inmetro, não só o tamanho do motor.
    const specs = rows.map((v) => findVehicleSpec(v));
    if (rows.length < 2 || specs.some((spec) => !spec || specCityKmL(spec) == null)) return null;
    return rows
      .map((v, index) => ({ v, kml: specCityKmL(specs[index]!)! }))
      .sort((a, b) => b.kml - a.kml || a.v.price - b.v.price)
      .map((item) => item.v);
  };
  const ranked =
    order === "km"
      ? [...pool].sort((a, b) => a.km - b.km || a.price - b.price)
      : order === "year"
        ? [...pool].sort((a, b) => b.yearModel - a.yearModel || a.km - b.km)
        : (isPowerQuery(message) ? bySpec(pool) : null) ??
          (chatRankMode(message) === "economy" ? byEconomy(pool) : null) ??
          rankChatVehicles(pool, message);
  const picks = ranked.slice(0, chatPickLimit(message));
  if (!picks.length) return null;
  const liters = parseChatDisplacementFilter(message);
  if (asksForTurbo(message) || liters != null) {
    const motor = [liters == null ? null : `motor ${liters.toFixed(1)}`, asksForTurbo(message) ? "turbo" : null].filter(Boolean).join(" ");
    return { picks, candidates: ranked, reply: `Separei ${picks.length} ${picks.length === 1 ? "opção" : "opções"} com ${motor} na ficha da Garagem.` };
  }
  const power = isPowerQuery(message);
  const price = parsePriceLimit(message);
  const gear = parseTransmissionFilter(message);
  const ranges = parseChatSearchRanges(message);
  const category = resolveChatCategory(message);
  const body = category === "moto" ? null : parseBodyStyleFilter(message);
  const recorte = [
    body
      ? { suv: "SUVs", sedan: "sedãs", hatch: "hatches", pickup: "picapes", wagon: "peruas" }[body]
      : category === "moto"
      ? "motos"
      : category === "carro"
        ? "carros"
        : "veículos",
    gear === "automatico"
      ? category === "moto" || body === "pickup" || body === "wagon" ? "automáticas" : "automáticos"
      : gear === "manual"
        ? "manuais"
        : null,
    price != null ? `até ${formatChatPrice(price)}` : null,
    ranges.minPrice != null
      ? `a partir de ${formatChatPrice(ranges.minPrice)}`
      : null,
    ranges.minYear != null ? `ano a partir de ${ranges.minYear}` : null,
    ranges.maxYear != null ? `ano até ${ranges.maxYear}` : null,
    ranges.maxKm != null
      ? `até ${ranges.maxKm.toLocaleString("pt-BR")} km`
      : null,
  ]
    .filter(Boolean)
    .join(", ")
    .replace("carros,", "carros")
    .replace("motos,", "motos")
    .replace("veículos,", "veículos")
    .replace(/^(SUVs|sedãs|hatches|picapes|peruas),/, "$1");
  const subject = recorte === "veículos" ? "no estoque agora" : `de ${recorte}`;
  const more =
    pool.length > picks.length
      ? ` (são ${pool.length}, separei os ${picks.length} que mais combinam)`
      : "";
  const lead = `Olha o que tenho ${subject}${more}:`;
  const listing = picks.map(formatVehicleLine).join("\n");
  // Ranking: frase curta + uma linha por carro só com o dado pedido (km, preço e motor ficam nos cards).
  // As linhas “marca modelo · km · R$” continuam no texto (o chat as esconde) pro follow-up saber quem foi mostrado.
  const scope = recorte === "veículos" ? "do estoque" : `entre ${body === "pickup" || body === "wagon" ? "as" : "os"} ${recorte}`;
  const specs = picks.map((v) => findVehicleSpec(v));
  const ranking = (label: string, value: (v: ChatVehicleRecord, index: number) => string | null, note = "") =>
    ({
      picks,
      candidates: ranked,
      reply: `${formatRankList(`${label} ${scope}:`, picks.map((v, index) => ({ name: rankLineName(v), value: value(v, index) })))}${note ? `\n\n${note}` : ""}\n\n${listing}`,
    });
  if (power) {
    return ranking("Motores mais fortes", (v, index) => {
      const spec = specs[index];
      const motor = stockEngineLabel(v) ?? spec?.motor.split(",")[0]?.trim();
      return motor ? `motor ${motor}` : null;
    });
  }
  if (!power && chatRankMode(message) === "economy" && picks.length > 1 && specs.every((spec) => spec && specCityKmL(spec) != null)) {
    return ranking("Mais econômicos (Inmetro, cidade)", (_v, index) => `${String(specCityKmL(specs[index]!)).replace(".", ",")} km/l`);
  }
  if (order === "km") return ranking("Menos rodados", (v) => formatChatKm(v.km));
  if (order === "year") return ranking(category === "moto" ? "Mais novas" : "Mais novos", () => null);
  const reasons = compareChatStockPicks(picks, {
    withLeadin: false,
    intent: chatRankMode(message),
  });
  return {
    picks,
    candidates: ranked,
    reply: `${lead}\n${listing}\n\n${reasons}`,
  };
}

export function matchedChatStock(mensagem: string, stock: ChatVehicleRecord[]) {
  const filtered = applyChatStockFilters(stock, mensagem);
  const limit = parsePriceLimit(mensagem);
  if (limit == null) return filtered;
  return filtered.filter((vehicle) => vehicle.price <= limit);
}

export function emptyFilterReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
): string | null {
  if (!hasChatStockFilter(mensagem)) return null;
  if (
    asksAboutAvailability(mensagem) &&
    parseTransmissionFilter(mensagem) == null &&
    parsePriceLimit(mensagem) == null &&
    !asksForTurbo(mensagem) && parseChatDisplacementFilter(mensagem) == null
  ) {
    return null;
  }
  if (matchedChatStock(mensagem, stock).length > 0) return null;
  // "a Biz é automática?": pergunta de câmbio de um modelo que temos — a ficha responde, não a lista de espera.
  if (parseTransmissionFilter(mensagem) && parsePriceLimit(mensagem) == null && singleMentionedModelPool(stock, mensagem)) return null;
  const query = formatChatWaitlistQuery(mensagem);
  const recorte = query ? ` (${query})` : "";
  const similar = similarAfterEmptyFilter(mensagem, stock, 3);
  if (asksForTurbo(mensagem) || parseChatDisplacementFilter(mensagem) != null) {
    const liters = parseChatDisplacementFilter(mensagem);
    const motor = [liters == null ? null : `motor ${liters.toFixed(1)}`, asksForTurbo(mensagem) ? "turbo" : null].filter(Boolean).join(" ");
    const noneTurbo = asksForTurbo(mensagem) && !filterStockByEngine(filterStockByCategory(stock, mensagem), "turbo").length;
    const head = noneTurbo ? "Turbo não temos agora." : `Não temos ${motor} nessa combinação agora.`;
    const offer = noneTurbo && liters == null ? " Separei os mais fortes que temos." : " Separei as opções mais próximas da Garagem.";
    return `${head}${similar.length ? offer : ""}`;
  }
  const wait = `Se quiser, o consultor anota e te avisa no WhatsApp quando chegar: ${chatWaitlistWhatsAppUrl(mensagem)}`;
  // "Tem moto automática?": as Biz são semiautomáticas (sem embreagem) — dizer isso, não "não tem anúncio".
  if (resolveChatCategory(mensagem) === "moto" && parseTransmissionFilter(mensagem) === "automatico" && !singleMentionedModelPool(stock, mensagem)) {
    const semi = stock.filter((vehicle) => vehicle.category === "moto" && /semi/.test(normalize(vehicle.transmission ?? "")));
    if (semi.length) {
      const names = [...new Set(semi.map((vehicle) => talkName(vehicle).name))].join(" e a ");
      return `Moto automática (scooter) não temos agora, mas a ${names} ${semi.length > 1 ? "são semi-automáticas" : "é semi-automática"}: sem embreagem, só troca a marcha no pé. Separei aqui.`;
    }
  }
  if (resolveChatCategory(mensagem) === "moto" || isMotoQuery(mensagem)) {
    const motoAlts = findMotoAlternatives(mensagem, stock, 3);
    if (motoAlts && motoAlts.picks.length > 0) {
      return motoAlts.reply;
    }
  }
  // "Tem picape?": recorte só de carroceria — fala direto, sem "Nessa combinação (carro pickup)".
  const body = parseBodyStyleFilter(mensagem);
  if (body && !parseTransmissionFilter(mensagem) && Object.keys(parseChatSearchRanges(mensagem)).length === 0) {
    const limit = parsePriceLimit(mensagem);
    const ceiling = limit != null ? ` até ${formatChatPrice(limit)}` : "";
    const label = `${{ pickup: "Picape", wagon: "Perua", suv: "SUV", sedan: "Sedan", hatch: "Hatch" }[body]}${ceiling}`;
    const alt = body === "pickup" && similar.length && similar.every((vehicle) => vehicleBodyStyle(vehicle) === "suv")
      ? `separei ${similar.length === 1 ? "o SUV" : "os SUVs"}${ceiling ? " nessa faixa" : ""}, ${similar.length === 1 ? "o mais parecido" : "os mais parecidos"}`
      : similar.length === 1 ? "separei o mais parecido que temos" : "separei os mais parecidos que temos";
    return similar.length
      ? `${label} não temos agora; ${alt}. ${wait}`
      : `${label} não temos agora. ${wait}`;
  }
  if (similar.length === 0) {
    return `Nessa combinação${recorte} ainda não tem anúncio agora. ${wait}`;
  }
  return `Nessa combinação${recorte} ainda não tem anúncio agora. Na mesma ideia, olha o que tem no estoque. ${wait}`;
}

/**
 * "Tem algo até 20 mil?" / "carro até 15 mil?" sem carro na faixa: diz o carro mais em conta
 * e oferece ampliar a faixa, sem sugerir motos que o visitante não pediu.
 */
export function budgetFallbackReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
): { reply: string; vehicles: ChatVehicleRecord[] } | null {
  const limit = parsePriceLimit(mensagem);
  if (limit == null) return null;
  if (resolveChatCategory(mensagem) === "moto" || isMotoQuery(mensagem)) {
    const motos = stock.filter((vehicle) => (vehicle.category ?? "") === "moto");
    if (!motos.length || motos.some((vehicle) => vehicle.price <= limit)) return null;
    const alts = findMotoAlternatives(mensagem, stock, 3);
    if (alts && alts.picks.length > 0) {
      return { reply: alts.reply, vehicles: alts.picks };
    }
    const closest = [...motos].sort((a, b) => Math.abs(a.price - limit) || a.price - b.price);
    const picks = closest.slice(0, 3);
    const cheapest = closest[0]!;
    return {
      reply: `Moto até ${formatChatPrice(limit)} não temos agora; a mais próxima é ${talkName(cheapest).labeled} ${cheapest.yearModel} (${formatChatPrice(cheapest.price)}). Separei alternativas na mesma faixa para você conhecer, ou se preferir o consultor te avisa no WhatsApp assim que chegar uma no seu valor: ${chatWaitlistWhatsAppUrl(mensagem)}`,
      vehicles: picks,
    };
  }
  if (parseTransmissionFilter(mensagem) || parseBodyStyleFilter(mensagem) || Object.keys(parseChatSearchRanges(mensagem)).length > 0) return null;
  const cars = stock.filter((vehicle) => (vehicle.category ?? "carro") !== "moto");
  if (!cars.length || cars.some((vehicle) => vehicle.price <= limit)) return null;
  const cheapest = [...cars].sort((a, b) => a.price - b.price)[0]!;
  return {
    reply: `Carro até ${formatChatPrice(limit)} não temos agora; o mais em conta é ${talkName(cheapest).labeled} ${cheapest.yearModel} (${formatChatPrice(cheapest.price)}). Quer ampliar um pouco a faixa para conhecer esse carro ou prefere que o consultor te avise quando chegar um nessa faixa? ${CHAT_WHATSAPP_URL}`,
    vehicles: [cheapest],
  };
}

export function looksLikeMissingModelReply(reply: string): boolean {
  const folded = normalize(reply);
  return /\b(nao esta na lista atual|nao tem anuncio|nao temos (esse|este) modelo|modelo nao esta|nessa combinacao ainda nao tem)\b/.test(
    folded,
  );
}

/** Nome do modelo como o visitante escreveu, com caixa de vitrine: "t-cross" → "T-Cross", "s10" → "S10". */
function askedModelName(mensagem: string, bit: string) {
  const raw = mensagem.normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(new RegExp(`(?:^|[^a-z0-9-])((?:[a-z0-9]+-)?${bit}(?:-[a-z0-9]+)?)(?=$|[^a-z0-9-])`, "i"))?.[1] ?? bit;
  return raw.split("-").map(part => part.length <= 3 || /\d/.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join("-");
}

/** Carroceria do modelo pedido que não temos ("tem Corolla?" → sedan), pelo catálogo. */
function askedModelBody(mensagem: string): ChatBodyStyle | null {
  const bits = waitlistInterestBits(mensagem).filter((token) => !INTENT_SEEK_NOISE.test(token));
  for (const bit of bits) {
    const name = askedModelName(mensagem, bit);
    const body = vehicleBodyStyle({ category: "carro", model: name, version: null });
    if (body) return body;
  }
  return null;
}

export function missingModelReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
): string {
  const similar = findSimilarVehicles(mensagem, stock, 3);
  // Diz o nome do modelo pedido ("tem Onix?" → "Onix não está…") quando é uma palavra só, limpa.
  const bits = waitlistInterestBits(mensagem).filter((token) => !INTENT_SEEK_NOISE.test(token));
  const asked = bits.length === 1 && /^[a-z][a-z0-9-]{1,14}$/.test(bits[0]!) ? bits[0]! : null;
  // "Onix Plus": duas palavras, uma delas modelo de catálogo → nome inteiro.
  const pair = !asked && bits.length === 2 && bits.every((bit) => /^[a-z][a-z0-9-]{1,14}$/.test(bit)) &&
    bits.some((bit) => vehicleBodyStyle({ category: "carro", model: bit, version: null }) != null) &&
    normalize(mensagem).includes(`${bits[0]} ${bits[1]}`)
    ? bits.map((bit) => askedModelName(mensagem, bit)).join(" ")
    : null;
  const name = asked ? askedModelName(mensagem, asked) : pair;
  return EMPTY_STOCK_REPLIES.missingModel(name, chatWaitlistWhatsAppUrl(mensagem), similar.length > 0);
}

export function enrichMissingModelReply(
  reply: string,
  mensagem: string,
  stock: ChatVehicleRecord[],
): { reply: string; vehicles: ChatVehicleRecord[] } {
  if (!looksLikeMissingModelReply(reply)) {
    return { reply, vehicles: [] };
  }
  const similar = findSimilarVehicles(mensagem, stock, 3);
  if (similar.length === 0) {
    if (!/whatsapp|wa\.me/i.test(reply)) {
      return {
        reply: `${reply.trim()} O consultor anota e te avisa no WhatsApp quando chegar: ${chatWaitlistWhatsAppUrl(mensagem)}`,
        vehicles: [],
      };
    }
    return { reply, vehicles: [] };
  }
  const alreadyLists = similar.some((vehicle) =>
    normalize(reply).includes(normalize(vehicle.model)),
  );
  if (alreadyLists) return { reply, vehicles: similar };
  const wait = /whatsapp|wa\.me/i.test(reply)
    ? reply
    : `${reply.trim()} O consultor anota e te avisa no WhatsApp quando chegar: ${chatWaitlistWhatsAppUrl(mensagem)}`;
  return { reply: wait, vehicles: similar };
}

export const CHAT_FINANCE_REPLY =
  `Trabalhamos com os principais bancos, com ou sem entrada, sujeito à análise de crédito. O consultor confirma as condições pelo WhatsApp: ${CHAT_WHATSAPP_URL}`;

export const CHAT_CARD_REPLY =
  `Dá sim — no cartão de crédito a gente parcela em até 18 vezes; no financiamento, em até 60 vezes. O consultor confirma as condições para você no WhatsApp. ${CHAT_WHATSAPP_URL}`;

export const CHAT_TRADE_REPLY =
  `Aceitamos sim — carro ou moto entram na conta. Manda umas fotos no WhatsApp que o consultor avalia e já encaixa no negócio com você. ${CHAT_WHATSAPP_URL}`;

export const CHAT_WARRANTY_REPLY =
  `${officialWarrantyDetail()} Se quiser o detalhe no seu caso, o consultor confirma no WhatsApp, das 8h às 23h: ${CHAT_WHATSAPP_URL}`;

export const CHAT_ORIGIN_REPLY =
  `Todo seminovo passa por checagem na loja antes do anúncio. Laudo cautelar e histórico de cada carro (leilão, sinistro) não ficam no anúncio: o consultor confirma no WhatsApp, carro a carro, antes de você fechar. ${CHAT_WHATSAPP_URL}`;

export const CHAT_GEAR_EXTRA_REPLY =
  `Acessório que não está na ficha (capacete, baú, película) não vem no anúncio. Se quiser, o consultor vê com você o que dá pra combinar na negociação: ${CHAT_WHATSAPP_URL}`;

export const CHAT_PCD_REPLY =
  `A isenção PCD de IPI e ICMS vale na compra de carro 0 km. Nos seminovos da Garagem não tem essa isenção, mas automático ajuda bastante no dia a dia: separei os nossos. Sobre IPVA no seu caso, o consultor te orienta no WhatsApp: ${CHAT_WHATSAPP_URL}`;

export const CHAT_RECALL_REPLY =
  `Recall de cada carro o consultor confere pelo chassi no site da montadora antes de você fechar. É só chamar no WhatsApp: ${CHAT_WHATSAPP_URL}`;

export const CHAT_HOURS_REPLY = GREETING_TEMPLATES.hours;

export const CHAT_SOCIAL_REPLY = GREETING_TEMPLATES.social;

export const CHAT_CONTACT_REPLY = GREETING_TEMPLATES.contact;

export const CHAT_KEYS_REPLY =
  `Manual e chave reserva variam de unidade para unidade: o consultor confere no carro que você escolher e te confirma no WhatsApp. ${CHAT_WHATSAPP_URL}`;

export function formatChatKeysReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
  activeVehicle?: ChatVehicleRecord,
): string {
  const unit =
    activeVehicle ??
    (() => {
      const pool = singleMentionedModelPool(stock, mensagem);
      return pool?.length === 1 ? pool[0] : undefined;
    })();
  if (!unit) return CHAT_KEYS_REPLY;
  const fromAccessories =
    unit.accessories
      ?.filter((item) => /chave|manual do|manual de|livro|revis/i.test(item))
      .map((item) => item.trim())
      .filter(Boolean) ?? [];
  const accFolded = normalize(fromAccessories.join(" "));
  const items = [...fromAccessories];
  if (unit.hasSpareKey && !/\bchave\b/.test(accFolded)) {
    items.push(DOSSIER_CHIP_LABELS.hasSpareKey);
  }
  if (unit.hasManual && !/\bmanual\b/.test(accFolded)) {
    items.push(DOSSIER_CHIP_LABELS.hasManual);
  }
  if (items.length === 0) return CHAT_KEYS_REPLY;
  const modelLabel =
    unit.model.length <= 4
      ? unit.model.toUpperCase()
      : unit.model.charAt(0).toUpperCase() + unit.model.slice(1).toLowerCase();
  return `Na ficha desse ${modelLabel} consta: ${items.join(", ")}. Qualquer outro detalhe, o consultor confere no carro e te confirma no WhatsApp: ${CHAT_WHATSAPP_URL}`;
}

export const CHAT_ZERO_REPLY = EMPTY_STOCK_REPLIES.zeroKm;

/** Do estoque, os mais novos (carro, ou moto se a conversa for de moto). */
export function newestChatVehicles(mensagem: string, stock: ChatVehicleRecord[], limit = 3) {
  const moto = resolveChatCategory(mensagem) === "moto";
  return stock
    .filter((vehicle) => ((vehicle.category ?? "carro") === "moto") === moto)
    .sort((a, b) => b.yearModel - a.yearModel || a.km - b.km)
    .slice(0, limit);
}

/** "Civic ou Corolla?": um temos, outro não — mostra o que temos, sem dizer que "esse modelo" falta. */
/** "parecido com o Kicks, mais barato": mesma carroceria e categoria, outro modelo; "mais barato" corta pelo preço dele. */
export function similarToNamedReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
  pool: ChatVehicleRecord[],
): { reply: string; vehicles: ChatVehicleRecord[] } | null {
  const folded = normalize(mensagem);
  if (!/\b(parecid[oa]s?|semelhante|similar|no estilo d[oa]|estilo d[oa]|tipo d[oa]|na linha d[oa]|igual a[o]?)\b/.test(folded)) return null;
  const ref = [...pool].sort((a, b) => a.price - b.price)[0];
  if (!ref) return null;
  const cheaper = /\b(mais barat[oa]|mais em conta|mais economic[oa] no preco|menos de|abaixo)\b/.test(folded);
  const body = vehicleBodyStyle(ref);
  const kind = ref.category ?? "carro";
  const limit = parsePriceLimit(mensagem);
  const candidates = stock.filter((vehicle) =>
    vehicle.model !== ref.model &&
    (vehicle.category ?? "carro") === kind &&
    (!body || vehicleBodyStyle(vehicle) === body) &&
    (!cheaper || vehicle.price < ref.price) &&
    (limit == null || vehicle.price <= limit));
  const name = talkName(ref);
  const label = body ? { suv: "SUV", sedan: "sedan", hatch: "hatch", pickup: "picape", wagon: "perua" }[body] : kind;
  if (!candidates.length) {
    return {
      reply: cheaper
        ? `Mais em conta que ${name.labeled} (${formatChatPrice(ref.price)}), na mesma linha (${label}), não temos agora. ${name.cap} é o ${label} de menor preço do estoque; se quiser, vejo outras opções até um valor que você escolher.`
        : `Na linha d${name.labeled} (${label}) não temos outro agora. Se quiser, vejo outras opções até um valor que você escolher.`,
      vehicles: [ref],
    };
  }
  const picks = candidates
    .sort((a, b) => Math.abs(a.price - ref.price) - Math.abs(b.price - ref.price))
    .slice(0, 3);
  const lead = cheaper
    ? `Na linha d${name.labeled} (${label}) e mais em conta que ele (${formatChatPrice(ref.price)}):`
    : `Na linha d${name.labeled} (${label}), temos:`;
  return { reply: `${lead}\n${picks.map(formatVehicleLine).join("\n")}`, vehicles: picks };
}

/**
 * Na página de um carro: "tem outros parecidos?", "outras opções?", "similar mais barato?".
 * Não é pedido de modelo que falta: o carro de referência é o da página.
 */
export function asksForSimilarToActive(mensagem: string): boolean {
  const folded = normalize(mensagem);
  // Outras opções de pagamento, cor, parcela etc. não são outros carros.
  if (/\b(pagamento|pagar|cor|cores|parcela\w*|financ\w*|entrada|horario|dia|fotos?|videos?)\b/.test(folded)) return false;
  return (
    /\b(parecid\w*|semelhante\w*|similar\w*|alternativas?|nessa linha|na mesma linha|desse estilo|nesse estilo|mesmo estilo|mesma pegada|tipo esse|tipo dele|tipo dela|igual a esse|igual a essa)\b/.test(folded) ||
    /\b(?:outr[oa]s? (?:opc\w*|carros?|motos?|modelos?|veiculos?)|mais opc\w*|(?:tem|teria|tens|existe) (?:algum |alguma )?outr[oa]s?|(?:mostra|mostre|ver|manda|mande|quero ver)\w* (?:mais |outr[oa]s?))\b/.test(folded)
  );
}

/** Até 3 do estoque parecidos com o carro da página (sem ele): mesma categoria, carroceria e faixa de preço. */
export function similarToActiveReply(
  active: ChatVehicleRecord,
  stock: ChatVehicleRecord[],
  mensagem: string,
): { reply: string; vehicles: ChatVehicleRecord[] } {
  const folded = normalize(mensagem);
  const cheaper = /\b(mais barat[oa]s?|mais em conta|mais acessive\w*|menor preco|preco menor|mais baixo|economizar)\b/.test(folded);
  const newer = /\b(mais nov[oa]s?|mais recente)\b/.test(folded);
  const kind = active.category ?? "carro";
  const body = vehicleBodyStyle(active);
  const moto = kind === "moto";
  const name = chatUnitName(active, stock, true);
  const esse = moto ? "essa" : "esse";
  const pool = stock.filter((vehicle) =>
    vehicle.id !== active.id &&
    (vehicle.category ?? "carro") === kind &&
    (!cheaper || vehicle.price < active.price) &&
    (!newer || vehicle.yearModel > active.yearModel));
  // "tem outro Civic?" na ficha do Civic: a outra unidade do mesmo modelo vem primeiro.
  const namedSame = new RegExp(`\\b${normalize(active.model).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(folded);
  const current = { id: active.id, brand: active.brand, category: kind, price: active.price, transmission: active.transmission, version: active.version };
  const score = (vehicle: ChatVehicleRecord) =>
    relatedVehicleScore({ ...vehicle, category: vehicle.category ?? "carro" }, current) +
    (body && vehicleBodyStyle(vehicle) === body ? 6 : 0) +
    (normalize(vehicle.model) === normalize(active.model) ? (namedSame ? 100 : 4) : 0);
  const picks = [...pool]
    .sort((a, b) => score(b) - score(a) || Math.abs(a.price - active.price) - Math.abs(b.price - active.price))
    .slice(0, 3);
  const ask = `Quer que eu compare alguma com ${esse} ${name}? Se preferir, o consultor ajuda no WhatsApp: ${CHAT_WHATSAPP_URL}`;
  if (!picks.length) {
    const what = cheaper ? `mais em conta que ${esse} ${name}` : newer ? `mais nova que ${esse} ${name}` : `parecida com ${esse} ${name}`;
    return {
      reply: `Agora não temos outra opção ${what} no estoque. Se quiser, o consultor te avisa quando chegar uma: ${CHAT_WHATSAPP_URL}`,
      vehicles: [],
    };
  }
  const extra = cheaper ? " e mais em conta" : newer ? " e mais novas" : "";
  return {
    reply: `Separei opções parecidas com ${esse} ${name}${extra}:\n${picks.map(formatVehicleLine).join("\n")}\n${ask}`,
    vehicles: picks,
  };
}

export function partialCompareReply(mensagem: string, present: ChatVehicleRecord): string {
  const presentWords = new Set(normalize(`${present.brand} ${present.model}`).split(" "));
  const missing = waitlistInterestBits(mensagem)
    .filter((token) => !INTENT_SEEK_NOISE.test(token) && !presentWords.has(token) && !/^(compensa|vale|pena|melhor|indica|recomenda|qual|ou|versus|diferenca|comparar|compara)$/.test(token) && /^[a-z][a-z0-9-]{1,14}$/.test(token));
  const talk = talkName(present);
  const lead = missing.length === 1
    ? `${askedModelName(mensagem, missing[0]!)} não está na lista atual; ${talk.labeled} temos`
    : `${talk.cap} temos`;
  return `${lead}: ${formatVehicleLine(present)}.\nSeparei também parecidos do estoque. Quer que eu compare com algum deles?`;
}

export const CHAT_VISIT_REPLY =
  `Dá sim! O atendimento é com horário marcado: o consultor combina o dia e a hora com você no WhatsApp (atendemos das 8h às 23h). ${CHAT_WHATSAPP_URL}`;

export const CHAT_ADDRESS_REPLY =
  `Combinamos o atendimento pelo WhatsApp, todos os dias das 8h às 23h. Pra ver um carro, o consultor combina a visita com você por lá. ${CHAT_WHATSAPP_URL}`;

export const CHAT_TRADE_VALUE_REPLY =
  `O valor do seu carro o consultor avalia com algumas fotos no WhatsApp (ano, km e estado contam) e já encaixa na conta do carro que você quer. ${CHAT_WHATSAPP_URL}`;

export const CHAT_SELL_REPLY =
  `Compramos sim! Manda os dados e algumas fotos do seu carro ou moto no WhatsApp que o consultor avalia, e se quiser ele também entra na troca. ${CHAT_WHATSAPP_URL}`;

export const CHAT_DEBTS_REPLY =
  `Multas, IPVA e débitos de cada carro não ficam no anúncio: o consultor confirma a situação do documento no WhatsApp antes de você fechar, junto com a transferência. ${CHAT_WHATSAPP_URL}`;

export const CHAT_CASH_REPLY =
  `À vista dá sim; a forma de pagamento e a condição o consultor combina com você no WhatsApp, com o carro escolhido. Também dá pra financiar em até 60 vezes, no cartão em até 18 vezes, e o seu usado entra na conta. ${CHAT_WHATSAPP_URL}`;

export const CHAT_DELIVERY_REPLY =
  `Entrega ou retirada a gente combina com o consultor no WhatsApp, junto com a proposta, tudo claro antes de fechar. ${CHAT_WHATSAPP_URL}`;

export const CHAT_CONSORTIUM_REPLY =
  `Carta de consórcio o consultor confirma no WhatsApp se dá pra usar no seu caso. Na loja: financiamento em até 60 vezes, cartão em até 18 vezes, à vista e troca. ${CHAT_WHATSAPP_URL}`;

export const CHAT_CITY_REPLY =
  `Atendemos Linhares, Aracruz e Grande Vitória. Combinamos o atendimento pelo WhatsApp. ${CHAT_WHATSAPP_URL}`;

export function chatCityReply(_mensagem: string) {
  return CHAT_CITY_REPLY;
}

export const CHAT_DOCS_REPLY =
  `A transferência a gente combina com o consultor. Leva RG/CPF (ou CNH) e comprovante de residência; custos de Detran e despachante variam por caso — sem taxa padronizada no site. Confirma os passos no WhatsApp, das 8h às 23h: ${CHAT_WHATSAPP_URL}`;

export const CHAT_COMPARE_ASK_REPLY = EMPTY_STOCK_REPLIES.compareAsk;

export const CHAT_AVAILABILITY_ASK_REPLY = EMPTY_STOCK_REPLIES.availabilityAsk;

export function formatTransmissionCompareReply(
  stock: ChatVehicleRecord[],
  mensagem = "",
) {
  const mentioned = singleMentionedModelPool(stock, mensagem);
  const pool = mentioned ?? filterStockByCategory(stock, mensagem);
  const autos = pool.filter(isAutomaticVehicle);
  const manuals = pool.filter(isManualVehicle);
  const autoPick = [...autos].sort((a, b) => a.price - b.price).slice(0, 2);
  const manualPick = [...manuals].sort((a, b) => a.price - b.price).slice(0, 2);

  if (autos.length === 0 && manuals.length === 0) {
    return (
      emptyFilterReply(mensagem, stock) ??
      `Agora não tenho automático nem manual nessa recorte. O consultor anota e te avisa no WhatsApp quando chegar: ${CHAT_WHATSAPP_URL}`
    );
  }

  const bits: string[] = [];
  bits.push(
    "No automático o trânsito cansa menos; no manual você controla mais a troca de marcha e em geral o anúncio sai mais em conta.",
  );
  if (autoPick.length === 0) {
    bits.push(
      "Neste recorte do estoque agora só tem manual — automático a gente avisa no WhatsApp quando entrar.",
    );
  } else if (manualPick.length === 0) {
    bits.push(
      "Neste recorte do estoque agora só tem automático — manual a gente avisa no WhatsApp quando entrar.",
    );
  } else {
    bits.push("Olha o que tem agora, um de cada lado:");
  }
  const lines = [...autoPick, ...manualPick].map((vehicle) =>
    formatVehicleLine(vehicle),
  );
  const wait =
    autoPick.length === 0 || manualPick.length === 0
      ? ` Se faltar o câmbio que você quer, o consultor te avisa no WhatsApp: ${CHAT_WHATSAPP_URL}`
      : "";
  if (lines.length === 0) {
    return `${bits.join(" ")}${wait}`.trim();
  }
  return `${bits.join(" ")}\n${lines.join("\n")}${wait ? `\n\n${wait.trim()}` : ""}`;
}

/** Atalhos do chat (chips) — política fixa, sem perguntar de novo o modelo. */
export function chatPolicyShortcut(
  mensagem: string,
): "gear-extra" | "pcd" | "recall" | "hours" | "social" | "contact" | "city" | "keys" | "zero" | "finance" | "card" | "troca" | "warranty" | "docs" | "gear" | "origin" | "visit" | "address" | "sell" | "debts" | "cash" | "delivery" | "consortium" | null {
  const folded = normalize(mensagem);
  if (/\b(troca|trocar)\b/.test(folded) && !/marchas?|volante|paddle|borboleta/.test(folded)) return "troca";
  if (/\b(financi\w*|juros|parcelas?|simular)\b/.test(folded) && !/\b(cartao|18x|consumo|potencia|cvs?|mais forte)\b/.test(folded)) return "finance";
  // "Tem carro em Aracruz?" / "atendem Vitória?" / "atendem Grande Vitória?": área de atendimento, não modelo.
  const serviceRegion =
    /\b(?:(?:em|de|pra|para|na|no)\s+|atende\w*\s+(?:a\s+|na\s+|em\s+)?)(?:grande vitoria|aracruz|vitoria|serra|vila velha|guarapari|cariacica|viana|linhares)\b/;
  const asksServiceArea =
    /\b(?:quais (?:cidades|regioes)|qual (?:cidade|regiao)|em que (?:cidades?|regiao)|onde)\s+(?:voces\s+|vcs\s+|a garagem\s+|a loja\s+)?atende\w*\b|\b(?:voces|vcs|a garagem|a loja)\s+atende\w*\s+(?:em\s+)?(?:quais\s+(?:cidades|regioes)|qual\s+(?:cidade|regiao)|onde)\b/;
  if (
    (asksServiceArea.test(folded) ||
      (serviceRegion.test(folded) &&
        /\b(tem|atende\w*|entrega\w*|voces|vcs|carros?|motos?|loja)\b/.test(folded))) &&
    !/\bfrete\b/.test(folded) &&
    !/\b(?:cidade|localizacao) (?:do|da|desse|dessa|deste|desta) (?:carro|moto|veiculo|unidade)\b/.test(folded) &&
    parsePriceLimit(mensagem) == null &&
    !parseTransmissionFilter(mensagem) &&
    !parseBodyStyleFilter(mensagem)
  ) {
    return "city";
  }
  // Consórcio: a loja não tem regra publicada; o consultor confirma (nada de "aceita" ou "não aceita").
  if (/\b(consorcio|carta de credito|carta contemplada)\b/.test(folded)) return "consortium";
  // Desconto / à vista: sem prometer desconto.
  if (/\b(desconto|descontos|a vista|avista|pix)\b/.test(folded) && !/\b(financi\w*|parcela\w*|cartao|troca\w*)\b/.test(folded)) {
    return "cash";
  }
  // Frete / entrega: combinado com o consultor, sem inventar taxa (nem "sem frete").
  if (/\b(frete|entrega|entregam|entregar|leva(?:m)? o carro|levar o carro|manda(?:m)? o carro)\b/.test(folded) && !/\b(entrada|revis\w*|manutencao|preventiva)\b/.test(folded) && !parseDeliveryIntent(mensagem)) {
    return "delivery";
  }
  // "Vocês compram carro?" / "quero vender meu carro": compramos usado (página inicial).
  if (/\b(?:voces|vcs|ces) compram\b|\bcompram (?:meu|minha|carros?|motos?|usados?)\b|\b(?:quero|queria|gostaria de|posso) vender (?:o |a )?(?:meu|minha)\b|\bvender (?:meu|minha) (?:carro|moto)\b/.test(folded)) {
    return "sell";
  }
  // Multa, IPVA, débitos do carro: não ficam no anúncio.
  if (/\b(multas?|debitos?|ipva|licenciamento|alienad[oa]|restricao|restricoes|quitad[oa])\b/.test(folded) &&
    !/\b(financi\w*|parcela\w*|entrada)\b/.test(folded)) {
    return "debts";
  }
  // Capacete, baú, acessório "junto": não vem no anúncio; o consultor vê na negociação (sem prometer).
  if (/\b(capacetes?|bau|bauleto|jaqueta|luvas|tapetes?|insulfilm|pelicula|brinde|vem junto|acompanha)\b/.test(folded) &&
    !/\b(manual|chave)\b/.test(folded)) return "gear-extra";
  // PCD: isenção de IPI/ICMS é de carro 0 km; nos seminovos, automáticos + consultor.
  if (/\b(pcd|deficiente|deficiencia|isencao)\b/.test(folded)) return "pcd";
  if (/\brecalls?\b/.test(folded)) return "recall";
  // Horário: atendimento online todos os dias; visita com hora marcada.
  if (/\b(horario|que horas|abre[mn]?|fecha[mn]?|funcionamento|atendem (?:domingo|sabado|feriado)|abertos?)\b/.test(folded) &&
    !/\b(teto|porta|porta-malas|portamalas|vidro|capo)\b/.test(folded)) return "hours";
  // Redes sociais / contato: canais oficiais do site.
  if (/\b(instagram|insta|facebook|tiktok|rede social|redes sociais)\b/.test(folded)) return "social";
  if (/\b(qual (?:o|e o|é o) (?:whats|whatsapp|zap|numero|telefone|contato)|numero de (?:voces|vcs|contato)|telefone de (?:voces|vcs)|passa o (?:whats|zap|numero)|(?:whats|zap|telefone|numero) (?:de voces|de vcs|da loja))\b/.test(folded)) return "contact";
  // Manual e chave reserva: vem da ficha quando consta; senão o consultor confirma.
  if (/\b(chave reserva|chave extra|segunda chave|duas chaves|chave copia|manual do proprietario|manual de fabrica|manual e (?:a )?chave|livro de revis\w*|manual e livro|acompanha (?:o )?manual|vem (?:com )?(?:o )?manual|manual do dono|manual de instrucoes)\b/.test(folded)) {
    return "keys";
  }
  // 0 km: a loja é de seminovos.
  if (/\b(0 ?km|zero ?km|zero quilometro|zerad[oa]s?)\b/.test(folded) && !/\b(ate|menos de|abaixo de)\s+0\b/.test(folded)) {
    return "zero";
  }
  // Procedência, laudo, leilão: não está no anúncio; o consultor confirma carro a carro.
  if (/\b(leilao|leiloes|leiload[oa]s?|sinistr\w*|batid[oa]|ja bateu|enchente|procedencia|laudo|cautelar|vistoria cautelar|recuperad[oa]s? de financiamento|passagem por leilao)\b/.test(folded) &&
    !/\b(financi\w*|parcela|fipe)\b/.test(folded.replace(/recuperad[oa]s? de financiamento/g, ""))) {
    return "origin";
  }
  // Endereço: atendemos Linhares, Aracruz e Grande Vitória; combinamos o atendimento pelo WhatsApp.
  if (/\b(?:carros?|motos?|veiculos?|voces|vcs) (?:de (?:voces|vcs) )?(?:ficam|estao) onde\b|\bonde (?:ficam|estao) os (?:carros|veiculos)\b/.test(folded)) {
    return "address";
  }
  if (/\b(endereco|loja fisica|onde (?:fica|e|esta) a (?:loja|garagem)|onde (?:voces|vcs) (?:ficam|estao|sao)|onde fica (?:voces|vcs)|localizacao da loja|qual a localizacao|tem loja)\b/.test(folded)) {
    return "address";
  }
  // Ver o carro pessoalmente / agendar visita.
  if (/\b(agendar|agendamento|marcar (?:uma |um )?(?:visita|horario)|visitar|test ?drive|ver (?:o carro|a moto|ele|ela|pessoalmente)|ir ai|passar ai|ir na loja|ir ate voces|conhecer o carro)\b/.test(folded) &&
    !/\b(fotos?|videos?|financi\w*|troca\w*)\b/.test(folded)) {
    return "visit";
  }
  if (/\b(?:ver|olhar|ir)(?:\s+(?:ele|ela|o carro|a moto|o veiculo|pessoalmente|ai|la))?\s+(?:(?:no|na|nesse|neste|de)\s+)?(?:amanha|hoje|sabado|domingo|segunda|terca|quarta|quinta|sexta|fim de semana|semana que vem)\b/.test(folded) &&
    !/\b(fotos?|videos?)\b/.test(folded)) {
    return "visit";
  }
  if (
    /\b(?:aceit\w*|parcel\w*|pass\w*|pag\w*|divid\w*|quantas vezes|condic\w*)\s+(?:no\s+|em\s+|com\s+|o\s+)?cartao\b|\b(?:limite de parcelas|parcelamento|parcelas) no cartao\b/.test(
      folded,
    )
  ) {
    return "card";
  }
  if (
    /\b(financi\w*|parcel\w*|60x)\b/.test(folded) &&
    /\b(cartao|18x)\b/.test(folded)
  ) {
    return "card";
  }
  if (
    /^(financiamento em 60x|financiar em 60x|como funciona o financiamento|da para parcelar|da pra parcelar|voces financiam(?: em quantas vezes)?)$/.test(
      folded,
    )
  ) {
    return "finance";
  }
  if (/^(aceita troca|faz troca|tem troca)$/.test(folded)) return "troca";
  if (
    /\bgarantia\b/.test(folded) &&
    !/\b(troca|financi|cartao|fipe|preco|valor|estoque)\b/.test(folded)
  ) {
    return "warranty";
  }
  if (
    /\b(documentacao|transferencia|transferir|detran|despachante)\b/.test(
      folded,
    ) &&
    !/\b(fipe|preco|valor)\b/.test(folded)
  ) {
    return "docs";
  }
  if (asksAboutTransmissionCompare(mensagem) && !isChatSelectionQuery(mensagem))
    return "gear";
  return null;
}

const NAMED_STOCK_SEEK =
  /\b(tem|vende|procuro|quero|ainda|estoque|chegou|modelo)\b/;
const POLICY_SEEK =
  /\b(financi\w*|parcel\w*|cartao|troca\w*|garantia|document\w*|horario|whatsapp|atendimento|transferenc\w*|despachante|detran|entrada)\b/;

/** “tem civic?” sem civic no estoque — waitlist, sem despejar o inventário. */
export function seeksMissingNamedModel(
  mensagem: string,
  stock: ChatVehicleRecord[],
) {
  const folded = normalize(mensagem);
  if (POLICY_SEEK.test(folded)) return false;
  if (chatPolicyShortcut(mensagem)) return false;
  if (asksAboutTransmissionCompare(mensagem)) return false;
  // "tem câmera?" pergunta de opcional, não modelo.
  if (asksAboutEquipment(mensagem)) return false;
  if (parsePriceLimit(mensagem) != null && waitlistInterestBits(mensagem).length === 0) {
    return false;
  }
  const tokens = waitlistInterestBits(mensagem).filter(
    (token) => !INTENT_SEEK_NOISE.test(token),
  );
  if (tokens.length === 0) return false;
  if (!NAMED_STOCK_SEEK.test(folded)) return false;
  if (singleMentionedModelPool(stock, mensagem)) return false;
  // "tem Corolla 2018?" / "tem Onix Plus?": modelo de catálogo que não temos — o ano ou o "Plus"
  // não pode casar com o City 2018 ou o HB20S Comfort Plus.
  const stockNames = normalize(stock.map((vehicle) => `${vehicle.brand} ${vehicle.model}`).join(" "));
  if (tokens.some((token) => /^[a-z][a-z0-9-]{2,}$/.test(token) && !stockNames.includes(token) &&
    vehicleBodyStyle({ category: "carro", model: token, version: null }) != null)) {
    return true;
  }
  if (matchFocusedVehicle(mensagem, stock)) return false;
  if (matchInterestVehicle(mensagem, stock, 2)) return false;
  return true;
}

/** Resposta da loja sem Gemini — só dados reais do estoque e política fixa. */
export function localGarageReply(
  mensagem: string,
  stock: ChatVehicleRecord[],
  activeVehicle?: ChatVehicleRecord,
) {
  const text = normalize(mensagem);
  const policy = chatPolicyShortcut(mensagem);
  if (policy === "card") return CHAT_CARD_REPLY;
  if (policy === "finance") return CHAT_FINANCE_REPLY;
  if (policy === "troca") return CHAT_TRADE_REPLY;
  if (policy === "warranty") return CHAT_WARRANTY_REPLY;
  if (policy === "docs") return CHAT_DOCS_REPLY;
  if (policy === "origin") return CHAT_ORIGIN_REPLY;
  if (policy === "keys") return formatChatKeysReply(mensagem, stock, activeVehicle);
  if (policy === "social") return CHAT_SOCIAL_REPLY;
  if (policy === "pcd") return CHAT_PCD_REPLY;
  if (policy === "gear-extra") return CHAT_GEAR_EXTRA_REPLY;
  if (policy === "recall") return CHAT_RECALL_REPLY;
  if (policy === "hours") return CHAT_HOURS_REPLY;
  if (policy === "contact") return CHAT_CONTACT_REPLY;
  if (policy === "zero") return CHAT_ZERO_REPLY;
  if (policy === "city") return chatCityReply(mensagem);
  if (policy === "sell") return CHAT_SELL_REPLY;
  if (policy === "cash") return CHAT_CASH_REPLY;
  if (policy === "delivery") return CHAT_DELIVERY_REPLY;
  if (policy === "consortium") return CHAT_CONSORTIUM_REPLY;
  if (policy === "debts") return CHAT_DEBTS_REPLY;
  if (policy === "visit") return CHAT_VISIT_REPLY;
  if (policy === "address") return CHAT_ADDRESS_REPLY;
  if (policy === "gear") return formatTransmissionCompareReply(stock, mensagem);

  if (/\b(cartao|credito|18x)\b/.test(text)) {
    return CHAT_CARD_REPLY;
  }
  if (/\b(financi\w*|parcela|juros|60x)\b/.test(text)) {
    return CHAT_FINANCE_REPLY;
  }

  const empty = emptyFilterReply(mensagem, stock);
  if (empty) return empty;

  const byBudget = listStockByBudget(mensagem, stock);
  if (byBudget) return byBudget;
  const byCheap = listStockByCheap(mensagem, stock);
  if (byCheap) return byCheap;
  const byPower = listStockByPower(mensagem, stock);
  if (byPower) return byPower;
  const byIntent = listStockByIntent(mensagem, stock);
  if (byIntent) return byIntent;
  const byBody = listStockByBody(mensagem, stock);
  if (byBody) return byBody;
  if (/\bgarantia\b/.test(text)) {
    return CHAT_WARRANTY_REPLY;
  }
  if (/\b(horario|atendimento|endereco|localizacao)\b/.test(text)) {
    return `Atendemos todos os dias, das 8h às 23h, e combinamos o atendimento e a visita pelo WhatsApp. Um consultor confirma o melhor jeito por lá: ${CHAT_WHATSAPP_URL}`;
  }
  if (/\btroca\b/.test(withoutGearShiftWords(text))) {
    return CHAT_TRADE_REPLY;
  }
  if (/\b(documentacao|transferencia|detran|despachante)\b/.test(text)) {
    return CHAT_DOCS_REPLY;
  }

  const match =
    matchFocusedVehicle(mensagem, stock, activeVehicle?.id) ??
    (activeVehicle && matchInterestVehicle(mensagem, [activeVehicle], 1)
      ? activeVehicle
      : null) ??
    matchInterestVehicle(mensagem, stock, 2, activeVehicle?.id) ??
    matchInterestVehicle(mensagem, stock, 1, activeVehicle?.id);
  if (match) {
    if (asksAboutConsumption(mensagem)) {
      const consumption = formatFocusedConsumptionReply(match);
      if (asksAboutListedFacts(mensagem) || /\bkm\b/.test(text)) {
        return `${spokenListing(match)}\n\n${consumption}`;
      }
      return consumption;
    }
    if (asksAboutEquipment(mensagem) || asksAboutNamedGear(mensagem)) {
      return formatFocusedEquipmentReply(match, mensagem, stock);
    }
    return spokenListing(match);
  }

  const looksLikeVehicle = /\b(tem|vende|estoque|carro|modelo|marca|km)\b/.test(
    text,
  );
  const specific = text
    .split(" ")
    .filter((token) => token.length >= 3 && !GENERIC_STOCK_TOKEN.test(token));
  if (looksLikeVehicle && specific.length > 0) {
    return missingModelReply(mensagem, stock);
  }
  if (looksLikeVehicle && stock.length > 0) {
    const sample = stock
      .slice(0, 3)
      .map(
        (vehicle) => `${vehicle.brand} ${vehicle.model} ${vehicle.yearModel}`,
      )
      .join("; ");
    return `Por aqui tem, por exemplo: ${sample}. Me diz marca ou modelo que eu afino pra você.`;
  }
  return null;
}
