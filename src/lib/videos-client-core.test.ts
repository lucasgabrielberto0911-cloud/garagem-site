import assert from "node:assert/strict";
import test from "node:test";
import {
  CHUNK_GRANULARITY,
  INITIAL_CHUNK_BYTES,
  MAX_BACKOFF_MS,
  MAX_CHUNK_BYTES,
  MIN_CHUNK_BYTES,
  alignChunkSize,
  computeBackoffDelayMs,
  computeNextChunkSize,
  parseDriveRangeHeader,
} from "./videos-chunking";
import {
  buildCompressedFilename,
  computeTarget1080pDimensions,
} from "./videos-compressor";
import {
  detectIosConversionWarnings,
  parseMp4MetadataFromBuffer,
} from "./videos-mp4-parser";
import {
  MemoryQueueStorage,
  IndexedDbQueueStorage,
  resumeReselectedItem,
  buildFileFingerprint,
  matchReselectedFiles,
  type QueueItemRecord,
} from "./videos-queue-store";

/** Constrói uma caixa ISO BMFF sintética para testes unitários sem vídeo real. */
function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const payloadLen = payloads.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(8 + payloadLen);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.byteLength);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = type.charCodeAt(i);
  }
  let offset = 8;
  for (const p of payloads) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function buildSyntheticMp4(options: {
  fourCc: string;
  width: number;
  height: number;
  durationSec: number;
  moovAtEnd?: boolean;
}): Uint8Array {
  const mvhdPayload = new Uint8Array(24);
  const mvhdView = new DataView(mvhdPayload.buffer);
  mvhdView.setUint32(12, 1000); // timescale
  mvhdView.setUint32(16, Math.round(options.durationSec * 1000)); // duration

  const tkhdPayload = new Uint8Array(84);
  const tkhdView = new DataView(tkhdPayload.buffer);
  tkhdView.setUint32(76, options.width << 16);
  tkhdView.setUint32(80, options.height << 16);

  const sampleEntry = new Uint8Array(40);
  const sampleView = new DataView(sampleEntry.buffer);
  sampleView.setUint32(0, sampleEntry.byteLength);
  for (let i = 0; i < 4; i += 1) {
    sampleEntry[4 + i] = options.fourCc.charCodeAt(i);
  }
  sampleView.setUint16(32, options.width);
  sampleView.setUint16(34, options.height);

  const stsdHeader = new Uint8Array(8);
  new DataView(stsdHeader.buffer).setUint32(4, 1); // entry_count = 1
  const stsd = box("stsd", stsdHeader, sampleEntry);
  const moov = box(
    "moov",
    box("mvhd", mvhdPayload),
    box("trak", box("tkhd", tkhdPayload), box("mdia", box("minf", box("stbl", stsd)))),
  );
  const ftyp = box("ftyp", new Uint8Array([0x69, 0x73, 0x6f, 0x6d]));
  const mdat = box("mdat", new Uint8Array(64));

  const parts = options.moovAtEnd ? [ftyp, mdat, moov] : [ftyp, moov, mdat];
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const full = new Uint8Array(total);
  let cursor = 0;
  for (const p of parts) {
    full.set(p, cursor);
    cursor += p.byteLength;
  }
  return full;
}

test("chunk adaptativo sempre respeita múltiplos de 256 KiB e limites min/max", () => {
  assert.equal(INITIAL_CHUNK_BYTES % CHUNK_GRANULARITY, 0);
  assert.equal(MIN_CHUNK_BYTES % CHUNK_GRANULARITY, 0);
  assert.equal(MAX_CHUNK_BYTES % CHUNK_GRANULARITY, 0);

  assert.equal(alignChunkSize(3_000_000) % CHUNK_GRANULARITY, 0);
  assert.equal(alignChunkSize(100), MIN_CHUNK_BYTES);
  assert.equal(alignChunkSize(999_999_999), MAX_CHUNK_BYTES);

  // Rede rápida dobra o tamanho até o teto
  const grown = computeNextChunkSize({
    currentBytes: INITIAL_CHUNK_BYTES,
    elapsedMs: 900,
  });
  assert.equal(grown, INITIAL_CHUNK_BYTES * 2);
  assert.equal(grown % CHUNK_GRANULARITY, 0);

  // Falha reduz pela metade até o piso
  const shrunk = computeNextChunkSize({
    currentBytes: INITIAL_CHUNK_BYTES,
    failed: true,
  });
  assert.equal(shrunk, INITIAL_CHUNK_BYTES / 2);
  assert.equal(shrunk % CHUNK_GRANULARITY, 0);

  const floor = computeNextChunkSize({
    currentBytes: MIN_CHUNK_BYTES,
    failed: true,
  });
  assert.equal(floor, MIN_CHUNK_BYTES);
});

