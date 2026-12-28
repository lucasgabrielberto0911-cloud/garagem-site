import {
  DEFAULT_PARALLEL_UPLOADS,
  INITIAL_CHUNK_BYTES,
  MAX_PARALLEL_UPLOADS,
  MIN_PARALLEL_UPLOADS,
  computeBackoffDelayMs,
  computeNextChunkSize,
  parseDriveRangeHeader,
} from "@/lib/videos-chunking";
import {
  isBlobReadable,
  type ActiveLoteRecord,
  type QueueItemRecord,
  type QueueStorageAdapter,
} from "@/lib/videos-queue-store";
import { compressVideoForWeakNetwork } from "@/lib/videos-compressor";

export type UploaderTransportResult = {
  status: number;
  rangeHeader: string | null;
  responseText: string;
};

export interface ChunkUploadTransport {
  probe(sessionUrl: string, totalBytes: number, signal: AbortSignal): Promise<UploaderTransportResult>;
  putChunk(input: {
    sessionUrl: string;
    chunk: Blob;
    start: number;
    end: number;
    totalBytes: number;
    mimeType: string;
    signal: AbortSignal;
    onProgress: (loadedInChunk: number) => void;
  }): Promise<UploaderTransportResult>;
}

/** Implementação XHR real para ter progresso granular (upload.onprogress) dentro de cada pedaço. */
export const xhrChunkTransport: ChunkUploadTransport = {
  probe(sessionUrl, totalBytes, signal) {
    return new Promise<UploaderTransportResult>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", sessionUrl, true);
      xhr.timeout = 30_000;
      xhr.setRequestHeader("Content-Range", `bytes */${totalBytes}`);

      const onAbort = () => xhr.abort();
      if (signal.aborted) {
        resolve({ status: 0, rangeHeader: null, responseText: "" });
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });

      const finish = (status: number) => {
        signal.removeEventListener("abort", onAbort);
        let rangeHeader: string | null = null;
        try {
          rangeHeader = xhr.getResponseHeader("Range");
        } catch {
          rangeHeader = null;
        }
        resolve({
          status,
          rangeHeader,
          responseText: typeof xhr.responseText === "string" ? xhr.responseText : "",
        });
      };

      xhr.onload = () => finish(xhr.status);
      xhr.onerror = () => finish(0);
      xhr.ontimeout = () => finish(0);
      xhr.onabort = () => finish(0);
      xhr.send(null);
    });
  },

  putChunk({ sessionUrl, chunk, start, end, totalBytes, mimeType, signal, onProgress }) {
    return new Promise<UploaderTransportResult>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", sessionUrl, true);
      xhr.timeout = 120_000;
      xhr.setRequestHeader("Content-Range", `bytes ${start}-${end}/${totalBytes}`);
      xhr.setRequestHeader("Content-Type", mimeType || "application/octet-stream");

      const onAbort = () => xhr.abort();
      if (signal.aborted) {
        resolve({ status: 0, rangeHeader: null, responseText: "" });
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.min(chunk.size, event.loaded));
        }
      };

      const finish = (status: number) => {
        signal.removeEventListener("abort", onAbort);
        let rangeHeader: string | null = null;
        try {
          rangeHeader = xhr.getResponseHeader("Range");
        } catch {
          rangeHeader = null;
        }
        resolve({
          status,
          rangeHeader,
          responseText: typeof xhr.responseText === "string" ? xhr.responseText : "",
        });
      };

      xhr.onload = () => finish(xhr.status);
      xhr.onerror = () => finish(0);
      xhr.ontimeout = () => finish(0);
      xhr.onabort = () => finish(0);
      xhr.send(chunk);
    });
  },
};

export type ConcludeBatchResponse = {
  ok: true;
  loteId: string;
  nome: string;
  descricao: string;
  status: "completo" | "parcial";
  manifestFileId: string;
  totalBytes: number;
};

