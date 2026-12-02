/**
 * Schema, validação e comparação do manifesto de backup lógico + Storage.
 * O manifesto armazena SOMENTE contagens e metadados estruturais — nunca dados
 * pessoais (LGPD) nem credenciais.
 */

export type BackupCryptoTool = "age" | "gpg";
export type BackupDbEngine = "pg_dump" | "supabase-cli";

export interface StorageBucketManifest {
  /** Identificador lógico do bucket (ex.: r2:garagem-estoque, supabase:documentos). */
  bucketId: string;
  source: "r2" | "supabase-s3" | "local";
  objectCount: number;
  totalBytes: number;
  includedInArchive: boolean;
}

export interface RetentionPolicy {
  daily: number;
  weekly: number;
  monthly: number;
}

export interface BackupManifest {
  version: 1;
  project: "garagem-site";
  createdAt: string;
  archiveFileName: string;
  archiveSha256: string;
  archiveSizeBytes: number;
  cryptoTool: BackupCryptoTool;
  database: {
    engine: BackupDbEngine;
    schemasIncluded: string[];
    schemasExcluded: string[];
    rolesIncluded: boolean;
    dumpFiles: string[];
    tables: Record<string, number>;
    totalRows: number;
  };
  storage: {
    buckets: StorageBucketManifest[];
    totalObjects: number;
    totalBytes: number;
  };
  retentionPolicy: RetentionPolicy;
}

export interface ActualRestoreSnapshot {
  tables: Record<string, number>;
  storageBuckets?: Array<{
    bucketId: string;
    objectCount: number;
    totalBytes: number;
  }>;
}

export interface TableDiff {
  table: string;
  expected: number | null;
  actual: number | null;
  reason: "missing" | "extra" | "count_mismatch";
}

export interface StorageDiff {
  bucketId: string;
  expectedObjects: number;
  actualObjects: number;
  expectedBytes: number;
  actualBytes: number;
}

export interface ManifestComparisonResult {
  ok: boolean;
  checkedTables: number;
  expectedTotalRows: number;
  actualTotalRows: number;
  tableDiffs: TableDiff[];
  storageDiffs: StorageDiff[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`Manifesto inválido: campo "${field}" deve ser inteiro >= 0.`);
  }
  return value;
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Manifesto inválido: campo "${field}" deve ser texto não vazio.`);
  }
  return value;
}

function assertStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
    throw new Error(`Manifesto inválido: campo "${field}" deve ser lista de textos.`);
  }
  return value;
}

/**
 * Faz parsing e validação estrita de um `manifest.json` (fail-closed).
 */
export function parseManifest(rawJson: string): BackupManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(
      `Manifesto JSON inválido: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!isPlainRecord(parsed)) {
    throw new Error("Manifesto inválido: raiz deve ser um objeto JSON.");
  }

  if (parsed.version !== 1) {
    throw new Error(
      `Manifesto inválido: versão não suportada (${String(parsed.version)}). Esperada: 1.`,
    );
  }

  if (parsed.project !== "garagem-site") {
    throw new Error(
      `Manifesto inválido: projeto inesperado (${String(parsed.project)}).`,
    );
  }

  const createdAt = assertNonEmptyString(parsed.createdAt, "createdAt");
  if (Number.isNaN(Date.parse(createdAt))) {
    throw new Error(`Manifesto inválido: createdAt não é data ISO válida (${createdAt}).`);
  }

  const archiveFileName = assertNonEmptyString(
    parsed.archiveFileName,
    "archiveFileName",
  );
  const archiveSha256 = assertNonEmptyString(parsed.archiveSha256, "archiveSha256");
  if (!/^[a-f0-9]{64}$/i.test(archiveSha256)) {
    throw new Error("Manifesto inválido: archiveSha256 deve ter 64 dígitos hexadecimais.");
  }
  const archiveSizeBytes = assertNonNegativeInt(
    parsed.archiveSizeBytes,
    "archiveSizeBytes",
  );

  if (parsed.cryptoTool !== "age" && parsed.cryptoTool !== "gpg") {
    throw new Error(
      `Manifesto inválido: cryptoTool não suportado (${String(parsed.cryptoTool)}).`,
    );
  }

  if (!isPlainRecord(parsed.database)) {
    throw new Error('Manifesto inválido: objeto "database" ausente.');
  }
  const db = parsed.database;
  if (db.engine !== "pg_dump" && db.engine !== "supabase-cli") {
    throw new Error(`Manifesto inválido: database.engine inválido (${String(db.engine)}).`);
  }

  if (!isPlainRecord(db.tables)) {
    throw new Error('Manifesto inválido: "database.tables" deve ser um mapa tabela -> contagem.');
  }
  const tables: Record<string, number> = {};
  for (const [tableName, count] of Object.entries(db.tables)) {
    tables[tableName] = assertNonNegativeInt(count, `database.tables.${tableName}`);
  }

  if (!isPlainRecord(parsed.storage)) {
    throw new Error('Manifesto inválido: objeto "storage" ausente.');
  }
  const st = parsed.storage;
  if (!Array.isArray(st.buckets)) {
    throw new Error('Manifesto inválido: "storage.buckets" deve ser uma lista.');
  }

  const buckets: StorageBucketManifest[] = st.buckets.map((entry, idx) => {
    if (!isPlainRecord(entry)) {
      throw new Error(`Manifesto inválido: storage.buckets[${idx}] deve ser objeto.`);
    }
    const source = entry.source;
    if (source !== "r2" && source !== "supabase-s3" && source !== "local") {
      throw new Error(
        `Manifesto inválido: storage.buckets[${idx}].source inválido (${String(source)}).`,
      );
    }
    if (typeof entry.includedInArchive !== "boolean") {
      throw new Error(
        `Manifesto inválido: storage.buckets[${idx}].includedInArchive deve ser booleano.`,
      );
    }
    return {
      bucketId: assertNonEmptyString(entry.bucketId, `storage.buckets[${idx}].bucketId`),
      source,
      objectCount: assertNonNegativeInt(
        entry.objectCount,
        `storage.buckets[${idx}].objectCount`,
      ),
      totalBytes: assertNonNegativeInt(
        entry.totalBytes,
        `storage.buckets[${idx}].totalBytes`,
      ),
      includedInArchive: entry.includedInArchive,
    };
  });

  if (!isPlainRecord(parsed.retentionPolicy)) {
    throw new Error('Manifesto inválido: objeto "retentionPolicy" ausente.');
  }

  return {
    version: 1,
    project: "garagem-site",
    createdAt,
    archiveFileName,
    archiveSha256: archiveSha256.toLowerCase(),
    archiveSizeBytes,
    cryptoTool: parsed.cryptoTool,
    database: {
      engine: db.engine,
      schemasIncluded: assertStringArray(
        db.schemasIncluded,
        "database.schemasIncluded",
      ),
      schemasExcluded: assertStringArray(
        db.schemasExcluded,
        "database.schemasExcluded",
      ),
      rolesIncluded: Boolean(db.rolesIncluded),
      dumpFiles: assertStringArray(db.dumpFiles, "database.dumpFiles"),
      tables,
      totalRows: assertNonNegativeInt(db.totalRows, "database.totalRows"),
    },
    storage: {
      buckets,
      totalObjects: assertNonNegativeInt(st.totalObjects, "storage.totalObjects"),
      totalBytes: assertNonNegativeInt(st.totalBytes, "storage.totalBytes"),
    },
    retentionPolicy: {
      daily: assertNonNegativeInt(parsed.retentionPolicy.daily, "retentionPolicy.daily"),
      weekly: assertNonNegativeInt(
        parsed.retentionPolicy.weekly,
        "retentionPolicy.weekly",
      ),
      monthly: assertNonNegativeInt(
        parsed.retentionPolicy.monthly,
        "retentionPolicy.monthly",
      ),
    },
  };
}

