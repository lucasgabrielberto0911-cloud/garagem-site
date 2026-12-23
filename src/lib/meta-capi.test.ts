import assert from "node:assert/strict";
import { test } from "node:test";
import {
  META_CAPI_API_VERSION,
  META_CAPI_EVENTS,
  META_CAPI_MAX_BODY_BYTES,
  buildMetaCapiEndpoint,
  buildMetaCapiPayload,
  buildMetaCapiRequestBody,
  getMetaCapiConfig,
  handleMetaEventsPost,
  isMetaCapiEventName,
  isTrustedMetaEventOrigin,
  sanitizeContentIds,
  sanitizeContentName,
  sanitizeMetaCookie,
  sanitizeMetaEventSourceUrl,
  sendMetaCapiEvent,
} from "./meta-capi";

const CUID = "cmt0ewzpg0000lc0493fl02h7";
const EVENT_ID = "550e8400-e29b-41d4-a716-446655440000";
const NOW_MS = 1_766_000_000_000;
const NOW_SEC = Math.floor(NOW_MS / 1000);
const PIXEL_ID = "2242212449873818";

test("lista branca fechada de event_name aceita só os 6 eventos padrão", () => {
  assert.deepEqual(
    [...META_CAPI_EVENTS],
    ["ViewContent", "AddToCart", "Lead", "Search", "Contact", "AddToWishlist"],
  );
  for (const name of META_CAPI_EVENTS) {
    assert.equal(isMetaCapiEventName(name), true);
  }
  for (const invalid of [
    "PageView",
    "Purchase",
    "CustomEvent",
    "WhatsAppClick",
    "",
    null,
    123,
  ]) {
    assert.equal(isMetaCapiEventName(invalid), false);
  }
});

test("getMetaCapiConfig exige token e pixel numérico e bloqueia E2E_TEST=1", () => {
  assert.equal(getMetaCapiConfig({}), null);
  assert.equal(
    getMetaCapiConfig({
      NEXT_PUBLIC_META_PIXEL_ID: PIXEL_ID,
      META_CAPI_ACCESS_TOKEN: "   ",
    }),
    null,
  );
  assert.equal(
    getMetaCapiConfig({
      NEXT_PUBLIC_META_PIXEL_ID: "abc",
      META_CAPI_ACCESS_TOKEN: "tok-segredo",
    }),
    null,
  );
  assert.equal(
    getMetaCapiConfig({
      NEXT_PUBLIC_META_PIXEL_ID: PIXEL_ID,
      META_CAPI_ACCESS_TOKEN: "tok-segredo",
      E2E_TEST: "1",
    }),
    null,
  );

  assert.deepEqual(
    getMetaCapiConfig({
      NEXT_PUBLIC_META_PIXEL_ID: PIXEL_ID,
      META_CAPI_ACCESS_TOKEN: " tok-segredo ",
      META_CAPI_TEST_EVENT_CODE: " TEST1234 ",
    }),
    {
      pixelId: PIXEL_ID,
      accessToken: "tok-segredo",
      testEventCode: "TEST1234",
    },
  );
  assert.deepEqual(
    getMetaCapiConfig({
      NEXT_PUBLIC_FB_PIXEL_ID: PIXEL_ID,
      META_CAPI_ACCESS_TOKEN: "tok-segredo",
    }),
    { pixelId: PIXEL_ID, accessToken: "tok-segredo" },
  );
});

test("buildMetaCapiEndpoint usa Graph API v21.0 e valida pixel numérico", () => {
  assert.equal(
    buildMetaCapiEndpoint(PIXEL_ID),
    `https://graph.facebook.com/${META_CAPI_API_VERSION}/${PIXEL_ID}/events`,
  );
  assert.throws(() => buildMetaCapiEndpoint("123/evil"));
  assert.throws(() => buildMetaCapiEndpoint(""));
});

