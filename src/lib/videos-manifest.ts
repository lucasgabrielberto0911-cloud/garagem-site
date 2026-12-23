import { createHmac } from "node:crypto";

export type DriveListedFile = {
  id: string;
  name: string;
  size: number;
  md5Checksum: string | null;
  mimeType: string;
};

export type ClientFileReport = {
  nome: string;
  driveFileId?: string;
  tamanho?: number;
  mimeType?: string;
  codec?: string;
  largura?: number;
  altura?: number;
  duracao?: number;
  avisos?: string[];
  compactado?: boolean;
  nomeOriginal?: string;
};

export type ManifestFileEntry = {
  nome: string;
  driveFileId: string;
  tamanho: number;
  md5: string | null;
  mimeType: string;
  original: boolean;
  nomeOriginal?: string;
  codec?: string;
  largura?: number;
  altura?: number;
  duracao?: number;
  avisos: string[];
};

export type WebhookResult = {
  ok: boolean;
  status: number | null;
  erro?: string;
};

export type LoteManifest = {
  versao: 1;
  loteId: string;
  nome: string;
  descricao: string;
  criadoEm: string;
  concluidoEm: string;
  status: "completo" | "parcial";
  arquivos: ManifestFileEntry[];
  totalBytes: number;
  origem: "garagem-videos";
  webhook?: WebhookResult;
};

function cleanShortString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function cleanPositiveNumber(value: unknown, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value <= 0 || value > max) return undefined;
  return Math.round(value * 1000) / 1000;
}

function cleanAvisos(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const cleaned = cleanShortString(item, 300);
    if (cleaned && !out.includes(cleaned)) out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * Monta o manifest.json do lote cruzando os arquivos reais presentes na pasta
 * do Google Drive com os metadados opcionais lidos no navegador.
 */
export function buildLoteManifest(input: {
  loteId: string;
  nome: string;
  descricao: string;
  criadoEm?: string;
  concluidoEm?: string;
  driveFiles: DriveListedFile[];
  clientFiles?: ClientFileReport[];
  esperados?: number;
}): LoteManifest {
  const nowIso = input.concluidoEm ?? new Date().toISOString();
  const criadoEm =
    input.criadoEm && !Number.isNaN(Date.parse(input.criadoEm))
      ? new Date(input.criadoEm).toISOString()
      : nowIso;

  const clientList = Array.isArray(input.clientFiles) ? input.clientFiles : [];
  const byId = new Map<string, ClientFileReport>();
  const byName = new Map<string, ClientFileReport>();
  for (const report of clientList) {
    if (report.driveFileId) byId.set(report.driveFileId, report);
    if (report.nome) byName.set(report.nome, report);
  }

  const realFiles = input.driveFiles.filter(
    (file) => file.name.toLowerCase() !== "manifest.json",
  );

  const arquivos: ManifestFileEntry[] = realFiles.map((file) => {
    const meta = byId.get(file.id) ?? byName.get(file.name);
    const avisos = cleanAvisos(meta?.avisos);
    const compactado = Boolean(meta?.compactado);
    if (
      compactado &&
      !avisos.some((msg) => msg.toLowerCase().includes("compactado"))
    ) {
      avisos.push("Compactado no aparelho (modo rede fraca — não é o original).");
    }

    const entry: ManifestFileEntry = {
      nome: file.name,
      driveFileId: file.id,
      tamanho: Math.max(0, Number.isFinite(file.size) ? file.size : 0),
      md5: file.md5Checksum ?? null,
      mimeType:
        cleanShortString(file.mimeType, 120) ??
        cleanShortString(meta?.mimeType, 120) ??
        "application/octet-stream",
      original: !compactado,
      avisos,
    };

    const nomeOriginal = cleanShortString(meta?.nomeOriginal, 180);
    if (compactado && nomeOriginal) entry.nomeOriginal = nomeOriginal;

    const codec = cleanShortString(meta?.codec, 32);
    if (codec) entry.codec = codec;

    const largura = cleanPositiveNumber(meta?.largura, 16384);
    if (largura !== undefined) entry.largura = Math.round(largura);

    const altura = cleanPositiveNumber(meta?.altura, 16384);
    if (altura !== undefined) entry.altura = Math.round(altura);

    const duracao = cleanPositiveNumber(meta?.duracao, 60 * 60 * 24);
    if (duracao !== undefined) entry.duracao = duracao;

    return entry;
  });

  const totalBytes = arquivos.reduce((sum, item) => sum + item.tamanho, 0);
  const expectedCount =
    typeof input.esperados === "number" && Number.isInteger(input.esperados) && input.esperados > 0
      ? input.esperados
      : clientList.length;

  const isPartial =
    arquivos.length === 0 ||
    (expectedCount > 0 && arquivos.length < expectedCount);

  return {
    versao: 1,
    loteId: input.loteId,
    nome: input.nome,
    descricao: input.descricao,
    criadoEm,
    concluidoEm: nowIso,
    status: isPartial ? "parcial" : "completo",
    arquivos,
    totalBytes,
    origem: "garagem-videos",
  };
}

export function computeWebhookSignature(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

/**
 * Dispara o webhook opcional `lote.concluido` com timeout curto.
 * Nunca lança exceção: falha de webhook apenas retorna `{ ok: false, status }`.
 */
export async function dispatchLoteWebhook(input: {
  manifest: LoteManifest;
  manifestFileId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<WebhookResult | null> {
  const env = input.env ?? process.env;
  const webhookUrl = env.VIDEOS_WEBHOOK_URL?.trim();
  if (!webhookUrl) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(webhookUrl);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      return { ok: false, status: null, erro: "Protocolo de webhook inválido." };
    }
  } catch {
    return { ok: false, status: null, erro: "URL de webhook inválida." };
  }

  const payload = {
    evento: "lote.concluido",
    loteId: input.manifest.loteId,
    nome: input.manifest.nome,
    descricao: input.manifest.descricao,
    manifestFileId: input.manifestFileId,
    arquivos: input.manifest.arquivos,
    totalBytes: input.manifest.totalBytes,
    status: input.manifest.status,
  };

  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "User-Agent": "garagem-videos/1",
  };
  const secret = env.VIDEOS_WEBHOOK_SECRET?.trim();
  if (secret) {
    headers["X-Garagem-Signature"] = computeWebhookSignature(body, secret);
  }

  const fetchFn = input.fetchImpl ?? fetch;
  try {
    const response = await fetchFn(parsedUrl.toString(), {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(input.timeoutMs ?? 5_000),
    });
    return {
      ok: response.ok,
      status: response.status,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.name || "erro_rede" : "erro_rede";
    return {
      ok: false,
      status: null,
      erro: message,
    };
  }
}
