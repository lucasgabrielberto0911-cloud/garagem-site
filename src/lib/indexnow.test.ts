import assert from "node:assert/strict";
import { test } from "node:test";
import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_MAX_URLS,
  buildIndexNowPayload,
  isValidIndexNowKey,
  submitIndexNowUrls,
} from "@/lib/indexnow";

test("isValidIndexNowKey valida formato aceito pelo protocolo IndexNow", () => {
  assert.equal(isValidIndexNowKey("abc12345"), true);
  assert.equal(isValidIndexNowKey("garagem-indexnow-key-2026"), true);
  assert.equal(isValidIndexNowKey("curta"), false);
  assert.equal(isValidIndexNowKey("chave com espaço"), false);
  assert.equal(isValidIndexNowKey("chave_invalida!"), false);
  assert.equal(isValidIndexNowKey(""), false);
  assert.equal(isValidIndexNowKey(undefined), false);
});

test("buildIndexNowPayload normaliza, deduplica, bloqueia admin/api e respeita host e limite", () => {
  const payload = buildIndexNowPayload(
    [
      "/",
      "/",
      "/estoque",
      "https://www.suagaragem.net/estoque/hb20#detalhes",
      "http://www.suagaragem.net/llms.txt",
      "https://outro-dominio.example/foo",
      "/admin/veiculos",
      "/api/estoque",
      "/atalho/whatsapp",
    ],
    "garagem-test-key-1234",
    "https://www.suagaragem.net",
  );
  assert.deepEqual(payload, {
    host: "www.suagaragem.net",
    key: "garagem-test-key-1234",
    keyLocation: "https://www.suagaragem.net/indexnow-key.txt",
    urlList: [
      "https://www.suagaragem.net/",
      "https://www.suagaragem.net/estoque",
      "https://www.suagaragem.net/estoque/hb20",
      "https://www.suagaragem.net/llms.txt",
    ],
  });

  const many = Array.from({ length: 140 }, (_, i) => `/estoque/veiculo-${i}`);
  const capped = buildIndexNowPayload(many, "garagem-test-key-1234");
  assert.equal(capped?.urlList.length, INDEXNOW_MAX_URLS);
  assert.equal(buildIndexNowPayload(["/admin"], "garagem-test-key-1234"), null);
  assert.equal(buildIndexNowPayload(["/"], "bad"), null);
});

test("submitIndexNowUrls só dispara em produção sem E2E_TEST e nunca lança exceção", async () => {
  const env = process.env as Record<string, string | undefined>;
  const prevNodeEnv = env.NODE_ENV;
  const prevE2e = env.E2E_TEST;
  const prevKey = env.INDEXNOW_KEY;

  try {
    let calls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      calls += 1;
      assert.equal(input, INDEXNOW_ENDPOINT);
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init?.body)) as { key: string; urlList: string[] };
      assert.equal(body.key, "garagem-prod-key-2026");
      assert.deepEqual(body.urlList, ["https://www.suagaragem.net/estoque"]);
      return new Response(null, { status: 202 });
    };

    // Fora de produção: não envia
    env.NODE_ENV = "test";
    delete env.E2E_TEST;
    env.INDEXNOW_KEY = "garagem-prod-key-2026";
    assert.equal(await submitIndexNowUrls(["/estoque"], mockFetch), false);
    assert.equal(calls, 0);

    // Em E2E: não envia
    env.NODE_ENV = "production";
    env.E2E_TEST = "1";
    assert.equal(await submitIndexNowUrls(["/estoque"], mockFetch), false);
    assert.equal(calls, 0);

    // Sem chave: não envia
    delete env.E2E_TEST;
    delete env.INDEXNOW_KEY;
    assert.equal(await submitIndexNowUrls(["/estoque"], mockFetch), false);
    assert.equal(calls, 0);

    // Produção com chave: envia
    env.INDEXNOW_KEY = "garagem-prod-key-2026";
    assert.equal(
      await submitIndexNowUrls(["/estoque"], mockFetch, {
        siteUrl: "https://www.suagaragem.net",
      }),
      true,
    );
    assert.equal(calls, 1);

    // Erro de rede: nunca lança exceção
    const failingFetch: typeof fetch = async () => {
      throw new Error("timeout");
    };
    assert.equal(
      await submitIndexNowUrls(["/estoque"], failingFetch, {
        siteUrl: "https://www.suagaragem.net",
      }),
      false,
    );
  } finally {
    if (prevNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prevNodeEnv;
    if (prevE2e === undefined) delete env.E2E_TEST;
    else env.E2E_TEST = prevE2e;
    if (prevKey === undefined) delete env.INDEXNOW_KEY;
    else env.INDEXNOW_KEY = prevKey;
  }
});
