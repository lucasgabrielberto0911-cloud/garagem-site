function hasAllowedFetchSite(request: Request, strict: boolean) {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (!fetchSite) return true;
  return strict
    ? fetchSite === "same-origin"
    : fetchSite === "same-origin" || fetchSite === "none";
}

/** Usa o Host recebido: o URL interno pode ser localhost atrás do proxy. */
export function isSameOriginRequest(request: Request) {
  if (!hasAllowedFetchSite(request, false)) return false;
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
  return Boolean(
    hasAllowedFetchSite(request, true) &&
      request.headers.get("origin") &&
      isSameOriginRequest(request),
  );
}