test("sanitizadores bloqueiam cookies inválidos, PII e parâmetros livres na URL", () => {
  assert.equal(
    sanitizeMetaCookie("fb.1.1700000000.1234567890", "fbp"),
    "fb.1.1700000000.1234567890",
  );
  assert.equal(
    sanitizeMetaCookie("fb.1.1700000000.IwAR123_abc-XYZ", "fbc"),
    "fb.1.1700000000.IwAR123_abc-XYZ",
  );
  assert.equal(sanitizeMetaCookie("invalido", "fbp"), undefined);
  assert.equal(sanitizeMetaCookie("fb.1.abc.123", "fbc"), undefined);

  assert.equal(
    sanitizeMetaEventSourceUrl(
      "https://www.suagaragem.net/estoque/hb20-2024?fbclid=IwAR9&utm_source=meta&q=joao+999999999&email=a@b.com#topo",
      "www.suagaragem.net",
    ),
    "https://www.suagaragem.net/estoque/hb20-2024?utm_source=meta&fbclid=IwAR9",
  );
  assert.equal(
    sanitizeMetaEventSourceUrl(
      "https://atacante.test/estoque/hb20",
      "www.suagaragem.net",
    ),
    undefined,
  );
  assert.equal(
    sanitizeMetaEventSourceUrl("javascript:alert(1)", "www.suagaragem.net"),
    undefined,
  );

  assert.deepEqual(
    sanitizeContentIds([CUID, CUID, " id invalido ", "https://x.com", "ok_123"]),
    [CUID, "ok_123"],
  );
  assert.equal(sanitizeContentIds([]), undefined);

  assert.equal(
    sanitizeContentName("Hyundai HB20 1.0 Comfort 2024"),
    "Hyundai HB20 1.0 Comfort 2024",
  );
  assert.equal(
    sanitizeContentName("Toyota Corolla Cross XRE 2.0 2023/2024"),
    "Toyota Corolla Cross XRE 2.0 2023/2024",
  );
  assert.equal(sanitizeContentName("Favoritos"), "Favoritos");
  assert.equal(sanitizeContentName("VW Gol 2020"), "VW Gol 2020");
  assert.equal(sanitizeContentName("cliente@email.com"), undefined);
  assert.equal(sanitizeContentName("Contato (27) 99633-0706"), undefined);
  assert.equal(sanitizeContentName("CPF 123.456.789-00"), undefined);
  assert.equal(sanitizeContentName("HB20 ABC-1234"), undefined);
  assert.equal(sanitizeContentName("HB20 RBA1E23"), undefined);
  assert.equal(sanitizeContentName("Chassi 9BWZZZ377VT004251"), undefined);
  assert.equal(sanitizeContentName("RENAVAM 01234567890"), undefined);
  assert.equal(sanitizeContentName("996330706"), undefined);
  assert.equal(sanitizeContentName("https://wa.me/5527996330706"), undefined);
  assert.equal(sanitizeContentName("a".repeat(121)), undefined);
});

test("buildMetaCapiPayload monta payload válido e ignora campos não autorizados do cliente", () => {
  const event = buildMetaCapiPayload(
    {
      event_name: "AddToCart",
      event_id: EVENT_ID,
      event_time: NOW_SEC - 30,
      event_source_url:
        "https://www.suagaragem.net/estoque/hyundai-hb20-2024?fbclid=IwAR1&q=segredo",
      action_source: "physical_store",
      user_data: {
        fbp: "fb.1.1700000000.111222333",
        fbc: "fb.1.1700000000.IwAR1",
        client_ip_address: "1.1.1.1",
        client_user_agent: "UA-Falso",
        em: "hash-nao-permitido",
        ph: "hash-nao-permitido",
      },
      custom_data: {
        content_ids: [CUID],
        content_type: "vehicle",
        content_name: "Hyundai HB20 2024",
        value: 82900.556,
        currency: "BRL",
        search_string: "texto livre digitado",
        cidade: "Linhares",
        extra: "ignorar",
      },
    },
    {
      nowMs: NOW_MS,
      expectedHost: "www.suagaragem.net",
      clientUserAgent: "Mozilla/5.0 Teste",
      clientIpAddress: "203.0.113.10",
    },
  );

  assert.deepEqual(event, {
    event_name: "AddToCart",
    event_id: EVENT_ID,
    event_time: NOW_SEC - 30,
    event_source_url:
      "https://www.suagaragem.net/estoque/hyundai-hb20-2024?fbclid=IwAR1",
    action_source: "website",
    user_data: {
      fbp: "fb.1.1700000000.111222333",
      fbc: "fb.1.1700000000.IwAR1",
      client_user_agent: "Mozilla/5.0 Teste",
      client_ip_address: "203.0.113.10",
    },
    custom_data: {
      content_ids: [CUID],
      content_type: "vehicle",
      content_name: "Hyundai HB20 2024",
      value: 82900.56,
      currency: "BRL",
    },
  });
});

