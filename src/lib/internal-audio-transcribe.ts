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

const UNSUPPORTED_AUDIO_MESSAGE =
  "Formato não suportado. Envie apenas arquivo de áudio.";

function hasPrefix(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

/**
 * Rejeita documentos óbvios (PDF, ZIP/DOCX/XLSX, DOC/OLE2, RTF, imagens e HTML/XML)
 * mesmo quando enviados com extensão ou MIME de áudio.
 */
function isDisguisedDocumentBytes(head: Uint8Array): boolean {
  if (head.length === 0) return false;

  // PDF (%PDF) no início do arquivo.
  if (hasPrefix(head, [0x25, 0x50, 0x44, 0x46])) return true;
  // ZIP / DOCX / XLSX / PPTX / ODT (PK\x03\x04, PK\x05\x06, PK\x07\x08).
  if (
    hasPrefix(head, [0x50, 0x4b, 0x03, 0x04]) ||
    hasPrefix(head, [0x50, 0x4b, 0x05, 0x06]) ||
    hasPrefix(head, [0x50, 0x4b, 0x07, 0x08])
  ) {
    return true;
  }
  // Office antigo (DOC/XLS/PPT - OLE2).
  if (hasPrefix(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return true;
  }
  // RTF ({\rtf).
  if (hasPrefix(head, [0x7b, 0x5c, 0x72, 0x74, 0x66])) return true;
  // Imagens comuns (CNH/CRLV/RG foto disfarçada): PNG, JPEG, GIF, WebP (sem confundir com RIFF/WAVE).
  if (
    hasPrefix(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    hasPrefix(head, [0xff, 0xd8, 0xff]) ||
    hasPrefix(head, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    hasPrefix(head, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return true;
  }
  if (
    head.length >= 12 &&
    hasPrefix(head, [0x52, 0x49, 0x46, 0x46]) &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50
  ) {
    return true;
  }

  // Ignora BOM UTF-8 e espaços iniciais para pegar %PDF ou HTML/XML/SVG com prefixo em branco.
  let offset = 0;
  if (hasPrefix(head, [0xef, 0xbb, 0xbf])) offset = 3;
  while (
    offset < head.length &&
    (head[offset] === 0x20 ||
      head[offset] === 0x09 ||
      head[offset] === 0x0a ||
      head[offset] === 0x0d)
  ) {
    offset++;
  }
  if (offset < head.length) {
    const ascii = String.fromCharCode(...head.subarray(offset, Math.min(head.length, offset + 16)));
    if (
      ascii.startsWith("%PDF") ||
      /^(?:<!doctype|<html|<\?xml|<svg)/i.test(ascii)
    ) {
      return true;
    }
  }

  return false;
}

async function validateAudioBlob(file: Blob, rawName?: string): Promise<string> {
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
    throw new AudioTranscribeInputError(UNSUPPORTED_AUDIO_MESSAGE);
  }

  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (isDisguisedDocumentBytes(head)) {
    throw new AudioTranscribeInputError(UNSUPPORTED_AUDIO_MESSAGE);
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
  const safeFilename = await validateAudioBlob(file, rawFilename);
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
