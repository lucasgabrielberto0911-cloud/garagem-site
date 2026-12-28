import { NextResponse } from "next/server";
import { getTrustedVideosOrigin } from "@/lib/admin-request-origin";
import { getVideosSession } from "@/lib/videos-auth";
import {
  DriveApiError,
  assertDriveLoteFolder,
  createDriveResumableSession,
  isVideosDriveConfigured,
} from "@/lib/videos-drive";
import {
  isValidDriveId,
  sanitizeVideoFilename,
  sanitizeVideoMimeType,
  validateVideoFileSize,
} from "@/lib/videos-lote";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const origin = getTrustedVideosOrigin(request);
  if (!origin) {
    return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  }

  const session = await getVideosSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  if (!isVideosDriveConfigured()) {
    return NextResponse.json(
      {
        error: "Configuração do Google Drive pendente no servidor.",
        code: "DRIVE_NOT_CONFIGURED",
      },
      { status: 503 },
    );
  }

  const { id } = await context.params;
  if (!isValidDriveId(id)) {
    return NextResponse.json({ error: "Lote inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Dados do arquivo inválidos." },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const nome = sanitizeVideoFilename(record.nome);
  const tamanho = validateVideoFileSize(record.tamanho);
  const mimeType = sanitizeVideoMimeType(record.mimeType);

  if (!nome || tamanho === null) {
    return NextResponse.json(
      { error: "Informe nome válido e tamanho positivo para o vídeo." },
      { status: 400 },
    );
  }

  try {
    await assertDriveLoteFolder({ loteId: id });
    const sessionUrl = await createDriveResumableSession({
      loteId: id,
      nome,
      tamanho,
      mimeType,
      origin,
    });
    return NextResponse.json({ sessionUrl, nome });
  } catch (error) {
    if (error instanceof DriveApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[videos/sessoes] erro:", error);
    return NextResponse.json(
      { error: "Não foi possível iniciar o envio deste arquivo." },
      { status: 502 },
    );
  }
}
