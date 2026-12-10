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
 * Política de cache imutável (IMPORTANTE):
 *   - Os vídeos são publicados com `Cache-Control: public, max-age=31536000, immutable` (1 ano).
 *   - Para corrigir ou substituir um vídeo já enviado, use SEMPRE um NOVO nome de arquivo
 *     (ex.: `2026-12-voyage-branco-v2.mp4`) e atualize `src/data/vendidos-recentes.json`.
 *   - Sobrescrever um arquivo com o mesmo nome NÃO invalida o cache de 1 ano em navegadores/CDN.
 *
 * Segurança e integridade:
 *   - `--dry-run` é o padrão; nada é enviado sem `--send`.
 *   - Nunca imprime `R2_API_TOKEN` nem cabeçalhos de autorização.
 *   - Qualquer vídeo listado no manifesto ausente no diretório falha antes do envio (exit 1
 *     com `--send` e também no `--dry-run` após listar os faltantes).
 *   - O envio usa streaming (`createReadStream` + `duplex: "half"`) e valida limite máximo
 *     de 40 MB por arquivo antes de iniciar qualquer PUT.
 */

import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { Readable } from "node:stream";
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
const MAX_VIDEO_BYTES = 40 * 1024 * 1024; // 40 MB por arquivo

type CliOptions = {
  dir: string;
  manifestPath: string;
  send: boolean;
  includeUnlisted: boolean;
};

function printUsage(): void {
  console.log(
    [
      "Uso: npx tsx scripts/upload-vendidos-recentes-videos.ts --dir <diretorio> [--manifest <caminho>] [--send] [--all]",
      "",
      "Opções:",
      "  --dir <caminho>       Diretório local contendo os arquivos .mp4 (obrigatório)",
      "  --manifest <caminho>  Manifesto JSON (padrão: src/data/vendidos-recentes.json)",
      "  --dry-run             Simula sem enviar nada (padrão)",
      "  --send                Envia os arquivos .mp4 para o Cloudflare R2",
      "  --all                 Inclui .mp4 do diretório mesmo que não estejam no manifesto",
      "  --help                Mostra esta ajuda",
    ].join("\n"),
  );
}

function readOptionValue(
  argv: string[],
  index: number,
  flag: string,
): { value: string; nextIndex: number } {
  const next = argv[index + 1];
  if (next === undefined || !next.trim() || next.startsWith("--")) {
    throw new Error(
      `Uso inválido: informe um caminho após ${flag} (ex.: ${flag} <caminho>). Use --help para ver as opções.`,
    );
  }
  return { value: next.trim(), nextIndex: index + 1 };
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
      const parsed = readOptionValue(argv, i, "--dir");
      dir = parsed.value;
      i = parsed.nextIndex;
    } else if (arg.startsWith("--dir=")) {
      const raw = arg.slice("--dir=".length).trim();
      if (!raw) {
        throw new Error(
          "Uso inválido: informe um caminho em --dir=<caminho>. Use --help para ver as opções.",
        );
      }
      dir = raw;
    } else if (arg === "--manifest") {
      const parsed = readOptionValue(argv, i, "--manifest");
      manifestPath = resolve(process.cwd(), parsed.value);
      i = parsed.nextIndex;
    } else if (arg.startsWith("--manifest=")) {
      const raw = arg.slice("--manifest=".length).trim();
      if (!raw) {
        throw new Error(
          "Uso inválido: informe um caminho em --manifest=<caminho>. Use --help para ver as opções.",
        );
      }
      manifestPath = resolve(process.cwd(), raw);
    } else {
      throw new Error(
        `Argumento desconhecido: ${arg}. Use --help para ver as opções.`,
      );
    }
  }

  if (!dir.trim()) {
    throw new Error(
      "Uso inválido: informe o diretório dos vídeos com --dir <caminho>. Use --help para ver as opções.",
    );
  }

  return {
    dir: resolve(process.cwd(), dir),
    manifestPath,
    send,
    includeUnlisted,
  };
}

