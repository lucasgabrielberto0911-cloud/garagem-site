export type QueueItemStatus =
  | "na_fila"
  | "compactando"
  | "iniciando"
  | "enviando"
  | "pausado_offline"
  | "aguardando_tentativa"
  | "precisa_reselecionar"
  | "concluido"
  | "erro";

export type ActiveLoteRecord = {
  loteId: string | null;
  nome: string | null;
  descricao: string;
  criadoEm: string | null;
  concluido: boolean;
  concluidoStatus?: "completo" | "parcial";
  manifestFileId?: string | null;
};

export type QueueItemRecord = {
  id: string;
  fingerprint: string;
  nome: string;
  nomeUpload: string;
  tamanho: number;
  mimeType: string;
  lastModified: number;
  loteId: string | null;
  sessionUrl: string | null;
  sessionCreatedAt: number | null;
  bytesConfirmados: number;
  driveFileId: string | null;
  status: QueueItemStatus;
  erro: string | null;
  retryInSec: number | null;
  codec?: string;
  largura?: number;
  altura?: number;
  duracao?: number;
  avisos: string[];
  compactado: boolean;
  blob?: Blob | null;
};

export type QueueSnapshot = {
  lote: ActiveLoteRecord | null;
  items: QueueItemRecord[];
};

export interface QueueStorageAdapter {
  load(): Promise<QueueSnapshot>;
  saveLote(lote: ActiveLoteRecord | null): Promise<void>;
  saveItem(item: QueueItemRecord): Promise<void>;
  deleteItem(id: string): Promise<void>;
  clearAll(): Promise<void>;
}

/** Chave estável para casar um arquivo re-selecionado no iOS com a sessão em andamento. */
export function buildFileFingerprint(
  file: Pick<File, "name" | "size" | "lastModified">,
): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

/**
 * Casa arquivos re-selecionados pelo usuário com itens já existentes na fila
 * usando fingerprint (nome + tamanho + lastModified), preservando loteId,
 * sessionUrl e bytesConfirmados sem recomeçar do zero.
 */
export function matchReselectedFiles(
  existingItems: QueueItemRecord[],
  newFiles: File[],
): {
  matched: Array<{ item: QueueItemRecord; file: File }>;
  unmatched: File[];
} {
  const byFingerprint = new Map<string, QueueItemRecord[]>();
  for (const item of existingItems) {
    if (item.status === "concluido") continue;
    const list = byFingerprint.get(item.fingerprint) ?? [];
    list.push(item);
    byFingerprint.set(item.fingerprint, list);
  }

  const matched: Array<{ item: QueueItemRecord; file: File }> = [];
  const unmatched: File[] = [];

  for (const file of newFiles) {
    const fp = buildFileFingerprint(file);
    const candidates = byFingerprint.get(fp);
    if (candidates && candidates.length > 0) {
      const item = candidates.shift()!;
      matched.push({ item, file });
    } else {
      unmatched.push(file);
    }
  }

  return { matched, unmatched };
}

/** Restaura o original somente em uma sessão compatível com seus bytes. */
export async function resumeReselectedItem(
  item: QueueItemRecord,
  file: File,
): Promise<QueueItemRecord> {
  const keepCompressed = item.compactado && await isBlobReadable(item.blob, item.tamanho);
  const restart = item.compactado && !keepCompressed;
  return {
    ...item,
    ...(restart ? {
      nomeUpload: file.name,
      tamanho: file.size,
      mimeType: file.type || "video/mp4",
      compactado: false,
      sessionUrl: null,
      sessionCreatedAt: null,
      bytesConfirmados: 0,
      driveFileId: null,
      codec: undefined,
      largura: undefined,
      altura: undefined,
      duracao: undefined,
      avisos: ["Cópia compactada indisponível; envio reiniciado para este arquivo."],
    } : {}),
    blob: keepCompressed ? item.blob : file,
    status: !restart && item.sessionUrl ? "enviando" : "na_fila",
    erro: null,
    retryInSec: null,
  };
}

/** Implementação em memória para testes unitários determinísticos. */
export class MemoryQueueStorage implements QueueStorageAdapter {
  private lote: ActiveLoteRecord | null = null;
  private items = new Map<string, QueueItemRecord>();

  async load(): Promise<QueueSnapshot> {
    return {
      lote: this.lote ? { ...this.lote } : null,
      items: [...this.items.values()].map((item) => ({
        ...item,
        avisos: [...item.avisos],
      })),
    };
  }

  async saveLote(lote: ActiveLoteRecord | null): Promise<void> {
    this.lote = lote ? { ...lote } : null;
  }

  async saveItem(item: QueueItemRecord): Promise<void> {
    this.items.set(item.id, { ...item, avisos: [...item.avisos] });
  }

  async deleteItem(id: string): Promise<void> {
    this.items.delete(id);
  }

  async clearAll(): Promise<void> {
    this.lote = null;
    this.items.clear();
  }
}

