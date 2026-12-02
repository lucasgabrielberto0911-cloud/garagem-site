import { createHash, randomUUID } from "node:crypto";
import { businessDay, localDateInput } from "@/lib/admin-date";
import { withAdminStorageLock } from "@/lib/admin-storage-lock";
import { prisma } from "@/lib/prisma";
import { isMissingColumnError } from "@/lib/prisma-errors";
import {
  VEHICLE_DOCS_BUCKET,
  deleteStorageFiles,
  ensurePrivateDocsBucket,
  getSupabaseAdmin,
  hasSupabaseServiceRole,
  isInternalAdminFileUrl,
  parseStoredFileRef,
  privateFileRef,
} from "@/lib/supabase";
import { buildVehicleFullLabel, collapseWhitespace } from "@/lib/vehicle-display";
import {
  isCostKind,
  isOtherKind,
  type VehicleCostKind,
} from "@/lib/vehicle-ops";

export const MAX_RECEIPT_BYTES = 12 * 1024 * 1024;
/** Folga de 64 KB para cabeçalhos e campos de texto em multipart/form-data. */
export const MAX_MULTIPART_REQUEST_BYTES = MAX_RECEIPT_BYTES + 64 * 1024;
/** Limite recomendado no fluxo simples (Vercel Hobby impõe 4,5 MB no corpo da Function). */
export const VERCEL_SIMPLE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

export const MAX_COST_AMOUNT = 1_000_000;
export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_RECEIPT_NAME_LENGTH = 250;
export const MIN_INCURRED_DATE = "2000-01-01";
export const VEHICLE_SEARCH_LIMIT = 10;
const VEHICLE_SEARCH_FETCH_CAP = 2000;

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const VEHICLE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const AMOUNT_DECIMAL_RE = /^\d+(?:\.\d{1,2})?$/;
const SIGNED_RECEIPT_FILENAME_RE =
  /^\d{10,16}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/i;

export const ALLOWED_RECEIPT_MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type DetectedReceiptType = {
  mime: keyof typeof ALLOWED_RECEIPT_MIME_EXT;
  ext: "pdf" | "jpg" | "png" | "webp";
};

export class ClawGastosInputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ClawGastosInputError";
    this.status = status;
  }
}

export class ClawGastosNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClawGastosNotFoundError";
  }
}

export class ClawGastosConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClawGastosConflictError";
  }
}

export class ClawGastosUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClawGastosUnavailableError";
  }
}

/**
 * Select estritamente limitado para busca de veículos do Claw:
 * NUNCA seleciona placa, chassi, RENAVAM, preço de compra, FIPE, cidade interna ou cliente.
 */
export const CLAW_GASTOS_VEHICLE_SEARCH_SELECT = {
  id: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  color: true,
  status: true,
} as const;

export type ClawVehicleSearchRow = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  color: string | null;
  status: string;
};

export type ClawVehicleSearchItem = {
  id: string;
  label: string;
  year: number;
  status: string;
};

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildClawVehicleLabel(row: ClawVehicleSearchRow): string {
  const yearForLabel = row.yearModel || row.year;
  const base = buildVehicleFullLabel({
    brand: row.brand,
    model: row.model,
    version: row.version,
    yearModel: yearForLabel,
  });
  const color = collapseWhitespace(row.color ?? "");
  return color ? `${base} · ${color}` : base;
}

/**
 * Busca veículos no estoque inteiro do admin (inclui em preparação, reservado e vendido),
 * por marca/modelo/versão/ano/cor, com tokens em AND, sem diferenciar acento ou caixa.
 */
