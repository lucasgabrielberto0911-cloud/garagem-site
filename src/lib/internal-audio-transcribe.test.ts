import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { POST } from "@/app/api/internal/audio/transcrever/route";
import {
  OPENAI_WHISPER_ENDPOINT,
  OPENAI_WHISPER_LANGUAGE,
  OPENAI_WHISPER_MODEL,
} from "./internal-audio-transcribe";

const origClawSecret = process.env.CLAW_LEADS_SECRET;
const origOpenAiKey = process.env.OPENAI_API_KEY;
const origNvidiaKey = process.env.ADMIN_AI_NVIDIA_API_KEY;

beforeEach(() => {
  process.env.CLAW_LEADS_SECRET = "segredo-claw-audio-123";
  process.env.OPENAI_API_KEY = "sk-openai-mock-segredo-999";
  process.env.ADMIN_AI_NVIDIA_API_KEY = "nvapi-nao-usar-em-audio";
});

afterEach(() => {
  if (origClawSecret === undefined) delete process.env.CLAW_LEADS_SECRET;
  else process.env.CLAW_LEADS_SECRET = origClawSecret;
  if (origOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = origOpenAiKey;
  if (origNvidiaKey === undefined) delete process.env.ADMIN_AI_NVIDIA_API_KEY;
  else process.env.ADMIN_AI_NVIDIA_API_KEY = origNvidiaKey;
});

function multipartAudioRequest(
  field: string,
  file: File | null,
  auth?: string | null,
) {
  const form = new FormData();
  if (file) form.append(field, file);
  const headers = new Headers();
  if (auth !== null) {
    headers.set("Authorization", auth ?? `Bearer ${process.env.CLAW_LEADS_SECRET}`);
  }
  return new Request("http://127.0.0.1/api/internal/audio/transcrever", {
    method: "POST",
    headers,
    body: form,
  });
}

test("transcrição exige CLAW_LEADS_SECRET válido (401)", async (t) => {
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Não deveria chamar OpenAI");
  });
  const sample = new File([new Uint8Array([1, 2, 3])], "recado.ogg", {
    type: "audio/ogg",
  });
  assert.equal((await POST(multipartAudioRequest("file", sample, null))).status, 401);
  assert.equal(
    (await POST(multipartAudioRequest("file", sample, "Bearer errado"))).status,
    401,
  );
  delete process.env.CLAW_LEADS_SECRET;
  assert.equal(
    (await POST(multipartAudioRequest("file", sample, "Bearer qualquer"))).status,
    401,
  );
  assert.equal(fetchSpy.mock.callCount(), 0);
});

test("transcrição valida multipart, arquivo vazio e rejeita documentos/PDF (400)", async (t) => {
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Não deveria chamar rede em entrada inválida");
  });

  const nonMultipart = new Request("http://127.0.0.1/api/internal/audio/transcrever", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CLAW_LEADS_SECRET}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: "oi" }),
  });
  assert.equal((await POST(nonMultipart)).status, 400);

  assert.equal((await POST(multipartAudioRequest("file", null))).status, 400);

  const emptyFile = new File([], "vazio.ogg", { type: "audio/ogg" });
  assert.equal((await POST(multipartAudioRequest("file", emptyFile))).status, 400);

  const pdfDoc = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "crlv.pdf", {
    type: "application/pdf",
  });
  assert.equal((await POST(multipartAudioRequest("file", pdfDoc))).status, 400);

  // PDF disfarçado com nome audio.ogg e MIME audio/ogg deve ser rejeitado sem chamar OpenAI/NVIDIA.
  const disguisedPdf = new File(["%PDF-1.4\n1 0 obj\n<<>>\nendobj"], "audio.ogg", {
    type: "audio/ogg",
  });
  const disguisedPdfRes = await POST(multipartAudioRequest("file", disguisedPdf));
  assert.equal(disguisedPdfRes.status, 400);
  const disguisedPdfJson = await disguisedPdfRes.json();
  assert.match(disguisedPdfJson.error, /Formato não suportado/);

  // Documento ZIP/DOCX disfarçado como audio.ogg também é rejeitado.
  const disguisedDocx = new File(
    [new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])],
    "audio.ogg",
    { type: "audio/ogg" },
  );
  assert.equal((await POST(multipartAudioRequest("file", disguisedDocx))).status, 400);

  assert.equal(fetchSpy.mock.callCount(), 0);
});

test("transcrição envia exclusivamente ao Whisper da OpenAI em pt e devolve { text }", async (t) => {
  const fetchSpy = t.mock.method(
    globalThis,
    "fetch",
    async (url: unknown, init?: RequestInit) => {
      assert.equal(String(url), OPENAI_WHISPER_ENDPOINT);
      assert.doesNotMatch(String(url), /nvidia/i);
      const authHeader = new Headers(init?.headers).get("authorization");
      assert.equal(authHeader, `Bearer ${process.env.OPENAI_API_KEY}`);
      assert.ok(init?.body instanceof FormData);
      assert.equal(init.body.get("model"), OPENAI_WHISPER_MODEL);
      assert.equal(init.body.get("language"), OPENAI_WHISPER_LANGUAGE);
      const uploaded = init.body.get("file");
      assert.ok(uploaded instanceof Blob);
      return Response.json({ text: "  Oi, esse Kicks ainda está disponível?  " });
    },
  );

  const voiceNote = new File([new Uint8Array([0x4f, 0x67, 0x67, 0x53])], "ptt.ogg", {
    type: "audio/ogg; codecs=opus",
  });
  const res = await POST(multipartAudioRequest("audio", voiceNote));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.deepEqual(json, { text: "Oi, esse Kicks ainda está disponível?" });
  assert.equal(fetchSpy.mock.callCount(), 1);
});

test("sem OPENAI_API_KEY ou com falha da OpenAI devolve 503 sem usar NVIDIA nem vazar segredo", async (t) => {
  const sample = new File([new Uint8Array([1, 2, 3, 4])], "voz.m4a", {
    type: "audio/m4a",
  });

  // 1. Sem OPENAI_API_KEY (mesmo com chave NVIDIA presente!) -> 503 sem rede.
  delete process.env.OPENAI_API_KEY;
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Nunca usar NVIDIA nem rede sem OPENAI_API_KEY");
  });
  const noKeyRes = await POST(multipartAudioRequest("file", sample));
  assert.equal(noKeyRes.status, 503);
  assert.equal(fetchSpy.mock.callCount(), 0);

  // 2. Falha HTTP 500 da OpenAI -> 503 sem vazar a chave.
  process.env.OPENAI_API_KEY = "sk-segredo-openai-nunca-vazar";
  fetchSpy.mock.mockImplementation(
    async () => new Response("falha interna", { status: 500 }),
  );
  const logs: unknown[][] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => {
    logs.push(args);
  });

  const failRes = await POST(multipartAudioRequest("file", sample));
  assert.equal(failRes.status, 503);
  const failText = await failRes.text();
  assert.ok(!failText.includes("sk-segredo-openai-nunca-vazar"));
  assert.ok(!JSON.stringify(logs).includes("sk-segredo-openai-nunca-vazar"));

  // 3. Timeout -> 503.
  fetchSpy.mock.mockImplementation(async () => {
    throw new DOMException("Tempo esgotado", "TimeoutError");
  });
  const timeoutRes = await POST(multipartAudioRequest("file", sample));
  assert.equal(timeoutRes.status, 503);
});
