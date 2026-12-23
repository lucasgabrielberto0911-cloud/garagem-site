import { NextResponse } from "next/server";
import { hasTrustedMutationOrigin } from "./admin-request-origin";
import { clientIp } from "./client-ip";
import { checkRateLimit, type RateLimitResult } from "./rate-limit";

export const META_CAPI_API_VERSION = "v21.0";
export const META_CAPI_TIMEOUT_MS = 3000;
export const META_CAPI_MAX_BODY_BYTES = 4096;
export const META_CAPI_RATE_LIMIT = { windowMs: 60_000, max: 60 } as const;
export const META_CAPI_CONTENT_TYPE = "vehicle" as const;

export const META_CAPI_EVENTS = [
  "ViewContent",
  "AddToCart",
  "Lead",
  "Search",
  "Contact",
  "AddToWishlist",
] as const;

export type MetaCapiEventName = (typeof META_CAPI_EVENTS)[number];

export type MetaCapiConfig = {
  pixelId: string;
  accessToken: string;
  testEventCode?: string;
};

export type MetaCapiUserData = {
  fbp?: string;
  fbc?: string;
  client_user_agent?: string;
  client_ip_address?: string;
};

export type MetaCapiCustomData = {
  content_ids?: string[];
  content_type?: typeof META_CAPI_CONTENT_TYPE;
  content_name?: string;
  currency?: "BRL";
  value?: number;
};

export type MetaCapiEvent = {
  event_name: MetaCapiEventName;
  event_id: string;
  event_time: number;
  event_source_url?: string;
  action_source: "website";
  user_data: MetaCapiUserData;
  custom_data?: MetaCapiCustomData;
};

export type MetaCapiSendResult = {
  ok: boolean;
  skipped: boolean;
  status?: number;
  reason?: string;
};

const EVENT_NAME_SET = new Set<string>(META_CAPI_EVENTS);
const ALLOWED_SOURCE_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
] as const;
const BLOCKED_STATUSES = new Set([
  "vendido",
  "aguardando_entrega",
  "repasse",
  "sold",
]);
const EVENT_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const CONTENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FBP_RE = /^fb\.\d+\.\d+\.[A-Za-z0-9._-]{1,128}$/;
const FBC_RE = /^fb\.\d+\.\d+\.[A-Za-z0-9._-]{1,256}$/;
const CPF_RE = /(?:^|\D)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?:\D|$)/;
const FORMATTED_PHONE_RE = /\(\d{2}\)\s*\d{4,5}[-\s]?\d{4}|\d{4,5}-\d{4}/;
const LONG_DIGITS_RE = /\d{8,}/;
const PLATE_RE = /\b(?:placa\s*:?\s*)?[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/i;
const CHASSIS_RE =
  /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/i;
const SENSITIVE_DOC_RE = /\b(?:placa|chassis?|renavam|cpf)\b/i;
const URL_TEXT_RE = /(?:https?:\/\/|www\.)/i;
const SOLD_LABEL_RE = /\(vendido\)/i;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

const MAX_EVENT_AGE_SEC = 7 * 24 * 60 * 60;
const MAX_FUTURE_SKEW_SEC = 300;
const MAX_VALUE_BRL = 10_000_000;
const MAX_CONTENT_IDS = 20;
const MAX_CONTENT_NAME = 120;
const MAX_SOURCE_URL = 500;
const MAX_USER_AGENT = 512;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS_RE, "").trim();
}

export function isMetaCapiEventName(
  value: unknown,
): value is MetaCapiEventName {
  return typeof value === "string" && EVENT_NAME_SET.has(value);
}

export function getMetaCapiConfig(
  env: Record<string, string | undefined> = process.env,
): MetaCapiConfig | null {
  if (env.E2E_TEST === "1") return null;
  const accessToken = env.META_CAPI_ACCESS_TOKEN?.trim() || "";
  if (!accessToken) return null;
  const pixelId =
    env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ||
    env.NEXT_PUBLIC_FB_PIXEL_ID?.trim() ||
    env.META_PIXEL_ID?.trim() ||
    "";
  if (!/^\d+$/.test(pixelId)) return null;
  const testEventCode = env.META_CAPI_TEST_EVENT_CODE?.trim() || undefined;
  return {
    pixelId,
    accessToken,
    ...(testEventCode ? { testEventCode } : {}),
  };
}