export type UploadEngineCallbacks = {
  onItemChange: (item: QueueItemRecord) => void;
  onItemLiveBytes: (itemId: string, bytes: number) => void;
  onLoteChange: (lote: ActiveLoteRecord) => void;
  onConcluded: (result: ConcludeBatchResponse) => void;
  onError: (message: string) => void;
  onWakeLockChange?: (active: boolean) => void;
};

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
};

export class VideosUploadEngine {
  private readonly storage: QueueStorageAdapter;
  private readonly transport: ChunkUploadTransport;
  private readonly callbacks: UploadEngineCallbacks;
  private readonly parallelLimit: number;
  private readonly files = new Map<string, Blob>();

  private running = false;
  private abortController: AbortController | null = null;
  private chunkSize = INITIAL_CHUNK_BYTES;
  private lote: ActiveLoteRecord | null = null;
  private items: QueueItemRecord[] = [];
  private weakNetworkCompress = false;
  private loteCreationPromise: Promise<ActiveLoteRecord> | null = null;
  private wakeLock: WakeLockSentinelLike | null = null;
  private onlineWaiters = new Set<() => void>();
  private runPromise: Promise<void> | null = null;

  constructor(options: {
    storage: QueueStorageAdapter;
    callbacks: UploadEngineCallbacks;
    transport?: ChunkUploadTransport;
    parallelLimit?: number;
  }) {
    this.storage = options.storage;
    this.callbacks = options.callbacks;
    this.transport = options.transport ?? xhrChunkTransport;
    this.parallelLimit = Math.max(
      MIN_PARALLEL_UPLOADS,
      Math.min(MAX_PARALLEL_UPLOADS, options.parallelLimit ?? DEFAULT_PARALLEL_UPLOADS),
    );
  }

  attachBlob(itemId: string, blob: Blob) {
    this.files.set(itemId, blob);
  }

  setState(lote: ActiveLoteRecord | null, items: QueueItemRecord[]) {
    this.lote = lote;
    this.items = items;
    for (const item of items) {
      if (item.blob && !this.files.has(item.id)) {
        this.files.set(item.id, item.blob);
      }
    }
  }

  setWeakNetworkCompress(enabled: boolean) {
    this.weakNetworkCompress = enabled;
  }

  isRunning() {
    return this.running;
  }

  notifyOnlineOrVisible() {
    for (const wake of this.onlineWaiters) {
      wake();
    }
    this.onlineWaiters.clear();
    if (this.running) {
      void this.acquireWakeLock();
    }
  }

  async stop() {
    this.running = false;
    this.abortController?.abort();
    this.abortController = null;
    this.notifyOnlineOrVisible();
    await this.releaseWakeLock();
  }

  async start(descricao: string): Promise<void> {
    if (this.running && this.runPromise) {
      this.notifyOnlineOrVisible();
      return this.runPromise;
    }

    this.running = true;
    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    if (!this.lote) {
      this.lote = {
        loteId: null,
        nome: null,
        descricao,
        criadoEm: null,
        concluido: false,
      };
      await this.storage.saveLote(this.lote);
      this.callbacks.onLoteChange({ ...this.lote });
    } else if (this.lote.descricao !== descricao && !this.lote.loteId) {
      this.lote = { ...this.lote, descricao };
      await this.storage.saveLote(this.lote);
      this.callbacks.onLoteChange({ ...this.lote });
    }

    await this.acquireWakeLock();

    this.runPromise = this.runQueueLoop(signal).finally(async () => {
      this.running = false;
      this.runPromise = null;
      await this.releaseWakeLock();
    });

    return this.runPromise;
  }

  private async acquireWakeLock() {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    if (this.wakeLock && !this.wakeLock.released) return;
    try {
      const wl = (
        navigator as Navigator & {
          wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
        }
      ).wakeLock;
      if (!wl) return;
      this.wakeLock = await wl.request("screen");
      this.callbacks.onWakeLockChange?.(true);
    } catch {
      this.callbacks.onWakeLockChange?.(false);
    }
  }

