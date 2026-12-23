import { NextResponse } from "next/server";
import { hasTrustedVideosOrigin } from "@/lib/admin-request-origin";
import { getVideosSession } from "@/lib/videos-auth";
import {
  DriveApiError,
  createDriveLoteFolder,
  isVideosDriveConfigured,
} from "@/lib/videos-drive";
import { buildLoteFolderName, sanitizeLoteDescription } from "@/lib/videos-lote";

export async function POST(request: Request) {
  if (!hasTrustedVideosOrigin(request)) {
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

  const body = await request.json().catch(() => null);
  const descricao = sanitizeLoteDescription(
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).descricao
      : null,
  );
  if (!descricao) {
    return NextResponse.json(
      { error: "Informe uma descrição para o lote (entre 2 e 120 caracteres)." },
      { status: 400 },
    );
  }

  try {
    const now = new Date();
    const folderName = buildLoteFolderName(descricao, now);
    const folder = await createDriveLoteFolder({ name: folderName });
    return NextResponse.json({
      loteId: folder.id,
      nome: folder.name,
      descricao,
      criadoEm: now.toISOString(),
    });
  } catch (error) {
    if (error instanceof DriveApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[videos/lotes] erro:", error);
    return NextResponse.json(
      { error: "Não foi possível criar a pasta do lote agora." },
      { status: 502 },
    );
  }
}
