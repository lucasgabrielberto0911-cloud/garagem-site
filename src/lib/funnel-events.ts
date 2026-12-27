"use client";

import { createElement, useEffect, useRef, type ReactNode } from "react";
import {
  readStoredConsent,
  rememberAdVisit,
  shouldLoadMetaPixel,
} from "./consent";
import { recordSiteFunnel } from "./site-funnel-client";
export const META_PIXEL_ID =
  process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ||
  process.env.NEXT_PUBLIC_FB_PIXEL_ID?.trim() ||
  "";

/** Catálogo de veículos da Meta: `content_type` tem que ser `vehicle`. */
export const META_CATALOG_CONTENT_TYPE = "vehicle" as const;

export type CatalogEventParams = {
  content_ids: string[];
  content_name?: string;
  value?: number;
  currency?: "BRL";
  make?: string;
  model?: string;
  year?: string | number;
  search_string?: string;
  /** Recomendados em Automotive Inventory Ads (ViewContent / Lead). */
  state_of_vehicle?: string;
  exterior_color?: string;
  transmission?: string;
  body_style?: string;
  fuel_type?: string;
  postal_code?: string;
};

export type CatalogEventPayload = {
  content_ids: string[];
  content_type: typeof META_CATALOG_CONTENT_TYPE;
  contents?: Array<{ id: string; quantity: number; item_price?: number }>;
  content_name?: string;
  value?: number;
  price?: number;
  currency?: "BRL";
  make?: string;
  model?: string;
  year?: string;
  search_string?: string;
  country?: string;
  state_of_vehicle?: string;
  exterior_color?: string;
  transmission?: string;
  body_style?: string;
  fuel_type?: string;
  postal_code?: string;
};

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  loaded?: boolean;
  version?: string;
  push: Fbq;
};

type Gtag = (...args: unknown[]) => void;

export type ChatEventName =
  | "ChatOpen"
  | "ChatFirstMessage"
  | "ChatStockShown"
  | "ChatVehicleClick"
  | "ChatStockExplore"
  | "ChatFollowupClick"
  | "ChatClose"
  | "ChatLeadCreated"
  | "ChatHomeCtaClick";

export type ChatEventParams = {
  source?: string;
  intent?: string;
  vehicle_ids?: string[];
  result_count?: number;
  message_count?: number;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
    gtag?: Gtag;
    dataLayer?: unknown[];
  }
}

const TRACK_RETRY_MS = 250;
const TRACK_RETRY_BUDGET_MS = 15_000;

function getFbq() {
  if (typeof window === "undefined") return undefined;
  return window.fbq;
}

function compactString(value: string | number | undefined) {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

/**
 * Payload de catálogo: `content_ids` = Prisma CUID (`vehicle_id` do feed).
 * Não usar slug da URL.
 */
export function buildCatalogPayload(
  params: CatalogEventParams,
): CatalogEventPayload {
  const content_ids = params.content_ids
    .map((id) => id.trim())
    .filter(Boolean);

  const payload: CatalogEventPayload = {
    content_ids,
    content_type: META_CATALOG_CONTENT_TYPE,
    country: "Brazil",
  };

  if (content_ids.length > 0) {
    payload.contents = content_ids.map((id) => {
      const row: { id: string; quantity: number; item_price?: number } = {
        id,
        quantity: 1,
      };
      if (
        content_ids.length === 1 &&
        typeof params.value === "number" &&
        Number.isFinite(params.value)
      ) {
        row.item_price = params.value;
      }
      return row;
    });
  }

  const contentName = compactString(params.content_name);
  if (contentName) payload.content_name = contentName;

  const make = compactString(params.make);
  if (make) payload.make = make;

  const model = compactString(params.model);
  if (model) payload.model = model;

  const year = compactString(params.year);
  if (year) payload.year = year;

  if (typeof params.value === "number" && Number.isFinite(params.value)) {
    payload.value = params.value;
    payload.price = params.value;
    payload.currency = params.currency ?? "BRL";
  } else if (params.currency) {
    payload.currency = params.currency;
  }

  const search = compactString(params.search_string);
  if (search) payload.search_string = search;

  const stateOfVehicle = compactString(params.state_of_vehicle);
  if (stateOfVehicle) payload.state_of_vehicle = stateOfVehicle;
  const exterior = compactString(params.exterior_color);
  if (exterior) payload.exterior_color = exterior;
  const transmission = compactString(params.transmission);
  if (transmission) payload.transmission = transmission;
  const bodyStyle = compactString(params.body_style);
  if (bodyStyle) payload.body_style = bodyStyle;
  const fuelType = compactString(params.fuel_type);
  if (fuelType) payload.fuel_type = fuelType;
  const postal = compactString(params.postal_code);
  if (postal) payload.postal_code = postal;

  return payload;
}

const PAGE_UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

export type VehicleFunnelRef = {
  vehicleId?: string;
  slug?: string;
  /** Origem curta controlada da página (ex.: "home", "card do estoque", "ficha"), nunca texto livre. */
  pageOrigin?: string;
};

/** UTM da URL atual. Não lê o texto do WhatsApp. */
export function readPageUtm(search?: string) {
  const raw =
    search ??
    (typeof window === "undefined" ? "" : window.location?.search || "");
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  } catch {
    return {};
  }
  const utm: Record<string, string> = {};
  // Legado: o PWA antigo abria com ?utm_source=pwa&utm_medium=homescreen (origem interna).
  if (params.get("utm_source")?.toLowerCase() === "pwa") {
    params.delete("utm_source");
    if (params.get("utm_medium")?.toLowerCase() === "homescreen") params.delete("utm_medium");
  }
  for (const key of PAGE_UTM_KEYS) {
    const value = compactString(params.get(key) ?? undefined)?.slice(0, 80);
    if (value) utm[key] = value;
  }
  return utm;
}

