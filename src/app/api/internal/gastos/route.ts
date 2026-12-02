/**
 * Endpoint interno do Claw para lançamento idempotente de gastos de veículo com comprovante.
 *
 * Referências técnicas adotadas:
 * - OWASP File Upload Cheat Sheet (magic bytes, limite de tamanho, renomeação, storage fora do webroot):
 *   https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html
 * - Idempotency-Key (IETF draft & Stripe; aqui reuso com payload divergente devolve 409):
 *   https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/
 *   https://docs.stripe.com/api/idempotent_requests
 * - Supabase Storage (bucket privado, service role, signed upload URLs):
 *   https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl
 *   https://supabase.com/docs/guides/storage/uploads/file-limits
 * - Next.js Route Handlers (`request.formData()`) e limite de 4,5 MB em Vercel Functions
 *   (para arquivos entre ~4 MB e 12 MB, usar fluxo em 2 passos via POST /api/internal/gastos/upload):
 *   https://nextjs.org/docs/app/building-your-application/routing/route-handlers
 *   https://vercel.com/docs/functions/limitations
 * - Comparação em tempo constante (`crypto.timingSafeEqual`):
 *   https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b
 */
import { NextResponse } from "next/server";
import { revalidateAdminVehicle } from "@/lib/admin-revalidate";
import { clientIp } from "@/lib/client-ip";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawGastosAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";
import {
  ClawGastosConflictError,
  ClawGastosInputError,
  ClawGastosNotFoundError,
  ClawGastosUnavailableError,
  MAX_MULTIPART_REQUEST_BYTES,
  MAX_RECEIPT_BYTES,
  createClawVehicleCost,
} from "@/lib/internal-claw-gastos";
import { checkClawGastosRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

function revalidateVehicleSafely(vehicleId: string) {
  try {
    revalidateAdminVehicle(vehicleId);
  } catch {
    // Em testes unitários fora do runtime do Next, a revalidação não está montada.
  }
}

function parseContentLength(request: Request): number | null {
  const raw = request.headers.get("content-length");
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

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

  const contentLength = parseContentLength(request);
  if (contentLength !== null && contentLength > MAX_MULTIPART_REQUEST_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Comprovante excede o limite de 12 MB." },
      { status: 413, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

  let vehicleId: unknown;
  let kind: unknown;
  let amount: unknown;
  let incurredAt: unknown;
  let description: unknown;
  let receiptRef: unknown;
  let receiptName: unknown;
  let receipt: { bytes: Uint8Array; name?: string | null } | null = null;

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, error: "Corpo multipart/form-data inválido." },
        { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }

    vehicleId = formData.get("vehicleId");
    kind = formData.get("kind");
    amount = formData.get("amount");
    incurredAt = formData.get("incurredAt");
    description = formData.get("description") ?? "";
    receiptRef = formData.get("receiptRef") ?? "";
    receiptName = formData.get("receiptName") ?? undefined;

    const receiptEntry = formData.get("receipt");
    if (receiptEntry !== null && receiptEntry !== "") {
      if (!(receiptEntry instanceof Blob)) {
        return NextResponse.json(
          { ok: false, error: 'Campo "receipt" deve ser um arquivo.' },
          { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
        );
      }
      if (receiptEntry.size > MAX_RECEIPT_BYTES) {
        return NextResponse.json(
          { ok: false, error: "Comprovante excede o limite de 12 MB." },
          { status: 413, headers: INTERNAL_NO_STORE_HEADERS },
        );
      }
      const bytes = new Uint8Array(await receiptEntry.arrayBuffer());
      receipt = {
        bytes,
        name: receiptEntry instanceof File ? receiptEntry.name : undefined,
      };
    }
  } else if (contentType.includes("application/json")) {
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
    vehicleId = body.vehicleId;
    kind = body.kind;
    amount = body.amount;
    incurredAt = body.incurredAt;
    description = body.description ?? "";
    receiptRef = body.receiptRef ?? "";
    receiptName = body.receiptName;
  } else {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Envie os dados como multipart/form-data (ou application/json com receiptRef).",
      },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  try {
    const result = await createClawVehicleCost({
      idempotencyKey,
      vehicleId,
      kind,
      amount,
      incurredAt,
      description,
      receipt,
      receiptRef,
      receiptName,
    });

    if (!result.duplicate && typeof vehicleId === "string") {
      revalidateVehicleSafely(vehicleId.trim());
    }

    return NextResponse.json(
      {
        ok: true,
        costId: result.costId,
        ...(result.receiptUrl ? { receiptUrl: result.receiptUrl } : {}),
        duplicate: result.duplicate,
      },
      {
        status: result.duplicate ? 200 : 201,
        headers: INTERNAL_NO_STORE_HEADERS,
      },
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
    if (error instanceof ClawGastosConflictError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 409, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof ClawGastosUnavailableError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/gastos] erro_gravacao");
    return NextResponse.json(
      { ok: false, error: "Não foi possível registrar o gasto." },
      { status: 500, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
