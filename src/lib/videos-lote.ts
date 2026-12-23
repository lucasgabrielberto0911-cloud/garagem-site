export const MAX_VIDEO_FILE_BYTES = 20 * 1024 * 1024 * 1024; // 20 GiB
export const MAX_LOTE_DESCRICAO_LENGTH = 120;
export const MAX_FILENAME_LENGTH = 180;

const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

/** Normaliza descrição livre para slug curto sem acento (seguro para nome de pasta). */
export function slugifyLoteDescription(descricao: string, maxLength = 48): string {
  const cleaned = descricao
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!cleaned) return "lote";
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).replace(/-+$/g, "") || "lote";
}

/**
 * Monta o nome da pasta do lote no formato AAAA-MM-DD_HHMM_<descrição-curta>
 * usando o fuso America/Sao_Paulo.
 */
export function buildLoteFolderName(
  descricao: string,
  now: Date = new Date(),
): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";

  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  const rawHour = pick("hour");
  const hour = rawHour === "24" ? "00" : rawHour.padStart(2, "0");
  const minute = pick("minute").padStart(2, "0");
  const slug = slugifyLoteDescription(descricao);

  return `${year}-${month}-${day}_${hour}${minute}_${slug}`;
}

export function sanitizeLoteDescription(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 2 || cleaned.length > MAX_LOTE_DESCRICAO_LENGTH) {
    return null;
  }
  return cleaned;
}

export function isValidDriveId(id: unknown): id is string {
  return typeof id === "string" && DRIVE_ID_REGEX.test(id);
}

/**
 * Sanitiza o nome de arquivo enviado pelo navegador, bloqueando path traversal,
 * caracteres de controle e nomes reservados como manifest.json.
 */
export function sanitizeVideoFilename(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const normalized = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/]+/g, "_")
    .replace(/\.\.+/g, ".")
    .trim();

  if (!normalized || normalized === "." || normalized === "..") return null;
  if (normalized.toLowerCase() === "manifest.json") return null;

  const trimmed =
    normalized.length > MAX_FILENAME_LENGTH
      ? normalized.slice(0, MAX_FILENAME_LENGTH).trim()
      : normalized;

  return trimmed || null;
}

export function sanitizeVideoMimeType(raw: unknown): string {
  if (typeof raw !== "string") return "application/octet-stream";
  const cleaned = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  if (
    /^video\/[a-z0-9.+-]{1,64}$/.test(cleaned) ||
    cleaned === "application/octet-stream"
  ) {
    return cleaned;
  }
  return "application/octet-stream";
}

export function validateVideoFileSize(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw)) return null;
  if (raw < 1 || raw > MAX_VIDEO_FILE_BYTES) return null;
  return raw;
}
