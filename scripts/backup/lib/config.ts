/**
 * Carregamento e validação fail-closed das variáveis de ambiente para backup e restore.
 * Nenhuma credencial é lida de arquivo versionado; tudo vem do ambiente em tempo de execução.
 */

import path from "node:path";
import {
  assertBackupSourceUrl,
  assertSafeRestoreTargetUrl,
  type ParsedDatabaseTarget,
  type RestoreGuardOptions,
} from "./guard";
import type {
  BackupCryptoTool,
  BackupDbEngine,
  RetentionPolicy,
} from "./manifest";

export interface R2StorageBackupConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  localMirrorDir: string;
}

export interface SupabaseStorageBackupConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  buckets: string[];
  localMirrorDir: string;
  includePrivateDocsInArchive: boolean;
}

export interface LocalStorageBackupConfig {
  sourceDir: string;
  bucketId: string;
  includeInArchive: boolean;
}

export interface BackupConfig {
  database: ParsedDatabaseTarget;
  dbEngine: BackupDbEngine;
  includeRoles: boolean;
  localDir: string;
  cryptoTool: BackupCryptoTool;
  ageRecipients: string[];
  gpgPassphrase?: string;
  gpgRecipient?: string;
  r2?: R2StorageBackupConfig;
  supabaseStorage?: SupabaseStorageBackupConfig;
  localStorage?: LocalStorageBackupConfig;
  offsiteRemote?: string;
  rcloneConfigPath?: string;
  retention: RetentionPolicy;
  /** Lista de segredos conhecidos para mascarar em todos os logs/erros. */
  secretsToMask: string[];
}

export interface RestoreConfig {
  database: ParsedDatabaseTarget;
  cryptoTool?: BackupCryptoTool;
  ageIdentityFile?: string;
  ageIdentityContent?: string;
  gpgPassphrase?: string;
  localDir?: string;
  secretsToMask: string[];
}

function requireEnv(env: NodeJS.Dict<string>, name: string, hint: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Variável obrigatória ausente: ${name}. ${hint}`);
  }
  return value;
}

function parseBooleanEnv(
  env: NodeJS.Dict<string>,
  name: string,
  defaultValue: boolean,
): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return defaultValue;
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "sim") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "nao") return false;
  throw new Error(
    `Valor inválido para ${name}: "${raw}". Use "1"/"0" ou "true"/"false".`,
  );
}

function parseNonNegativeIntEnv(
  env: NodeJS.Dict<string>,
  name: string,
  defaultValue: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return defaultValue;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Valor inválido para ${name}: "${raw}". Informe um número inteiro >= 0.`);
  }
  return Number(raw);
}

