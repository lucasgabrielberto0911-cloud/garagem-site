import { NextResponse } from "next/server";
import { hasTrustedVideosOrigin } from "@/lib/admin-request-origin";
import { getVideosSession } from "@/lib/videos-auth";
import {
  DriveApiError,
  assertDriveLoteFolder,
  isVideosDriveConfigured,
  listDriveLoteFiles,
  upsertDriveManifestFile,
} from "@/lib/videos-drive";
import { isValidDriveId, sanitizeLoteDescription } from "@/lib/videos-lote";
import {
  buildLoteManifest,
  dispatchLoteWebhook,
  type ClientFileReport,
} from "@/lib/videos-manifest";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;
  if (!isValidDriveId(id)) {
    return NextResponse.json({ error: "Lote inválido." }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const record =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};

  try {
    const folder = await assertDriveLoteFolder({ loteId: id });
    const driveFiles = await listDriveLoteFiles({ loteId: id });
    const existingManifest = driveFiles.find(
      (file) => file.name.toLowerCase() === "manifest.json",
    );

    const descricao =
      sanitizeLoteDescription(record.descricao) ?? folder.name;
    const criadoEm =
      typeof record.criadoEm === "string" ? record.criadoEm : undefined;
    const esperados =
      typeof record.esperados === "number" ? record.esperados : undefined;
    const clientFiles = Array.isArray(record.arquivos)
      ? (record.arquivos as ClientFileReport[])
      : [];

    const manifest = buildLoteManifest({
      loteId: folder.id,
      nome: folder.name,
      descricao,
      criadoEm,
      driveFiles,
      clientFiles,
      esperados,
    });

    const manifestFileId = await upsertDriveManifestFile({
      loteId: folder.id,
      manifest,
      existingFileId: existingManifest?.id ?? null,
    });

    const webhook = await dispatchLoteWebhook({
      manifest,
      manifestFileId,
    });

    if (webhook) {
      manifest.webhook = webhook;
      try {
        await upsertDriveManifestFile({
          loteId: folder.id,
          manifest,
          existingFileId: manifestFileId,
        });
      } catch (manifestUpdateError) {
        // Falha ao registrar status do webhook não deve falhar a conclusão do lote.
        console.warn(
          "[videos/concluir] falha ao atualizar status do webhook no manifest:",
          manifestUpdateError,
        );
      }
    }

    return NextResponse.json({
      ok: true,
      loteId: manifest.loteId,
      nome: manifest.nome,
      descricao: manifest.descricao,
      status: manifest.status,
      manifestFileId,
      totalBytes: manifest.totalBytes,
      arquivos: manifest.arquivos,
      webhook: webhook ?? undefined,
    });
  } catch (error) {
    if (error instanceof DriveApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    console.error("[videos/concluir] erro:", error);
    return NextResponse.json(
      { error: "Não foi possível concluir o lote agora." },
      { status: 502 },
    );
  }
}