export async function searchVehiclesForClawCost(
  rawQuery: string | null,
): Promise<ClawVehicleSearchItem[]> {
  const trimmed = (rawQuery ?? "").trim();
  if (!trimmed) {
    throw new ClawGastosInputError("Informe o termo de busca (parâmetro q).");
  }
  if (trimmed.length > 120) {
    throw new ClawGastosInputError(
      "Termo de busca muito longo (máximo 120 caracteres).",
    );
  }

  const normalized = normalizeSearchText(trimmed);
  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length === 0) {
    throw new ClawGastosInputError("Informe o termo de busca (parâmetro q).");
  }

  const rows = (await prisma.vehicle.findMany({
    select: CLAW_GASTOS_VEHICLE_SEARCH_SELECT,
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    take: VEHICLE_SEARCH_FETCH_CAP,
  })) as ClawVehicleSearchRow[];

  const matches: ClawVehicleSearchItem[] = [];
  for (const row of rows) {
    const haystack = normalizeSearchText(
      [
        row.brand,
        row.model,
        row.version ?? "",
        String(row.year),
        String(row.yearModel),
        row.color ?? "",
      ].join(" "),
    );
    if (!tokens.every((token) => haystack.includes(token))) continue;

    matches.push({
      id: row.id,
      label: buildClawVehicleLabel(row),
      year: row.yearModel || row.year,
      status: row.status,
    });
    if (matches.length >= VEHICLE_SEARCH_LIMIT) break;
  }

  return matches;
}

/**
 * Detecta o tipo real do comprovante pelos magic bytes (assinatura binária).
 * Nunca confia no Content-Type nem na extensão informada pelo cliente (OWASP File Upload).
 */
export function detectReceiptFileType(
  bytes: Uint8Array,
): DetectedReceiptType | null {
  // PDF: %PDF- (25 50 44 46 2D)
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { mime: "application/pdf", ext: "pdf" };
  }

  // JPEG: FF D8 FF
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // WEBP: "RIFF" (0..3) + tamanho (4..7) + "WEBP" (8..11)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  return null;
}

/**
 * Sanitiza o nome original do comprovante apenas para exibição (`receiptName`):
 * remove diretórios/path traversal, caracteres de controle e limita a 250 caracteres.
 */
export function sanitizeReceiptName(
  rawName: string | null | undefined,
  fallbackExt?: string,
): string {
  const raw = String(rawName ?? "");
  // Extrai apenas o último segmento após qualquer barra (/ ou \)
  const segments = raw.split(/[/\\]+/).filter(Boolean);
  const lastSegment = segments[segments.length - 1] ?? "";
  const cleaned = lastSegment
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || /^\.+$/.test(cleaned)) {
    return fallbackExt ? `comprovante.${fallbackExt}` : "comprovante";
  }

  return cleaned.slice(0, MAX_RECEIPT_NAME_LENGTH).trim() ||
    (fallbackExt ? `comprovante.${fallbackExt}` : "comprovante");
}

export function validateIdempotencyKey(raw: string | null): string {
  const key = (raw ?? "").trim();
  if (!IDEMPOTENCY_KEY_RE.test(key)) {
    throw new ClawGastosInputError(
      "Cabeçalho Idempotency-Key obrigatório (16 a 128 caracteres: A-Z, a-z, 0-9, _ ou -).",
    );
  }
  return key;
}

export function validateVehicleId(raw: unknown): string {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!VEHICLE_ID_RE.test(id)) {
    throw new ClawGastosInputError("vehicleId inválido.");
  }
  return id;
}

/**
 * Valida valor monetário decimal com ponto (ex.: "350.00").
 * Rejeita NaN, Infinity, <= 0, > 1_000_000 e mais de 2 casas decimais.
 */