  private async releaseWakeLock() {
    if (!this.wakeLock) return;
    const current = this.wakeLock;
    this.wakeLock = null;
    try {
      await current.release();
    } catch {
      // ignora erro de liberação
    }
    this.callbacks.onWakeLockChange?.(false);
  }

  private async persistItem(item: QueueItemRecord) {
    const idx = this.items.findIndex((candidate) => candidate.id === item.id);
    if (idx >= 0) {
      this.items[idx] = item;
    }
    await this.storage.saveItem(item);
    this.callbacks.onItemChange({ ...item, avisos: [...item.avisos] });
  }

  private async ensureLoteCreated(signal: AbortSignal): Promise<ActiveLoteRecord> {
    if (this.lote?.loteId) return this.lote;
    if (this.loteCreationPromise) return this.loteCreationPromise;

    this.loteCreationPromise = (async () => {
      let attempt = 0;
      while (this.running && !signal.aborted) {
        if (!this.isOnline()) {
          await this.waitUntilOnline(signal);
          continue;
        }
        try {
          const response = await fetch("/api/videos/lotes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ descricao: this.lote?.descricao ?? "Lote" }),
            signal,
          });
          const data = (await response.json().catch(() => ({}))) as {
            loteId?: string;
            nome?: string;
            descricao?: string;
            criadoEm?: string;
            error?: string;
          };
          if (response.ok && data.loteId && data.nome) {
            this.lote = {
              loteId: data.loteId,
              nome: data.nome,
              descricao: data.descricao ?? this.lote?.descricao ?? "Lote",
              criadoEm: data.criadoEm ?? new Date().toISOString(),
              concluido: false,
            };
            await this.storage.saveLote(this.lote);
            this.callbacks.onLoteChange({ ...this.lote });
            return this.lote;
          }
          if (response.status === 401 || response.status === 403 || response.status === 400 || response.status === 503) {
            throw new Error(data.error || "Não foi possível criar o lote.");
          }
        } catch (error) {
          if (signal.aborted || !this.running) throw error;
          if (error instanceof Error && !error.message.includes("Failed to fetch") && error.name !== "TypeError") {
            throw error;
          }
        }
        const delay = computeBackoffDelayMs(attempt);
        attempt += 1;
        await this.sleepInterruptible(delay, signal);
      }
      throw new Error("Envio interrompido.");
    })().finally(() => {
      this.loteCreationPromise = null;
    });

