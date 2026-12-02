/**
 * Política de retenção GFS (Grandfather-Father-Son) pura e determinística.
 * Padrão recomendado: 7 diários, 4 semanais (ISO), 6 mensais.
 * Nunca remove o backup mais recente nem arquivos fora do padrão de nomenclatura.
 */

import type { RetentionPolicy } from "./manifest";

export const BACKUP_ARCHIVE_RE =
  /^garagem-backup-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.gz\.(age|gpg)$/;

export interface ParsedBackupEntry {
  fileName: string;
  timestamp: Date;
  ext: "age" | "gpg";
}

export type RetentionTier = "latest" | "daily" | "weekly" | "monthly";

export interface RetentionDecision {
  fileName: string;
  timestamp: string;
  reasons: RetentionTier[];
}

export interface RetentionPlan {
  keep: RetentionDecision[];
  prune: RetentionDecision[];
  ignored: string[];
}

/** Formata um timestamp UTC no padrão usado pelos arquivos de backup. */
export function formatBackupTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** Constrói o nome canônico de um pacote de backup criptografado. */
export function buildBackupFileName(date: Date, ext: "age" | "gpg"): string {
  return `garagem-backup-${formatBackupTimestamp(date)}.tar.gz.${ext}`;
}

/** Extrai timestamp UTC de um nome de arquivo de backup. Retorna null se não for backup. */
export function parseBackupFileName(fileName: string): ParsedBackupEntry | null {
  const match = fileName.match(BACKUP_ARCHIVE_RE);
  if (!match) return null;

  const [, y, mo, d, h, mi, s, ext] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);

  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }

  return {
    fileName,
    timestamp: date,
    ext: ext as "age" | "gpg",
  };
}

function getUtcDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function getUtcMonthKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

/** Chave de semana ISO-8601 em UTC (ex.: 2026-W49). */
export function getUtcIsoWeekKey(date: Date): string {
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // Quinta-feira da semana atual define o ano ISO.
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

/**
 * Planeja quais backups manter e quais podar seguindo GFS (diário/semanal/mensal).
 * Dentro de cada balde (dia, semana ISO, mês), escolhe o backup mais recente daquele período.
 */
export function planRetention(
  fileNames: string[],
  policy: RetentionPolicy,
): RetentionPlan {
  if (policy.daily < 0 || policy.weekly < 0 || policy.monthly < 0) {
    throw new Error("Política de retenção inválida: contagens não podem ser negativas.");
  }

  const parsed: ParsedBackupEntry[] = [];
  const ignored: string[] = [];

  for (const name of fileNames) {
    const entry = parseBackupFileName(name);
    if (entry) {
      parsed.push(entry);
    } else {
      ignored.push(name);
    }
  }

  // Mais recente primeiro; desempate determinístico por nome.
  parsed.sort(
    (a, b) =>
      b.timestamp.getTime() - a.timestamp.getTime() ||
      b.fileName.localeCompare(a.fileName),
  );

  const reasonsByFile = new Map<string, Set<RetentionTier>>();
  const markKeep = (fileName: string, tier: RetentionTier) => {
    let set = reasonsByFile.get(fileName);
    if (!set) {
      set = new Set<RetentionTier>();
      reasonsByFile.set(fileName, set);
    }
    set.add(tier);
  };

  // Regra de segurança: nunca apaga o backup mais recente se existir ao menos um.
  if (parsed.length > 0) {
    markKeep(parsed[0].fileName, "latest");
  }

  const keptDays = new Set<string>();
  const keptWeeks = new Set<string>();
  const keptMonths = new Set<string>();

  for (const entry of parsed) {
    const dayKey = getUtcDayKey(entry.timestamp);
    if (!keptDays.has(dayKey) && keptDays.size < policy.daily) {
      keptDays.add(dayKey);
      markKeep(entry.fileName, "daily");
    }

    const weekKey = getUtcIsoWeekKey(entry.timestamp);
    if (!keptWeeks.has(weekKey) && keptWeeks.size < policy.weekly) {
      keptWeeks.add(weekKey);
      markKeep(entry.fileName, "weekly");
    }

    const monthKey = getUtcMonthKey(entry.timestamp);
    if (!keptMonths.has(monthKey) && keptMonths.size < policy.monthly) {
      keptMonths.add(monthKey);
      markKeep(entry.fileName, "monthly");
    }
  }

  const keep: RetentionDecision[] = [];
  const prune: RetentionDecision[] = [];

  for (const entry of parsed) {
    const reasons = reasonsByFile.get(entry.fileName);
    if (reasons && reasons.size > 0) {
      keep.push({
        fileName: entry.fileName,
        timestamp: entry.timestamp.toISOString(),
        reasons: Array.from(reasons),
      });
    } else {
      prune.push({
        fileName: entry.fileName,
        timestamp: entry.timestamp.toISOString(),
        reasons: [],
      });
    }
  }

  return { keep, prune, ignored };
}

/** Retorna os arquivos acompanhantes (.sha256 e .manifest.json) de um archive. */
export function getSidecarFileNames(archiveFileName: string): string[] {
  return [`${archiveFileName}.sha256`, `${archiveFileName}.manifest.json`];
}
