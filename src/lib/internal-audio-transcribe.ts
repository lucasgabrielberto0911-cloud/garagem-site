export const OPENAI_WHISPER_ENDPOINT =
  "https://api.openai.com/v1/audio/transcriptions";
export const OPENAI_WHISPER_MODEL = "whisper-1";
export const OPENAI_WHISPER_LANGUAGE = "pt";
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // Limite oficial da API Whisper (25 MB)

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/ogg",
  "audio/opus",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
  "audio/flac",
  "audio/x-flac",
  "application/ogg",
  "video/mp4",
  "video/webm",
]);

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  "ogg",
  "oga",
  "opus",
  "mp3",
  "mp4",
  "m4a",
  "wav",
  "webm",
  "flac",
  "mpeg",
  "mpga",
]);

export class AudioTranscribeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioTranscribeInputError";
  }
}

export class AudioTranscribeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioTranscribeUnavailableError";
  }
}

function baseMimeType(rawType: string): string {
  return rawType.split(";")[0]?.trim().toLowerCase() ?? "";
}

function fileExtension(name: string): string {
  const clean = name.trim().toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot + 1) : "";
}

function resolveSafeAudioFilename(
  rawName: string | undefined,
  mime: string,
): string {
  const extFromName = rawName ? fileExtension(rawName) : "";
  if (ALLOWED_AUDIO_EXTENSIONS.has(extFromName)) {
    return `audio.${extFromName}`;
  }
  const mimeExtMap: Record<string, string> = {
    "audio/ogg": "ogg",
    "application/ogg": "ogg",
    "audio/opus": "opus",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "video/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/flac": "flac",
    "audio/x-flac": "flac",
  };
  const ext = mimeExtMap[mime] ?? "ogg";
  return `audio.${ext}`;
}

function validateAudioBlob(file: Blob, rawName?: string): string {
  if (file.size <= 0) {
    throw new AudioTranscribeInputError("Arquivo de áudio vazio.");
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new AudioTranscribeInputError(
      "Arquivo de áudio acima do limite máximo de 25 MB.",
    );
  }
  const mime = baseMimeType(file.type || "");
  const ext = rawName ? fileExtension(rawName) : "";
  const mimeAllowed = mime !== "" && ALLOWED_AUDIO_MIMES.has(mime);
  const octetStreamWithAudioExt =
    (mime === "" || mime === "application/octet-stream") &&
    ALLOWED_AUDIO_EXTENSIONS.has(ext);
  if (!mimeAllowed && !octetStreamWithAudioExt) {
    throw new AudioTranscribeInputError(
      "Formato não suportado. Envie apenas arquivo de áudio.",
    );
  }
  return resolveSafeAudioFilename(rawName, mime);
}

/**
 * Transcreve áudio exclusivamente via Whisper da OpenAI (`whisper-1`, idioma `pt`).
 * Proibido enviar áudio ou documentos de cliente para NVIDIA/NIM.
 */
export async function transcribeAudioWithOpenAI(
  file: Blob,
  rawFilename?: string,
): Promise<{ text: string }> {
  const safeFilename = validateAudioBlob(file, rawFilename);
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new AudioTranscribeUnavailableError(
      "Transcrição de áudio indisponível: chave da OpenAI não configurada.",
    );
  }

  const form = new FormData();
  form.append("file", file, safeFilename);
  form.append("model", OPENAI_WHISPER_MODEL);
  form.append("language", OPENAI_WHISPER_LANGUAGE);
  form.append("response_format", "json");

  let response: Response;
  try {
    response = await fetch(OPENAI_WHISPER_ENDPOINT, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });
  } catch (error) {
    const timeout =
      error instanceof DOMException &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    console.warn("[internal/audio/transcrever]", {
      motivo: timeout ? "tempo_esgotado" : "rede",
    });
    throw new AudioTranscribeUnavailableError(
      timeout
        ? "Serviço de transcrição demorou demais para responder."
        : "Falha de rede ao chamar o serviço de transcrição.",
    );
  }

  if (!response.ok) {
    console.warn("[internal/audio/transcrever]", {
      motivo: "provedor",
      status: response.status,
    });
    throw new AudioTranscribeUnavailableError(
      `Serviço de transcrição indisponível no momento (HTTP ${response.status}).`,
    );
  }

  try {
    const data = (await response.json()) as { text?: unknown };
    if (typeof data?.text !== "string") {
      throw new Error("campo text ausente");
    }
    return { text: data.text.trim() };
  } catch {
    console.warn("[internal/audio/transcrever]", {
      motivo: "resposta_invalida",
      status: response.status,
    });
    throw new AudioTranscribeUnavailableError(
      "Resposta inválida do serviço de transcrição.",
    );
  }
}