    return this.loteCreationPromise;
  }

  private async runQueueLoop(signal: AbortSignal) {
    const pending = this.items.filter(
      (item) => item.status !== "concluido" && item.status !== "precisa_reselecionar",
    );
    if (pending.length === 0) {
      await this.maybeConcludeBatch(signal);
      return;
    }

    // Valida se os arquivos ainda estão legíveis (no iOS, após reabrir o PWA, o handle pode morrer)
    const readableQueue: QueueItemRecord[] = [];
    for (const item of pending) {
      const blob = this.files.get(item.id) ?? item.blob ?? null;
      const ok = await isBlobReadable(blob, item.tamanho);
      if (!ok) {
        const updated: QueueItemRecord = {
          ...item,
          status: "precisa_reselecionar",
          erro: item.compactado
            ? "Cópia compactada indisponível. Re-selecione o original para reiniciar este vídeo."
            : "Re-selecione este vídeo para continuar de onde parou.",
          retryInSec: null,
        };
        await this.persistItem(updated);
      } else {
        if (blob) this.files.set(item.id, blob);
        readableQueue.push(item);
      }
    }

    if (readableQueue.length === 0) return;

    try {
      await this.ensureLoteCreated(signal);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Falha ao criar a pasta do lote.";
      this.callbacks.onError(message);
      return;
    }

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(this.parallelLimit, readableQueue.length) },
      async () => {
        while (this.running && !signal.aborted) {
          const next = readableQueue[cursor];
          cursor += 1;
          if (!next) break;
          await this.uploadSingleItem(next.id, signal);
        }
      },
    );

    await Promise.all(workers);

    if (this.running && !signal.aborted) {
      await this.maybeConcludeBatch(signal);
    }
  }

  private getCurrentItem(itemId: string): QueueItemRecord | undefined {
    return this.items.find((item) => item.id === itemId);
  }

  private async createSessionForItem(
    loteId: string,
    item: QueueItemRecord,
    signal: AbortSignal,
  ): Promise<{ sessionUrl: string; nome: string }> {
    const response = await fetch(`/api/videos/lotes/${encodeURIComponent(loteId)}/sessoes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        nome: item.nomeUpload,
        tamanho: item.tamanho,
        mimeType: item.mimeType,
      }),
      signal,
    });
    const data = (await response.json().catch(() => ({}))) as {
      sessionUrl?: string;
      nome?: string;
      error?: string;
    };
    if (!response.ok || !data.sessionUrl) {
      const err = new Error(data.error || `Erro ${response.status} ao iniciar sessão.`);
      (err as Error & { fatal?: boolean }).fatal =
        response.status === 400 ||
        response.status === 401 ||
        response.status === 403 ||
        response.status === 503;
      throw err;
    }
    return { sessionUrl: data.sessionUrl, nome: data.nome ?? item.nomeUpload };
  }

  private async uploadSingleItem(itemId: string, signal: AbortSignal) {
    const initial = this.getCurrentItem(itemId);
    if (!initial || initial.status === "concluido") return;
    let item: QueueItemRecord = initial;

    let blob = this.files.get(itemId) ?? item.blob ?? null;
    if (!blob || !(await isBlobReadable(blob, item.tamanho))) {
      await this.persistItem({
        ...item,
        status: "precisa_reselecionar",
        erro: item.compactado
          ? "Cópia compactada indisponível. Re-selecione o original para reiniciar este vídeo."
          : "Re-selecione este vídeo para continuar de onde parou.",
        retryInSec: null,
      });
      return;
    }

    // Compactação experimental (apenas quando ligada e ainda não iniciada sessão)
    if (
      this.weakNetworkCompress &&
      !item.compactado &&
      !item.sessionUrl &&
      item.bytesConfirmados === 0 &&
      blob instanceof File
    ) {
      item = { ...item, status: "compactando", erro: null, retryInSec: null };
      await this.persistItem(item);

      const compressed = await compressVideoForWeakNetwork(blob);
      blob = compressed.blob;
      this.files.set(itemId, blob);

      const avisos = [...item.avisos];
      if (compressed.aviso && !avisos.includes(compressed.aviso)) {
        avisos.push(compressed.aviso);
      }

      item = {
        ...item,
        nomeUpload: compressed.nomeUpload,
        tamanho: blob.size,
        mimeType: compressed.mimeType,
        compactado: compressed.compactado,
        codec: compressed.codec ?? item.codec,
        largura: compressed.largura ?? item.largura,
        altura: compressed.altura ?? item.altura,
        avisos,
        blob,
      };
      await this.persistItem(item);
    }

    const loteId = item.loteId ?? this.lote?.loteId;
    if (!loteId) return;

    let needsProbe = Boolean(item.sessionUrl);
    let attempt = 0;

    while (this.running && !signal.aborted) {
      if (!this.isOnline()) {
        item = {
          ...item,
          status: "pausado_offline",
          erro: null,
          retryInSec: null,
        };
        await this.persistItem(item);
        await this.waitUntilOnline(signal);
        needsProbe = Boolean(item.sessionUrl);
        continue;
      }

      try {
        // 1. Cria sessão resumable se ainda não existe
        if (!item.sessionUrl) {
          item = { ...item, loteId, status: "iniciando", erro: null, retryInSec: null };
          await this.persistItem(item);

          const session = await this.createSessionForItem(loteId, item, signal);
          item = {
            ...item,
            loteId,
            nomeUpload: session.nome,
            sessionUrl: session.sessionUrl,
            sessionCreatedAt: Date.now(),
            bytesConfirmados: 0,
            status: "enviando",
            erro: null,
            retryInSec: null,
          };
          await this.persistItem(item);
          needsProbe = false;
        }

        // 2. Consulta offset real no Google Drive ao retomar (PUT vazio bytes */TOTAL)
        const probeSessionUrl = item.sessionUrl;
        if (needsProbe && probeSessionUrl) {
          item = { ...item, status: "enviando", erro: null, retryInSec: null };
          await this.persistItem(item);

          const probe = await this.transport.probe(probeSessionUrl, item.tamanho, signal);
          if (signal.aborted || !this.running) return;

          if (probe.status === 200 || probe.status === 201) {
            const driveFileId = this.extractDriveId(probe.responseText);
            item = {
              ...item,
              bytesConfirmados: item.tamanho,
              driveFileId: driveFileId ?? item.driveFileId,
              status: "concluido",
              erro: null,
              retryInSec: null,
            };
            this.callbacks.onItemLiveBytes(item.id, item.tamanho);
            await this.persistItem(item);
            return;
          }

          if (probe.status === 308) {
            const confirmed = Math.min(item.tamanho, parseDriveRangeHeader(probe.rangeHeader));
            if (confirmed === 0 && item.bytesConfirmados > 0) {
              throw new Error("Google Drive não confirmou o offset; consultando sessão.");
            }
            if (confirmed > item.bytesConfirmados) attempt = 0;
            item = {
              ...item,
              bytesConfirmados: confirmed,
              status: "enviando",
              erro: null,
              retryInSec: null,
            };
            this.callbacks.onItemLiveBytes(item.id, item.bytesConfirmados);
            await this.persistItem(item);
            needsProbe = false;
          } else if (probe.status === 404 || probe.status === 410) {
            // Sessão expirou (~7 dias): cria sessão nova só para este arquivo
            const nextAvisos: string[] = item.avisos.includes(
              "Sessão anterior expirou; envio reiniciado para este arquivo.",
            )
              ? item.avisos
              : [
                  ...item.avisos,
                  "Sessão anterior expirou; envio reiniciado para este arquivo.",
                ];
            item = {
              ...item,
              sessionUrl: null,
              sessionCreatedAt: null,
              bytesConfirmados: 0,
              avisos: nextAvisos,
            };
            this.callbacks.onItemLiveBytes(item.id, 0);
            await this.persistItem(item);
            needsProbe = false;
            continue;
          } else if (probe.status >= 400 && probe.status < 500 && probe.status !== 408 && probe.status !== 429) {
            item = {
              ...item,
              status: "erro",
              erro: `Drive recusou retomada (${probe.status}).`,
              retryInSec: null,
            };
            await this.persistItem(item);
            return;
          } else {
            throw new Error(`Falha temporária ao consultar retomada (${probe.status}).`);
          }
        }

        // 3. Envia pedaço adaptativo (múltiplo de 256 KiB, exceto último pedaço)
        const start = item.bytesConfirmados;
        if (start >= item.tamanho) {
          throw new Error("Aguardando confirmação final do Google Drive.");
        }

        const endExclusive = Math.min(item.tamanho, start + this.chunkSize);
        const endInclusive = endExclusive - 1;
        const slice = blob.slice(start, endExclusive);

        item = { ...item, status: "enviando", erro: null, retryInSec: null };
        await this.persistItem(item);

        const startedAt = Date.now();
        const result = await this.transport.putChunk({
          sessionUrl: item.sessionUrl!,
          chunk: slice,
          start,
          end: endInclusive,
          totalBytes: item.tamanho,
          mimeType: item.mimeType,
          signal,
          onProgress: (loadedInChunk) => {
            this.callbacks.onItemLiveBytes(
              item!.id,
              Math.min(item!.tamanho, start + loadedInChunk),
            );
          },
        });
        const elapsedMs = Date.now() - startedAt;

        if (signal.aborted || !this.running) return;

        if (result.status === 200 || result.status === 201) {
          this.chunkSize = computeNextChunkSize({
            currentBytes: this.chunkSize,
            elapsedMs,
          });
          const driveFileId = this.extractDriveId(result.responseText);
          item = {
            ...item,
            bytesConfirmados: item.tamanho,
            driveFileId: driveFileId ?? item.driveFileId,
            status: "concluido",
            erro: null,
            retryInSec: null,
          };
          this.callbacks.onItemLiveBytes(item.id, item.tamanho);
          await this.persistItem(item);
          return;
        }

        if (result.status === 308) {
          this.chunkSize = computeNextChunkSize({
            currentBytes: this.chunkSize,
            elapsedMs,
          });
          const confirmed = Math.min(item.tamanho, parseDriveRangeHeader(result.rangeHeader));
          if (confirmed <= start) {
            throw new Error("Google Drive não confirmou o offset; consultando sessão.");
          }
          attempt = 0;
          item = {
            ...item,
            bytesConfirmados: confirmed,
            status: "enviando",
            erro: null,
            retryInSec: null,
          };
          this.callbacks.onItemLiveBytes(item.id, item.bytesConfirmados);
          await this.persistItem(item);
          if (confirmed >= item.tamanho) {
            throw new Error("Aguardando confirmação do Google Drive.");
          }
          continue;
        }

        if (result.status === 404 || result.status === 410) {
          const nextAvisos: string[] = item.avisos.includes(
            "Sessão anterior expirou; envio reiniciado para este arquivo.",
          )
            ? item.avisos
            : [
                ...item.avisos,
                "Sessão anterior expirou; envio reiniciado para este arquivo.",
              ];
          item = {
            ...item,
            sessionUrl: null,
            sessionCreatedAt: null,
            bytesConfirmados: 0,
            avisos: nextAvisos,
          };
          this.callbacks.onItemLiveBytes(item.id, 0);
          await this.persistItem(item);
          continue;
        }

        if (
          result.status >= 400 &&
          result.status < 500 &&
          result.status !== 408 &&
          result.status !== 429
        ) {
          item = {
            ...item,
            status: "erro",
            erro: `Google Drive recusou o envio (${result.status}).`,
            retryInSec: null,
          };
          await this.persistItem(item);
          return;
        }

        // 5xx, 408, 429, 0 (rede/timeout): reduz pedaço e retenta com backoff
        this.chunkSize = computeNextChunkSize({
          currentBytes: this.chunkSize,
          failed: true,
        });
        needsProbe = true;
        throw new Error(
          result.status === 0
            ? "Sem resposta da rede."
            : `Erro temporário (${result.status}).`,
        );
      } catch (error) {
        if (signal.aborted || !this.running) return;
        if ((error as { fatal?: boolean })?.fatal) {
          item = {
            ...item,
            status: "erro",
            erro: error instanceof Error ? error.message : "Erro ao enviar arquivo.",
            retryInSec: null,
          };
          await this.persistItem(item);
          return;
        }

        if (!this.isOnline()) {
          item = {
            ...item,
            status: "pausado_offline",
            erro: null,
            retryInSec: null,
          };
          await this.persistItem(item);
          await this.waitUntilOnline(signal);
          needsProbe = Boolean(item.sessionUrl);
          continue;
        }

        if (attempt >= 6) {
          item = {
            ...item,
            status: "erro",
            erro: "Google Drive não confirmou o avanço do envio. Tente novamente para retomar.",
            retryInSec: null,
          };
          await this.persistItem(item);
          return;
        }
        const delayMs = computeBackoffDelayMs(attempt);
        attempt += 1;
        needsProbe = Boolean(item.sessionUrl);
        await this.waitWithCountdown(item, delayMs, signal);
        item = this.getCurrentItem(item.id) ?? item;
      }
    }
  }

  private async waitWithCountdown(
    item: QueueItemRecord,
    delayMs: number,
    signal: AbortSignal,
  ) {
    const deadline = Date.now() + delayMs;
    while (this.running && !signal.aborted) {
      const remainingSec = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
      await this.persistItem({
        ...item,
        status: "aguardando_tentativa",
        retryInSec: remainingSec,
        erro: null,
      });
      const step = Math.min(1000, Math.max(0, deadline - Date.now()));
      if (step <= 0) break;
      const wokenEarly = await this.sleepInterruptible(step, signal);
      if (wokenEarly || Date.now() >= deadline) break;
    }
  }

  private async maybeConcludeBatch(signal: AbortSignal) {
    const activeLote = this.lote;
    const activeLoteId = activeLote?.loteId;
    if (!activeLote || !activeLoteId || activeLote.concluido) return;
    if (this.items.length === 0) return;

    const allDone = this.items.every((item) => item.status === "concluido");
    if (!allDone) return;

    let attempt = 0;
    while (this.running && !signal.aborted) {
      if (!this.isOnline()) {
        await this.waitUntilOnline(signal);
        continue;
      }
      try {
        const response = await fetch(
          `/api/videos/lotes/${encodeURIComponent(activeLoteId)}/concluir`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              descricao: activeLote.descricao,
              criadoEm: activeLote.criadoEm,
              esperados: this.items.length,
              arquivos: this.items.map((item) => ({
                nome: item.nomeUpload,
                nomeOriginal: item.compactado ? item.nome : undefined,
                driveFileId: item.driveFileId ?? undefined,
                tamanho: item.tamanho,
                mimeType: item.mimeType,
                codec: item.codec,
                largura: item.largura,
                altura: item.altura,
                duracao: item.duracao,
                avisos: item.avisos,
                compactado: item.compactado,
              })),
            }),
            signal,
          },
        );
        const data = (await response.json().catch(() => ({}))) as Partial<ConcludeBatchResponse> & {
          error?: string;
        };
        if (response.ok && data.ok && data.loteId && data.nome && data.manifestFileId) {
          this.lote = {
            ...activeLote,
            nome: data.nome,
            concluido: true,
            concluidoStatus: data.status ?? "completo",
            manifestFileId: data.manifestFileId,
          };
          await this.storage.saveLote(this.lote);
          this.callbacks.onLoteChange({ ...this.lote });
          this.callbacks.onConcluded(data as ConcludeBatchResponse);
          return;
        }
        if (response.status >= 400 && response.status < 500) {
          this.callbacks.onError(data.error || "Não foi possível concluir o lote.");
          return;
        }
      } catch {
        if (signal.aborted || !this.running) return;
      }
      const delay = computeBackoffDelayMs(attempt);
      attempt += 1;
      await this.sleepInterruptible(delay, signal);
    }
  }

  private extractDriveId(responseText: string): string | null {
    if (!responseText) return null;
    try {
      const parsed = JSON.parse(responseText) as { id?: unknown };
      return typeof parsed.id === "string" && parsed.id ? parsed.id : null;
    } catch {
      return null;
    }
  }

  private isOnline(): boolean {
    if (typeof navigator === "undefined") return true;
    return navigator.onLine !== false;
  }

  private waitUntilOnline(signal: AbortSignal): Promise<void> {
    if (this.isOnline() || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        this.onlineWaiters.delete(done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      this.onlineWaiters.add(done);
      signal.addEventListener("abort", done, { once: true });
    });
  }

  private sleepInterruptible(ms: number, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(true);
    return new Promise((resolve) => {
      let finished = false;
      const finish = (interrupted: boolean) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        this.onlineWaiters.delete(onWake);
        signal.removeEventListener("abort", onAbort);
        resolve(interrupted);
      };
      const onWake = () => finish(true);
      const onAbort = () => finish(true);
      const timer = setTimeout(() => finish(false), ms);
      this.onlineWaiters.add(onWake);
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
}
