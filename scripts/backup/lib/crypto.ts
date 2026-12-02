/**
 * Empacotamento seguro (.tar.gz com bloqueio contra path traversal),
 * criptografia antes de sair da máquina (age ou gpg AES-256),
 * checksum SHA-256 e limpeza segura de temporários em claro.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execCommand } from "./exec";

/** Cria diretório temporário privado (0700) para staging em claro. */
export async function createPrivateTempDir(prefix = "garagem-backup-"): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.chmod(dir, 0o700).catch(() => {
    // Em Windows chmod POSIX é no-op; a pasta de temp já pertence ao perfil do usuário.
  });
  return dir;
}

/**
 * Sobrescreve arquivos sensíveis (.sql, .key, .tar.gz) com zeros antes de apagar
 * e remove o diretório temporário de staging.
 */
export async function secureRemoveDir(dirPath: string): Promise<void> {
  async function wipeRecursively(target: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(target, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(target, entry.name);
      if (entry.isDirectory()) {
        await wipeRecursively(fullPath);
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(fullPath);
          if (stat.size > 0 && stat.size <= 64 * 1024 * 1024) {
            const fh = await fs.open(fullPath, "r+");
            try {
              const zeros = Buffer.alloc(Math.min(stat.size, 65_536));
              let offset = 0;
              while (offset < stat.size) {
                const len = Math.min(zeros.length, stat.size - offset);
                await fh.write(zeros, 0, len, offset);
                offset += len;
              }
            } finally {
              await fh.close();
            }
          }
        } catch {
          // Best-effort overwrite antes de unlink.
        }
        await fs.unlink(fullPath).catch(() => undefined);
      }
    }
  }

  await wipeRecursively(dirPath);
  await fs.rm(dirPath, { recursive: true, force: true });
}

/** Calcula o SHA-256 hexadecimal de um arquivo via streaming. */
export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/** Compara dois hashes SHA-256 em tempo constante. */
export function verifySha256Match(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex.trim().toLowerCase(), "utf8");
  const b = Buffer.from(actualHex.trim().toLowerCase(), "utf8");
  if (a.length !== 64 || b.length !== 64 || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Valida a lista de entradas de um `.tar.gz` contra path traversal (`..` ou caminhos absolutos)
 * antes de extrair para disco.
 */
export function assertSafeTarEntries(entries: string[]): void {
  for (const rawEntry of entries) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    const normalized = entry.replace(/\\/g, "/");
    if (
      normalized.startsWith("/") ||
      /^[a-zA-Z]:\//.test(normalized) ||
      normalized === ".." ||
      normalized.startsWith("../") ||
      normalized.includes("/../") ||
      normalized.endsWith("/..")
    ) {
      throw new Error(
        `BLOQUEIO DE SEGURANÇA: entrada suspeita (path traversal) no arquivo tar: "${entry}".`,
      );
    }
  }
}

/** Compacta arquivos relativos a `sourceDir` em um `.tar.gz`. */
export async function createTarGzArchive(
  sourceDir: string,
  relativeEntries: string[],
  outputTarGzPath: string,
  secretsToMask?: Iterable<string>,
): Promise<void> {
  if (relativeEntries.length === 0) {
    throw new Error("Nenhum arquivo informado para compactação do backup.");
  }
  await execCommand(
    "tar",
    ["-czf", outputTarGzPath, "-C", sourceDir, ...relativeEntries],
    { secretsToMask },
  );
}

/** Inspeciona as entradas do `.tar.gz`, valida contra path traversal e extrai. */
export async function extractTarGzSafely(
  tarGzPath: string,
  targetDir: string,
  secretsToMask?: Iterable<string>,
): Promise<string[]> {
  const listing = await execCommand("tar", ["-tzf", tarGzPath], {
    secretsToMask,
  });
  const entries = listing.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  assertSafeTarEntries(entries);

  await fs.mkdir(targetDir, { recursive: true });
  await execCommand("tar", ["-xzf", tarGzPath, "-C", targetDir], {
    secretsToMask,
  });
  return entries;
}

export interface EncryptOptions {
  tool: "age" | "gpg";
  inputPath: string;
  outputPath: string;
  ageRecipients?: string[];
  gpgPassphrase?: string;
  gpgRecipient?: string;
  secretsToMask?: Iterable<string>;
}