export function buildMetaCapiEndpoint(pixelId: string): string {
  if (!/^\d+$/.test(pixelId)) {
    throw new Error("Pixel ID inválido");
  }
  return `https://graph.facebook.com/${META_CAPI_API_VERSION}/${pixelId}/events`;
}

export function sanitizeMetaCookie(
  value: unknown,
  kind: "fbp" | "fbc",
): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = stripControlChars(value);
  const maxLen = kind === "fbp" ? 200 : 300;
  if (!clean || clean.length > maxLen) return undefined;
  return (kind === "fbp" ? FBP_RE : FBC_RE).test(clean) ? clean : undefined;
}

export function sanitizeMetaEventSourceUrl(
  raw: unknown,
  expectedHost?: string,
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = stripControlChars(raw);
  if (!clean || clean.length > MAX_SOURCE_URL) return undefined;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    if (
      expectedHost &&
      parsed.host.toLowerCase() !== expectedHost.toLowerCase()
    ) {
      return undefined;
    }
    // Preserva só parâmetros de atribuição para não vazar texto livre de busca/formulário.
    const allowedParams = new URLSearchParams();
    for (const key of ALLOWED_SOURCE_PARAMS) {
      const val = stripControlChars(parsed.searchParams.get(key) ?? "").slice(
        0,
        256,
      );
      if (val) allowedParams.set(key, val);
    }
    const qs = allowedParams.toString();
    const result = `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
    return result.length <= MAX_SOURCE_URL ? result : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeContentIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (CONTENT_ID_RE.test(id)) unique.add(id);
    if (unique.size >= MAX_CONTENT_IDS) break;
  }
  return unique.size > 0 ? [...unique] : undefined;
}

export function sanitizeContentName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const collapsed = stripControlChars(value).replace(/\s+/g, " ");
  if (!collapsed || collapsed.length > MAX_CONTENT_NAME) return undefined;
  if (
    collapsed.includes("@") ||
    URL_TEXT_RE.test(collapsed) ||
    CPF_RE.test(collapsed) ||
    FORMATTED_PHONE_RE.test(collapsed) ||
    LONG_DIGITS_RE.test(collapsed) ||
    PLATE_RE.test(collapsed) ||
    CHASSIS_RE.test(collapsed) ||
    SENSITIVE_DOC_RE.test(collapsed)
  ) {
    return undefined;
  }
  return collapsed;
}

function normalizeStatus(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function buildUserData(
  raw: unknown,
  options?: { clientUserAgent?: string; clientIpAddress?: string },
): MetaCapiUserData {
  const userData: MetaCapiUserData = {};
  if (isPlainObject(raw)) {
    const fbp = sanitizeMetaCookie(raw.fbp, "fbp");
    const fbc = sanitizeMetaCookie(raw.fbc, "fbc");
    if (fbp) userData.fbp = fbp;
    if (fbc) userData.fbc = fbc;
  }
  // UA e IP vêm sempre dos headers da requisição no servidor, nunca do JSON do cliente.
  if (typeof options?.clientUserAgent === "string") {
    const ua = stripControlChars(options.clientUserAgent).slice(
      0,
      MAX_USER_AGENT,
    );
    if (ua) userData.client_user_agent = ua;
  }
  if (typeof options?.clientIpAddress === "string") {
    const ip = stripControlChars(options.clientIpAddress);
    if (ip && ip.length <= 64) userData.client_ip_address = ip;
  }
  return userData;
}

/**
 * Valida e monta um evento da Meta Conversions API com lista branca fechada.
 * Bloqueia texto livre de formulário, campos PII extras, preço <= 0 e vendido.
 */
export function buildMetaCapiPayload(
  input: unknown,
  options?: {
    nowMs?: number;
    expectedHost?: string;
    clientUserAgent?: string;
    clientIpAddress?: string;
  },
): MetaCapiEvent | null {
  if (!isPlainObject(input)) return null;
  if (!isMetaCapiEventName(input.event_name)) return null;

  const eventId =
    typeof input.event_id === "string" ? input.event_id.trim() : "";
  if (!EVENT_ID_RE.test(eventId)) return null;

  const nowSec = Math.floor((options?.nowMs ?? Date.now()) / 1000);
  const rawTime = input.event_time;
  let eventTime = nowSec;
  if (typeof rawTime === "number" && Number.isFinite(rawTime)) {
    const candidate = Math.floor(rawTime);
    if (
      candidate >= nowSec - MAX_EVENT_AGE_SEC &&
      candidate <= nowSec + MAX_FUTURE_SKEW_SEC
    ) {
      eventTime = candidate;
    }
  }

  const rawCustom = isPlainObject(input.custom_data)
    ? input.custom_data
    : undefined;
  const contentName = rawCustom
    ? sanitizeContentName(rawCustom.content_name)
    : undefined;
  const rawStatus =
    normalizeStatus(input.status) || normalizeStatus(rawCustom?.status);
  const soldBlocked =
    input.sold === true ||
    rawCustom?.sold === true ||
    BLOCKED_STATUSES.has(rawStatus) ||
    (contentName !== undefined && SOLD_LABEL_RE.test(contentName));

  // Nunca envia ViewContent/AddToCart de veículo vendido ou aguardando entrega.
  if (
    soldBlocked &&
    (input.event_name === "AddToCart" || input.event_name === "ViewContent")
  ) {
    return null;
  }

  const customData: MetaCapiCustomData = {};
  if (rawCustom) {
    const contentIds = soldBlocked
      ? undefined
      : sanitizeContentIds(rawCustom.content_ids);
    if (contentIds) {
      customData.content_ids = contentIds;
      customData.content_type = META_CAPI_CONTENT_TYPE;
    } else if (rawCustom.content_type === META_CAPI_CONTENT_TYPE) {
      customData.content_type = META_CAPI_CONTENT_TYPE;
    }

    if (contentName) {
      customData.content_name = contentName;
    }

    const currencyAllowed =
      rawCustom.currency === undefined || rawCustom.currency === "BRL";
    if (
      !soldBlocked &&
      currencyAllowed &&
      typeof rawCustom.value === "number" &&
      Number.isFinite(rawCustom.value) &&
      rawCustom.value > 0 &&
      rawCustom.value <= MAX_VALUE_BRL
    ) {
      customData.value = Math.round(rawCustom.value * 100) / 100;
      customData.currency = "BRL";
    }
  }

  const eventSourceUrl = sanitizeMetaEventSourceUrl(
    input.event_source_url,
    options?.expectedHost,
  );
  const userData = buildUserData(input.user_data, {
    clientUserAgent: options?.clientUserAgent,
    clientIpAddress: options?.clientIpAddress,
  });

  return {
    event_name: input.event_name,
    event_id: eventId,
    event_time: eventTime,
    ...(eventSourceUrl ? { event_source_url: eventSourceUrl } : {}),
    action_source: "website",
    user_data: userData,
    ...(Object.keys(customData).length > 0 ? { custom_data: customData } : {}),
  };
}

export function buildMetaCapiRequestBody(
  event: MetaCapiEvent,
  config: MetaCapiConfig,
) {
  return {
    data: [event],
    access_token: config.accessToken,
    ...(config.testEventCode ? { test_event_code: config.testEventCode } : {}),
  };
}

/**
 * Envia o evento para a Graph API com timeout curto.
 * Nunca lança exceção, nunca roda em E2E_TEST=1 e nunca expõe token/PII.
 */
export async function sendMetaCapiEvent(
  event: MetaCapiEvent,
  options?: {
    config?: MetaCapiConfig | null;
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<MetaCapiSendResult> {
  try {
    const env = options?.env ?? process.env;
    if (env.E2E_TEST === "1") {
      return { ok: false, skipped: true, reason: "e2e_test" };
    }
    const config =
      options?.config !== undefined ? options.config : getMetaCapiConfig(env);
    if (!config) {
      return { ok: false, skipped: true, reason: "not_configured" };
    }

    const endpoint = buildMetaCapiEndpoint(config.pixelId);
    const timeoutMs = options?.timeoutMs ?? META_CAPI_TIMEOUT_MS;
    const fetchImpl = options?.fetchImpl ?? fetch;

    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildMetaCapiRequestBody(event, config)),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        ok: false,
        skipped: false,
        status: response.status,
        reason: "http_error",
      };
    }

    return { ok: true, skipped: false, status: response.status };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const reason =
      name === "TimeoutError" || name === "AbortError"
        ? "timeout"
        : "network_error";
    return { ok: false, skipped: false, reason };
  }
}

export function getRequestHost(request: Request): string {
  const headerHost = request.headers.get("host")?.trim();
  if (headerHost) return headerHost.toLowerCase();
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Mesma origem seguindo o padrão de `#590` (`hasTrustedMutationOrigin`),
 * aceitando `Referer` equivalente quando navegadores omitem `Origin`.
 */
export function isTrustedMetaEventOrigin(request: Request): boolean {
  try {
    const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
    if (fetchSite === "cross-site") return false;

    const origin = request.headers.get("origin");
    if (origin !== null) {
      return hasTrustedMutationOrigin(request);
    }

    const referer = request.headers.get("referer");
    if (!referer) return false;
    const expectedHost = getRequestHost(request);
    if (!expectedHost) return false;
    const parsed = new URL(referer);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.host.toLowerCase() === expectedHost
    );
  } catch {
    return false;
  }
}