test("parseDriveRangeHeader interpreta 308 com e sem Range", () => {
  assert.equal(parseDriveRangeHeader("bytes=0-8388607"), 8_388_608);
  assert.equal(parseDriveRangeHeader("bytes=0-0"), 1);
  assert.equal(parseDriveRangeHeader(null), 0);
  assert.equal(parseDriveRangeHeader(""), 0);
  assert.equal(parseDriveRangeHeader("invalido"), 0);
});

test("backoff exponencial respeita crescimento, jitter e teto de 60s", () => {
  // Com random = 0.5, fator de jitter = 1.0
  assert.equal(computeBackoffDelayMs(0, () => 0.5), 1_000);
  assert.equal(computeBackoffDelayMs(1, () => 0.5), 2_000);
  assert.equal(computeBackoffDelayMs(2, () => 0.5), 4_000);
  assert.equal(computeBackoffDelayMs(10, () => 0.5), MAX_BACKOFF_MS);

  // Jitter mínimo/máximo dentro dos limites
  assert.equal(computeBackoffDelayMs(0, () => 0), 800);
  assert.equal(computeBackoffDelayMs(0, () => 1), 1_200);
  assert.ok(computeBackoffDelayMs(99, () => 1) <= MAX_BACKOFF_MS);
});

test("fila persistente (MemoryQueueStorage) e matching por fingerprint preservam progresso", async () => {
  const store = new MemoryQueueStorage();
  await store.saveLote({
    loteId: "lote_abc12345",
    nome: "2026-12-13_1830_civic",
    descricao: "Civic",
    criadoEm: "2026-12-13T21:30:00.000Z",
    concluido: false,
  });

  const originalFile = new File([new Uint8Array(1024)], "IMG_9001.MOV", {
    type: "video/quicktime",
    lastModified: 1700000000000,
  });
  const fp = buildFileFingerprint(originalFile);

  const item: QueueItemRecord = {
    id: "item-1",
    fingerprint: fp,
    nome: originalFile.name,
    nomeUpload: originalFile.name,
    tamanho: originalFile.size,
    mimeType: originalFile.type,
    lastModified: originalFile.lastModified,
    loteId: "lote_abc12345",
    sessionUrl: "https://upload.exemplo/sessao-1",
    sessionCreatedAt: Date.now(),
    bytesConfirmados: 512,
    driveFileId: null,
    status: "precisa_reselecionar",
    erro: null,
    retryInSec: null,
    avisos: [],
    compactado: false,
    blob: null,
  };
  await store.saveItem(item);

  const loaded = await store.load();
  assert.equal(loaded.lote?.loteId, "lote_abc12345");
  assert.equal(loaded.items.length, 1);

  const reselectedSame = new File([new Uint8Array(1024)], "IMG_9001.MOV", {
    type: "video/quicktime",
    lastModified: 1700000000000,
  });
  const extraNew = new File([new Uint8Array(2048)], "IMG_9002.MOV", {
    type: "video/quicktime",
    lastModified: 1700000001000,
  });

  const { matched, unmatched } = matchReselectedFiles(loaded.items, [
    reselectedSame,
    extraNew,
  ]);
  assert.equal(matched.length, 1);
  assert.equal(matched[0]?.item.sessionUrl, "https://upload.exemplo/sessao-1");
  assert.equal(matched[0]?.item.bytesConfirmados, 512);
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0]?.name, "IMG_9002.MOV");
  const compacted = {
    ...item, compactado: true, tamanho: 256, nomeUpload: "compactado.mp4",
    mimeType: "video/mp4", codec: "H.264", blob: null,
  };
  const resumed = await resumeReselectedItem(compacted, reselectedSame);
  assert.equal(resumed.sessionUrl, null);
  assert.equal(resumed.sessionCreatedAt, null);
  assert.equal(resumed.bytesConfirmados, 0);
  assert.equal(resumed.tamanho, originalFile.size);
  assert.equal(resumed.mimeType, originalFile.type);
  assert.equal(resumed.nomeUpload, originalFile.name);
  assert.equal(resumed.compactado, false);
  assert.equal(resumed.blob, reselectedSame);
  assert.ok(resumed.avisos.some((aviso) => aviso.includes("reiniciado")));

  const legacy = await resumeReselectedItem({ ...compacted, blob: reselectedSame }, reselectedSame);
  assert.equal(legacy.sessionUrl, null, "Blob incompatível salvo por versão anterior exige nova sessão");

  const unavailable = new IndexedDbQueueStorage();
  await unavailable.load();
  await unavailable.saveItem(resumed);
  assert.equal((await unavailable.load()).items[0]?.blob, reselectedSame);
  await unavailable.deleteItem(resumed.id);
  assert.equal((await unavailable.load()).items.length, 0);

});

