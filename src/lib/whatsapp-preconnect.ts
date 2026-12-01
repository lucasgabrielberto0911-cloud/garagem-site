/**
 * Preconnect sob demanda para o WhatsApp (wa.me e hosts oficiais *.whatsapp.com).
 *
 * Não roda no carregamento da página nem no layout: conexões ociosas caem em ~10 s
 * e disputam o LCP (https://web.dev/articles/preconnect-and-dns-prefetch).
 * A conexão nasce na primeira intenção de uso (pointerdown, touchstart, mouseenter ou focus),
 * uma única vez por origem na página.
 */

export interface PreconnectLinkElement {
  rel: string;
  href: string;
}

export interface PreconnectHead<
  L extends PreconnectLinkElement = PreconnectLinkElement,
> {
  appendChild(node: L): unknown;
  querySelector?(selector: string): unknown;
}

export interface PreconnectDocument<
  L extends PreconnectLinkElement = PreconnectLinkElement,
> {
  head: PreconnectHead<L> | null;
  createElement(tagName: "link"): L;
}

const preconnectedByDocument = new WeakMap<object, Set<string>>();

function isWhatsAppHostname(hostname: string): boolean {
  return (
    hostname === "wa.me" ||
    hostname.endsWith(".wa.me") ||
    hostname === "whatsapp.com" ||
    hostname.endsWith(".whatsapp.com")
  );
}

/**
 * Extrai a origem HTTPS do link se apontar para um host oficial do WhatsApp
 * (normalmente `https://wa.me` ou `https://api.whatsapp.com`, `https://web.whatsapp.com`, etc.).
 */
export function resolveWhatsAppPreconnectOrigin(
  href: string | null | undefined,
): string | null {
  if (!href) return null;
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (!isWhatsAppHostname(parsed.hostname)) return null;
  return parsed.origin;
}

function hasExistingPreconnect<L extends PreconnectLinkElement>(
  head: PreconnectHead<L>,
  origin: string,
): boolean {
  if (typeof head.querySelector !== "function") return false;
  return Boolean(
    head.querySelector(`link[rel="preconnect"][href="${origin}"]`) ||
      head.querySelector(`link[rel="preconnect"][href="${origin}/"]`),
  );
}

function preconnectInDocument<L extends PreconnectLinkElement>(
  href: string | null | undefined,
  doc: PreconnectDocument<L>,
): boolean {
  const origin = resolveWhatsAppPreconnectOrigin(href);
  if (!origin || !doc.head || typeof doc.createElement !== "function") {
    return false;
  }

  let seen = preconnectedByDocument.get(doc);
  if (!seen) {
    seen = new Set<string>();
    preconnectedByDocument.set(doc, seen);
  }
  if (seen.has(origin)) return false;

  if (hasExistingPreconnect(doc.head, origin)) {
    seen.add(origin);
    return false;
  }

  const link = doc.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  doc.head.appendChild(link);
  seen.add(origin);
  return true;
}

/**
 * Injeta `<link rel="preconnect" href="...">` uma única vez por origem no `<head>`.
 * Retorna `true` se criou o `<link>`, ou `false` se já existia, se a URL não é
 * WhatsApp HTTPS ou se não há `document` (SSR).
 */
export function preconnectWhatsAppHref<
  L extends PreconnectLinkElement = PreconnectLinkElement,
>(
  href: string | null | undefined,
  doc?: PreconnectDocument<L>,
): boolean {
  if (doc !== undefined) {
    return preconnectInDocument(href, doc);
  }
  if (typeof document !== "undefined") {
    return preconnectInDocument<HTMLLinkElement>(href, document);
  }
  return false;
}

/**
 * Handlers de intenção de clique/toque/teclado para links `<a>` de WhatsApp.
 * Nunca dispara na montagem ou no SSR — apenas no primeiro `pointerdown`,
 * `touchstart`, `mouseenter` ou `focus`.
 */
export function whatsappPreconnectHandlers(href: string) {
  const trigger = (event?: { currentTarget?: { href?: string } | null }) => {
    const liveHref = event?.currentTarget?.href;
    preconnectWhatsAppHref(liveHref || href);
  };
  return {
    onPointerDown: trigger,
    onTouchStart: trigger,
    onMouseEnter: trigger,
    onFocus: trigger,
  };
}