export async function readBoundedBody(
  request: Request,
  maxBytes = META_CAPI_MAX_BODY_BYTES,
): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export type MetaEventsPostDeps = {
  env?: Record<string, string | undefined>;
  getConfig?: () => MetaCapiConfig | null;
  checkLimit?: (ip: string) => RateLimitResult | Promise<RateLimitResult>;
  sendEvent?: (
    event: MetaCapiEvent,
    config: MetaCapiConfig,
  ) => Promise<MetaCapiSendResult>;
  nowMs?: () => number;
  warn?: (message: string, meta: Record<string, string | number | undefined>) => void;
};

export async function handleMetaEventsPost(
  request: Request,
  deps: MetaEventsPostDeps = {},
): Promise<NextResponse> {
  if (!isTrustedMetaEventOrigin(request)) {
    return NextResponse.json(
      { error: "Origem inválida." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const ip = clientIp(request.headers);
  if (ip) {
    const checkLimit =
      deps.checkLimit ??
      ((rawIp: string) => checkRateLimit(`meta-capi:${rawIp}`, META_CAPI_RATE_LIMIT));
    const limited = await checkLimit(ip);
    if (!limited.ok) {
      return NextResponse.json(
        { error: "Limite atingido." },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(Math.max(1, limited.retryAfterSec ?? 60)),
          },
        },
      );
    }
  }

  if (Number(request.headers.get("content-length")) > META_CAPI_MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Corpo muito grande." },
      { status: 413, headers: NO_STORE_HEADERS },
    );
  }

  let parsedBody: unknown;
  try {
    const rawText = await readBoundedBody(request, META_CAPI_MAX_BODY_BYTES);
    if (rawText === null) {
      return NextResponse.json(
        { error: "Corpo muito grande." },
        { status: 413, headers: NO_STORE_HEADERS },
      );
    }
    if (!rawText.trim()) {
      return NextResponse.json(
        { error: "Payload inválido." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    parsedBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: "JSON inválido." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const event = buildMetaCapiPayload(parsedBody, {
    nowMs: deps.nowMs?.(),
    expectedHost: getRequestHost(request) || undefined,
    clientUserAgent: request.headers.get("user-agent") ?? undefined,
    clientIpAddress: ip ?? undefined,
  });

  if (!event) {
    return NextResponse.json(
      { error: "Evento inválido." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const env = deps.env ?? process.env;
  const config = deps.getConfig ? deps.getConfig() : getMetaCapiConfig(env);
  if (!config || env.E2E_TEST === "1") {
    return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
  }

  const result = deps.sendEvent
    ? await deps.sendEvent(event, config)
    : await sendMetaCapiEvent(event, { config, env });

  if (!result.ok && !result.skipped) {
    const warn = deps.warn ?? ((msg, meta) => console.warn(msg, meta));
    warn("[meta-capi] envio não confirmado", {
      event: event.event_name,
      status: result.status,
      reason: result.reason,
    });
  }

  return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
}
