import { NextResponse } from "next/server";
import {
  AudioTranscribeInputError,
  AudioTranscribeUnavailableError,
  transcribeAudioWithOpenAI,
} from "@/lib/internal-audio-transcribe";
import {
  INTERNAL_NO_STORE_HEADERS,
  hasValidClawBearerAuth,
  internalUnauthorizedResponse,
} from "@/lib/internal-auth";

export async function POST(request: Request) {
  if (!hasValidClawBearerAuth(request)) {
    return internalUnauthorizedResponse();
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "Envie o áudio como multipart/form-data." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Corpo multipart inválido." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  const entry = formData.get("file") ?? formData.get("audio");
  if (!(entry instanceof Blob)) {
    return NextResponse.json(
      { error: "Campo de áudio ausente (use 'file' ou 'audio')." },
      { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }

  try {
    const filename = entry instanceof File ? entry.name : undefined;
    const result = await transcribeAudioWithOpenAI(entry, filename);
    return NextResponse.json(result, {
      status: 200,
      headers: INTERNAL_NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof AudioTranscribeInputError) {
      return NextResponse.json(
        { error: error.message },
        { status: 400, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    if (error instanceof AudioTranscribeUnavailableError) {
      return NextResponse.json(
        { error: error.message },
        { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
      );
    }
    console.error("[internal/audio/transcrever] falha inesperada.");
    return NextResponse.json(
      { error: "Serviço de transcrição indisponível no momento." },
      { status: 503, headers: INTERNAL_NO_STORE_HEADERS },
    );
  }
}