/**
 * Compara as contagens esperadas do manifesto com as contagens reais obtidas
 * após a restauração em um Postgres descartável (e opcionalmente no Storage).
 */
export function compareManifestWithRestore(
  expected: BackupManifest,
  actual: ActualRestoreSnapshot,
): ManifestComparisonResult {
  const tableDiffs: TableDiff[] = [];
  const allTableNames = Array.from(
    new Set([...Object.keys(expected.database.tables), ...Object.keys(actual.tables)]),
  ).sort();

  let actualTotalRows = 0;

  for (const table of allTableNames) {
    const hasExpected = Object.prototype.hasOwnProperty.call(
      expected.database.tables,
      table,
    );
    const hasActual = Object.prototype.hasOwnProperty.call(actual.tables, table);
    const expCount = hasExpected ? expected.database.tables[table] : null;
    const actCount = hasActual ? actual.tables[table] : null;

    if (actCount !== null) {
      actualTotalRows += actCount;
    }

    if (hasExpected && !hasActual) {
      tableDiffs.push({ table, expected: expCount, actual: null, reason: "missing" });
    } else if (!hasExpected && hasActual) {
      tableDiffs.push({ table, expected: null, actual: actCount, reason: "extra" });
    } else if (expCount !== actCount) {
      tableDiffs.push({
        table,
        expected: expCount,
        actual: actCount,
        reason: "count_mismatch",
      });
    }
  }

  const storageDiffs: StorageDiff[] = [];
  if (actual.storageBuckets) {
    const actualByBucket = new Map(
      actual.storageBuckets.map((b) => [b.bucketId, b]),
    );
    for (const expBucket of expected.storage.buckets) {
      const actBucket = actualByBucket.get(expBucket.bucketId);
      if (!actBucket) {
        if (expBucket.includedInArchive) {
          storageDiffs.push({
            bucketId: expBucket.bucketId,
            expectedObjects: expBucket.objectCount,
            actualObjects: 0,
            expectedBytes: expBucket.totalBytes,
            actualBytes: 0,
          });
        }
        continue;
      }

      if (
        actBucket.objectCount !== expBucket.objectCount ||
        actBucket.totalBytes !== expBucket.totalBytes
      ) {
        storageDiffs.push({
          bucketId: expBucket.bucketId,
          expectedObjects: expBucket.objectCount,
          actualObjects: actBucket.objectCount,
          expectedBytes: expBucket.totalBytes,
          actualBytes: actBucket.totalBytes,
        });
      }
    }
  }

  return {
    ok: tableDiffs.length === 0 && storageDiffs.length === 0,
    checkedTables: Object.keys(expected.database.tables).length,
    expectedTotalRows: expected.database.totalRows,
    actualTotalRows,
    tableDiffs,
    storageDiffs,
  };
}

/** Formata linha compatível com `sha256sum -c`. */
export function formatSha256File(hashHex: string, fileName: string): string {
  return `${hashHex.toLowerCase()}  ${fileName}\n`;
}

/** Extrai hash SHA-256 e nome de arquivo de um arquivo `.sha256`. */
export function parseSha256File(content: string): {
  hash: string;
  fileName: string;
} {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  if (!firstLine) {
    throw new Error("Arquivo .sha256 vazio.");
  }

  const match = firstLine.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
  if (!match) {
    throw new Error(`Formato inválido no arquivo .sha256: "${firstLine}".`);
  }

  return {
    hash: match[1].toLowerCase(),
    fileName: match[2].trim(),
  };
}
