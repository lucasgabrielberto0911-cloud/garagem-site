/**
 * Envia os vídeos MP4 de entregas recentes para o Cloudflare R2 da loja.
 *
 * Uso:
 *   # Simulação (padrão — NÃO envia nada):
 *   npx tsx scripts/upload-vendidos-recentes-videos.ts --dir /caminho/dos/videos
 *
 *   # Envio real para o bucket R2 (requer R2_ACCOUNT_ID, R2_BUCKET, R2_PUBLIC_URL, R2_API_TOKEN):
 *   npx tsx scripts/upload-vendidos-recentes-videos.ts --dir /caminho/dos/videos --send
 *
 * Segurança:
 *   - `--dry-run` é o padrão; nada é enviado sem `--send`.
 *   - Nunca imprime `R2_API_TOKEN` nem cabeçalhos de autorização.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import {
  getR2Config,
  R2_PHOTO_CACHE_CONTROL,
  uploadR2Object,
} from "../src/lib/r2-photos";
import type { RecentDeliveriesManifest } from "../src/lib/vendidos-recentes";

const VIDEO_CONTENT_TYPE = "video/mp4";
const VIDEO_CACHE_CONTROL = R2_PHOTO_CACHE_CONTROL; // public, max-age=31536000, immutable
const SAFE_MP4_NAME = /^[a-z0-9][a-z0-9._-]*\.mp4$/i;

type CliOptions = {
  dir: string;
  manifestPath: string;
  send: boolean;
  includeUnlisted: boolean;
};

function printUsage(): void {
  console.log(
    [
      "Uso: npx tsx scripts/upload-vendidos-recentes-videos.ts --dir <diretorio> [--send] [--all]",
      "",
      "Opções:",
      "  --dir <caminho>       Diretório local contendo os arquivos .mp4",
      "  --manifest <caminho>  Manifesto JSON (padrão: src/data/vendidos-recentes.json)",
      "  --dry-run             Simula sem enviar nada (padrão)",
      "  --send                Envia os arquivos .mp4 para o Cloudflare R2",
      "  --all                 Inclui .mp4 do diretório mesmo que não estejam no manifesto",
      "  --help                Mostra esta ajuda",
    ].join("\n"),
  );
}

function parseArgs(argv: string[]): CliOptions {
  let dir = "";
  let manifestPath = resolve(process.cwd(), "src/data/vendidos-recentes.json");
  let send = false;
  let includeUnlisted = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else if (arg === "--send") {
      send = true;
    } else if (arg === "--dry-run") {
      send = false;
    } else if (arg === "--all") {
      includeUnlisted = true;
    } else if (arg === "--dir") {
      dir = argv[++i] ?? "";
    } else if (arg.startsWith("--dir=")) {
      dir = arg.slice("--dir=".length);
    } else if (arg === "--manifest") {
      manifestPath = resolve(process.cwd(), argv[++i] ?? "");
    } else if (arg.startsWith("--manifest=")) {
      manifestPath = resolve(process.cwd(), arg.slice("--manifest=".length));
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`);
    }
  }

  if (!dir.trim()) {
    throw new Error("Informe o diretório dos vídeos com --dir <caminho>.");
  }

  return {
    dir: resolve(process.cwd(), dir),
    manifestPath,
    send,
    includeUnlisted,
  };
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));

  if (!existsSync(opts.dir) || !statSync(opts.dir).isDirectory()) {
    throw new Error(`Diretório não encontrado: ${opts.dir}`);
  }
  if (!existsSync(opts.manifestPath)) {
    throw new Error(`Manifesto não encontrado: ${opts.manifestPath}`);
  }

  const manifest = JSON.parse(
    readFileSync(opts.manifestPath, "utf8"),
  ) as RecentDeliveriesManifest;

  const prefix = manifest.videoKeyPrefix
    .replace(/^\/+/, "")
    .replace(/\/?$/, "/");

  const expectedFiles = new Set(
    manifest.items
      .map((item) => item.video?.file)
      .filter((file): file is string => Boolean(file)),
  );

  const localMp4Files = readdirSync(opts.dir)
    .filter((name) => name.toLowerCase().endsWith(".mp4"))
    .sort((a, b) => a.localeCompare(b));

  for (const name of localMp4Files) {
    if (!SAFE_MP4_NAME.test(name)) {
      throw new Error(`Nome de arquivo inválido para chave R2: ${name}`);
    }
  }

  const filesToUpload = opts.includeUnlisted
    ? localMp4Files
    : localMp4Files.filter((name) => expectedFiles.has(name));

  const missingInDir = [...expectedFiles].filter(
    (name) => !localMp4Files.includes(name),
  );
  const extraInDir = localMp4Files.filter((name) => !expectedFiles.has(name));

  console.log(
    `Modo: ${opts.send ? "ENVIO REAL (--send)" : "SIMULAÇÃO (--dry-run)"}`,
  );
  console.log(`Diretório: ${opts.dir}`);
  console.log(`Prefixo R2: ${prefix}`);
  console.log(
    `Arquivos prontos: ${filesToUpload.length} (esperados no manifesto: ${expectedFiles.size})`,
  );

  if (missingInDir.length > 0) {
    console.warn(
      `Aviso: ${missingInDir.length} vídeo(s) do manifesto não estão no diretório: ${missingInDir.join(", ")}`,
    );
  }
  if (extraInDir.length > 0 && !opts.includeUnlisted) {
    console.warn(
      `Aviso: ${extraInDir.length} arquivo(s) .mp4 fora do manifesto ignorados (use --all para incluir): ${extraInDir.join(", ")}`,
    );
  }

  if (filesToUpload.length === 0) {
    console.log("Nenhum arquivo .mp4 selecionado.");
    return;
  }

  if (opts.send) {
    loadEnv({ path: resolve(process.cwd(), ".env.local") });
    loadEnv({ path: resolve(process.cwd(), ".env") });
    const config = getR2Config();
    console.log(
      `Destino R2 validado: bucket="${config.bucket}", origem="${config.publicUrl}"`,
    );
  }

  let totalBytes = 0;
  let uploadedCount = 0;
  let failedCount = 0;

  for (const fileName of filesToUpload) {
    const filePath = join(opts.dir, basename(fileName));
    const size = statSync(filePath).size;
    totalBytes += size;
    const objectKey = `${prefix}${fileName}`;

    if (!opts.send) {
      console.log(
        `[dry-run] PUT ${objectKey} (${formatMegabytes(size)}) Content-Type=${VIDEO_CONTENT_TYPE} Cache-Control="${VIDEO_CACHE_CONTROL}"`,
      );
      continue;
    }

    try {
      const body = readFileSync(filePath);
      const { url } = await uploadR2Object(objectKey, body, VIDEO_CONTENT_TYPE, {
        cacheControl: VIDEO_CACHE_CONTROL,
      });
      uploadedCount += 1;
      console.log(
        `[ok ${uploadedCount}/${filesToUpload.length}] ${objectKey} (${formatMegabytes(size)}) -> ${url}`,
      );
    } catch (error) {
      failedCount += 1;
      const message =
        error instanceof Error ? error.message : "Erro desconhecido";
      console.error(`[erro] ${objectKey}: ${message}`);
    }
  }

  console.log(
    opts.send
      ? `Concluído: ${uploadedCount} enviado(s), ${failedCount} falha(s), total ${formatMegabytes(totalBytes)}.`
      : `Simulação concluída: ${filesToUpload.length} vídeo(s), total ${formatMegabytes(totalBytes)}. Use --send para enviar.`,
  );

  if (failedCount > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Erro: ${message}`);
  process.exit(1);
});