test("parser MP4/MOV lê HEVC 4K no início e H.264 720p com moov no fim + aviso iOS", () => {
  const hevc4k = buildSyntheticMp4({
    fourCc: "hvc1",
    width: 3840,
    height: 2160,
    durationSec: 22.5,
  });
  const parsedHevc = parseMp4MetadataFromBuffer(hevc4k);
  assert.equal(parsedHevc.codec, "HEVC");
  assert.equal(parsedHevc.largura, 3840);
  assert.equal(parsedHevc.altura, 2160);
  assert.equal(parsedHevc.duracao, 22.5);
  assert.deepEqual(
    detectIosConversionWarnings({ nome: "IMG_1001.MOV", ...parsedHevc }),
    [],
  );

  // moov no fim do arquivo (comum no iPhone) em H.264 720p vertical
  const h264Portrait720 = buildSyntheticMp4({
    fourCc: "avc1",
    width: 720,
    height: 1280,
    durationSec: 10,
    moovAtEnd: true,
  });
  // Simula leitura de fatia final desalinhada (começando no meio do mdat)
  const tailSlice = h264Portrait720.subarray(20);
  const parsedTail = parseMp4MetadataFromBuffer(tailSlice);
  assert.equal(parsedTail.codec, "H.264");
  assert.equal(parsedTail.largura, 720);
  assert.equal(parsedTail.altura, 1280);

  const warnings = detectIosConversionWarnings({
    nome: "trim.A1B2C3D4-1234.MOV",
    ...parsedTail,
  });
  assert.equal(warnings.length, 2);
  assert.ok(warnings[0]?.includes("H.264 720p"));
  assert.ok(warnings[1]?.includes("trim.*"));
});