function parseCsvEnv(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function extractPasswordFromUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    return parsed.password ? decodeURIComponent(parsed.password) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Carrega e valida toda a configuração do backup lógico + Storage (fail-closed).
 */
export function loadBackupConfig(
  env: NodeJS.Dict<string> = process.env,
): BackupConfig {
  const secretsToMask: string[] = [];

  const database = assertBackupSourceUrl(
    env.BACKUP_DATABASE_URL,
    "BACKUP_DATABASE_URL",
  );
  const dbPass = extractPasswordFromUrl(database.rawUrl);
  if (dbPass) secretsToMask.push(dbPass);
  secretsToMask.push(database.rawUrl);

  const rawEngine = (env.BACKUP_DB_ENGINE?.trim() || "pg_dump").toLowerCase();
  if (rawEngine !== "pg_dump" && rawEngine !== "supabase-cli") {
    throw new Error(
      `BACKUP_DB_ENGINE inválido: "${rawEngine}". Valores aceitos: "pg_dump" ou "supabase-cli".`,
    );
  }
  const dbEngine: BackupDbEngine = rawEngine;

  const includeRoles = parseBooleanEnv(
    env,
    "BACKUP_INCLUDE_ROLES",
    dbEngine === "supabase-cli",
  );

  const localDir = path.resolve(
    requireEnv(
      env,
      "BACKUP_LOCAL_DIR",
      "Informe o diretório privado local onde o backup criptografado será gravado (ex.: HD externo criptografado).",
    ),
  );

  const rawCrypto = (env.BACKUP_CRYPTO_TOOL?.trim() || "age").toLowerCase();
  if (rawCrypto !== "age" && rawCrypto !== "gpg") {
    throw new Error(
      `BACKUP_CRYPTO_TOOL inválido: "${rawCrypto}". Valores aceitos: "age" (recomendado) ou "gpg".`,
    );
  }
  const cryptoTool: BackupCryptoTool = rawCrypto;

  let ageRecipients: string[] = [];
  let gpgPassphrase: string | undefined;
  let gpgRecipient: string | undefined;

  if (cryptoTool === "age") {
    ageRecipients = parseCsvEnv(env.BACKUP_AGE_RECIPIENT);
    if (ageRecipients.length === 0) {
      throw new Error(
        "Variável obrigatória ausente: BACKUP_AGE_RECIPIENT. " +
          "Gere um par de chaves com `age-keygen -o chave.txt`, guarde a chave privada no cofre e informe a chave pública (`age1...`) em BACKUP_AGE_RECIPIENT.",
      );
    }
    for (const recipient of ageRecipients) {
      if (!recipient.startsWith("age1") && !recipient.startsWith("ssh-")) {
        throw new Error(
          `BACKUP_AGE_RECIPIENT inválido ("${recipient.slice(0, 12)}..."): esperado prefixo "age1" ou chave SSH pública.`,
        );
      }
    }
  } else {
    gpgRecipient = env.BACKUP_GPG_RECIPIENT?.trim() || undefined;
    gpgPassphrase = env.BACKUP_GPG_PASSPHRASE?.trim() || undefined;
    if (!gpgRecipient && !gpgPassphrase) {
      throw new Error(
        "Criptografia GPG exige BACKUP_GPG_PASSPHRASE (mínimo 16 caracteres) ou BACKUP_GPG_RECIPIENT.",
      );
    }
    if (gpgPassphrase) {
      if (gpgPassphrase.length < 16) {
        throw new Error(
          "BACKUP_GPG_PASSPHRASE muito curta: use no mínimo 16 caracteres aleatórios guardados no cofre.",
        );
      }
      secretsToMask.push(gpgPassphrase);
    }
  }

  let r2: R2StorageBackupConfig | undefined;
  const r2Enabled = parseBooleanEnv(env, "BACKUP_R2_ENABLED", false);
  if (r2Enabled) {
    const accountId = requireEnv(
      env,
      "BACKUP_R2_ACCOUNT_ID",
      "Informe o Account ID da Cloudflare para o espelho somente leitura do R2.",
    );
    const accessKeyId = requireEnv(
      env,
      "BACKUP_R2_ACCESS_KEY_ID",
      "Crie um token R2 com permissão APENAS Object Read Only no bucket de produção.",
    );
    const secretAccessKey = requireEnv(
      env,
      "BACKUP_R2_SECRET_ACCESS_KEY",
      "Informe a Secret Access Key do token R2 somente leitura.",
    );
    const bucket = requireEnv(
      env,
      "BACKUP_R2_BUCKET",
      "Informe o nome do bucket R2 (ex.: garagem-estoque).",
    );
    const localMirrorDir = path.resolve(
      requireEnv(
        env,
        "BACKUP_R2_LOCAL_MIRROR_DIR",
        "Informe a pasta local no HD externo onde as fotos do R2 serão espelhadas incrementalmente.",
      ),
    );
    secretsToMask.push(accessKeyId, secretAccessKey);
    r2 = { accountId, accessKeyId, secretAccessKey, bucket, localMirrorDir };
  }

  let supabaseStorage: SupabaseStorageBackupConfig | undefined;
  const supabaseBuckets = parseCsvEnv(env.BACKUP_SUPABASE_STORAGE_BUCKETS);
  if (supabaseBuckets.length > 0) {
    const endpoint = requireEnv(
      env,
      "BACKUP_SUPABASE_S3_ENDPOINT",
      "Informe o endpoint S3 do Supabase Storage (https://<ref>.storage.supabase.co/storage/v1/s3).",
    );
    const region = requireEnv(
      env,
      "BACKUP_SUPABASE_S3_REGION",
      "Informe a região do projeto Supabase (ex.: sa-east-1).",
    );
    const accessKeyId = requireEnv(
      env,
      "BACKUP_SUPABASE_S3_ACCESS_KEY_ID",
      "Informe a S3 Access Key ID gerada em Storage → Settings no Supabase.",
    );
    const secretAccessKey = requireEnv(
      env,
      "BACKUP_SUPABASE_S3_SECRET_ACCESS_KEY",
      "Informe a S3 Secret Access Key do Supabase Storage.",
    );
    const localMirrorDir = path.resolve(
      requireEnv(
        env,
        "BACKUP_SUPABASE_STORAGE_LOCAL_DIR",
        "Informe o diretório local privado para espelhar os buckets do Supabase Storage.",
      ),
    );
    const includePrivateDocsInArchive = parseBooleanEnv(
      env,
      "BACKUP_INCLUDE_PRIVATE_DOCS_IN_ARCHIVE",
      true,
    );
    secretsToMask.push(accessKeyId, secretAccessKey);
    supabaseStorage = {
      endpoint,
      region,
      accessKeyId,
      secretAccessKey,
      buckets: supabaseBuckets,
      localMirrorDir,
      includePrivateDocsInArchive,
    };
  }

  let localStorage: LocalStorageBackupConfig | undefined;
  if (env.BACKUP_STORAGE_LOCAL_DIR?.trim()) {
    localStorage = {
      sourceDir: path.resolve(env.BACKUP_STORAGE_LOCAL_DIR.trim()),
      bucketId: env.BACKUP_STORAGE_LOCAL_BUCKET_ID?.trim() || "local:fixtures",
      includeInArchive: parseBooleanEnv(
        env,
        "BACKUP_STORAGE_LOCAL_INCLUDE_IN_ARCHIVE",
        true,
      ),
    };
  }

  const offsiteRemote = env.BACKUP_OFFSITE_REMOTE?.trim() || undefined;
  const rcloneConfigPath = env.BACKUP_RCLONE_CONFIG?.trim()
    ? path.resolve(env.BACKUP_RCLONE_CONFIG.trim())
    : undefined;

  const retention: RetentionPolicy = {
    daily: parseNonNegativeIntEnv(env, "BACKUP_RETENTION_DAILY", 7),
    weekly: parseNonNegativeIntEnv(env, "BACKUP_RETENTION_WEEKLY", 4),
    monthly: parseNonNegativeIntEnv(env, "BACKUP_RETENTION_MONTHLY", 6),
  };

  return {
    database,
    dbEngine,
    includeRoles,
    localDir,
    cryptoTool,
    ageRecipients,
    gpgPassphrase,
    gpgRecipient,
    r2,
    supabaseStorage,
    localStorage,
    offsiteRemote,
    rcloneConfigPath,
    retention,
    secretsToMask,
  };
}

/**
 * Carrega e valida a configuração do drill / restauração com proteção anti-produção.
 */
export function loadRestoreConfig(
  env: NodeJS.Dict<string> = process.env,
  guardOptions: RestoreGuardOptions = {},
): RestoreConfig {
  const secretsToMask: string[] = [];

  const envProdHosts = parseCsvEnv(env.PRODUCTION_DB_HOSTS);
  const envProdRef = env.PRODUCTION_PROJECT_REF?.trim() || undefined;

  const database = assertSafeRestoreTargetUrl(
    env.RESTORE_DATABASE_URL,
    {
      ...guardOptions,
      productionHosts: [...envProdHosts, ...(guardOptions.productionHosts ?? [])],
      productionProjectRef: guardOptions.productionProjectRef ?? envProdRef,
    },
    "RESTORE_DATABASE_URL",
  );

  const dbPass = extractPasswordFromUrl(database.rawUrl);
  if (dbPass) secretsToMask.push(dbPass);
  secretsToMask.push(database.rawUrl);

  const ageIdentityFile = env.BACKUP_AGE_IDENTITY_FILE?.trim()
    ? path.resolve(env.BACKUP_AGE_IDENTITY_FILE.trim())
    : undefined;
  const ageIdentityContent = env.BACKUP_AGE_IDENTITY_CONTENT?.trim() || undefined;
  if (ageIdentityContent) {
    secretsToMask.push(ageIdentityContent);
  }

  const gpgPassphrase = env.BACKUP_GPG_PASSPHRASE?.trim() || undefined;
  if (gpgPassphrase) {
    secretsToMask.push(gpgPassphrase);
  }

  const rawCrypto = env.BACKUP_CRYPTO_TOOL?.trim().toLowerCase();
  let cryptoTool: BackupCryptoTool | undefined;
  if (rawCrypto) {
    if (rawCrypto !== "age" && rawCrypto !== "gpg") {
      throw new Error(`BACKUP_CRYPTO_TOOL inválido: "${rawCrypto}".`);
    }
    cryptoTool = rawCrypto;
  }

  const localDir = env.BACKUP_LOCAL_DIR?.trim()
    ? path.resolve(env.BACKUP_LOCAL_DIR.trim())
    : undefined;

  return {
    database,
    cryptoTool,
    ageIdentityFile,
    ageIdentityContent,
    gpgPassphrase,
    localDir,
    secretsToMask,
  };
}
