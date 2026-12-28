import { isVideosAppHost } from "@/lib/videos-host";

/** Usa o Host recebido: o URL interno pode ser localhost atrás do proxy. */
export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const source = new URL(origin);
    return (
      ["http:", "https:"].includes(source.protocol) &&
      source.host === (request.headers.get("host") || new URL(request.url).host)
    );
  } catch {
    return false;
  }
}

export function hasTrustedMutationOrigin(request: Request) {
  return Boolean(request.headers.get("origin") && isSameOriginRequest(request));
}

/**
 * Exige Origin confiável, same-origin com o Host e pertencente ao subdomínio
 * do app de vídeos (videos.suagaragem.net ou VIDEOS_APP_HOSTS). Não afrouxa o admin.
 */
export function getTrustedVideosOrigin(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const origin = request.headers.get("origin");
  if (!origin || !isSameOriginRequest(request)) return null;
  try {
    const source = new URL(origin);
    if (!["http:", "https:"].includes(source.protocol)) return null;
    if (!isVideosAppHost(source.host, env)) return null;
    return source.origin;
  } catch {
    return null;
  }
}

export function hasTrustedVideosOrigin(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return getTrustedVideosOrigin(request, env) !== null;
}
