import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_VIDEOS_DRIVE_FOLDER_ID,
  OFFICIAL_GOOGLE_DRIVE_API_BASE,
  OFFICIAL_GOOGLE_DRIVE_UPLOAD_BASE,
  OFFICIAL_GOOGLE_OAUTH_TOKEN_URL,
  clearDriveTokenCacheForTests,
  getDriveAccessToken,
  getVideosDriveRootFolderId,
  isVideosDriveConfigured,
  resolveGoogleDriveEndpoints,
} from "./videos-drive";
import {
  buildLoteFolderName,
  isValidDriveId,
  sanitizeLoteDescription,
  sanitizeVideoFilename,
  sanitizeVideoMimeType,
  validateVideoFileSize,
} from "./videos-lote";
import {
  buildLoteManifest,
  computeWebhookSignature,
  dispatchLoteWebhook,
} from "./videos-manifest";

test("buildLoteFolderName formata em America/Sao_Paulo e gera slug sem acento", () => {
  // 2026-12-14T01:15:00Z corresponde a 2026-12-13 22:15 em America/Sao_Paulo (-03:00)
  const utcDate = new Date("2026-12-14T01:15:00.000Z");
  const name = buildLoteFolderName("Civic Prata — Revisão & Áudio 2020!", utcDate);
  assert.equal(name, "2026-12-13_2215_civic-prata-revisao-audio-2020");

  // Descrição só com símbolos cai no fallback "lote"
  const fallback = buildLoteFolderName("!!!", utcDate);
  assert.equal(fallback, "2026-12-13_2215_lote");
});

test("sanitização bloqueia path traversal, manifest.json e tamanhos inválidos", () => {
  assert.equal(sanitizeVideoFilename("IMG_1234.MOV"), "IMG_1234.MOV");
  assert.equal(sanitizeVideoFilename("../../etc/passwd"), "._._etc_passwd");
  assert.equal(sanitizeVideoFilename("manifest.json"), null);
  assert.equal(sanitizeVideoFilename("MANIFEST.JSON"), null);
  assert.equal(sanitizeVideoFilename("   "), null);

  assert.equal(sanitizeLoteDescription("  HR-V   2021  "), "HR-V 2021");
  assert.equal(sanitizeLoteDescription("a"), null);

  assert.equal(isValidDriveId("1CgUWqq7NEQZAqYun0ykjsui3YoPfP0El"), true);
  assert.equal(isValidDriveId("../outra"), false);
  assert.equal(isValidDriveId("curto"), false);

  assert.equal(sanitizeVideoMimeType("video/quicktime; codecs=hvc1"), "video/quicktime");
  assert.equal(sanitizeVideoMimeType("text/html"), "application/octet-stream");

  assert.equal(validateVideoFileSize(1024), 1024);
  assert.equal(validateVideoFileSize(0), null);
  assert.equal(validateVideoFileSize(-10), null);
  assert.equal(validateVideoFileSize(1.5), null);
});

test("resolveGoogleDriveEndpoints respeita overrides fora de produção e ignora em VERCEL_ENV=production", () => {
  const devEnv = {
    GOOGLE_OAUTH_TOKEN_URL: "http://127.0.0.1:9999/token",
    GOOGLE_DRIVE_API_BASE: "http://127.0.0.1:9999/",
    GOOGLE_DRIVE_UPLOAD_BASE: "http://127.0.0.1:9999/upload/",
  };
  assert.deepEqual(resolveGoogleDriveEndpoints(devEnv), {
    oauthTokenUrl: "http://127.0.0.1:9999/token",
    apiBase: "http://127.0.0.1:9999",
    uploadBase: "http://127.0.0.1:9999/upload",
  });

  const prodEnv = { ...devEnv, VERCEL_ENV: "production" };
  assert.deepEqual(resolveGoogleDriveEndpoints(prodEnv), {
    oauthTokenUrl: OFFICIAL_GOOGLE_OAUTH_TOKEN_URL,
    apiBase: OFFICIAL_GOOGLE_DRIVE_API_BASE,
    uploadBase: OFFICIAL_GOOGLE_DRIVE_UPLOAD_BASE,
  });

  assert.equal(getVideosDriveRootFolderId({}), DEFAULT_VIDEOS_DRIVE_FOLDER_ID);
  assert.equal(isVideosDriveConfigured({}), false);
});

test("getDriveAccessToken troca refresh token, faz cache em memória e não repete chamada", async () => {
  clearDriveTokenCacheForTests();
  let calls = 0;
  const fakeFetch: typeof fetch = async () => {
    calls += 1;
    return Response.json({ access_token: "tok_cache_1", expires_in: 3600 });
  };
  const env = {
    GOOGLE_DRIVE_CLIENT_ID: "cid",
    GOOGLE_DRIVE_CLIENT_SECRET: "csec",
    GOOGLE_DRIVE_REFRESH_TOKEN: "rtok",
    GOOGLE_OAUTH_TOKEN_URL: "http://127.0.0.1:9999/token",
  };

  const t1 = await getDriveAccessToken(env, fakeFetch);
  const t2 = await getDriveAccessToken(env, fakeFetch);
  assert.equal(t1, "tok_cache_1");
  assert.equal(t2, "tok_cache_1");
  assert.equal(calls, 1);
  clearDriveTokenCacheForTests();
});