test("buildMetaCapiPayload rejeita evento fora da lista, value <= 0, moeda inválida e veículo vendido", () => {
  assert.equal(
    buildMetaCapiPayload({ event_name: "Purchase", event_id: EVENT_ID }),
    null,
  );
  assert.equal(
    buildMetaCapiPayload({ event_name: "Lead", event_id: "curto" }),
    null,
  );

  const zeroValue = buildMetaCapiPayload(
    {
      event_name: "Lead",
      event_id: EVENT_ID,
      custom_data: {
        content_ids: [CUID],
        value: 0,
        currency: "BRL",
      },
    },
    { nowMs: NOW_MS },
  );
  assert.equal(zeroValue?.custom_data?.value, undefined);
  assert.equal(zeroValue?.custom_data?.currency, undefined);

  const negativeValue = buildMetaCapiPayload(
    {
      event_name: "Lead",
      event_id: EVENT_ID,
      custom_data: {
        content_ids: [CUID],
        value: -15000,
        currency: "BRL",
      },
    },
    { nowMs: NOW_MS },
  );
  assert.equal(negativeValue?.custom_data?.value, undefined);
  assert.equal(negativeValue?.custom_data?.currency, undefined);

  const foreignCurrency = buildMetaCapiPayload(
    {
      event_name: "Lead",
      event_id: EVENT_ID,
      custom_data: {
        content_ids: [CUID],
        value: 50000,
        currency: "USD",
      },
    },
    { nowMs: NOW_MS },
  );
  assert.equal(foreignCurrency?.custom_data?.value, undefined);
  assert.equal(foreignCurrency?.custom_data?.currency, undefined);

  assert.equal(
    buildMetaCapiPayload(
      {
        event_name: "AddToCart",
        event_id: EVENT_ID,
        status: "vendido",
        custom_data: { content_ids: [CUID], value: 80000, currency: "BRL" },
      },
      { nowMs: NOW_MS },
    ),
    null,
  );
  assert.equal(
    buildMetaCapiPayload(
      {
        event_name: "ViewContent",
        event_id: EVENT_ID,
        sold: true,
        custom_data: { content_ids: [CUID], value: 80000, currency: "BRL" },
      },
      { nowMs: NOW_MS },
    ),
    null,
  );

  const soldLead = buildMetaCapiPayload(
    {
      event_name: "Lead",
      event_id: EVENT_ID,
      custom_data: {
        content_ids: [CUID],
        content_name: "Fiat Argo 2021 (vendido)",
        value: 62000,
        currency: "BRL",
      },
    },
    { nowMs: NOW_MS },
  );
  assert.equal(soldLead?.custom_data?.content_ids, undefined);
  assert.equal(soldLead?.custom_data?.value, undefined);
  assert.equal(soldLead?.custom_data?.currency, undefined);

  const skewed = buildMetaCapiPayload(
    {
      event_name: "Search",
      event_id: EVENT_ID,
      event_time: NOW_SEC - 30 * 86400,
    },
    { nowMs: NOW_MS },
  );
  assert.equal(skewed?.event_time, NOW_SEC);
});

