/**
 * Operações PostgreSQL seguras para backup lógico e restore drill:
 * - Credenciais passadas via env PG* (nunca senha em argv).
 * - Contagem exata de linhas por tabela em transação READ ONLY + REPEATABLE READ
 *   (compatível com usuário somente leitura no Postgres).
 * - Suporte a `pg_dump` (padrão) e `supabase db dump` (CLI oficial).
 */

import path from "node:path";
import { execCommand } from "./exec";
import type { BackupDbEngine } from "./manifest";
import { parsePgConnectionEnv } from "./mask";

export const MANAGED_SCHEMAS_EXCLUDED = [
  "auth",
  "storage",
  "realtime",
  "supabase_functions",
  "vault",
  "extensions",
  "pgbouncer",
];

function quoteSqlIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

function quoteSqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function buildPgEnv(rawUrl: string): NodeJS.ProcessEnv {
  const pg = parsePgConnectionEnv(rawUrl);
  return {
    ...process.env,
    PGHOST: pg.PGHOST,
    PGPORT: pg.PGPORT,
    PGUSER: pg.PGUSER,
    PGDATABASE: pg.PGDATABASE,
    ...(pg.PGPASSWORD ? { PGPASSWORD: pg.PGPASSWORD } : {}),
    ...(pg.PGSSLMODE ? { PGSSLMODE: pg.PGSSLMODE } : {}),
  };
}

/**
 * Executa um SQL via stdin no `psql` com credenciais apenas em env PG*.
 */
export async function runPsqlSql(
  rawUrl: string,
  sql: string,
  options: {
    tuplesOnly?: boolean;
    secretsToMask?: Iterable<string>;
  } = {},
): Promise<string> {
  const args = ["-v", "ON_ERROR_STOP=1", "-X"];
  if (options.tuplesOnly) {
    args.push("-t", "-A", "-F", "\t");
  }
  const result = await execCommand("psql", args, {
    env: buildPgEnv(rawUrl),
    stdin: sql,
    secretsToMask: options.secretsToMask,
  });
  return result.stdout;
}

/**
 * Executa um arquivo `.sql` no `psql` com `ON_ERROR_STOP=1`.
 */
export async function runPsqlFile(
  rawUrl: string,
  filePath: string,
  secretsToMask?: Iterable<string>,
): Promise<void> {
  await execCommand(
    "psql",
    ["-v", "ON_ERROR_STOP=1", "-X", "-f", filePath],
    {
      env: buildPgEnv(rawUrl),
      secretsToMask,
    },
  );
}

/**
 * Consulta a contagem exata de linhas de todas as tabelas do schema `public`
 * em uma única transação `READ ONLY` com isolamento `REPEATABLE READ`.
 */
export async function countPublicTablesRows(
  rawUrl: string,
  secretsToMask?: Iterable<string>,
): Promise<Record<string, number>> {
  const listSql = `
SELECT c.relname
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname;
`;

  const listOutput = await runPsqlSql(rawUrl, listSql, {
    tuplesOnly: true,
    secretsToMask,
  });

  const tableNames = listOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (tableNames.length === 0) {
    return {};
  }

  const unionParts = tableNames.map(
    (name) =>
      `SELECT ${quoteSqlLiteral(name)} AS tbl, count(*)::bigint AS cnt FROM public.${quoteSqlIdent(name)}`,
  );

  const countSql = [
    "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    `${unionParts.join("\nUNION ALL\n")};`,
    "COMMIT;",
  ].join("\n");

  const countOutput = await runPsqlSql(rawUrl, countSql, {
    tuplesOnly: true,
    secretsToMask,
  });

  const counts: Record<string, number> = {};
  for (const line of countOutput.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes("\t")) continue;
    const [tableName, countStr] = trimmed.split("\t");
    if (!tableName || !/^\d+$/.test(countStr ?? "")) continue;
    counts[tableName] = Number(countStr);
  }

  return counts;
}