const DB_NAME = "garagem-videos-queue-v1";
const DB_VERSION = 1;
const STORE_META = "meta";
const STORE_ITEMS = "items";
const ACTIVE_LOTE_KEY = "active_lote";

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => reject(new Error("IndexedDB bloqueado."));
    request.onerror = () =>
      reject(request.error ?? new Error("Erro ao abrir IndexedDB."));
  });
}

function idbReq<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Erro em operação IndexedDB."));
  });
}

/** Aguarda o commit, inclusive quando a requisição já teve sucesso. */
function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Transação IndexedDB abortada."));
  });
}

async function writeTransaction(
  db: IDBDatabase,
  stores: string | string[],
  write: (tx: IDBTransaction) => void,
): Promise<void> {
  const tx = db.transaction(stores, "readwrite");
  const done = transactionDone(tx);
  try {
    write(tx);
  } catch (error) {
    tx.abort();
    await done.catch(() => undefined);
    throw error;
  }
  await done;
}

/** Espelha a fila em memória e tenta persistir as alterações no IndexedDB. */
export class IndexedDbQueueStorage implements QueueStorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private memory = new MemoryQueueStorage();
  private hydration: Promise<void> | null = null;
  private pending = new Map<string, (db: IDBDatabase) => Promise<void>>();
  private writes = Promise.resolve();

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openQueueDb().catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  private hydrate(): Promise<void> {
    if (!this.hydration) {
      this.hydration = (async () => {
        try {
          const db = await this.getDb();
          const tx = db.transaction([STORE_META, STORE_ITEMS], "readonly");
          const [lote, items] = await Promise.all([
            idbReq<ActiveLoteRecord | undefined>(tx.objectStore(STORE_META).get(ACTIVE_LOTE_KEY)),
            idbReq<QueueItemRecord[]>(tx.objectStore(STORE_ITEMS).getAll()),
            transactionDone(tx),
          ]);
          await this.memory.saveLote(lote ?? null);
          for (const item of items) await this.memory.saveItem(item);
        } catch {
          // Navegação privada ou armazenamento indisponível: fila em memória.
        }
      })();
    }
    return this.hydration;
  }

  async load(): Promise<QueueSnapshot> {
    await this.hydrate();
    await this.writes;
    return this.memory.load();
  }

  private persist(key: string, operation: (db: IDBDatabase) => Promise<void>): Promise<void> {
    if (key === "clear") this.pending.clear();
    this.pending.set(key, operation);
    this.writes = this.writes.then(async () => {
      try {
        const db = await this.getDb();
        for (const [pendingKey, write] of this.pending) {
          try {
            await write(db);
            if (this.pending.get(pendingKey) === write) this.pending.delete(pendingKey);
          } catch {
            // O clear deve preceder as gravações novas, inclusive na próxima tentativa.
            if (pendingKey === "clear" && this.pending.get(pendingKey) === write) break;
          }
        }
      } catch {
        // Mantém alterações pendentes para tentar novamente na próxima gravação.
      }
    });
    return this.writes;
  }

  async saveLote(lote: ActiveLoteRecord | null): Promise<void> {
    await this.hydrate();
    await this.memory.saveLote(lote);
    await this.persist("lote", async (db) => {
      await writeTransaction(db, STORE_META, (tx) => {
        const store = tx.objectStore(STORE_META);
        if (lote) store.put(lote, ACTIVE_LOTE_KEY);
        else store.delete(ACTIVE_LOTE_KEY);
      });
    });
  }

  async saveItem(item: QueueItemRecord): Promise<void> {
    await this.hydrate();
    await this.memory.saveItem(item);
    await this.persist(`item:${item.id}`, async (db) => {
      const put = (record: QueueItemRecord) =>
        writeTransaction(db, STORE_ITEMS, (tx) => {
          tx.objectStore(STORE_ITEMS).put(record);
        });
      try {
        await put(item);
      } catch {
        await put({ ...item, blob: null });
      }
    });
  }

  async deleteItem(id: string): Promise<void> {
    await this.hydrate();
    await this.memory.deleteItem(id);
    await this.persist(`item:${id}`, async (db) => {
      await writeTransaction(db, STORE_ITEMS, (tx) => {
        tx.objectStore(STORE_ITEMS).delete(id);
      });
    });
  }

  async clearAll(): Promise<void> {
    await this.hydrate();
    await this.memory.clearAll();
    await this.persist("clear", async (db) => {
      await writeTransaction(db, [STORE_META, STORE_ITEMS], (tx) => {
        tx.objectStore(STORE_META).clear();
        tx.objectStore(STORE_ITEMS).clear();
      });
    });
  }
}

/** Verifica se um Blob/File ainda pode ser lido (no iOS o handle pode expirar ao reabrir o PWA). */
export async function isBlobReadable(
  blob: Blob | null | undefined,
  expectedSize?: number,
): Promise<boolean> {
  if (!blob || blob.size <= 0 || (expectedSize !== undefined && blob.size !== expectedSize)) return false;
  try {
    const buf = await blob.slice(0, Math.min(16, blob.size)).arrayBuffer();
    return buf.byteLength > 0;
  } catch {
    return false;
  }
}
