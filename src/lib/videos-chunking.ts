/** O protocolo resumable do Google Drive exige múltiplos de 256 KiB em todos os pedaços intermediários. */
export const CHUNK_GRANULARITY = 256 * 1024; // 256 KiB
export const MIN_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MiB
export const INITIAL_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_CHUNK_BYTES = 64 * 1024 * 1024; // 64 MiB

export const DEFAULT_PARALLEL_UPLOADS = 2;
export const MIN_PARALLEL_UPLOADS = 1;
export const MAX_PARALLEL_UPLOADS = 3;

export const MAX_BACKOFF_MS = 60_000;
export const BASE_BACKOFF_MS = 1_000;

/** Arredonda para baixo para múltiplo exato de 256 KiB dentro dos limites permitidos. */
export function alignChunkSize(
  bytes: number,
  minBytes = MIN_CHUNK_BYTES,
  maxBytes = MAX_CHUNK_BYTES,
): number {
  const safeMin = Math.max(
    CHUNK_GRANULARITY,
    Math.ceil(minBytes / CHUNK_GRANULARITY) * CHUNK_GRANULARITY,
  );
  const safeMax = Math.max(
    safeMin,
    Math.floor(maxBytes / CHUNK_GRANULARITY) * CHUNK_GRANULARITY,
  );
  if (!Number.isFinite(bytes) || bytes <= safeMin) return safeMin;
  if (bytes >= safeMax) return safeMax;
  const aligned = Math.floor(bytes / CHUNK_GRANULARITY) * CHUNK_GRANULARITY;
  return Math.max(safeMin, Math.min(safeMax, aligned));
}

/**
 * Ajusta dinamicamente o tamanho do próximo pedaço com base na velocidade da
 * rede e em falhas anteriores, preservando sempre múltiplos de 256 KiB.
 */
export function computeNextChunkSize(input: {
  currentBytes: number;
  elapsedMs?: number;
  failed?: boolean;
  minBytes?: number;
  maxBytes?: number;
}): number {
  const minBytes = input.minBytes ?? MIN_CHUNK_BYTES;
  const maxBytes = input.maxBytes ?? MAX_CHUNK_BYTES;
  const current = alignChunkSize(input.currentBytes, minBytes, maxBytes);

  if (input.failed) {
    return alignChunkSize(Math.floor(current / 2), minBytes, maxBytes);
  }

  const elapsedMs = input.elapsedMs ?? 0;
  if (elapsedMs <= 0) return current;

  const bytesPerSec = current / (elapsedMs / 1000);
  // Rede boa (pedaço rápido ou > 6 MiB/s): sobe o pedaço até 64 MiB
  if (elapsedMs < 2_500 || bytesPerSec >= 6 * 1024 * 1024) {
    return alignChunkSize(current * 2, minBytes, maxBytes);
  }
  // Rede lenta (pedaço demorando > 12s): reduz para responder melhor a quedas
  if (elapsedMs > 12_000) {
    return alignChunkSize(Math.floor(current / 2), minBytes, maxBytes);
  }
  return current;
}

/**
 * Interpreta o header `Range` retornado pelo Drive em respostas 308 Resume Incomplete.
 * Exemplo: `bytes=0-8388607` -> próximo offset = `8388608`.
 * Sem header Range (308 vazio) -> `0` bytes recebidos.
 */
export function parseDriveRangeHeader(rangeHeader: string | null | undefined): number {
  if (!rangeHeader) return 0;
  const trimmed = rangeHeader.trim();
  if (!trimmed) return 0;
  const match = trimmed.match(/^bytes=(\d+)-(\d+)$/i);
  if (!match) return 0;
  const start = Number.parseInt(match[1], 10);
  const end = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start !== 0 || end < 0) {
    return 0;
  }
  return end + 1;
}

/**
 * Calcula espera crescente (1s, 2s, 4s... até 60s) com jitter (±20%) para
 * evitar rajadas sincronizadas quando o sinal volta.
 */
export function computeBackoffDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.min(safeAttempt, 6)));
  const jitterFactor = 0.8 + Math.max(0, Math.min(1, random())) * 0.4; // 0.8..1.2
  return Math.max(500, Math.min(MAX_BACKOFF_MS, Math.round(raw * jitterFactor)));
}

export type SpeedSample = { at: number; bytes: number };

/** Média móvel de velocidade (bytes/s) numa janela deslizante. */
export function computeMovingSpeed(
  samples: SpeedSample[],
  now = Date.now(),
  windowMs = 8_000,
): number {
  const cutoff = now - windowMs;
  const recent = samples.filter((sample) => sample.at >= cutoff);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const deltaBytes = last.bytes - first.bytes;
  const deltaMs = last.at - first.at;
  if (deltaBytes <= 0 || deltaMs < 200) return 0;
  return (deltaBytes / deltaMs) * 1000;
}

export function estimateRemainingSeconds(
  remainingBytes: number,
  bytesPerSecond: number,
): number | null {
  if (remainingBytes <= 0) return 0;
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 1) return null;
  return Math.ceil(remainingBytes / bytesPerSecond);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx >= 2 ? 1 : 0;
  return `${value.toFixed(decimals).replace(".", ",")} ${units[idx]}`;
}

export function formatDurationPt(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "calculando…";
  }
  if (seconds < 5) return "instantes";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins < 60) {
    return secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} h ${remMins} min` : `${hours} h`;
}
