#!/usr/bin/env npx tsx
/**
 * Script de restauração / drill de backup lógico + Storage.
 *
 * Por segurança, RESTORE_DATABASE_URL é bloqueado contra produção (Supabase ou
 * qualquer host não local) por padrão. Use em um Postgres DESCARTÁVEL local
 * (Docker ou `supabase start`) para validar integridade, descriptografia e
 * contagens de linhas do manifesto.
 *
 * Uso:
 *   npx tsx scripts/backup/restore-drill.ts [--archive <caminho>] [--reset-public]
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRestoreConfig, type RestoreConfig } from "./lib/config";
import {
  computeFileSha256,
  createPrivateTempDir,
  decryptFile,
  extractTarGzSafely,
  secureRemoveDir,
  summarizeDirectoryObjects,
  verifySha256Match,
} from "./lib/crypto";
import { isLocalDisposableHost } from "./lib/guard";
import {
  compareManifestWithRestore,
  parseManifest,
  parseSha256File,
  type BackupCryptoTool,
  type BackupManifest,
  type ManifestComparisonResult,
} from "./lib/manifest";
import { maskSecrets } from "./lib/mask";
import {
  countPublicTablesRows,
  resetPublicSchemaDisposable,
  runPsqlFile,
} from "./lib/postgres";
import { parseBackupFileName } from "./lib/retention";

export interface RestoreDrillFlags {
  archivePath?: string;
  resetPublic: boolean;
  allowRemoteDisasterRecovery: boolean;
  confirmHost?: string;
}

export interface RestoreDrillResult {
  archivePath: string;
  manifest: BackupManifest;
  comparison: ManifestComparisonResult;
  durationMs: number;
}

function parseFlags(argv: string[]): RestoreDrillFlags {
  const flags: RestoreDrillFlags = {
    resetPublic: false,
    allowRemoteDisasterRecovery: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--archive") {
      const value = argv[++i];
      if (!value) throw new Error("Informe o caminho do arquivo após --archive.");
      flags.archivePath = path.resolve(value);
    } else if (arg === "--reset-public") {
      flags.resetPublic = true;
    } else if (arg === "--allow-remote-disaster-recovery") {
      flags.allowRemoteDisasterRecovery = true;
    } else if (arg === "--confirm-host") {
      const value = argv[++i];
      if (!value) throw new Error("Informe o hostname após --confirm-host.");
      flags.confirmHost = value;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Uso: npx tsx scripts/backup/restore-drill.ts [opções]",
          "",
          "Opções:",
          "  --archive <caminho>               Caminho do pacote .tar.gz.age ou .tar.gz.gpg",
          "                                    (se omitido, pega o mais recente de BACKUP_LOCAL_DIR)",
          "  --reset-public                    Recria o schema public antes de restaurar",
          "                                    (PERMITIDO SOMENTE em Postgres local descartável)",
          "  --allow-remote-disaster-recovery  Libera destino remoto NOVO em caso de desastre real",
          "  --confirm-host <hostname>         Confirmação obrigatória do hostname em modo DR remoto",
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

async function resolveArchivePath(
  explicitPath: string | undefined,
  localDir: string | undefined,
): Promise<string> {
  if (explicitPath) {
    const stat = await fs.stat(explicitPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw new Error(`Arquivo de backup não encontrado: ${explicitPath}`);
    }
    return explicitPath;
  }

  if (!localDir) {
    throw new Error(
      "Informe --archive <caminho> ou defina BACKUP_LOCAL_DIR para selecionar o backup mais recente.",
    );
  }

  const entries = await fs.readdir(localDir);
  const backups = entries
    .map((name) => parseBackupFileName(name))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

  if (backups.length === 0) {
    throw new Error(`Nenhum pacote de backup encontrado em ${localDir}.`);
  }

  return path.join(localDir, backups[0].fileName);
}

function detectCryptoToolFromFileName(
  archivePath: string,
  override?: BackupCryptoTool,
): BackupCryptoTool {
  if (override) return override;
  if (archivePath.endsWith(".age")) return "age";
  if (archivePath.endsWith(".gpg")) return "gpg";
  throw new Error(
    `Não foi possível detectar o algoritmo pela extensão de "${path.basename(archivePath)}". Use .age/.gpg ou defina BACKUP_CRYPTO_TOOL.`,
  );
}

function logSafe(message: string, secrets: Iterable<string>): void {
  console.log(`[restore-drill] ${maskSecrets(message, secrets)}`);
}

export async function runRestoreDrill(
  config: RestoreConfig,
  flags: RestoreDrillFlags,
): Promise<RestoreDrillResult> {
  const startedAt = Date.now();
  const log = (msg: string) => logSafe(msg, config.secretsToMask);

  const archivePath = await resolveArchivePath(flags.archivePath, config.localDir);
  const archiveName = path.basename(archivePath);
  const cryptoTool = detectCryptoToolFromFileName(archivePath, config.cryptoTool);

  if (flags.resetPublic && !isLocalDisposableHost(config.database.hostname)) {
    throw new Error(
      "BLOQUEIO DE SEGURANÇA: --reset-public só é permitido em Postgres local descartável.",
    );
  }

  log(`Destino validado: ${config.database.maskedUrl}`);
  log(`Pacote selecionado: ${archiveName} (criptografia: ${cryptoTool})`);

  // 1. Verificação obrigatória de integridade SHA-256 antes de descriptografar.
  const sha256Path = `${archivePath}.sha256`;
  const sha256Content = await fs.readFile(sha256Path, "utf8").catch(() => {
    throw new Error(
      `Arquivo de checksum obrigatório ausente: ${sha256Path}. Restauração abortada.`,
    );
  });
  const parsedSha = parseSha256File(sha256Content);
  const actualSha = await computeFileSha256(archivePath);

  if (!verifySha256Match(parsedSha.hash, actualSha)) {
    throw new Error(
      `FALHA DE INTEGRIDADE SHA-256 em ${archiveName}! Esperado=${parsedSha.hash}, Atual=${actualSha}. Possível corrupção ou adulteração.`,
    );
  }
  log(`1/5 Checksum SHA-256 válido (${actualSha.slice(0, 12)}...).`);

  // Se houver manifesto externo (.manifest.json), confere se o hash bate com o .sha256.
  const outerManifestPath = `${archivePath}.manifest.json`;
  const outerManifestRaw = await fs.readFile(outerManifestPath, "utf8").catch(() => null);
  let outerManifest: BackupManifest | null = null;
  if (outerManifestRaw) {
    outerManifest = parseManifest(outerManifestRaw);
    if (!verifySha256Match(outerManifest.archiveSha256, actualSha)) {
      throw new Error(
        `Manifesto externo diverge do checksum SHA-256 de ${archiveName}.`,
      );
    }
  }

  const stagingDir = await createPrivateTempDir("garagem-restore-");
  try {
    // 2. Descriptografa para diretório privado 0700.
    log("2/5 Descriptografando pacote em diretório temporário privado...");
    const decryptedTarPath = path.join(stagingDir, "payload.tar.gz");
    await decryptFile({
      tool: cryptoTool,
      inputPath: archivePath,
      outputPath: decryptedTarPath,
      ageIdentityFile: config.ageIdentityFile,
      ageIdentityContent: config.ageIdentityContent,
      gpgPassphrase: config.gpgPassphrase,
      secretsToMask: config.secretsToMask,
    });

    // 3. Extrai validando contra path traversal.
    const extractDir = path.join(stagingDir, "extracted");
    log("3/5 Validando entradas do tar e extraindo arquivos...");
    await extractTarGzSafely(decryptedTarPath, extractDir, config.secretsToMask);

    const innerManifestRaw = await fs.readFile(
      path.join(extractDir, "manifest.json"),
      "utf8",
    );
    const innerManifest = parseManifest(innerManifestRaw);
    const expectedManifest: BackupManifest = outerManifest ?? {
      ...innerManifest,
      archiveSha256: actualSha,
    };

    // 4. Restaura schema e dados no Postgres descartável.
    log("4/5 Restaurando schema e dados no Postgres descartável...");
    if (flags.resetPublic) {
      log("  - Recriando schema public (--reset-public)...");
      await resetPublicSchemaDisposable(
        config.database.rawUrl,
        config.secretsToMask,
      );
    }

    const schemaPath = path.join(extractDir, "schema.sql");
    const dataPath = path.join(extractDir, "data.sql");

    await runPsqlFile(config.database.rawUrl, schemaPath, config.secretsToMask);
    await runPsqlFile(config.database.rawUrl, dataPath, config.secretsToMask);

    // 5. Confere contagens de linhas por tabela e objetos de storage incluídos.
    log("5/5 Conferindo contagens restauradas contra o manifesto...");
    const actualTables = await countPublicTablesRows(
      config.database.rawUrl,
      config.secretsToMask,
    );

    const storageDirInArchive = path.join(extractDir, "storage");
    const actualStorageBuckets: Array<{
      bucketId: string;
      objectCount: number;
      totalBytes: number;
    }> = [];

    for (const expBucket of expectedManifest.storage.buckets) {
      if (!expBucket.includedInArchive) continue;
      const safeDirName = expBucket.bucketId.replace(/[^a-zA-Z0-9._-]/g, "__");
      const candidateDir = path.join(storageDirInArchive, safeDirName);
      const stat = await fs.stat(candidateDir).catch(() => null);
      if (stat && stat.isDirectory()) {
        const summary = await summarizeDirectoryObjects(candidateDir);
        actualStorageBuckets.push({
          bucketId: expBucket.bucketId,
          objectCount: summary.objectCount,
          totalBytes: summary.totalBytes,
        });
      }
    }

    const comparison = compareManifestWithRestore(expectedManifest, {
      tables: actualTables,
      storageBuckets:
        actualStorageBuckets.length > 0 ||
        expectedManifest.storage.buckets.some((b) => b.includedInArchive)
          ? actualStorageBuckets
          : undefined,
    });

    const durationMs = Date.now() - startedAt;

    if (!comparison.ok) {
      log("DIVERGÊNCIAS ENCONTRADAS NO DRILL:");
      for (const diff of comparison.tableDiffs) {
        log(
          `  - Tabela "${diff.table}": motivo=${diff.reason}, esperado=${String(diff.expected)}, restaurado=${String(diff.actual)}`,
        );
      }
      for (const diff of comparison.storageDiffs) {
        log(
          `  - Bucket "${diff.bucketId}": objetos esperado=${diff.expectedObjects}/atual=${diff.actualObjects}, bytes esperado=${diff.expectedBytes}/atual=${diff.actualBytes}`,
        );
      }
      throw new Error(
        `Drill falhou na conferência do manifesto: ${comparison.tableDiffs.length} divergência(s) em tabelas e ${comparison.storageDiffs.length} em storage.`,
      );
    }

    log(
      `DRILL APROVADO em ${(durationMs / 1000).toFixed(2)}s: ` +
        `${comparison.checkedTables} tabela(s) conferida(s), ${comparison.actualTotalRows} linha(s) restaurada(s), 0 divergências.`,
    );

    return {
      archivePath,
      manifest: expectedManifest,
      comparison,
      durationMs,
    };
  } finally {
    await secureRemoveDir(stagingDir);
  }
}

async function main(): Promise<void> {
  let secretsToMask: string[] = [];
  try {
    const flags = parseFlags(process.argv.slice(2));
    const config = loadRestoreConfig(process.env, {
      allowRemoteDisasterRecovery: flags.allowRemoteDisasterRecovery,
      confirmDisasterRecoveryHost: flags.confirmHost,
    });
    secretsToMask = config.secretsToMask;
    await runRestoreDrill(config, flags);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    console.error(`[restore-drill] ERRO: ${maskSecrets(rawMsg, secretsToMask)}`);
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  void main();
}
