/**
 * Backup incremental de Storage (Cloudflare R2 somente leitura, Supabase Storage S3
 * opt-in, ou diretório local de fixture para drills) e envio off-site via rclone.
 * Credenciais S3 são injetadas apenas via variáveis RCLONE_CONFIG_* no processo filho.
 */

import fs from "node:fs/promises";
import path from "node:path";
import type {
  LocalStorageBackupConfig,
  R2StorageBackupConfig,
  SupabaseStorageBackupConfig,
} from "./config";
import { summarizeDirectoryObjects } from "./crypto";
import { execCommand } from "./exec";
import type { StorageBucketManifest } from "./manifest";

/**
 * Espelha incrementalmente o bucket Cloudflare R2 (fotos novas, egress = 0)
 * usando token somente leitura (`no_check_bucket=true`) e `rclone copy`
 * (nunca `sync`, para não apagar histórico local se um objeto sumir na origem).
 */
export async function backupR2Bucket(
  cfg: R2StorageBackupConfig,
  secretsToMask: Iterable<string>,
): Promise<StorageBucketManifest> {
  await fs.mkdir(cfg.localMirrorDir, { recursive: true });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    RCLONE_CONFIG_GARAGEM_R2_RO_TYPE: "s3",
    RCLONE_CONFIG_GARAGEM_R2_RO_PROVIDER: "Cloudflare",
    RCLONE_CONFIG_GARAGEM_R2_RO_ENV_AUTH: "false",
    RCLONE_CONFIG_GARAGEM_R2_RO_ACCESS_KEY_ID: cfg.accessKeyId,
    RCLONE_CONFIG_GARAGEM_R2_RO_SECRET_ACCESS_KEY: cfg.secretAccessKey,
    RCLONE_CONFIG_GARAGEM_R2_RO_ENDPOINT: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    RCLONE_CONFIG_GARAGEM_R2_RO_REGION: "auto",
    RCLONE_CONFIG_GARAGEM_R2_RO_ACL: "private",
    RCLONE_CONFIG_GARAGEM_R2_RO_NO_CHECK_BUCKET: "true",
  };

  await execCommand(
    "rclone",
    [
      "copy",
      `garagem_r2_ro:${cfg.bucket}`,
      cfg.localMirrorDir,
      "--checksum",
      "--fast-list",
      "--transfers",
      "4",
      "--checkers",
      "8",
    ],
    { env, secretsToMask },
  );

  const summary = await summarizeDirectoryObjects(cfg.localMirrorDir);
  return {
    bucketId: `r2:${cfg.bucket}`,
    source: "r2",
    objectCount: summary.objectCount,
    totalBytes: summary.totalBytes,
    includedInArchive: false,
  };
}

/**
 * Copia incrementalmente buckets configurados do Supabase Storage via protocolo S3.
 * ATENÇÃO: consome cota de egress do Supabase. Use principalmente para `documentos`
 * (bucket privado pequeno/crítico por LGPD), evitando re-download diário do legado `veiculos`.
 */
export async function backupSupabaseStorageBuckets(
  cfg: SupabaseStorageBackupConfig,
  stagingStorageDir: string | null,
  secretsToMask: Iterable<string>,
): Promise<StorageBucketManifest[]> {
  const results: StorageBucketManifest[] = [];

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    RCLONE_CONFIG_GARAGEM_SUPA_S3_TYPE: "s3",
    RCLONE_CONFIG_GARAGEM_SUPA_S3_PROVIDER: "Other",
    RCLONE_CONFIG_GARAGEM_SUPA_S3_ENV_AUTH: "false",
    RCLONE_CONFIG_GARAGEM_SUPA_S3_ACCESS_KEY_ID: cfg.accessKeyId,
    RCLONE_CONFIG_GARAGEM_SUPA_S3_SECRET_ACCESS_KEY: cfg.secretAccessKey,
    RCLONE_CONFIG_GARAGEM_SUPA_S3_ENDPOINT: cfg.endpoint,
    RCLONE_CONFIG_GARAGEM_SUPA_S3_REGION: cfg.region,
    RCLONE_CONFIG_GARAGEM_SUPA_S3_FORCE_PATH_STYLE: "true",
    RCLONE_CONFIG_GARAGEM_SUPA_S3_NO_CHECK_BUCKET: "true",
  };

  for (const bucket of cfg.buckets) {
    const bucketMirrorDir = path.join(cfg.localMirrorDir, bucket);
    await fs.mkdir(bucketMirrorDir, { recursive: true });

    await execCommand(
      "rclone",
      [
        "copy",
        `garagem_supa_s3:${bucket}`,
        bucketMirrorDir,
        "--checksum",
        "--transfers",
        "2",
      ],
      { env, secretsToMask },
    );

    const summary = await summarizeDirectoryObjects(bucketMirrorDir);
    const shouldInclude =
      cfg.includePrivateDocsInArchive &&
      stagingStorageDir !== null &&
      bucket === "documentos";

    if (shouldInclude && stagingStorageDir) {
      const destInStaging = path.join(stagingStorageDir, `supabase__${bucket}`);
      await fs.cp(bucketMirrorDir, destInStaging, { recursive: true });
    }

    results.push({
      bucketId: `supabase:${bucket}`,
      source: "supabase-s3",
      objectCount: summary.objectCount,
      totalBytes: summary.totalBytes,
      includedInArchive: shouldInclude,
    });
  }

  return results;
}

/**
 * Backup de diretório local de objetos (usado em drills locais e testes sem rede).
 */
export async function backupLocalStorageDir(
  cfg: LocalStorageBackupConfig,
  stagingStorageDir: string | null,
): Promise<StorageBucketManifest> {
  const stat = await fs.stat(cfg.sourceDir).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(
      `BACKUP_STORAGE_LOCAL_DIR não existe ou não é diretório: ${cfg.sourceDir}`,
    );
  }

  const summary = await summarizeDirectoryObjects(cfg.sourceDir);
  const includedInArchive = cfg.includeInArchive && stagingStorageDir !== null;
  if (includedInArchive && stagingStorageDir) {
    const safeDirName = cfg.bucketId.replace(/[^a-zA-Z0-9._-]/g, "__");
    const destInStaging = path.join(stagingStorageDir, safeDirName);
    await fs.cp(cfg.sourceDir, destInStaging, { recursive: true });
  }

  return {
    bucketId: cfg.bucketId,
    source: "local",
    objectCount: summary.objectCount,
    totalBytes: summary.totalBytes,
    includedInArchive,
  };
}

/**
 * Envia arquivos JÁ criptografados (.age/.gpg + .sha256 + .manifest.json)
 * para um remote off-site privado configurado no rclone (ex.: rclone crypt → Drive/B2/R2).
 */
export async function uploadEncryptedArtifactsOffsite(
  artifactPaths: string[],
  offsiteRemote: string,
  rcloneConfigPath: string | undefined,
  secretsToMask: Iterable<string>,
): Promise<void> {
  for (const filePath of artifactPaths) {
    const args: string[] = [];
    if (rcloneConfigPath) {
      args.push("--config", rcloneConfigPath);
    }
    args.push("copy", filePath, offsiteRemote, "--checksum");
    await execCommand("rclone", args, { secretsToMask });
  }
}
