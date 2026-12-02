#!/usr/bin/env npx tsx
/**
 * Backup lógico completo e criptografado do Postgres (Supabase) + Storage (R2/Supabase S3).
 *
 * Uso:
 *   npx tsx scripts/backup/run-backup.ts [--dry-run] [--skip-storage] [--skip-offsite] [--skip-retention]
 *
 * Todas as credenciais vêm exclusivamente de variáveis de ambiente (fail-closed).
 * Consulte docs/operacao/backup-banco.md para o passo a passo completo.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBackupConfig, type BackupConfig } from "./lib/config";
import {
  computeFileSha256,
  createPrivateTempDir,
  createTarGzArchive,
  encryptFile,
  secureRemoveDir,
} from "./lib/crypto";
import {
  formatSha256File,
  type BackupManifest,
  type StorageBucketManifest,
} from "./lib/manifest";
import { maskSecrets } from "./lib/mask";
import {
  countPublicTablesRows,
  dumpPostgresLogical,
  MANAGED_SCHEMAS_EXCLUDED,
} from "./lib/postgres";
import {
  buildBackupFileName,
  getSidecarFileNames,
  planRetention,
} from "./lib/retention";
import {
  backupLocalStorageDir,
  backupR2Bucket,
  backupSupabaseStorageBuckets,
  uploadEncryptedArtifactsOffsite,
} from "./lib/storage";

export interface RunBackupFlags {
  dryRun: boolean;
  skipStorage: boolean;
  skipOffsite: boolean;
  skipRetention: boolean;
}

export interface RunBackupOutput {
  archivePath: string;
  sha256Path: string;
  manifestPath: string;
  manifest: BackupManifest;
  prunedArchives: string[];
  offsiteUploaded: boolean;
}

function parseFlags(argv: string[]): RunBackupFlags {
  const flags: RunBackupFlags = {
    dryRun: false,
    skipStorage: false,
    skipOffsite: false,
    skipRetention: false,
  };

  for (const arg of argv) {
    if (arg === "--dry-run") flags.dryRun = true;
    else if (arg === "--skip-storage") flags.skipStorage = true;
    else if (arg === "--skip-offsite") flags.skipOffsite = true;
    else if (arg === "--skip-retention") flags.skipRetention = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Uso: npx tsx scripts/backup/run-backup.ts [opções]",
          "",
          "Opções:",
          "  --dry-run         Valida configuração e simula retenção sem gerar arquivos",
          "  --skip-storage    Pula sincronização de Storage (R2/Supabase S3/local)",
          "  --skip-offsite    Pula envio para o destino off-site (BACKUP_OFFSITE_REMOTE)",
          "  --skip-retention  Pula limpeza GFS em BACKUP_LOCAL_DIR",
          "",
          "Documentação: docs/operacao/backup-banco.md",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      throw new Error(`Argumento desconhecido: "${arg}". Use --help para ver as opções.`);
    }
  }

  return flags;
}

function logSafe(message: string, secrets: Iterable<string>): void {
  console.log(`[backup] ${maskSecrets(message, secrets)}`);
}

export async function runBackup(
  config: BackupConfig,
  flags: RunBackupFlags,
  now = new Date(),
): Promise<RunBackupOutput> {
  const log = (msg: string) => logSafe(msg, config.secretsToMask);

  log(`Iniciando backup lógico (${config.dbEngine}) de ${config.database.maskedUrl}`);
  log(`Criptografia configurada: ${config.cryptoTool} | Destino local: ${config.localDir}`);
  log(
    `Retenção GFS: ${config.retention.daily} diários, ${config.retention.weekly} semanais, ${config.retention.monthly} mensais`,
  );

  if (flags.dryRun) {
    log("Modo --dry-run: configuração validada com sucesso.");
    const existingFiles = await fs.readdir(config.localDir).catch(() => []);
    const plan = planRetention(existingFiles, config.retention);
    log(
      `Simulação de retenção em ${config.localDir}: manter=${plan.keep.length}, podar=${plan.prune.length}, ignorados=${plan.ignored.length}`,
    );
    const dummyName = buildBackupFileName(now, config.cryptoTool);
    const emptyManifest: BackupManifest = {
      version: 1,
      project: "garagem-site",
      createdAt: now.toISOString(),
      archiveFileName: dummyName,
      archiveSha256: "0".repeat(64),
      archiveSizeBytes: 0,
      cryptoTool: config.cryptoTool,
      database: {
        engine: config.dbEngine,
        schemasIncluded: ["public"],
        schemasExcluded: MANAGED_SCHEMAS_EXCLUDED,
        rolesIncluded: config.includeRoles,
        dumpFiles: [],
        tables: {},
        totalRows: 0,
      },
      storage: { buckets: [], totalObjects: 0, totalBytes: 0 },
      retentionPolicy: config.retention,
    };
    return {
      archivePath: path.join(config.localDir, dummyName),
      sha256Path: path.join(config.localDir, `${dummyName}.sha256`),
      manifestPath: path.join(config.localDir, `${dummyName}.manifest.json`),
      manifest: emptyManifest,
      prunedArchives: [],
      offsiteUploaded: false,
    };
  }

  await fs.mkdir(config.localDir, { recursive: true });
  const stagingDir = await createPrivateTempDir("garagem-backup-");

  try {
    // 1. Dump lógico do Postgres + contagem exata de linhas no schema public.
    log("1/6 Gerando dump lógico do Postgres (schema + dados)...");
    const dumpResult = await dumpPostgresLogical({
      databaseUrl: config.database.rawUrl,
      engine: config.dbEngine,
      includeRoles: config.includeRoles,
      outputDir: stagingDir,
      secretsToMask: config.secretsToMask,
    });
    for (const warning of dumpResult.warnings) {
      log(warning);
    }

    log("2/6 Contando linhas por tabela em public (transação READ ONLY)...");
    const tableCounts = await countPublicTablesRows(
      config.database.rawUrl,
      config.secretsToMask,
    );
    const totalRows = Object.values(tableCounts).reduce((acc, n) => acc + n, 0);
    log(
      `Tabelas contabilizadas: ${Object.keys(tableCounts).length} | Total de linhas: ${totalRows}`,
    );

    // 2. Storage (R2 somente leitura, Supabase S3 opt-in e/ou diretório local de teste).
    const storageBuckets: StorageBucketManifest[] = [];
    const stagingStorageDir = path.join(stagingDir, "storage");
    let hasArchivedStorage = false;

    if (!flags.skipStorage) {
      log("3/6 Executando backup/inventário de Storage...");
      if (config.r2) {
        log(`  - Cloudflare R2 (somente leitura): bucket ${config.r2.bucket}`);
        storageBuckets.push(await backupR2Bucket(config.r2, config.secretsToMask));
      }
      if (config.supabaseStorage) {
        log(
          `  - Supabase Storage S3 (opt-in, atenção ao egress): buckets [${config.supabaseStorage.buckets.join(", ")}]`,
        );
        await fs.mkdir(stagingStorageDir, { recursive: true });
        const supaSummaries = await backupSupabaseStorageBuckets(
          config.supabaseStorage,
          stagingStorageDir,
          config.secretsToMask,
        );
        if (supaSummaries.some((s) => s.includedInArchive)) {
          hasArchivedStorage = true;
        }
        storageBuckets.push(...supaSummaries);
      }
      if (config.localStorage) {
        log(`  - Storage local: ${config.localStorage.bucketId}`);
        await fs.mkdir(stagingStorageDir, { recursive: true });
        const localSummary = await backupLocalStorageDir(
          config.localStorage,
          stagingStorageDir,
        );
        if (localSummary.includedInArchive) {
          hasArchivedStorage = true;
        }
        storageBuckets.push(localSummary);
      }
      if (storageBuckets.length === 0) {
        log("  - Nenhum bucket de Storage habilitado nas variáveis de ambiente.");
      }
    } else {
      log("3/6 Storage pulado (--skip-storage).");
    }

    const totalObjects = storageBuckets.reduce((acc, b) => acc + b.objectCount, 0);
    const totalBytes = storageBuckets.reduce((acc, b) => acc + b.totalBytes, 0);

    // 3. Monta manifesto inicial (dentro do pacote, ainda sem o hash do arquivo final).
    const archiveFileName = buildBackupFileName(now, config.cryptoTool);
    const innerManifest: BackupManifest = {
      version: 1,
      project: "garagem-site",
      createdAt: now.toISOString(),
      archiveFileName,
      archiveSha256: "0".repeat(64),
      archiveSizeBytes: 0,
      cryptoTool: config.cryptoTool,
      database: {
        engine: config.dbEngine,
        schemasIncluded: ["public"],
        schemasExcluded: MANAGED_SCHEMAS_EXCLUDED,
        rolesIncluded: dumpResult.rolesIncluded,
        dumpFiles: dumpResult.dumpFiles,
        tables: tableCounts,
        totalRows,
      },
      storage: {
        buckets: storageBuckets,
        totalObjects,
        totalBytes,
      },
      retentionPolicy: config.retention,
    };

    const innerManifestPath = path.join(stagingDir, "manifest.json");
    await fs.writeFile(
      innerManifestPath,
      `${JSON.stringify(innerManifest, null, 2)}\n`,
      "utf8",
    );

    // 4. Compacta (.tar.gz) e criptografa ANTES de sair do diretório temporário.
    log("4/6 Compactando e criptografando pacote antes de gravar no destino...");
    const archiveEntries = [...dumpResult.dumpFiles, "manifest.json"];
    if (hasArchivedStorage) {
      archiveEntries.push("storage");
    }

    const plainTarPath = path.join(stagingDir, "payload.tar.gz");
    await createTarGzArchive(
      stagingDir,
      archiveEntries,
      plainTarPath,
      config.secretsToMask,
    );

    const encryptedTmpPath = path.join(stagingDir, archiveFileName);
    await encryptFile({
      tool: config.cryptoTool,
      inputPath: plainTarPath,
      outputPath: encryptedTmpPath,
      ageRecipients: config.ageRecipients,
      gpgPassphrase: config.gpgPassphrase,
      gpgRecipient: config.gpgRecipient,
      secretsToMask: config.secretsToMask,
    });

    const archiveSha256 = await computeFileSha256(encryptedTmpPath);
    const archiveStat = await fs.stat(encryptedTmpPath);

    const finalManifest: BackupManifest = {
      ...innerManifest,
      archiveSha256,
      archiveSizeBytes: archiveStat.size,
    };

    // 5. Move artefatos JÁ criptografados + .sha256 + .manifest.json para o destino local.
    log("5/6 Gravando pacote criptografado, checksum SHA-256 e manifesto...");
    const destArchivePath = path.join(config.localDir, archiveFileName);
    const destSha256Path = path.join(config.localDir, `${archiveFileName}.sha256`);
    const destManifestPath = path.join(
      config.localDir,
      `${archiveFileName}.manifest.json`,
    );

    await fs.copyFile(encryptedTmpPath, destArchivePath);
    await fs.writeFile(
      destSha256Path,
      formatSha256File(archiveSha256, archiveFileName),
      "utf8",
    );
    await fs.writeFile(
      destManifestPath,
      `${JSON.stringify(finalManifest, null, 2)}\n`,
      "utf8",
    );

    // 6. Envio off-site opcional (somente arquivos já criptografados) + retenção GFS.
    let offsiteUploaded = false;
    if (config.offsiteRemote && !flags.skipOffsite) {
      log(`6/6 Enviando pacote criptografado para off-site (${config.offsiteRemote})...`);
      await uploadEncryptedArtifactsOffsite(
        [destArchivePath, destSha256Path, destManifestPath],
        config.offsiteRemote,
        config.rcloneConfigPath,
        config.secretsToMask,
      );
      offsiteUploaded = true;
    } else {
      log("6/6 Envio off-site não configurado ou pulado.");
    }

    const prunedArchives: string[] = [];
    if (!flags.skipRetention) {
      const filesInLocal = await fs.readdir(config.localDir);
      const plan = planRetention(filesInLocal, config.retention);
      for (const decision of plan.prune) {
        const archiveToDelete = path.join(config.localDir, decision.fileName);
        await fs.unlink(archiveToDelete).catch(() => undefined);
        for (const sidecar of getSidecarFileNames(decision.fileName)) {
          await fs.unlink(path.join(config.localDir, sidecar)).catch(() => undefined);
        }
        prunedArchives.push(decision.fileName);
      }
      log(
        `Retenção aplicada: mantidos=${plan.keep.length}, removidos=${prunedArchives.length}`,
      );
    }

    log(
      `Backup concluído com sucesso: ${archiveFileName} (${archiveStat.size} bytes, sha256=${archiveSha256.slice(0, 12)}...)`,
    );

    return {
      archivePath: destArchivePath,
      sha256Path: destSha256Path,
      manifestPath: destManifestPath,
      manifest: finalManifest,
      prunedArchives,
      offsiteUploaded,
    };
  } finally {
    // Nunca deixa .sql ou .tar.gz em claro no disco.
    await secureRemoveDir(stagingDir);
  }
}

async function main(): Promise<void> {
  let secretsToMask: string[] = [];
  try {
    const flags = parseFlags(process.argv.slice(2));
    const config = loadBackupConfig(process.env);
    secretsToMask = config.secretsToMask;
    await runBackup(config, flags);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error(`[backup] ERRO: ${maskSecrets(rawMsg, secretsToMask)}`);
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  void main();
}