test("sendMetaCapiEvent respeita E2E_TEST, falta de token, timeout e nunca lança exceção", async () => {
  const sampleEvent = buildMetaCapiPayload(
    {
      event_name: "Lead",
      event_id: EVENT_ID,
      custom_data: { content_ids: [CUID], value: 82900, currency: "BRL" },
    },
    { nowMs: NOW_MS },
  )!;

  let calls = 0;
  const fetchSpy = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as unknown as typeof fetch;

  const skippedNoToken = await sendMetaCapiEvent(sampleEvent, {
    env: { NEXT_PUBLIC_META_PIXEL_ID: PIXEL_ID },
    fetchImpl: fetchSpy,
  });
  assert.deepEqual(skippedNoToken, {
    ok: false,
    skipped: true,
    reason: "not_configured",
  });
  assert.equal(calls, 0);

  const skippedE2e = await sendMetaCapiEvent(sampleEvent, {
    env: {
      NEXT_PUBLIC_META_PIXEL_ID: PIXEL_ID,
      META_CAPI_ACCESS_TOKEN: "tok-super-secreto",
      E2E_TEST: "1",
    },
    fetchImpl: fetchSpy,
  });
  assert.deepEqual(skippedE2e, {
    ok: false,
    skipped: true,
    reason: "e2e_test",
  });
  assert.equal(calls, 0);

  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const capturingFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as typeof fetch;

  const config = {
    pixelId: PIXEL_ID,
    accessToken: "tok-super-secreto",
    testEventCode: "TEST999",
  };
  const okResult = await sendMetaCapiEvent(sampleEvent, {
    config,
    env: {},
    fetchImpl: capturingFetch,
  });
  assert.deepEqual(okResult, { ok: true, skipped: false, status: 200 });
  assert.equal(capturedUrl, `https://graph.facebook.com/v21.0/${PIXEL_ID}/events`);
  assert.equal(capturedUrl.includes("tok-super-secreto"), false);
  assert.equal(capturedInit?.method, "POST");
  assert.equal(capturedInit?.cache, "no-store");
  assert.ok(capturedInit?.signal);
  assert.deepEqual(
    JSON.parse(String(capturedInit?.body)),
    buildMetaCapiRequestBody(sampleEvent, config),
  );

  const errorFetch = (async () =>
    new Response("erro com tok-super-secreto", { status: 400 })) as typeof fetch;
  const httpErr = await sendMetaCapiEvent(sampleEvent, {
    config,
    env: {},
    fetchImpl: errorFetch,
  });
  assert.deepEqual(httpErr, {
    ok: false,
    skipped: false,
    status: 400,
    reason: "http_error",
  });
  assert.doesNotMatch(JSON.stringify(httpErr), /tok-super-secreto/);

  const timeoutFetch = (async () => {
    const err = new Error("tempo esgotado");
    err.name = "TimeoutError";
    throw err;
  }) as typeof fetch;
  const timeoutRes = await sendMetaCapiEvent(sampleEvent, {
    config,
    env: {},
    fetchImpl: timeoutFetch,
  });
  assert.deepEqual(timeoutRes, {
    ok: false,
    skipped: false,
    reason: "timeout",
  });
});

test("isTrustedMetaEventOrigin valida Origin, fallback Referer e bloqueia cross-site", () => {
  const url = "https://www.suagaragem.net/api/meta/events";
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: {
          host: "www.suagaragem.net",
          origin: "https://www.suagaragem.net",
        },
      }),
    ),
    true,
  );
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: {
          host: "www.suagaragem.net",
          origin: "https://atacante.test",
        },
      }),
    ),
    false,
  );
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: {
          host: "www.suagaragem.net",
          referer: "https://www.suagaragem.net/estoque/hb20-2024",
        },
      }),
    ),
    true,
  );
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: {
          host: "www.suagaragem.net",
          referer: "https://atacante.test/pagina",
        },
      }),
    ),
    false,
  );
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: {
          host: "www.suagaragem.net",
          origin: "https://www.suagaragem.net",
          "sec-fetch-site": "cross-site",
        },
      }),
    ),
    false,
  );
  assert.equal(
    isTrustedMetaEventOrigin(
      new Request(url, {
        method: "POST",
        headers: { host: "www.suagaragem.net" },
      }),
    ),
    false,
  );
});

