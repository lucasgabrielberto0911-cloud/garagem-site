import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { ADMIN_NEW_LEADS_TAG } from "@/lib/admin-cache";
import { expireAdminData } from "@/lib/admin-revalidate";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawBearerAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";
import {
  WhatsAppClawInputError,
  upsertWhatsAppClawLead,
} from "@/lib/whatsapp-claw-lead";

function revalidateAdminLeadsCache() {
  try {
    revalidateTag(ADMIN_NEW_LEADS_TAG, { expire: 0 });
    expireAdminData();
    revalidatePath("/admin/leads");
    revalidatePath("/admin");
  } catch {
    // Em testes unitários fora do runtime do Next, a revalidação não está montada.
  }
}

export async function POST(request: Request) {
  if (!hasValidClawBearerAuth(request)) {
    return internalUnauthorizedResponse();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "JSON inválido." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  try {
    const result = await upsertWhatsAppClawLead(body);
    revalidateAdminLeadsCache();
    return NextResponse.json(result, {
      status: result.created ? 201 : 200,
      headers: INTERNAL_NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof WhatsAppClawInputError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/leads/whatsapp] falha ao registrar lead.");
    return NextResponse.json(
      { ok: false, error: "Não foi possível registrar o lead." },
      { status: 500, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
