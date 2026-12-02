/**
 * Passo 1 do upload em 2 passos para comprovantes maiores que ~4 MB (até 12 MB):
 * gera URL assinada de upload direto ao bucket privado `documentos` do Supabase Storage,
 * contornando o limite de 4,5 MB do corpo de requisições em Vercel Functions.
 *
 * Referências:
 * - https://vercel.com/docs/functions/limitations
 * - https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl
 * - https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
 */
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawGastosAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";
import {
  ClawGastosInputError,
  ClawGastosNotFoundError,
  ClawGastosUnavailableError,
  createClawSignedReceiptUpload,
} from "@/lib/internal-claw-gastos";
import { checkClawGastosRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const ip = clientIp(request.headers) ?? "unknown";
  const limit = await checkClawGastosRateLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: "Muitas tentativas. Aguarde antes de tentar novamente." },
      {
        status: 429,
        headers: {
          ...INTERNAL_NO_STORE_HEADERS,
          "Retry-After": String(limit.retryAfterSec ?? 60),
        },
      },
    );
  }

  if (!hasValidClawGastosAuth(request)) {
    return internalUnauthorizedResponse();
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "JSON inválido." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { ok: false, error: "Corpo JSON inválido." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  const body = rawBody as Record<string, unknown>;
  try {
    const result = await createClawSignedReceiptUpload({
      vehicleId: body.vehicleId,
      type: body.type,
      size: body.size,
      name: body.name,
    });
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: INTERNAL_NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof ClawGastosInputError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof ClawGastosNotFoundError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 404, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof ClawGastosUnavailableError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/gastos/upload] erro_assinatura");
    return NextResponse.json(
      { ok: false, error: "Não foi possível preparar o upload." },
      { status: 500, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
