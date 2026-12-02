/**
 * Executor seguro de subprocessos (sem shell intermediário) com mascaramento
 * automático de segredos em erros e logs.
 */

import { spawn } from "node:child_process";
import { maskSecrets } from "./mask";

export interface ExecCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdin?: string | Buffer;
  secretsToMask?: Iterable<string>;
  timeoutMs?: number;
}

export interface ExecCommandResult {
  stdout: string;
  stderr: string;
}

export function execCommand(
  command: string,
  args: string[],
  options: ExecCommandOptions = {},
): Promise<ExecCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;

    const timer =
      options.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill("SIGTERM");
          }, options.timeoutMs)
        : null;

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      const maskedMsg = maskSecrets(err.message, options.secretsToMask);
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(
          new Error(
            `Ferramenta externa não encontrada no PATH: "${command}". Instale-a antes de rodar o script.`,
          ),
        );
        return;
      }
      reject(new Error(`Falha ao iniciar "${command}": ${maskedMsg}`));
    });

    child.on("close", (code, signal) => {
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");

      if (timedOut) {
        reject(
          new Error(
            `Comando "${command}" excedeu o tempo limite (${options.timeoutMs} ms).`,
          ),
        );
        return;
      }

      if (code !== 0) {
        const safeStderr = maskSecrets(stderr.trim(), options.secretsToMask);
        const safeStdout = maskSecrets(stdout.trim(), options.secretsToMask);
        const detail = safeStderr || safeStdout || `código ${String(code)} / sinal ${String(signal)}`;
        reject(
          new Error(
            `Comando "${command}" falhou (exit ${String(code)}): ${detail.slice(0, 1000)}`,
          ),
        );
        return;
      }

      resolve({ stdout, stderr });
    });

    if (options.stdin !== undefined) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();
  });
}