test("handleMetaEventsPost aplica mesma origem, limite de tamanho, rate limit, 204 sem token e envio com token", async () => {
  const url = "https://www.suagaragem.net/api/meta/events";
  const validPayload = JSON.stringify({
    event_name: "Lead",
    event_id: EVENT_ID,
    event_source_url: "https://www.suagaragem.net/estoque/hb20-2024",
    custom_data: {
      content_ids: [CUID],
      content_type: "vehicle",
      content_name: "Hyundai HB20 2024",
      value: 82900,
      currency: "BRL",
    },
  });

  const baseHeaders = {
    host: "www.suagaragem.net",
    origin: "https://www.suagaragem.net",
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.10",
    "user-agent": "Mozilla/5.0 GaragemTest",
  };

  const forbidden = await handleMetaEventsPost(
    new Request(url, {
      method: "POST",
      headers: { host: "www.suagaragem.net", origin: "https://evil.test" },
      body: validPayload,
    }),
  );
  assert.equal(forbidden.status, 403);

  const limited = await handleMetaEventsPost(
    new Request(url, { method: "POST", headers: baseHeaders, body: validPayload }),
    {
      checkLimit: () => ({ ok: false, retryAfterSec: 42 }),
    },
  );
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "42");

  const tooBig = await handleMetaEventsPost(
    new Request(url, {
      method: "POST",
      headers: baseHeaders,
      body: JSON.stringify({ filler: "x".repeat(META_CAPI_MAX_BODY_BYTES + 10) }),
    }),
    { checkLimit: () => ({ ok: true }) },
  );
  assert.equal(tooBig.status, 413);

  const badEvent = await handleMetaEventsPost(
    new Request(url, {
      method: "POST",
      headers: baseHeaders,
      body: JSON.stringify({ event_name: "Purchase", event_id: EVENT_ID }),
    }),
    { checkLimit: () => ({ ok: true }) },
  );
  assert.equal(badEvent.status, 400);

  let sentCount = 0;
  const silent204 = await handleMetaEventsPost(
    new Request(url, { method: "POST", headers: baseHeaders, body: validPayload }),
    {
      env: {},
      getConfig: () => null,
      checkLimit: () => ({ ok: true }),
      sendEvent: async () => {
        sentCount += 1;
        return { ok: true, skipped: false, status: 200 };
      },
    },
  );
  assert.equal(silent204.status, 204);
  assert.equal(silent204.headers.get("cache-control"), "private, no-store");
  assert.equal(sentCount, 0);

  let capturedIp: string | undefined;
  let capturedUa: string | undefined;
  const sent204 = await handleMetaEventsPost(
    new Request(url, { method: "POST", headers: baseHeaders, body: validPayload }),
    {
      env: {},
      nowMs: () => NOW_MS,
      getConfig: () => ({ pixelId: PIXEL_ID, accessToken: "tok-segredo" }),
      checkLimit: () => ({ ok: true }),
      sendEvent: async (ev) => {
        sentCount += 1;
        capturedIp = ev.user_data.client_ip_address;
        capturedUa = ev.user_data.client_user_agent;
        return { ok: true, skipped: false, status: 200 };
      },
    },
  );
  assert.equal(sent204.status, 204);
  assert.equal(sentCount, 1);
  assert.equal(capturedIp, "203.0.113.10");
  assert.equal(capturedUa, "Mozilla/5.0 GaragemTest");

  const warnings: Array<Record<string, string | number | undefined>> = [];
  const failedUpstream204 = await handleMetaEventsPost(
    new Request(url, { method: "POST", headers: baseHeaders, body: validPayload }),
    {
      env: {},
      getConfig: () => ({ pixelId: PIXEL_ID, accessToken: "tok-segredo" }),
      checkLimit: () => ({ ok: true }),
      sendEvent: async () => ({
        ok: false,
        skipped: false,
        status: 500,
        reason: "http_error",
      }),
      warn: (_msg, meta) => warnings.push(meta),
    },
  );
  assert.equal(failedUpstream204.status, 204);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(JSON.stringify(warnings), /tok-segredo|203\.0\.113\.10/);
});
