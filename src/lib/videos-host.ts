export const DEFAULT_VIDEOS_APP_HOST = "videos.suagaragem.net";
export const LOCAL_VIDEOS_APP_HOST = "videos.localhost";

/**
 * Hosts cujo rewrite interno (`/`, `/login`, `/manifest.webmanifest`, ícones)
 * é executado em `beforeFiles` (`next.config.mjs`), após autenticação e bloqueio
 * em `src/proxy.ts`. Evita que o Next.js transforme `NextResponse.rewrite` em
 * proxy HTTP loopback quando o servidor faz bind em `127.0.0.1`/`0.0.0.0`/`::1`.
 */
export const VIDEOS_BEFORE_FILES_HOSTS: readonly string[] = [
  DEFAULT_VIDEOS_APP_HOST,
  LOCAL_VIDEOS_APP_HOST,
];

export const VIDEOS_BEFORE_FILES_REWRITES: ReadonlyArray<{
  source: string;
  destination: string;
}> = [
  { source: "/", destination: "/videos-app" },
  { source: "/login", destination: "/videos-app/login" },
  {
    source: "/manifest.webmanifest",
    destination: "/videos-app/manifest.webmanifest",
  },
  {
    source: "/apple-touch-icon.png",
    destination: "/videos-icons/apple-touch-icon.png",
  },
  { source: "/favicon.png", destination: "/videos-icons/icon-192.png" },
  { source: "/favicon.ico", destination: "/videos-icons/icon-192.png" },
];

export function isVideosBeforeFilesHost(
  hostHeader: string | null | undefined,
): boolean {
  const { hostname } = parseHostHeader(hostHeader);
  return VIDEOS_BEFORE_FILES_HOSTS.includes(hostname);
}

/**
 * Host local reservado para testes de subdomínio (`videos.localhost`).
 * Quando não estiver habilitado em `VIDEOS_APP_HOSTS`, o proxy deve bloqueá-lo
 * com 404 antes que qualquer regra `beforeFiles` de `next.config.mjs` seja avaliada.
 */
export function isReservedLocalVideosHost(
  hostHeader: string | null | undefined,
): boolean {
  const { hostname } = parseHostHeader(hostHeader);
  return hostname === LOCAL_VIDEOS_APP_HOST;
}

const ALLOWED_BRANDING_PATHS = new Set([
  "/branding/logo-wordmark.webp",
  "/branding/logo-wordmark-180.webp",
  "/branding/logo-wordmark-320.webp",
  "/branding/logo-wordmark-480.webp",
  "/branding/logo-wordmark-640.webp",
]);

/** Extrai host (com porta opcional) e hostname (sem porta) em minúsculas. */
export function parseHostHeader(raw: string | null | undefined): {
  host: string;
  hostname: string;
} {
  if (!raw) return { host: "", hostname: "" };
  const first = raw.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first) return { host: "", hostname: "" };
  // IPv6 entre colchetes: [::1]:3000
  if (first.startsWith("[")) {
    const closeIdx = first.indexOf("]");
    if (closeIdx > 0) {
      return { host: first, hostname: first.slice(0, closeIdx + 1) };
    }
    return { host: first, hostname: first };
  }
  const colonIdx = first.lastIndexOf(":");
  const hostname = colonIdx > -1 ? first.slice(0, colonIdx) : first;
  return { host: first, hostname };
}

export function getVideosAppHosts(
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const hosts = new Set<string>([DEFAULT_VIDEOS_APP_HOST]);
  const extra = env.VIDEOS_APP_HOSTS ?? "";
  for (const part of extra.split(",")) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    hosts.add(trimmed);
  }
  return hosts;
}

export function isVideosAppHost(
  hostHeader: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const { host, hostname } = parseHostHeader(hostHeader);
  if (!host) return false;
  const allowed = getVideosAppHosts(env);
  return allowed.has(host) || allowed.has(hostname);
}

export function resolveRequestHost(
  headers: Pick<Headers, "get">,
  fallbackUrl?: string,
): string {
  const host = headers.get("host")?.trim();
  if (host) return host;
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  if (fallbackUrl) {
    try {
      return new URL(fallbackUrl).host;
    } catch {
      return "";
    }
  }
  return "";
}

/** Rotas internas que nunca podem ser expostas no host principal. */
export function isInternalVideosPath(pathname: string): boolean {
  return (
    pathname === "/videos-app" ||
    pathname.startsWith("/videos-app/") ||
    pathname === "/api/videos" ||
    pathname.startsWith("/api/videos/")
  );
}

export type VideosHostRouteAction =
  | { type: "rewrite"; destination: string; requiresAuth: boolean }
  | { type: "next"; requiresAuth: boolean; isApi: boolean }
  | { type: "not-found"; isApi: boolean };

/**
 * Decide o roteamento no host exclusivo de vídeos (videos.suagaragem.net).
 * Apenas tela principal, login, APIs de vídeo, manifest, ícones, SW próprio
 * e assets estáticos do Next são permitidos; qualquer outro caminho vira 404.
 */
export function resolveVideosHostAction(pathname: string): VideosHostRouteAction {
  const clean = pathname !== "/" && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;

  if (clean === "/") {
    return { type: "rewrite", destination: "/videos-app", requiresAuth: true };
  }

  if (clean === "/login") {
    return {
      type: "rewrite",
      destination: "/videos-app/login",
      requiresAuth: false,
    };
  }

  if (clean === "/manifest.webmanifest") {
    return {
      type: "rewrite",
      destination: "/videos-app/manifest.webmanifest",
      requiresAuth: false,
    };
  }

  if (clean === "/apple-touch-icon.png") {
    return {
      type: "rewrite",
      destination: "/videos-icons/apple-touch-icon.png",
      requiresAuth: false,
    };
  }

  if (clean === "/favicon.png" || clean === "/favicon.ico") {
    return {
      type: "rewrite",
      destination: "/videos-icons/icon-192.png",
      requiresAuth: false,
    };
  }

  if (clean === "/videos-sw.js") {
    return { type: "next", requiresAuth: false, isApi: false };
  }

  if (
    clean.startsWith("/videos-icons/") &&
    !clean.includes("..") &&
    /^\/videos-icons\/[a-z0-9._-]+$/i.test(clean)
  ) {
    return { type: "next", requiresAuth: false, isApi: false };
  }

  if (ALLOWED_BRANDING_PATHS.has(clean)) {
    return { type: "next", requiresAuth: false, isApi: false };
  }

  if (clean.startsWith("/_next/")) {
    return { type: "next", requiresAuth: false, isApi: false };
  }

  if (clean.startsWith("/api/videos/")) {
    const isAuthPublic =
      clean === "/api/videos/auth/login" ||
      clean === "/api/videos/auth/logout";
    return { type: "next", requiresAuth: !isAuthPublic, isApi: true };
  }

  return { type: "not-found", isApi: clean.startsWith("/api/") };
}
