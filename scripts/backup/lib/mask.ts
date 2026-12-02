/**
 * Utilitários de mascaramento de credenciais e extração segura de parâmetros
 * de conexão Postgres (para evitar senhas em linha de comando ou logs).
 */

export interface PgConnectionEnv {
  PGHOST: string;
  PGPORT: string;
  PGUSER: string;
  PGDATABASE: string;
  PGPASSWORD?: string;
  PGSSLMODE?: string;
}

const GENERIC_URI_SECRET_RE =
  /((?:postgres(?:ql)?|https?|s3):\/\/[^:/\s@]+:)([^@\s/]+)(@)/gi;

const BEARER_SECRET_RE = /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{8,})/gi;

const ENV_ASSIGNMENT_SECRET_RE =
  /\b([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|PASSPHRASE|KEY|CREDENTIAL)[A-Z0-9_]*)=([^\s"'`]+)/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Mascara a senha de uma connection string Postgres mantendo usuário, host,
 * porta e banco visíveis para diagnóstico seguro.
 */
export function maskDatabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "<vazio>";

  try {
    const parsed = new URL(trimmed);
    const hasPassword = parsed.password.length > 0;
    const protocol = parsed.protocol;
    const userPart = parsed.username
      ? `${decodeURIComponent(parsed.username)}${hasPassword ? ":***" : ""}@`
      : "";
    const hostPort = parsed.port
      ? `${parsed.hostname}:${parsed.port}`
      : parsed.hostname;
    const pathPart = parsed.pathname || "";

    const safeParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      if (/pass|secret|token|key/i.test(key)) {
        safeParams.set(key, "***");
      } else {
        safeParams.set(key, value);
      }
    });
    const queryStr = safeParams.toString();
    return `${protocol}//${userPart}${hostPort}${pathPart}${queryStr ? `?${queryStr}` : ""}`;
  } catch {
    // Mesmo em URL malformada, nunca devolve a string crua (pode conter senha).
    return "<url-invalida-mascarada>";
  }
}

/**
 * Mascara segredos conhecidos e padrões comuns de credenciais antes de
 * gravar qualquer linha em stdout, stderr ou mensagens de erro.
 */
export function maskSecrets(
  text: string,
  knownSecrets: Iterable<string> = [],
): string {
  let result = text;

  // Ordena do maior para o menor para evitar substituição parcial de substrings.
  const uniqueSecrets = Array.from(
    new Set(
      Array.from(knownSecrets)
        .map((s) => s.trim())
        .filter((s) => s.length >= 4),
    ),
  ).sort((a, b) => b.length - a.length);

  for (const secret of uniqueSecrets) {
    const pattern = new RegExp(escapeRegExp(secret), "g");
    result = result.replace(pattern, "***");
  }

  result = result.replace(GENERIC_URI_SECRET_RE, "$1***$3");
  result = result.replace(BEARER_SECRET_RE, "$1***");
  result = result.replace(ENV_ASSIGNMENT_SECRET_RE, "$1=***");

  return result;
}

/**
 * Converte uma URL Postgres em variáveis de ambiente PG* para passar ao
 * `pg_dump` / `psql` sem expor a senha na linha de comando (`argv`).
 */
export function parsePgConnectionEnv(rawUrl: string): PgConnectionEnv {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL do Postgres inválida.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Protocolo inválido na URL do Postgres: esperado postgres:// ou postgresql:// (recebido ${parsed.protocol}).`,
    );
  }

  if (!parsed.hostname) {
    throw new Error("Host ausente na URL do Postgres.");
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  if (!database) {
    throw new Error("Nome do banco ausente na URL do Postgres.");
  }

  const env: PgConnectionEnv = {
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || "5432",
    PGUSER: parsed.username ? decodeURIComponent(parsed.username) : "postgres",
    PGDATABASE: database,
  };

  if (parsed.password) {
    env.PGPASSWORD = decodeURIComponent(parsed.password);
  }

  const sslmode = parsed.searchParams.get("sslmode");
  if (sslmode) {
    env.PGSSLMODE = sslmode;
  }

  return env;
}