export function parseClawCostAmount(raw: unknown): {
  amount: number;
  amountCents: number;
} {
  let text: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new ClawGastosInputError("Valor do gasto inválido.");
    }
    // Evita notação científica e garante no máximo 2 casas decimais.
    text = String(raw);
  } else if (typeof raw === "string") {
    text = raw.trim();
  } else {
    throw new ClawGastosInputError("Valor do gasto obrigatório.");
  }

  if (!AMOUNT_DECIMAL_RE.test(text)) {
    throw new ClawGastosInputError(
      'Valor inválido. Use decimal com ponto e até 2 casas (ex.: "350.00").',
    );
  }

  const num = Number(text);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_COST_AMOUNT) {
    throw new ClawGastosInputError(
      "Valor do gasto deve ser maior que 0 e até 1.000.000,00.",
    );
  }

  const amountCents = Math.round(num * 100);
  if (amountCents <= 0 || amountCents > MAX_COST_AMOUNT * 100) {
    throw new ClawGastosInputError(
      "Valor do gasto deve ser maior que 0 e até 1.000.000,00.",
    );
  }

  return { amount: amountCents / 100, amountCents };
}

/**
 * Valida data no formato YYYY-MM-DD (fuso America/Sao_Paulo).
 * Não aceita futuro além de hoje + 1 dia nem datas absurdas anteriores a 2000-01-01.
 */
export function parseClawIncurredDate(
  raw: unknown,
  now = new Date(),
): { date: Date; isoDay: string } {
  const isoDay = typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) {
    throw new ClawGastosInputError(
      "Data inválida. Use o formato YYYY-MM-DD.",
    );
  }

  const parsed = businessDay(isoDay);
  if (Number.isNaN(parsed.getTime())) {
    throw new ClawGastosInputError("Data inválida.");
  }

  if (isoDay < MIN_INCURRED_DATE) {
    throw new ClawGastosInputError(
      `Data do gasto não pode ser anterior a ${MIN_INCURRED_DATE}.`,
    );
  }

  const todayIso = localDateInput(now);
  const todayMidday = businessDay(todayIso);
  const maxDayIso = localDateInput(new Date(todayMidday.getTime() + 86_400_000));
  if (isoDay > maxDayIso) {
    throw new ClawGastosInputError(
      "Data do gasto não pode estar no futuro (máximo hoje + 1 dia).",
    );
  }

  return { date: parsed, isoDay };
}

/**
 * Valida referência de comprovante pré-enviado no fluxo em 2 passos (`receiptRef`):
 * exige ref privada no bucket `documentos`, pertencente ao `vehicleId` informado e nome gerado pelo servidor.
 */
export function validateVehicleReceiptRef(
  rawRef: string,
  vehicleId: string,
): string {
  const trimmed = rawRef.trim();
  if (!isInternalAdminFileUrl(trimmed)) {
    throw new ClawGastosInputError("Referência de comprovante inválida.");
  }
  const parsed = parseStoredFileRef(trimmed);
  if (
    !parsed ||
    parsed.kind !== "private" ||
    parsed.bucket !== VEHICLE_DOCS_BUCKET
  ) {
    throw new ClawGastosInputError(
      "Comprovante deve estar no armazenamento privado.",
    );
  }

  const expectedPrefix = `${vehicleId}/`;
  if (!parsed.path.startsWith(expectedPrefix)) {
    throw new ClawGastosInputError(
      "Comprovante não pertence ao veículo informado.",
    );
  }

  const filename = parsed.path.slice(expectedPrefix.length);
  if (!SIGNED_RECEIPT_FILENAME_RE.test(filename)) {
    throw new ClawGastosInputError("Referência de comprovante inválida.");
  }

  return privateFileRef(parsed.path);
}

export function computeCostPayloadHash(input: {
  vehicleId: string;
  kind: VehicleCostKind;
  amountCents: number;
  incurredDay: string;
  description: string;
  receiptFingerprint: string | null;
  receiptName: string | null;
}): string {
  const canonical = JSON.stringify({
    vehicleId: input.vehicleId,
    kind: input.kind,
    amountCents: input.amountCents,
    incurredDay: input.incurredDay,
    description: input.description,
    receiptFingerprint: input.receiptFingerprint,
    receiptName: input.receiptName,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: string }).code) : "";
  return code === "P2002";
}

