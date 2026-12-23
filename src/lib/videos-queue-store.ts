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

/**
 * Persistência real em IndexedDB. Tenta gravar o Blob/File junto do registro
 * para retomar sem re-seleção; se o Safari/iOS recusar gravar o Blob, grava
 * os metadados (fingerprint + sessionUrl + bytesConfirmados) sem perder estado.
 */
export class IndexedDbQueueStorage implements QueueStorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openQueueDb();
    }
    return this.dbPromise;
  }

  async load(): Promise<QueueSnapshot> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_META, STORE_ITEMS], "readonly");
    const [lote, items] = await Promise.all([
      idbReq<ActiveLoteRecord | undefined>(
        tx.objectStore(STORE_META).get(ACTIVE_LOTE_KEY),
      ),
      idbReq<QueueItemRecord[]>(tx.objectStore(STORE_ITEMS).getAll()),
    ]);
    return {
      lote: lote ?? null,
      items: Array.isArray(items) ? items : [],
    };
  }

  async saveLote(lote: ActiveLoteRecord | null): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_META, "readwrite");
    const store = tx.objectStore(STORE_META);
    if (lote) {
      await idbReq(store.put(lote, ACTIVE_LOTE_KEY));
    } else {
      await idbReq(store.delete(ACTIVE_LOTE_KEY));
    }
  }

  async saveItem(item: QueueItemRecord): Promise<void> {
    const db = await this.getDb();
    try {
      const tx = db.transaction(STORE_ITEMS, "readwrite");
      await idbReq(tx.objectStore(STORE_ITEMS).put(item));
    } catch {
      // Fallback para Safari/iOS quando o Blob excede cota ou handle expira.
      const withoutBlob: QueueItemRecord = { ...item, blob: null };
      const tx = db.transaction(STORE_ITEMS, "readwrite");
      await idbReq(tx.objectStore(STORE_ITEMS).put(withoutBlob));
    }
  }

  async deleteItem(id: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORE_ITEMS, "readwrite");
    await idbReq(tx.objectStore(STORE_ITEMS).delete(id));
  }

  async clearAll(): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction([STORE_META, STORE_ITEMS], "readwrite");
    await Promise.all([
      idbReq(tx.objectStore(STORE_META).clear()),
      idbReq(tx.objectStore(STORE_ITEMS).clear()),
    ]);
  }
}

/** Verifica se um Blob/File ainda pode ser lido (no iOS o handle pode expirar ao reabrir o PWA). */
export async function isBlobReadable(blob: Blob | null | undefined): Promise<boolean> {
  if (!blob || blob.size <= 0) return false;
  try {
    const buf = await blob.slice(0, Math.min(16, blob.size)).arrayBuffer();
    return buf.byteLength > 0;
  } catch {
    return false;
  }
}