export function vehicleFunnelParams(ref?: VehicleFunnelRef) {
  const params: Record<string, string> = {};
  const vehicleId = compactString(ref?.vehicleId)?.slice(0, 80);
  const slug = compactString(ref?.slug)?.slice(0, 120);
  const pageOrigin = compactString(ref?.pageOrigin)?.slice(0, 48);
  if (vehicleId) params.vehicle_id = vehicleId;
  if (slug) params.slug = slug;
  if (pageOrigin) params.page_origin = pageOrigin;
  return { ...params, ...readPageUtm() };
}

function ensureGtagQueue() {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag === "function") return;
  // Mesmo stub do snippet do GA4: o script oficial drena o dataLayer depois.
  window.gtag = function gtag() {
    // gtag.js só consome o objeto Arguments do snippet oficial, não um array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  };
}

function getGtag() {
  if (typeof window === "undefined") return undefined;
  ensureGtagQueue();
  return window.gtag;
}

function fireGtag(event: string, params?: Record<string, unknown>) {
  const gtag = getGtag();
  if (!gtag) return;
  if (params) gtag("event", event, params);
  else gtag("event", event);
}

function gtagItemParams(payload?: CatalogEventPayload) {
  if (!payload) return {};
  const params: Record<string, unknown> = {};
  if (payload.content_ids.length > 0) {
    params.item_id = payload.content_ids[0];
    params.items = payload.content_ids.map((id) => ({ item_id: id }));
  }
  if (payload.content_name) params.item_name = payload.content_name;
  if (typeof payload.value === "number") {
    params.value = payload.value;
    params.currency = payload.currency ?? "BRL";
  } else if (payload.currency) {
    params.currency = payload.currency;
  }
  if (payload.search_string) params.search_term = payload.search_string;
  return params;
}

const CAPI_STANDARD_EVENTS = new Set([
  "ViewContent",
  "AddToCart",
  "Lead",
  "Search",
  "Contact",
  "AddToWishlist",
]);

const CAPI_SOURCE_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
] as const;

const SOLD_LABEL_RE = /\(vendido\)/i;