function isSafeMp4Name(name: string): boolean {
  return !name.includes("..") && SAFE_MP4_NAME.test(name);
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

  if (!prefix || prefix.includes("..") || prefix.includes("\\")) {
    throw new Error(`Prefixo R2 inválido no manifesto: ${manifest.videoKeyPrefix}`);
  }

  const expectedFiles = new Set(
    manifest.items
      .map((item) => item.video?.file)
      .filter((file): file is string => Boolean(file)),
  );

  for (const name of expectedFiles) {
    if (!isSafeMp4Name(name)) {
      throw new Error(`Nome de vídeo inválido no manifesto: ${name}`);
    }
  }

  const localMp4Files = readdirSync(opts.dir)
    .filter((name) => name.toLowerCase().endsWith(".mp4"))
    .sort((a, b) => a.localeCompare(b));

  for (const name of localMp4Files) {
    if (!isSafeMp4Name(name)) {
      throw new Error(`Nome de arquivo inválido para chave R2: ${name}`);
    }
  }

  const filesToUpload = opts.includeUnlisted
    ? localMp4Files
    : localMp4Files.filter((name) => expectedFiles.has(name));

  const missingInDir = [...expectedFiles]
    .filter((name) => !localMp4Files.includes(name))
    .sort((a, b) => a.localeCompare(b));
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
    console.error(
      `Faltando no diretório (${missingInDir.length} vídeo(s) do manifesto):`,
    );
    for (const missing of missingInDir) {
      console.error(`  - ${missing}`);
    }
    if (opts.send) {
      throw new Error(
        `Envio abortado: ${missingInDir.length} vídeo(s) listado(s) no manifesto não estão em ${opts.dir}. Nenhum arquivo foi enviado.`,
      );
    }
  }

  if (extraInDir.length > 0 && !opts.includeUnlisted) {
    console.warn(
      `Aviso: ${extraInDir.length} arquivo(s) .mp4 fora do manifesto ignorados (use --all para incluir): ${extraInDir.join(", ")}`,
    );
  }

  const sizedFiles: Array<{ fileName: string; filePath: string; size: number }> =
    [];
  const oversizedErrors: string[] = [];

  for (const fileName of filesToUpload) {
    const filePath = join(opts.dir, basename(fileName));
    const size = statSync(filePath).size;
    if (size <= 0) {
      oversizedErrors.push(`${fileName} (arquivo vazio: 0 bytes)`);
    } else if (size > MAX_VIDEO_BYTES) {
      oversizedErrors.push(
        `${fileName} (${formatMegabytes(size)} — limite máximo: ${formatMegabytes(MAX_VIDEO_BYTES)})`,
      );
    } else {
      sizedFiles.push({ fileName, filePath, size });
    }
  }

  if (oversizedErrors.length > 0) {
    throw new Error(
      `Arquivo(s) fora do limite permitido (máximo ${formatMegabytes(MAX_VIDEO_BYTES)} por vídeo): ${oversizedErrors.join("; ")}. Recomprima antes de enviar.`,
    );
  }

  if (sizedFiles.length === 0) {
    console.log("Nenhum arquivo .mp4 selecionado.");
    if (missingInDir.length > 0) {
      process.exit(1);
    }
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

  for (const { fileName, filePath, size } of sizedFiles) {
    totalBytes += size;
    const objectKey = `${prefix}${fileName}`;

    if (!opts.send) {
      console.log(
        `[dry-run] PUT ${objectKey} (${formatMegabytes(size)}) Content-Type=${VIDEO_CONTENT_TYPE} Cache-Control="${VIDEO_CACHE_CONTROL}"`,
      );
      continue;
    }

    try {
      const bodyStream = Readable.toWeb(
        createReadStream(filePath),
      ) as ReadableStream<Uint8Array>;
      const { url } = await uploadR2Object(
        objectKey,
        bodyStream,
        VIDEO_CONTENT_TYPE,
        {
          cacheControl: VIDEO_CACHE_CONTROL,
          contentLength: size,
        },
      );
      uploadedCount += 1;
      console.log(
        `[ok ${uploadedCount}/${sizedFiles.length}] ${objectKey} (${formatMegabytes(size)}) -> ${url}`,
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
      : `Simulação concluída: ${sizedFiles.length} vídeo(s), total ${formatMegabytes(totalBytes)}.${missingInDir.length > 0 ? ` (${missingInDir.length} faltante(s) no diretório.)` : " Use --send para enviar."}`,
  );

  if (failedCount > 0 || missingInDir.length > 0) {
    process.exit(1);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Erro: ${message}`);
  process.exit(1);
});
