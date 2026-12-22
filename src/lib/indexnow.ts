export type IndexNowPayload = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEXNOW_KEY_PATH = "/indexnow-key.txt";
export const INDEXNOW_MAX_URLS = 100;
const INDEXNOW_TIMEOUT_MS = 3000;
const INDEXNOW_KEY_REGEX = /^[a-zA-Z0-9-]{8,128}$/;

export function isValidIndexNowKey(key: string | undefined | null): key is string {
  const trimmed = key?.trim() ?? "";
  return INDEXNOW_KEY_REGEX.test(trimmed);
}

export function getConfiguredIndexNowKey(): string | null {
  const raw = process.env.INDEXNOW_KEY?.trim();
  return isValidIndexNowKey(raw) ? raw : null;
}

function isLocalHostname(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname.endsWith(".local")
  );
}

function isIndexablePublicPath(pathname: string) {
  return (
    pathname !== "/admin" &&
    !pathname.startsWith("/admin/") &&
    pathname !== "/api" &&
    !pathname.startsWith("/api/") &&
    pathname !== "/atalho" &&
    !pathname.startsWith("/atalho/")
  );
}

export function buildIndexNowPayload(
  paths: readonly string[],
  key: string,
  siteUrl = "https://www.suagaragem.net",
): IndexNowPayload | null {
  if (!isValidIndexNowKey(key)) return null;
  let base: URL;
  try {
    base = new URL(siteUrl);
  } catch {
    return null;
  }
  if (base.protocol !== "https:" && base.protocol !== "http:") return null;
  const originUrl = new URL(base.toString());
  if (originUrl.protocol === "http:" && !isLocalHostname(originUrl.hostname)) {
    originUrl.protocol = "https:";
  }

  const seen = new Set<string>();
  const urlList: string[] = [];
  for (const raw of paths) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    let resolved: URL;
    try {
      resolved = new URL(trimmed, originUrl);
    } catch {
      continue;
    }
    if (resolved.host !== originUrl.host) continue;
    if (!isIndexablePublicPath(resolved.pathname)) continue;
    resolved.protocol = originUrl.protocol;
    resolved.hash = "";
    const href = resolved.toString();
    if (seen.has(href)) continue;
    seen.add(href);
    urlList.push(href);
    if (urlList.length >= INDEXNOW_MAX_URLS) break;
  }

  if (urlList.length === 0) return null;
  return {
    host: originUrl.host,
    key: key.trim(),
    keyLocation: new URL(INDEXNOW_KEY_PATH, originUrl).toString(),
    urlList,
  };
}

export async function submitIndexNowUrls(
  paths: readonly string[],
  fetchImpl: typeof fetch = fetch,
  options?: { siteUrl?: string },
): Promise<boolean> {
  if (process.env.NODE_ENV !== "production" || process.env.E2E_TEST === "1") {
    return false;
  }
  const key = getConfiguredIndexNowKey();
  if (!key) return false;
  const payload = buildIndexNowPayload(paths, key, options?.siteUrl);
  if (!payload) return false;
  const hostname = payload.host.split(":")[0]?.toLowerCase() ?? "";
  if (isLocalHostname(hostname)) return false;

  try {
    const response = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(INDEXNOW_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`[indexnow] envio falhou com status ${response.status}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[indexnow] envio não concluído:", error);
    return false;
  }
}
