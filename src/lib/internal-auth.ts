import { timingSafeEqual } from "node:crypto";

export const INTERNAL_NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

/**
 * Autenticação de APIs internas do Claw (`Authorization: Bearer ${CLAW_LEADS_SECRET}`).
 * Sem segredo configurado, sempre recusa (401). Nunca usa `NEXT_PUBLIC_*` nem registra o valor.
 */
export function hasValidClawBearerAuth(request: Request): boolean {
  const secret = process.env.CLAW_LEADS_SECRET?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return false;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return false;
  const expectedBuf = Buffer.from(secret, "utf8");
  const receivedBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
}

export function internalUnauthorizedResponse(): Response {
  return new Response(null, { status: 401, headers: INTERNAL_NO_STORE_HEADERS });
}
