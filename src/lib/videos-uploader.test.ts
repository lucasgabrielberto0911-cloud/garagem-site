import assert from "node:assert/strict";
import test from "node:test";
import { INITIAL_CHUNK_BYTES } from "./videos-chunking";
import {
  MemoryQueueStorage,
  buildFileFingerprint,
  type ActiveLoteRecord,
  type QueueItemRecord,
} from "./videos-queue-store";
import {
  VideosUploadEngine,
  type ChunkUploadTransport,
  type ConcludeBatchResponse,
} from "./videos-uploader";

test("VideosUploadEngine envia em pedaços, recupera de 503 com probe 308 sem recomeçar, trata 404 expirada e conclui", async () => {
  const originalFetch = globalThis.fetch;

  const totalBytes = INITIAL_CHUNK_BYTES + 1024 * 1024; // 9 MiB (2 pedaços)
  const blob1 = new Blob([new Uint8Array(totalBytes)], { type: "video/mp4" });
  const blob2 = new Blob([new Uint8Array(totalBytes)], { type: "video/mp4" });

  let sessionCounter = 0;
  let concludeBody: Record<string, unknown> | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/videos/lotes") {
      return Response.json({
        loteId: "lote_unit_1234",
        nome: "2026-12-13_1900_civic-prata",
        descricao: "Civic prata",
        criadoEm: "2026-12-13T22:00:00.000Z",
      });
    }
    if (url === "/api/videos/lotes/lote_unit_1234/sessoes") {
      sessionCounter += 1;
      const body = JSON.parse(String(init?.body || "{}")) as { nome: string };
      return Response.json({
        sessionUrl: `https://upload.unit.invalid/sess_${sessionCounter}`,
        nome: body.nome,
      });
    }
    if (url === "/api/videos/lotes/lote_unit_1234/concluir") {
      concludeBody = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      return Response.json({
        ok: true,
        loteId: "lote_unit_1234",
        nome: "2026-12-13_1900_civic-prata",
        descricao: "Civic prata",
        status: "completo",
        manifestFileId: "manifest_unit_1",
        totalBytes: totalBytes * 2,
      });
    }
    throw new Error(`Unexpected fetch ${url}`);
  }) as typeof fetch;

  const confirmedBySession = new Map<string, number>();
  const startsBySession = new Map<string, number[]>();
  let injected503 = false;
  let injected410 = false;
  let probeCalls = 0;
  let missingRange = false;
  let finalProbe = false;
  const partial = INITIAL_CHUNK_BYTES / 2;

  const transport: ChunkUploadTransport = {
    async probe(sessionUrl) {
      probeCalls += 1;
      const confirmed = confirmedBySession.get(sessionUrl) ?? 0;
      if (confirmed === totalBytes) {
        finalProbe = true;
        return { status: 201, rangeHeader: null, responseText: '{"id":"drive_final"}' };
      }
      return {
        status: 308,
        rangeHeader: confirmed > 0 ? `bytes=0-${confirmed - 1}` : null,
        responseText: "",
      };
    },
    async putChunk({ sessionUrl, start, end, totalBytes: total, onProgress }) {
      // Simula erro 503 no 2º pedaço da sessão 1 -> deve sondar 308 e retomar do offset sem voltar a 0
      if (!injected503 && sessionUrl.endsWith("sess_1") && start > 0) {
        injected503 = true;
        return { status: 503, rangeHeader: null, responseText: "unavailable" };
      }
      // Simula sessão expirada (410) na sessão 2 -> deve criar sessão nova só para o item 2
      if (!injected410 && sessionUrl.endsWith("sess_2") && start > 0) {
        injected410 = true;
        return { status: 410, rangeHeader: null, responseText: "gone" };
      }

      const starts = startsBySession.get(sessionUrl) ?? [];
      starts.push(start);
      startsBySession.set(sessionUrl, starts);

      onProgress(end - start + 1);
      if (!missingRange && sessionUrl.endsWith("sess_1")) {
        missingRange = true;
        confirmedBySession.set(sessionUrl, partial);
        return { status: 308, rangeHeader: null, responseText: "" };
      }
      const nextConfirmed = end + 1;
      confirmedBySession.set(sessionUrl, nextConfirmed);

      if (nextConfirmed < total) {
        return {
          status: 308,
          rangeHeader: `bytes=0-${nextConfirmed - 1}`,
          responseText: "",
        };
      }
      if (sessionUrl.endsWith("sess_1")) {
        return { status: 308, rangeHeader: `bytes=0-${total - 1}`, responseText: "" };
      }
      return {
        status: 200,
        rangeHeader: null,
        responseText: JSON.stringify({ id: `drive_${sessionUrl.split("/").pop()}` }),
      };
    },
  };

  try {
    const storage = new MemoryQueueStorage();
    const items: QueueItemRecord[] = [
      {
        id: "i1",
        fingerprint: buildFileFingerprint({ name: "v1.mp4", size: totalBytes, lastModified: 1 }),
        nome: "v1.mp4",
        nomeUpload: "v1.mp4",
        tamanho: totalBytes,
        mimeType: "video/mp4",
        lastModified: 1,
        loteId: null,
        sessionUrl: null,
        sessionCreatedAt: null,
        bytesConfirmados: 0,
        driveFileId: null,
        status: "na_fila",
        erro: null,
        retryInSec: null,
        avisos: [],
        compactado: false,
        blob: blob1,
      },
      {
        id: "i2",
        fingerprint: buildFileFingerprint({ name: "v2.mp4", size: totalBytes, lastModified: 2 }),
        nome: "v2.mp4",
        nomeUpload: "v2.mp4",
        tamanho: totalBytes,
        mimeType: "video/mp4",
        lastModified: 2,
        loteId: null,
        sessionUrl: null,
        sessionCreatedAt: null,
        bytesConfirmados: 0,
        driveFileId: null,
        status: "na_fila",
        erro: null,
        retryInSec: null,
        avisos: [],
        compactado: false,
        blob: blob2,
      },
    ];
    for (const item of items) await storage.saveItem(item);

    let concluded: ConcludeBatchResponse | null = null;
    let lastLote: ActiveLoteRecord | null = null;
    const latestItems = new Map<string, QueueItemRecord>(items.map((i) => [i.id, i]));

    const engine = new VideosUploadEngine({
      storage,
      transport,
      parallelLimit: 2,
      callbacks: {
        onItemChange: (it) => latestItems.set(it.id, it),
        onItemLiveBytes: () => undefined,
        onLoteChange: (l) => {
          lastLote = l;
        },
        onConcluded: (res) => {
          concluded = res;
        },
        onError: (msg) => {
          throw new Error(`Erro inesperado: ${msg}`);
        },
      },
    });
    engine.setState(null, items);

    await engine.start("Civic prata");

    assert.equal(injected503, true);
    assert.equal(injected410, true);
    assert.ok(probeCalls >= 1, "Deveria sondar offset 308 após 503");
    assert.equal(sessionCounter, 3, "Sessão 1 + Sessão 2 (expirada 410) + Sessão 3 (recriada)");

    // Sessão 1 nunca voltou para o byte 0 depois do 503
    const starts = startsBySession.get("https://upload.unit.invalid/sess_1") ?? [];
    assert.deepEqual(starts.slice(0, 2), [0, partial]);
    assert.equal(starts.filter((offset) => offset === 0).length, 1);
    assert.equal(missingRange, true);
    assert.equal(finalProbe, true, "308 final exige confirmação 200/201");

    // Item 2 recebeu aviso de sessão expirada
    const finalItem2 = latestItems.get("i2");
    assert.equal(finalItem2?.status, "concluido");
    assert.ok(
      finalItem2?.avisos.some((a) => a.includes("Sessão anterior expirou")),
    );

    assert.equal(latestItems.get("i1")?.status, "concluido");
    assert.equal((lastLote as ActiveLoteRecord | null)?.concluido, true);
    assert.equal((concluded as ConcludeBatchResponse | null)?.manifestFileId, "manifest_unit_1");
    assert.ok(concludeBody !== null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const final of [true, false]) {
  test(`Upload termina em erro após 308 persistente ${final ? "final" : "sem Range"}`, { timeout: 2000 }, async () => {
    const blob = new Blob(["video"], { type: "video/mp4" });
    const sessionUrl = "https://upload.unit.invalid/persistente";
    const item: QueueItemRecord = {
      id: "i", fingerprint: "i", nome: "i.mp4", nomeUpload: "i.mp4",
      tamanho: blob.size, mimeType: blob.type, lastModified: 0, loteId: "lote",
      sessionUrl, sessionCreatedAt: Date.now(), bytesConfirmados: 0,
      driveFileId: null, status: "na_fila", erro: null, retryInSec: null,
      avisos: [], compactado: false, blob,
    };
    const storage = new MemoryQueueStorage();
    let calls = 0;
    const delays: number[] = [];
    const reply = () => {
      calls++;
      return {
        status: 308,
        rangeHeader: final ? `bytes=0-${blob.size - 1}` : null,
        responseText: "",
      };
    };
    const engine = new VideosUploadEngine({
      storage,
      transport: {
        async probe() { return reply(); },
        async putChunk() { return reply(); },
      },
      callbacks: {
        onItemChange: () => undefined,
        onItemLiveBytes: () => undefined,
        onLoteChange: () => undefined,
        onConcluded: () => assert.fail("308 não conclui o envio"),
        onError: (msg) => assert.fail(msg),
      },
    });
    // Substitui a espera real, mantendo o cálculo de backoff e um limite de chamadas.
    Object.assign(engine, {
      async waitWithCountdown(_item: QueueItemRecord, delay: number) {
        assert.ok(calls <= 20, "Loop de tentativas sem progresso");
        delays.push(delay);
      },
    });
    engine.setState({
      loteId: "lote", nome: "lote", descricao: "Lote", criadoEm: null, concluido: false,
    }, [item]);
    await engine.start("Lote");
    const [saved] = (await storage.load()).items;
    assert.equal(saved.status, "erro");
    assert.match(saved.erro ?? "", /Tente novamente/);
    assert.equal(saved.sessionUrl, sessionUrl);
    assert.equal(saved.bytesConfirmados, final ? blob.size : 0);
    assert.equal(delays.length, 6);
    assert.ok(delays.every((delay, index) => index === 0 || delay > delays[index - 1]));
  });
}