test("buildLoteManifest consolida arquivos reais do Drive, metadados e status completo/parcial", () => {
  const completo = buildLoteManifest({
    loteId: "lote_12345678",
    nome: "2026-12-13_1830_civic-prata",
    descricao: "Civic prata",
    criadoEm: "2026-12-13T21:30:00.000Z",
    concluidoEm: "2026-12-13T21:35:00.000Z",
    esperados: 2,
    driveFiles: [
      {
        id: "file_1",
        name: "IMG_0001.MOV",
        size: 10_000,
        md5Checksum: "aaa111",
        mimeType: "video/quicktime",
      },
      {
        id: "file_2",
        name: "IMG_0002_compactado-1080p.mp4",
        size: 4_000,
        md5Checksum: "bbb222",
        mimeType: "video/mp4",
      },
      {
        id: "old_manifest",
        name: "manifest.json",
        size: 200,
        md5Checksum: "ccc333",
        mimeType: "application/json",
      },
    ],
    clientFiles: [
      {
        nome: "IMG_0001.MOV",
        driveFileId: "file_1",
        codec: "HEVC",
        largura: 2160,
        altura: 3840,
        duracao: 15.2,
      },
      {
        nome: "IMG_0002_compactado-1080p.mp4",
        nomeOriginal: "IMG_0002.MOV",
        driveFileId: "file_2",
        codec: "H.264",
        largura: 1080,
        altura: 1920,
        compactado: true,
      },
    ],
  });

  assert.equal(completo.status, "completo");
  assert.equal(completo.arquivos.length, 2);
  assert.equal(completo.totalBytes, 14_000);
  assert.equal(completo.origem, "garagem-videos");
  assert.equal(completo.arquivos[0]?.original, true);
  assert.equal(completo.arquivos[0]?.codec, "HEVC");
  assert.equal(completo.arquivos[1]?.original, false);
  assert.equal(completo.arquivos[1]?.nomeOriginal, "IMG_0002.MOV");
  assert.ok(completo.arquivos[1]?.avisos.some((a) => a.includes("Compactado")));

  const parcial = buildLoteManifest({
    loteId: "lote_12345678",
    nome: "2026-12-13_1830_civic-prata",
    descricao: "Civic prata",
    esperados: 3,
    driveFiles: [
      {
        id: "file_1",
        name: "IMG_0001.MOV",
        size: 5_000,
        md5Checksum: "aaa111",
        mimeType: "video/quicktime",
      },
    ],
  });
  assert.equal(parcial.status, "parcial");
});

test("dispatchLoteWebhook não chama sem env, assina com HMAC quando configurado e não falha em erro", async () => {
  const manifest = buildLoteManifest({
    loteId: "lote_12345678",
    nome: "2026-12-13_1830_teste",
    descricao: "Teste",
    driveFiles: [
      {
        id: "f1",
        name: "a.mp4",
        size: 1000,
        md5Checksum: "abc",
        mimeType: "video/mp4",
      },
    ],
  });

  // Sem VIDEOS_WEBHOOK_URL -> não chama fetch
  let called = false;
  const noEnvResult = await dispatchLoteWebhook({
    manifest,
    manifestFileId: "mf_1",
    env: {},
    fetchImpl: async () => {
      called = true;
      return new Response("ok");
    },
  });
  assert.equal(noEnvResult, null);
  assert.equal(called, false);

  // Com VIDEOS_WEBHOOK_URL e VIDEOS_WEBHOOK_SECRET -> envia POST assinado
  let capturedBody = "";
  let capturedSig = "";
  const okResult = await dispatchLoteWebhook({
    manifest,
    manifestFileId: "mf_1",
    env: {
      VIDEOS_WEBHOOK_URL: "https://hooks.exemplo.test/lote",
      VIDEOS_WEBHOOK_SECRET: "segredo-hmac",
    },
    fetchImpl: async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      capturedSig = new Headers(init?.headers).get("x-garagem-signature") ?? "";
      return new Response("ok", { status: 202 });
    },
  });
  assert.deepEqual(okResult, { ok: true, status: 202 });
  assert.equal(
    capturedSig,
    computeWebhookSignature(capturedBody, "segredo-hmac"),
  );
  const parsed = JSON.parse(capturedBody) as { evento: string; manifestFileId: string };
  assert.equal(parsed.evento, "lote.concluido");
  assert.equal(parsed.manifestFileId, "mf_1");

  // Falha de rede não quebra a conclusão
  const failedNet = await dispatchLoteWebhook({
    manifest,
    manifestFileId: "mf_1",
    env: { VIDEOS_WEBHOOK_URL: "https://hooks.exemplo.test/lote" },
    fetchImpl: async () => {
      throw new TypeError("network down");
    },
  });
  assert.equal(failedNet?.ok, false);
  assert.equal(failedNet?.status, null);
});