function generateServerReceiptPath(vehicleId: string, ext: string): string {
  return `${vehicleId}/${Date.now()}-${randomUUID()}.${ext}`;
}

export type ClawCreateCostInput = {
  idempotencyKey: string;
  vehicleId: unknown;
  kind: unknown;
  amount: unknown;
  incurredAt: unknown;
  description?: unknown;
  receipt?: { bytes: Uint8Array; name?: string | null } | null;
  receiptRef?: unknown;
  receiptName?: unknown;
  now?: Date;
};

export type ClawCreateCostResult = {
  costId: string;
  receiptUrl?: string;
  duplicate: boolean;
};

async function cleanupUploadedFileSafely(ref: string | null) {
  if (!ref) return;
  try {
    await deleteStorageFiles([ref]);
  } catch {
    console.error("[internal/gastos] erro_cleanup_upload");
  }
}

/**
 * Valida todos os campos, checa idempotência antes do upload, envia o comprovante
 * (se presente no fluxo 1 passo) e grava o gasto sob `withAdminStorageLock`.
 */
export async function createClawVehicleCost(
  raw: ClawCreateCostInput,
): Promise<ClawCreateCostResult> {
  const idempotencyKey = validateIdempotencyKey(raw.idempotencyKey);
  const vehicleId = validateVehicleId(raw.vehicleId);

  const kind = typeof raw.kind === "string" ? raw.kind.trim() : "";
  if (!isCostKind(kind)) {
    throw new ClawGastosInputError("Tipo de gasto (kind) inválido.");
  }

  const { amount, amountCents } = parseClawCostAmount(raw.amount);
  const { date: incurredAt, isoDay: incurredDay } = parseClawIncurredDate(
    raw.incurredAt,
    raw.now,
  );

  const rawDescription =
    raw.description == null
      ? ""
      : typeof raw.description === "string"
        ? raw.description
        : (() => {
            throw new ClawGastosInputError("Descrição inválida.");
          })();
  const description = rawDescription
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new ClawGastosInputError(
      `Descrição excede o limite de ${MAX_DESCRIPTION_LENGTH} caracteres.`,
    );
  }
  if (isOtherKind(kind) && !description) {
    throw new ClawGastosInputError(
      'Descrição é obrigatória quando o tipo de gasto é "outro".',
    );
  }

  const rawReceiptRef =
    typeof raw.receiptRef === "string" ? raw.receiptRef.trim() : "";
  if (raw.receipt && rawReceiptRef) {
    throw new ClawGastosInputError(
      'Envie apenas "receipt" (arquivo) ou "receiptRef" (upload prévio), não ambos.',
    );
  }

  let detectedFile: DetectedReceiptType | null = null;
  let validatedReceiptRef: string | null = null;
  let finalReceiptName: string | null = null;
  let receiptFingerprint: string | null = null;

  if (raw.receipt) {
    const { bytes } = raw.receipt;
    if (bytes.byteLength === 0) {
      throw new ClawGastosInputError("Arquivo de comprovante vazio.");
    }
    if (bytes.byteLength > MAX_RECEIPT_BYTES) {
      throw new ClawGastosInputError(
        "Comprovante excede o limite de 12 MB.",
        413,
      );
    }
    detectedFile = detectReceiptFileType(bytes);
    if (!detectedFile) {
      throw new ClawGastosInputError(
        "Tipo de arquivo não suportado. Envie PDF, JPEG, PNG ou WEBP válido.",
      );
    }
    const providedName =
      typeof raw.receiptName === "string" && raw.receiptName.trim()
        ? raw.receiptName
        : raw.receipt.name;
    finalReceiptName = sanitizeReceiptName(providedName, detectedFile.ext);
    receiptFingerprint = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  } else if (rawReceiptRef) {
    validatedReceiptRef = validateVehicleReceiptRef(rawReceiptRef, vehicleId);
    const ext = validatedReceiptRef.split(".").pop()?.toLowerCase() ?? "pdf";
    finalReceiptName = sanitizeReceiptName(
      typeof raw.receiptName === "string" ? raw.receiptName : undefined,
      ext,
    );
    receiptFingerprint = `ref:${validatedReceiptRef}`;
  }

  const payloadHash = computeCostPayloadHash({
    vehicleId,
    kind,
    amountCents,
    incurredDay,
    description,
    receiptFingerprint,
    receiptName: finalReceiptName,
  });

  // 1. Checa idempotência ANTES de subir qualquer arquivo no Storage.
  let existingByKey: {
    id: string;
    receiptUrl: string | null;
    payloadHash: string | null;
  } | null = null;
  try {
    existingByKey = await prisma.vehicleCost.findUnique({
      where: { idempotencyKey },
      select: { id: true, receiptUrl: true, payloadHash: true },
    });
  } catch (error) {
    if (isMissingColumnError(error)) {
      throw new ClawGastosUnavailableError(
        "Endpoint de gastos indisponível: migration de idempotência pendente no banco.",
      );
    }
    throw error;
  }

  if (existingByKey) {
    if (existingByKey.payloadHash !== payloadHash) {
      throw new ClawGastosConflictError(
        "Idempotency-Key já utilizada com dados diferentes.",
      );
    }
    return {
      costId: existingByKey.id,
      ...(existingByKey.receiptUrl
        ? { receiptUrl: existingByKey.receiptUrl }
        : {}),
      duplicate: true,
    };
  }

  // 2. Confirma que o veículo existe ANTES de subir o comprovante.
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true },
  });
  if (!vehicle) {
    throw new ClawGastosNotFoundError("Veículo não encontrado.");
  }

  // 3. Se veio arquivo no multipart, faz upload privado no bucket `documentos`.
  let uploadedRef: string | null = null;
  if (raw.receipt && detectedFile) {
    if (!hasSupabaseServiceRole()) {
      throw new ClawGastosUnavailableError(
        "Armazenamento de comprovantes indisponível.",
      );
    }

    let bucket;
    try {
      bucket = await ensurePrivateDocsBucket();
    } catch {
      console.error("[internal/gastos] erro_bucket");
      throw new ClawGastosUnavailableError(
        "Armazenamento privado de comprovantes indisponível.",
      );
    }

    if (
      !bucket ||
      bucket.public ||
      (bucket.file_size_limit && raw.receipt.bytes.byteLength > bucket.file_size_limit)
    ) {
      throw new ClawGastosUnavailableError(
        "Armazenamento privado indisponível para este arquivo.",
      );
    }

    const storagePath = generateServerReceiptPath(vehicleId, detectedFile.ext);
    const supabase = getSupabaseAdmin();
    const { error: uploadError } = await supabase.storage
      .from(VEHICLE_DOCS_BUCKET)
      .upload(storagePath, raw.receipt.bytes, {
        contentType: detectedFile.mime,
        upsert: false,
      });

    if (uploadError) {
      console.error("[internal/gastos] erro_upload");
      throw new ClawGastosUnavailableError(
        "Não foi possível armazenar o comprovante. Tente novamente.",
      );
    }

    uploadedRef = privateFileRef(storagePath);
  }

  const finalReceiptUrl = uploadedRef ?? validatedReceiptRef;

  // 4. Grava o gasto sob `withAdminStorageLock`; trata corrida (P2002) e limpa órfãos.
  try {
    const created = await withAdminStorageLock((tx) =>
      tx.vehicleCost.create({
        data: {
          vehicleId,
          kind,
          description,
          amount,
          incurredAt,
          receiptUrl: finalReceiptUrl,
          receiptName: finalReceiptName,
          idempotencyKey,
          payloadHash,
        },
        select: { id: true, receiptUrl: true },
      }),
    );

    return {
      costId: created.id,
      ...(created.receiptUrl ? { receiptUrl: created.receiptUrl } : {}),
      duplicate: false,
    };
  } catch (error) {
    // Sempre apaga o arquivo recém-subido nesta chamada se a gravação não venceu.
    await cleanupUploadedFileSafely(uploadedRef);

    if (isMissingColumnError(error)) {
      throw new ClawGastosUnavailableError(
        "Endpoint de gastos indisponível: migration de idempotência pendente no banco.",
      );
    }

    if (isUniqueConstraintError(error)) {
      const winner = await prisma.vehicleCost.findUnique({
        where: { idempotencyKey },
        select: { id: true, receiptUrl: true, payloadHash: true },
      });
      if (winner) {
        if (winner.payloadHash !== payloadHash) {
          throw new ClawGastosConflictError(
            "Idempotency-Key já utilizada com dados diferentes.",
          );
        }
        return {
          costId: winner.id,
          ...(winner.receiptUrl ? { receiptUrl: winner.receiptUrl } : {}),
          duplicate: true,
        };
      }
    }

    throw error;
  }
}