function createEventId(): string {
  const webCrypto =
    typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.randomUUID === "function") {
    return webCrypto.randomUUID();
  }
  if (webCrypto && typeof webCrypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

function readBrowserCookie(name: string): string | undefined {
  if (typeof document === "undefined" || !document.cookie) return undefined;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== name) continue;
    const raw = part.slice(idx + 1).trim();
    if (!raw) return undefined;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

function isMetaPixelAuthorized(): boolean {
  if (typeof window === "undefined") return false;
  const search = window.location?.search ?? "";
  return shouldLoadMetaPixel(
    readStoredConsent(),
    search,
    rememberAdVisit(search),
  );
}

function safeEventSourceUrl(): string | undefined {
  const href = window.location?.href;
  if (!href) return undefined;
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    const clean = new URLSearchParams();
    for (const key of CAPI_SOURCE_PARAMS) {
      const value = parsed.searchParams.get(key)?.trim().slice(0, 256);
      if (value) clean.set(key, value);
    }
    const qs = clean.toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`.slice(
      0,
      500,
    );
  } catch {
    return undefined;
  }
}

function sendMetaCapiMirror(
  event: string,
  eventId: string,
  payload?: CatalogEventPayload,
) {
  if (typeof window === "undefined") return;
  if (!CAPI_STANDARD_EVENTS.has(event)) return;
  if (window.location?.pathname?.startsWith("/admin")) return;
  if (!isMetaPixelAuthorized()) return;
  if (typeof globalThis.fetch !== "function") return;

  // Só lê _fbp/_fbc quando o Pixel já está autorizado por consentimento/anúncio.
  const fbp = readBrowserCookie("_fbp");
  const fbc = readBrowserCookie("_fbc");
  const eventSourceUrl = safeEventSourceUrl();
  const isSoldLabel =
    typeof payload?.content_name === "string" &&
    SOLD_LABEL_RE.test(payload.content_name);
  const hasPositiveValue =
    !isSoldLabel &&
    typeof payload?.value === "number" &&
    Number.isFinite(payload.value) &&
    payload.value > 0;

  const customData: Record<string, unknown> = {
    content_type: payload?.content_type ?? META_CATALOG_CONTENT_TYPE,
  };
  if (payload?.content_ids && payload.content_ids.length > 0) {
    customData.content_ids = payload.content_ids;
  }
  if (payload?.content_name) {
    customData.content_name = payload.content_name;
  }
  if (hasPositiveValue && payload?.value !== undefined) {
    customData.value = payload.value;
    customData.currency = payload.currency ?? "BRL";
  }

  const userData: Record<string, string> = {};
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  void globalThis
    .fetch("/api/meta/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: JSON.stringify({
        event_name: event,
        event_id: eventId,
        event_time: Math.floor(Date.now() / 1000),
        ...(eventSourceUrl ? { event_source_url: eventSourceUrl } : {}),
        ...(Object.keys(userData).length > 0 ? { user_data: userData } : {}),
        custom_data: customData,
      }),
    })
    .catch(() => {});
}

function fire(event: string, payload?: CatalogEventPayload) {
  if (typeof window === "undefined") return;
  if (!isMetaPixelAuthorized()) return;
  const shouldMirror = CAPI_STANDARD_EVENTS.has(event);
  const eventId = shouldMirror ? createEventId() : undefined;

  if (shouldMirror && eventId) {
    sendMetaCapiMirror(event, eventId, payload);
  }

  const run = () => {
    if (!isMetaPixelAuthorized()) return true;
    const fbq = getFbq();
    if (!fbq) return false;
    if (payload && eventId) {
      fbq("track", event, payload, { eventID: eventId });
    } else if (payload) {
      fbq("track", event, payload);
    } else if (eventId) {
      fbq("track", event, {}, { eventID: eventId });
    } else {
      fbq("track", event);
    }
    return true;
  };

  if (run()) return;

  const started = Date.now();
  const tick = () => {
    if (run()) return;
    if (Date.now() - started > TRACK_RETRY_BUDGET_MS) return;
    window.setTimeout(tick, TRACK_RETRY_MS);
  };
  window.setTimeout(tick, TRACK_RETRY_MS);
}

/**
 * trackCustom também espera o stub do fbq (o Pixel sobe depois do efeito de
 * consentimento); se o visitante escolheu "só o essencial", não dispara nada.
 */
function fireCustom(event: string, payload: Record<string, unknown>) {
  if (typeof window === "undefined") return;
  if (!isMetaPixelAuthorized()) return;
  const run = () => {
    if (!isMetaPixelAuthorized()) return true;
    const fbq = getFbq();
    if (!fbq) return false;
    fbq("trackCustom", event, payload);
    return true;
  };
  if (run()) return;
  const started = Date.now();
  const tick = () => {
    if (run()) return;
    if (Date.now() - started > TRACK_RETRY_BUDGET_MS) return;
    window.setTimeout(tick, TRACK_RETRY_MS);
  };
  window.setTimeout(tick, TRACK_RETRY_MS);
}

export function trackPageView() {
  fire("PageView");
}

export function trackViewContent(params: CatalogEventParams) {
  const payload = buildCatalogPayload(params);
  fire("ViewContent", payload);
  fireGtag("view_item", gtagItemParams(payload));
}

/**
 * Interesse forte na ficha. A campanha Advantage+ atual otimiza AddToCart
 * (não existe carrinho no site — o clique no WhatsApp é o equivalente).
 */
export function trackAddToCart(params: CatalogEventParams) {
  const payload = buildCatalogPayload(params);
  fire("AddToCart", payload);
  fireGtag("add_to_cart", gtagItemParams(payload));
}

/** WhatsApp / interesse na ficha — sinal de Lead do catálogo (não Contact). */
export function trackLead(params: CatalogEventParams) {
  const payload = buildCatalogPayload(params);
  fire("Lead", payload);
  fireGtag("generate_lead", gtagItemParams(payload));
}

export type CatalogVehicleCandidate = {
  id?: string | null;
  price?: number | null;
  status?: string | null;
  catalog?: boolean;
  consigned?: boolean | null;
  sold?: boolean;
};

/**
 * Veículo elegível ao catálogo da Meta: disponível e do estoque próprio
 * (`consigned` e vendidos/reservados não entram em `content_ids`).
 */
export function isCatalogVehicle(
  vehicle?: CatalogVehicleCandidate | null,
): boolean {
  if (!vehicle?.id?.trim()) return false;
  // Só `catalog === true` entra: ausente (snapshot antigo) não é catálogo.
  if (vehicle.sold || vehicle.consigned || vehicle.catalog !== true) return false;
  if (vehicle.status && vehicle.status !== "disponivel") return false;
  return true;
}

/** Dados do veículo da ficha (contexto do chat) no formato de evento de catálogo. */
export function catalogParamsFromChatVehicle(vehicle: {
  id: string;
  label: string;
  brand: string;
  model: string;
  year?: number;
  price?: number;
  catalog?: boolean;
  consigned?: boolean;
}): CatalogEventParams {
  const inCatalog = isCatalogVehicle(vehicle);
  const value =
    typeof vehicle.price === "number" && Number.isFinite(vehicle.price) && vehicle.price > 0
      ? vehicle.price
      : undefined;
  return {
    content_ids: inCatalog ? [vehicle.id] : [],
    content_name: vehicle.label,
    ...(value !== undefined ? { value, currency: "BRL" as const } : {}),
    make: vehicle.brand,
    model: vehicle.model,
    year: vehicle.year,
  };
}

/**
 * Clique de WhatsApp fora dos CTAs da ficha (cabeçalho, float) com veículo
 * aberto: mesmo Lead + AddToCart do catálogo. Sem veículo não dispara nada.
 */
export function trackCatalogWhatsAppClick(params?: CatalogEventParams) {
  if (!params || params.content_ids.length === 0) return;
  trackLead(params);
  trackAddToCart(params);
}

/**
 * Clique de WhatsApp numa lista de veículos (ex.: Favoritos).
 * Envia AddToCart + Lead apenas com `content_ids` do catálogo (sem consignados).
 * Se nenhum item estiver no catálogo, envia apenas Lead sem `content_ids`.
 */
export function trackVehiclesWhatsAppLead(
  vehicles: readonly CatalogVehicleCandidate[],
  contentName = "Favoritos",
) {
  if (vehicles.length === 0) return;
  const catalogItems = vehicles.filter(isCatalogVehicle);
  const content_ids = catalogItems
    .map((vehicle) => vehicle.id?.trim() ?? "")
    .filter(Boolean);
  const catalogValue = catalogItems.reduce(
    (sum, vehicle) =>
      typeof vehicle.price === "number" &&
      Number.isFinite(vehicle.price) &&
      vehicle.price > 0
        ? sum + vehicle.price
        : sum,
    0,
  );

  if (content_ids.length > 0) {
    trackCatalogWhatsAppClick({
      content_ids,
      content_name: contentName,
      ...(catalogValue > 0 ? { value: catalogValue, currency: "BRL" } : {}),
    });
    return;
  }

  const fallbackValue = vehicles.reduce(
    (sum, vehicle) =>
      !vehicle.sold &&
      vehicle.status !== "vendido" &&
      vehicle.status !== "aguardando_entrega" &&
      typeof vehicle.price === "number" &&
      Number.isFinite(vehicle.price) &&
      vehicle.price > 0
        ? sum + vehicle.price
        : sum,
    0,
  );
  trackLead({
    content_ids: [],
    content_name: contentName,
    ...(fallbackValue > 0 ? { value: fallbackValue, currency: "BRL" } : {}),
  });
}

/** @deprecated Use trackLead — Commerce Manager casa Lead, não Contact. */
export function trackContact(params: CatalogEventParams) {
  trackLead(params);
}

export function trackSearch(params: CatalogEventParams) {
  const payload = buildCatalogPayload(params);
  fire("Search", payload);
  fireGtag("search", gtagItemParams(payload));
}

export function trackAddToWishlist(params: CatalogEventParams) {
  const payload = buildCatalogPayload(params);
  fire("AddToWishlist", payload);
  fireGtag("add_to_wishlist", gtagItemParams(payload));
}

export type PwaEventName =
  | "PwaInstallPromptShown"
  | "PwaInstallAccepted"
  | "PwaInstallDismissed"
  | "PwaIosTipShown"
  | "PwaIosTipDismissed"
  | "PwaOfflineQueued"
  | "PwaOfflineFlushed";

const PWA_GA_EVENTS: Record<PwaEventName, string> = {
  PwaInstallPromptShown: "pwa_install_prompt_shown",
  PwaInstallAccepted: "pwa_install_accepted",
  PwaInstallDismissed: "pwa_install_dismissed",
  PwaIosTipShown: "pwa_ios_tip_shown",
  PwaIosTipDismissed: "pwa_ios_tip_dismissed",
  PwaOfflineQueued: "pwa_offline_queued",
  PwaOfflineFlushed: "pwa_offline_flushed",
};

/** Instalação PWA / fila offline — só o nome do evento, sem PII. */
export function trackPwaEvent(
  event: PwaEventName,
  params: { kind?: string } = {},
) {
  if (typeof window === "undefined") return;
  const kind = compactString(params.kind)?.slice(0, 24);
  const payload = kind ? { kind } : {};
  const fbq = getFbq();
  if (fbq) fbq("trackCustom", event, payload);
  fireGtag(PWA_GA_EVENTS[event], {
    event_category: "pwa",
    ...payload,
  });
}

/**
 * Vista da ficha. Convive com `view_item` / ViewContent do catálogo.
 * Payload: vehicle_id, slug e UTM da página quando existirem.
 */
export function trackVehicleView(ref: VehicleFunnelRef) {
  if (typeof window === "undefined") return;
  const params = vehicleFunnelParams(ref);
  if (!params.vehicle_id) return;
  fireCustom("vehicle_view", params);
  fireGtag("vehicle_view", params);
}

/** Clique em WhatsApp (float, favoritos, hero, ficha) — Meta custom + GA4. */
export function trackWhatsAppClick(label: string, ref?: VehicleFunnelRef) {
  if (typeof window === "undefined") return;
  recordSiteFunnel("whatsapp", ref?.vehicleId);
  const funnel = vehicleFunnelParams(ref);
  const custom: Record<string, string> = { label, ...funnel };
  fireCustom("WhatsAppClick", custom);
  fireGtag("whatsapp_click", {
    event_category: "engagement",
    event_label: label,
    ...funnel,
  });
}

/** Clique de envio em /troca: evento genérico sem conteúdo do formulário e sem gravação no banco. */
export function trackTradeWhatsAppClick() {
  if (typeof window === "undefined") return;
  fireCustom("WhatsAppClick", { label: "troca" });
  fireGtag("whatsapp_click", {
    event_category: "engagement",
    event_label: "troca",
  });
}

const CHAT_GA_EVENTS: Record<ChatEventName, string> = {
  ChatOpen: "chat_open",
  ChatFirstMessage: "chat_first_message",
  ChatStockShown: "chat_stock_shown",
  ChatVehicleClick: "chat_vehicle_click",
  ChatStockExplore: "chat_stock_explore",
  ChatFollowupClick: "chat_followup_click",
  ChatClose: "chat_close",
  ChatLeadCreated: "chat_lead_created",
  ChatHomeCtaClick: "chat_home_cta_click",
};

/** Funil do chat: somente categorias e IDs públicos, nunca texto ou PII. */
export function buildChatEventPayload(params: ChatEventParams = {}) {
  const payload: Record<string, string | number | string[]> = {};
  const source = compactString(params.source);
  const intent = compactString(params.intent);
  const ids = (params.vehicle_ids ?? [])
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (source) payload.chat_entry = source.slice(0, 48);
  if (intent) payload.intent = intent.slice(0, 32);
  if (ids.length) payload.vehicle_ids = ids;
  if (
    typeof params.result_count === "number" &&
    Number.isFinite(params.result_count)
  ) {
    payload.result_count = Math.max(0, Math.round(params.result_count));
  }
  if (
    typeof params.message_count === "number" &&
    Number.isFinite(params.message_count)
  ) {
    payload.message_count = Math.max(0, Math.round(params.message_count));
  }
  return payload;
}

export function trackChatEvent(
  event: ChatEventName,
  params: ChatEventParams = {},
) {
  if (typeof window === "undefined") return;
  const payload = buildChatEventPayload(params);
  const fbq = getFbq();
  if (fbq) fbq("trackCustom", event, payload);
  fireGtag(CHAT_GA_EVENTS[event], {
    event_category: "chat",
    ...payload,
  });
}

export function classifyChatIntent(message: string) {
  const text = message
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/financi|parcela|60x|juros|cartao|credito|18x/.test(text)) return "finance";
  if (/\btroca\b|meu usado|avali/.test(text)) return "trade";
  if (/garantia/.test(text)) return "warranty";
  if (/automatic|cvt/.test(text)) return "automatic";
  if (/\b\d+\s*(mil|k)\b|r\$\s*\d|orcamento|ate\s+\d/.test(text)) {
    return "budget";
  }
  if (/estoque|carro|moto|modelo|marca|hatch|sedan|suv/.test(text)) {
    return "stock";
  }
  if (/avisar|quando chegar|encomend|similar/.test(text)) {
    return "wanted";
  }
  return "other";
}

export function stockSearchString(input: {
  q?: string;
  category?: string;
  brand?: string;
  model?: string;
  transmission?: string;
  fuel?: string;
  color?: string;
  accessory?: string;
  laudo?: string;
  minPrice?: string;
  maxPrice?: string;
  minYear?: string;
  maxYear?: string;
  maxKm?: string;
  city?: string;
}) {
  const query = compactString(input.q);
  if (query) return query;

  const parts: string[] = [];
  const push = (label: string, value?: string) => {
    const text = compactString(value);
    if (text) parts.push(`${label}:${text}`);
  };
  push("marca", input.brand);
  push("modelo", input.model);
  push("tipo", input.category);
  push("cambio", input.transmission);
  push("combustivel", input.fuel);
  push("cor", input.color);
  push("item", input.accessory);
  push("laudo", input.laudo);
  push("preco_min", input.minPrice);
  push("preco_max", input.maxPrice);
  push("ano_min", input.minYear);
  push("ano_max", input.maxYear);
  push("km_max", input.maxKm);
  push("cidade", input.city);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Componentes client do funil (antes em src/components/site/VehiclePixel.tsx)
// ---------------------------------------------------------------------------

export type VehicleHitProps = {
  contentId: string;
  contentName: string;
  slug?: string;
  value?: number;
  make?: string;
  model?: string;
  year?: number;
  /** `false` quando fora do catálogo da Meta (ex.: consignado ou reservado). */
  catalog?: boolean;
  consigned?: boolean;
  /** Vendido ou reservado nunca entram em `content_ids`. */
  status?: string;
  sold?: boolean;
  stateOfVehicle?: string;
  exteriorColor?: string;
  transmission?: string;
  bodyStyle?: string;
  fuelType?: string;
  postalCode?: string;
};

function catalogParams({
  contentId,
  contentName,
  value,
  make,
  model,
  year,
  stateOfVehicle,
  exteriorColor,
  transmission,
  bodyStyle,
  fuelType,
  postalCode,
}: VehicleHitProps): CatalogEventParams {
  return {
    content_ids: [contentId],
    content_name: contentName,
    value,
    ...(typeof value === "number" && Number.isFinite(value)
      ? { currency: "BRL" as const }
      : {}),
    make,
    model,
    year,
    state_of_vehicle: stateOfVehicle,
    exterior_color: exteriorColor,
    transmission,
    body_style: bodyStyle,
    fuel_type: fuelType,
    postal_code: postalCode,
  };
}

export function VehicleViewContent({
  catalog = false,
  ...props
}: VehicleHitProps) {
  const {
    contentId,
    contentName,
    slug,
    value,
    make,
    model,
    year,
    consigned,
    status,
    sold,
    stateOfVehicle,
    exteriorColor,
    transmission,
    bodyStyle,
    fuelType,
    postalCode,
  } = props;

  useEffect(() => {
    if (!contentId) return;
    trackVehicleView({ vehicleId: contentId, slug });
    if (
      !isCatalogVehicle({
        id: contentId,
        catalog,
        consigned,
        status,
        sold,
      })
    ) {
      return;
    }
    trackViewContent(
      catalogParams({
        contentId,
        contentName,
        value,
        make,
        model,
        year,
        stateOfVehicle,
        exteriorColor,
        transmission,
        bodyStyle,
        fuelType,
        postalCode,
      }),
    );
  }, [
    catalog,
    consigned,
    status,
    sold,
    contentId,
    contentName,
    slug,
    value,
    make,
    model,
    year,
    stateOfVehicle,
    exteriorColor,
    transmission,
    bodyStyle,
    fuelType,
    postalCode,
  ]);

  return null;
}

/**
 * Dispara eventos de clique em WhatsApp de veículo:
 * - No catálogo: `Lead` + `AddToCart` com `content_ids`, `value` e `currency: "BRL"`.
 * - Fora do catálogo (ex.: consignado): apenas `Lead` sem `content_ids`.
 */
export function trackVehicleLeadHit(props: VehicleHitProps) {
  if (!props.contentId?.trim()) return;
  const isSoldOrBlocked =
    props.sold === true ||
    props.status === "vendido" ||
    props.status === "aguardando_entrega" ||
    props.status === "repasse";
  const value =
    !isSoldOrBlocked &&
    typeof props.value === "number" &&
    Number.isFinite(props.value) &&
    props.value > 0
      ? props.value
      : undefined;
  if (
    !isCatalogVehicle({
      id: props.contentId,
      catalog: props.catalog,
      consigned: props.consigned,
      status: props.status,
      sold: props.sold,
    })
  ) {
    trackLead({
      content_ids: [],
      content_name: props.contentName,
      ...(value !== undefined ? { value, currency: "BRL" } : {}),
    });
    return;
  }
  const params = catalogParams({
    ...props,
    value,
  });
  trackCatalogWhatsAppClick(params);
}

/**
 * WhatsApp da ficha/cards/comparador/chat: Lead (catálogo) e AddToCart (otimização da campanha atual).
 * Não usa preventDefault — o wa.me abre na hora. vehicle_view / whatsapp_click seguem no link.
 */
export function VehicleLeadHit({
  children,
  ...props
}: VehicleHitProps & { children: ReactNode }) {
  return createElement(
    "span",
    {
      className: "contents",
      onClickCapture: () => {
        trackVehicleLeadHit(props);
      },
    },
    children,
  );
}

/**
 * Lead sem veículo do catálogo (ajuda no hero, avise-me, busca vazia).
 * `VehicleLeadHit` ignora clique sem `contentId`.
 * `searchString` é aceito por compatibilidade, mas o texto digitado no
 * formulário não vai para Meta/GA4.
 */
export function SiteLeadHit({
  children,
  contentName,
}: {
  children: ReactNode;
  contentName: string;
  searchString?: string;
}) {
  return createElement(
    "span",
    {
      className: "contents",
      onClickCapture: () => {
        trackLead({
          content_ids: [],
          content_name: contentName,
        });
      },
    },
    children,
  );
}

/** @deprecated Use VehicleLeadHit. */
export const VehicleContactHit = VehicleLeadHit;

export function StockSearchPixel({
  active,
  searchString,
  contentIds,
}: {
  active: boolean;
  searchString: string;
  contentIds: string[];
}) {
  const sentKey = useRef("");

  const idsKey = contentIds.join(",");

  useEffect(() => {
    if (!active || !searchString) return;
    const key = `${searchString}|${idsKey}`;
    if (sentKey.current === key) return;
    sentKey.current = key;
    trackSearch({
      content_ids: idsKey ? idsKey.split(",") : [],
      search_string: searchString,
    });
  }, [active, searchString, idsKey]);

  return null;
}