test("helpers do modo experimental de compactação preservam proporção 1080p e sufixo", () => {
  assert.equal(buildCompressedFilename("IMG_4421.MOV"), "IMG_4421_compactado-1080p.mp4");
  assert.deepEqual(computeTarget1080pDimensions(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(computeTarget1080pDimensions(2160, 3840), { width: 1080, height: 1920 });
  assert.deepEqual(computeTarget1080pDimensions(1280, 720), { width: 1280, height: 720 });
});

test("IndexedDB tenta abrir novamente e preserva blob em memória após abort por quota", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  let opens = 0;
  const attempted: Array<Blob | null | undefined> = [];
  const db = {
    transaction() {
      const tx = {
        error: new DOMException("Cota excedida", "QuotaExceededError"),
        onabort: () => {},
        oncomplete: () => {},
        objectStore: () => ({
          put(record: QueueItemRecord) {
            attempted.push(record.blob);
            // A falha acontece depois da operação, no commit.
            queueMicrotask(() => tx.onabort());
          },
        }),
      };
      return tx;
    },
  };
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open() {
        const request = {
          result: db,
          error: new Error("Indisponível"),
          onsuccess: () => {},
          onerror: () => {},
        };
        opens += 1;
        queueMicrotask(() => opens === 1 ? request.onerror() : request.onsuccess());
        return request;
      },
    },
  });
  try {
    const storage = new IndexedDbQueueStorage();
    await storage.load();
    const file = new File(["original"], "original.mov", { type: "video/quicktime" });
    const item: QueueItemRecord = {
      id: "quota", fingerprint: buildFileFingerprint(file), nome: file.name,
      nomeUpload: file.name, tamanho: file.size, mimeType: file.type,
      lastModified: file.lastModified, loteId: null, sessionUrl: null,
      sessionCreatedAt: null, bytesConfirmados: 0, driveFileId: null,
      status: "na_fila", erro: null, retryInSec: null, avisos: [],
      compactado: false, blob: file,
    };
    await storage.saveItem(item);
    assert.equal(opens, 2);
    assert.deepEqual(attempted, [file, null]);
    assert.equal((await storage.load()).items[0]?.blob, file);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "indexedDB", descriptor);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});

test("IndexedDB hidrata uma vez e mantém gravações concorrentes mesmo com uma chave falhando", async () => {
  const item = (id: string): QueueItemRecord => ({
    id, fingerprint: id, nome: id, nomeUpload: id, tamanho: 1,
    mimeType: "video/mp4", lastModified: 0, loteId: null, sessionUrl: null,
    sessionCreatedAt: null, bytesConfirmados: 0, driveFileId: null,
    status: "na_fila", erro: null, retryInSec: null, avisos: [],
    compactado: false, blob: new Blob(["a"]),
  });
  const saved = new Map([["antigo", item("antigo")]]);
  let reads = 0;
  let attempts = 0;
  let releaseOpen!: () => void;
  const db = {
    transaction(_stores: string[], mode: string) {
      const tx = {
        oncomplete: () => {},
        onabort: () => {},
        error: new Error("Cota excedida"),
        objectStore: () => ({
          get: () => request(undefined),
          getAll: () => request([...saved.values()]),
          put(record: QueueItemRecord) {
            if (record.id === "falha") {
              attempts++;
              queueMicrotask(() => tx.onabort());
            } else {
              saved.set(record.id, record);
              queueMicrotask(() => tx.oncomplete());
            }
          },
          delete(id: string) {
            saved.delete(id);
            queueMicrotask(() => tx.oncomplete());
          },
        }),
      };
      function request(result: unknown) {
        const req = { result, onsuccess: () => {} };
        queueMicrotask(() => req.onsuccess());
        return req;
      }
      if (mode === "readonly") {
        reads++;
        queueMicrotask(() => tx.oncomplete());
      }
      return tx;
    },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open() {
        const request = { result: db, onsuccess: () => {} };
        releaseOpen = () => request.onsuccess();
        return request;
      },
    },
  });
  try {
    const storage = new IndexedDbQueueStorage();
    const before = storage.saveItem(item("novo"));
    const first = storage.load();
    const during = storage.saveItem(item("falha"));
    const second = storage.load();
    releaseOpen();
    await Promise.all([before, first, during, second]);
    assert.equal(reads, 1);
    assert.deepEqual((await storage.load()).items.map((record) => record.id).sort(),
      ["antigo", "falha", "novo"]);
    await storage.deleteItem("antigo");
    await storage.saveItem(item("posterior"));
    assert.equal(saved.has("antigo"), false);
    assert.equal(saved.has("novo"), true);
    assert.equal(saved.has("posterior"), true);
    assert.equal(saved.has("falha"), false);
    assert.ok(attempts >= 4);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "indexedDB", descriptor);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  }
});
