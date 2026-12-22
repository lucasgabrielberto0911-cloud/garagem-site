import { createHash } from "node:crypto";
import {
  META_CAPI_RATE_LIMIT,
  handleMetaEventsPost,
} from "@/lib/meta-capi";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function checkMetaEventsIpLimit(ip: string) {
  // Evita manter IP em texto puro no mapa em memória e dispensa consulta ao banco.
  const key = createHash("sha256").update(`meta-capi:${ip}`).digest("hex");
  return checkRateLimit(`meta-capi:${key}`, META_CAPI_RATE_LIMIT);
}

/**
 * Espelho server-side da Meta Conversions API (CAPI).
 * Sem META_CAPI_ACCESS_TOKEN (ou com E2E_TEST=1), responde 204 silencioso.
 */
export function POST(request: Request) {
  return handleMetaEventsPost(request, {
    checkLimit: checkMetaEventsIpLimit,
  });
}