/** Criptografa o pacote antes de sair da máquina de staging. */
export async function encryptFile(options: EncryptOptions): Promise<void> {
  if (options.tool === "age") {
    const recipients = options.ageRecipients ?? [];
    if (recipients.length === 0) {
      throw new Error("Nenhum destinatário (recipient) age configurado.");
    }
    const args: string[] = [];
    for (const recipient of recipients) {
      args.push("-r", recipient);
    }
    args.push("-o", options.outputPath, options.inputPath);
    await execCommand("age", args, { secretsToMask: options.secretsToMask });
    return;
  }

  // GPG: usa modo simétrico AES-256 com passphrase via stdin (fd 0) ou chave pública.
  const gpgHome = await createPrivateTempDir("garagem-gpg-");
  try {
    if (options.gpgRecipient) {
      await execCommand(
        "gpg",
        [
          "--homedir",
          gpgHome,
          "--batch",
          "--yes",
          "--trust-model",
          "always",
          "--encrypt",
          "--recipient",
          options.gpgRecipient,
          "--output",
          options.outputPath,
          options.inputPath,
        ],
        { secretsToMask: options.secretsToMask },
      );
      return;
    }

    if (!options.gpgPassphrase) {
      throw new Error("Passphrase GPG ausente para criptografia simétrica.");
    }

    await execCommand(
      "gpg",
      [
        "--homedir",
        gpgHome,
        "--batch",
        "--yes",
        "--pinentry-mode",
        "loopback",
        "--symmetric",
        "--cipher-algo",
        "AES256",
        "--s2k-digest-algo",
        "SHA512",
        "--s2k-mode",
        "3",
        "--s2k-count",
        "65011712",
        "--passphrase-fd",
        "0",
        "--output",
        options.outputPath,
        options.inputPath,
      ],
      {
        stdin: `${options.gpgPassphrase}\n`,
        secretsToMask: options.secretsToMask,
      },
    );
  } finally {
    await secureRemoveDir(gpgHome);
  }
}

export interface DecryptOptions {
  tool: "age" | "gpg";
  inputPath: string;
  outputPath: string;
  ageIdentityFile?: string;
  ageIdentityContent?: string;
  gpgPassphrase?: string;
  secretsToMask?: Iterable<string>;
}

/** Descriptografa um pacote `.tar.gz.age` ou `.tar.gz.gpg` para staging privado. */
export async function decryptFile(options: DecryptOptions): Promise<void> {
  if (options.tool === "age") {
    if (options.ageIdentityFile) {
      await execCommand(
        "age",
        ["-d", "-i", options.ageIdentityFile, "-o", options.outputPath, options.inputPath],
        { secretsToMask: options.secretsToMask },
      );
      return;
    }

    if (options.ageIdentityContent) {
      const tmpKeyDir = await createPrivateTempDir("garagem-age-key-");
      const keyFile = path.join(tmpKeyDir, "identity.txt");
      try {
        await fs.writeFile(keyFile, `${options.ageIdentityContent.trim()}\n`, {
          mode: 0o600,
        });
        await execCommand(
          "age",
          ["-d", "-i", keyFile, "-o", options.outputPath, options.inputPath],
          { secretsToMask: options.secretsToMask },
        );
      } finally {
        await secureRemoveDir(tmpKeyDir);
      }
      return;
    }

    throw new Error(
      "Descriptografia age exige BACKUP_AGE_IDENTITY_FILE ou BACKUP_AGE_IDENTITY_CONTENT.",
    );
  }

  const gpgHome = await createPrivateTempDir("garagem-gpg-");
  try {
    const args = [
      "--homedir",
      gpgHome,
      "--batch",
      "--yes",
      "--pinentry-mode",
      "loopback",
      "--decrypt",
    ];
    if (options.gpgPassphrase) {
      args.push("--passphrase-fd", "0");
    }
    args.push("--output", options.outputPath, options.inputPath);

    await execCommand("gpg", args, {
      stdin: options.gpgPassphrase ? `${options.gpgPassphrase}\n` : undefined,
      secretsToMask: options.secretsToMask,
    });
  } finally {
    await secureRemoveDir(gpgHome);
  }
}

/** Percorre um diretório local e contabiliza quantidade de objetos (arquivos) e total de bytes. */
export async function summarizeDirectoryObjects(dirPath: string): Promise<{
  objectCount: number;
  totalBytes: number;
}> {
  let objectCount = 0;
  let totalBytes = 0;

  async function walk(current: string): Promise<void> {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        objectCount += 1;
        totalBytes += stat.size;
      }
    }
  }

  await walk(dirPath);
  return { objectCount, totalBytes };
}