export interface DumpPostgresOptions {
  databaseUrl: string;
  engine: BackupDbEngine;
  includeRoles: boolean;
  outputDir: string;
  secretsToMask?: Iterable<string>;
}

export interface DumpPostgresResult {
  dumpFiles: string[];
  rolesIncluded: boolean;
  warnings: string[];
}

/**
 * Gera o dump lógico de schema, dados (formato COPY) e opcionalmente roles.
 * - `pg_dump`: usa `--schema=public --no-owner --no-privileges` (credenciais em env PG*).
 * - `supabase-cli`: segue a doc oficial da Supabase (`--role-only`, schema e `--data-only --use-copy`).
 */
export async function dumpPostgresLogical(
  options: DumpPostgresOptions,
): Promise<DumpPostgresResult> {
  const dumpFiles: string[] = [];
  const warnings: string[] = [];
  let rolesIncluded = false;

  const schemaPath = path.join(options.outputDir, "schema.sql");
  const dataPath = path.join(options.outputDir, "data.sql");
  const rolesPath = path.join(options.outputDir, "roles.sql");

  if (options.engine === "supabase-cli") {
    if (options.includeRoles) {
      await execCommand(
        "supabase",
        ["db", "dump", "--db-url", options.databaseUrl, "-f", rolesPath, "--role-only"],
        { secretsToMask: options.secretsToMask },
      );
      dumpFiles.push("roles.sql");
      rolesIncluded = true;
    }

    await execCommand(
      "supabase",
      ["db", "dump", "--db-url", options.databaseUrl, "-f", schemaPath],
      { secretsToMask: options.secretsToMask },
    );
    dumpFiles.push("schema.sql");

    await execCommand(
      "supabase",
      [
        "db",
        "dump",
        "--db-url",
        options.databaseUrl,
        "-f",
        dataPath,
        "--use-copy",
        "--data-only",
        "-x",
        "storage.buckets_vectors",
        "-x",
        "storage.vector_indexes",
      ],
      { secretsToMask: options.secretsToMask },
    );
    dumpFiles.push("data.sql");

    return { dumpFiles, rolesIncluded, warnings };
  }

  // Motor padrão: pg_dump nativo (não precisa de Docker Desktop nem Supabase CLI).
  const pgEnv = buildPgEnv(options.databaseUrl);

  if (options.includeRoles) {
    try {
      await execCommand(
        "pg_dumpall",
        ["--roles-only", "--no-role-passwords", "-f", rolesPath],
        { env: pgEnv, secretsToMask: options.secretsToMask },
      );
      dumpFiles.push("roles.sql");
      rolesIncluded = true;
    } catch (err) {
      warnings.push(
        `Aviso: não foi possível exportar roles globais com pg_dumpall (esperado em usuário sem permissão em pg_authid no Supabase Free): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  await execCommand(
    "pg_dump",
    [
      "--schema-only",
      "--schema=public",
      "--no-owner",
      "--no-privileges",
      "--file",
      schemaPath,
    ],
    { env: pgEnv, secretsToMask: options.secretsToMask },
  );
  dumpFiles.push("schema.sql");

  await execCommand(
    "pg_dump",
    [
      "--data-only",
      "--schema=public",
      "--no-owner",
      "--no-privileges",
      "--file",
      dataPath,
    ],
    { env: pgEnv, secretsToMask: options.secretsToMask },
  );
  dumpFiles.push("data.sql");

  return { dumpFiles, rolesIncluded, warnings };
}

/**
 * Recria o schema `public` num Postgres DESCARTÁVEL local antes do drill.
 */
export async function resetPublicSchemaDisposable(
  rawUrl: string,
  secretsToMask?: Iterable<string>,
): Promise<void> {
  const sql = `
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
`;
  await runPsqlSql(rawUrl, sql, { secretsToMask });
}
