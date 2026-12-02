import { createHash, timingSafeEqual } from "node:crypto";

export const INTERNAL_NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

/**
 * Compara dois segredos em tempo constante usando SHA-256 (32 bytes fixos) +
 * `crypto.timingSafeEqual`, evitando vazamento de conteúdo ou tamanho por timing.
 * Ref.: https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b
 */
function constantTimeTokenMatch(expected: string, received: string): boolean {
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const receivedDigest = createHash("sha256").update(received, "utf8").digest();
  return timingSafeEqual(expectedDigest, receivedDigest);
}

/**
 * Autenticação Bearer de APIs internas do Claw para uma variável de ambiente específica.
 * Sem segredo configurado, sempre recusa (401). Nunca usa `NEXT_PUBLIC_*` nem registra o valor.
 */
export function hasValidClawBearerAuthFor(
  request: Request,
  envName: string,
): boolean {
  const secret = process.env[envName]?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return false;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return false;
  return constantTimeTokenMatch(secret, token);
}

/**
 * Autenticação das APIs internas de leads/áudio/estoque do Claw (`CLAW_LEADS_SECRET`).
 */
export function hasValidClawBearerAuth(request: Request): boolean {
  return hasValidClawBearerAuthFor(request, "CLAW_LEADS_SECRET");
}

/**
 * Autenticação dedicada e de menor privilégio para a API interna de gastos (`CLAW_GASTOS_TOKEN`).
 */
export function hasValidClawGastosAuth(request: Request): boolean {
  return hasValidClawBearerAuthFor(request, "CLAW_GASTOS_TOKEN");
}

export function internalUnauthorizedResponse(): Response {
  return new Response(null, { status: 401, headers: INTERNAL_NO_STORE_HEADERS });
}