export type ClawSignedUploadInput = {
  vehicleId: unknown;
  type: unknown;
  size: unknown;
  name?: unknown;
};

export type ClawSignedUploadResult = {
  signedUrl: string;
  token: string;
  path: string;
  receiptRef: string;
  receiptName: string;
  maxBytes: number;
};

/**
 * Fluxo em 2 passos para comprovantes maiores que o limite de 4,5 MB do corpo de
 * Function na Vercel (até 12 MB direto no bucket privado `documentos` do Supabase).
 */
export async function createClawSignedReceiptUpload(
  raw: ClawSignedUploadInput,
): Promise<ClawSignedUploadResult> {
  const vehicleId = validateVehicleId(raw.vehicleId);
  const mime = typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  const ext = ALLOWED_RECEIPT_MIME_EXT[mime];
  if (!ext) {
    throw new ClawGastosInputError(
      "Tipo de arquivo não suportado. Use application/pdf, image/jpeg, image/png ou image/webp.",
    );
  }

  const size = typeof raw.size === "number" ? raw.size : NaN;
  if (!Number.isInteger(size) || size <= 0) {
    throw new ClawGastosInputError("Tamanho do arquivo inválido.");
  }
  if (size > MAX_RECEIPT_BYTES) {
    throw new ClawGastosInputError(
      "Comprovante excede o limite de 12 MB.",
      413,
    );
  }

  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true },
  });
  if (!vehicle) {
    throw new ClawGastosNotFoundError("Veículo não encontrado.");
  }

  if (!hasSupabaseServiceRole()) {
    throw new ClawGastosUnavailableError(
      "Armazenamento de comprovantes indisponível.",
    );
  }

  let bucket;
  try {
    bucket = await ensurePrivateDocsBucket();
  } catch {
    console.error("[internal/gastos/upload] erro_bucket");
    throw new ClawGastosUnavailableError(
      "Armazenamento privado de comprovantes indisponível.",
    );
  }

  if (
    !bucket ||
    bucket.public ||
    (bucket.file_size_limit && size > bucket.file_size_limit)
  ) {
    throw new ClawGastosUnavailableError(
      "Armazenamento privado indisponível para este tamanho de arquivo.",
    );
  }

  const storagePath = generateServerReceiptPath(vehicleId, ext);
  const { data, error } = await getSupabaseAdmin()
    .storage.from(VEHICLE_DOCS_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data?.signedUrl) {
    console.error("[internal/gastos/upload] erro_assinatura");
    throw new ClawGastosUnavailableError(
      "Não foi possível preparar o upload do comprovante.",
    );
  }

  const finalPath = data.path || storagePath;
  return {
    signedUrl: data.signedUrl,
    token: data.token,
    path: finalPath,
    receiptRef: privateFileRef(finalPath),
    receiptName: sanitizeReceiptName(
      typeof raw.name === "string" ? raw.name : undefined,
      ext,
    ),
    maxBytes: MAX_RECEIPT_BYTES,
  };
}
