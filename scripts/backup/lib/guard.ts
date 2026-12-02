/**
 * Proteções contra erro operacional em produção:
 * - Impede dump em Transaction Pooler (porta 6543 / pgbouncer=true).
 * - Recusa restauração em cima do banco de produção (Supabase ou host remoto)
 *   por padrão, permitindo somente Postgres local/descartável em drills.
 */

import { maskDatabaseUrl } from "./mask";

const LOCAL_DISPOSABLE_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
  "postgres",
  "host.docker.internal",
]);

export interface ParsedDatabaseTarget {
  rawUrl: string;
  maskedUrl: string;
  hostname: string;
  port: string;
  database: string;
  username: string;
}

export interface RestoreGuardOptions {
  /** Lista extra de hosts de produção que NUNCA podem receber restore. */
  productionHosts?: string[];
  /** Ref do projeto Supabase de produção (ex.: abcdefghijklmnopqrst) bloqueado mesmo em DR. */
  productionProjectRef?: string;
  /** Permite destino remoto APENAS em recuperação real de desastre em projeto NOVO. */
  allowRemoteDisasterRecovery?: boolean;
  /** Exige confirmação explícita repetindo o hostname exato em modo DR remoto. */
  confirmDisasterRecoveryHost?: string;
}

export function isSupabaseHost(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  return (
    host === "supabase.co" ||
    host.endsWith(".supabase.co") ||
    host === "supabase.com" ||
    host.endsWith(".supabase.com") ||
    host === "supabase.in" ||
    host.endsWith(".supabase.in")
  );
}

export function isLocalDisposableHost(hostname: string): boolean {
  return LOCAL_DISPOSABLE_HOSTS.has(normalizeHostname(hostname));
}

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function parsePostgresUrl(rawUrl: string | undefined, varName: string): URL {
  if (!rawUrl?.trim()) {
    throw new Error(
      `Variável obrigatória ausente: ${varName}. Defina a URL de conexão no ambiente antes de executar.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(
      `${varName} inválida: não foi possível interpretar como URL Postgres.`,
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `${varName} inválida: protocolo deve ser postgresql:// ou postgres://.`,
    );
  }

  if (!parsed.hostname) {
    throw new Error(`${varName} inválida: hostname ausente.`);
  }

  const database = parsed.pathname.replace(/^\/+/, "");
  if (!database) {
    throw new Error(`${varName} inválida: nome do banco de dados ausente.`);
  }

  return parsed;
}

/**
 * Valida a URL de origem para leitura/dump lógico.
 * Bloqueia Transaction Pooler (porta 6543 / pgbouncer=true), incompatível com pg_dump.
 */
export function assertBackupSourceUrl(
  rawUrl: string | undefined,
  varName = "BACKUP_DATABASE_URL",
): ParsedDatabaseTarget {
  const parsed = parsePostgresUrl(rawUrl, varName);
  const port = parsed.port || "5432";
  const isPgBouncer = parsed.searchParams.get("pgbouncer") === "true";

  if (port === "6543" || isPgBouncer) {
    throw new Error(
      `${varName} aponta para Transaction Pooler (${maskDatabaseUrl(parsed.toString())}). ` +
        "O pg_dump exige conexão direta (porta 5432, DIRECT_URL) ou Session Pooler, nunca pgbouncer em modo transaction.",
    );
  }

  return {
    rawUrl: parsed.toString(),
    maskedUrl: maskDatabaseUrl(parsed.toString()),
    hostname: normalizeHostname(parsed.hostname),
    port,
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")),
    username: parsed.username ? decodeURIComponent(parsed.username) : "postgres",
  };
}

/**
 * Valida a URL de DESTINO da restauração.
 * Falha fechado para proteger produção:
 * 1. Bloqueia qualquer host/ref listado como produção (mesmo em modo DR).
 * 2. No modo padrão (drill), aceita SOMENTE Postgres local descartável.
 * 3. Em modo DR remoto, exige flag explícita + confirmação exata do hostname.
 */
export function assertSafeRestoreTargetUrl(
  rawUrl: string | undefined,
  options: RestoreGuardOptions = {},
  varName = "RESTORE_DATABASE_URL",
): ParsedDatabaseTarget {
  const parsed = parsePostgresUrl(rawUrl, varName);
  const hostname = normalizeHostname(parsed.hostname);
  const username = parsed.username
    ? decodeURIComponent(parsed.username)
    : "postgres";
  const maskedUrl = maskDatabaseUrl(parsed.toString());

  // 1. Bloqueio absoluto por ref do projeto de produção (no hostname ou no username pooler `postgres.<ref>`).
  const prodRef = options.productionProjectRef?.trim().toLowerCase();
  if (prodRef) {
    const refInHost = hostname.includes(prodRef);
    const refInUser = username.toLowerCase().includes(prodRef);
    if (refInHost || refInUser) {
      throw new Error(
        `BLOQUEIO DE SEGURANÇA: ${varName} (${maskedUrl}) referencia o projeto de produção (ref bloqueada). ` +
          "Restauração em cima da produção é proibida. Use um Postgres local descartável ou um projeto NOVO.",
      );
    }
  }

  // 2. Bloqueio absoluto por lista explícita de hosts de produção.
  const blockedHosts = new Set(
    (options.productionHosts ?? [])
      .map((h) => normalizeHostname(h))
      .filter(Boolean),
  );
  if (blockedHosts.has(hostname)) {
    throw new Error(
      `BLOQUEIO DE SEGURANÇA: ${varName} (${maskedUrl}) aponta para um host listado em PRODUCTION_DB_HOSTS. ` +
        "Operação recusada para proteger produção.",
    );
  }

  // 3. No modo padrão (drill), apenas hosts locais descartáveis são permitidos.
  if (!isLocalDisposableHost(hostname)) {
    if (!options.allowRemoteDisasterRecovery) {
      const reason = isSupabaseHost(hostname)
        ? `host Supabase remoto (${hostname})`
        : `host remoto não local (${hostname})`;
      throw new Error(
        `BLOQUEIO DE SEGURANÇA: restauração recusada em ${reason} (${maskedUrl}). ` +
          "Por padrão, o restore-drill só roda em Postgres local descartável (127.0.0.1, localhost, postgres). " +
          "Para recuperação real em um projeto NOVO, use --allow-remote-disaster-recovery e --confirm-host <hostname>.",
      );
    }

    const confirmedHost = options.confirmDisasterRecoveryHost
      ? normalizeHostname(options.confirmDisasterRecoveryHost)
      : "";
    if (!confirmedHost || confirmedHost !== hostname) {
      throw new Error(
        `BLOQUEIO DE SEGURANÇA: modo de recuperação remota exige --confirm-host exatamente igual a "${hostname}".`,
      );
    }
  }

  const port = parsed.port || "5432";
  if (port === "6543" || parsed.searchParams.get("pgbouncer") === "true") {
    throw new Error(
      `${varName} aponta para Transaction Pooler (porta 6543). Use conexão direta (porta 5432) para restauração.`,
    );
  }

  return {
    rawUrl: parsed.toString(),
    maskedUrl,
    hostname,
    port,
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, "")),
    username,
  };
}
