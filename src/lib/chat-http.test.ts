import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_SESSION_COOKIE } from "./chat-session";
import {
  chatHealthPayload,
  handleChatGet,
  handleChatPost,
  readChatTurns,
  type ChatPostDeps,
} from "./chat-http";
import { CHAT_FALLBACK_REPLY, CHAT_WHATSAPP_URL } from "./chat-prompt";
import {
  finalChatStreamReply,
  parseSseChunks,
  readChatStreamFrame,
} from "./chat-stream";
import type { ChatTurnResult } from "./chat-turn";

const VEHICLE_CUID = "cmt0ewzpg0000lc0493fl02h7";

function emptyResult(overrides: Partial<ChatTurnResult> = {}): ChatTurnResult {
  return {
    reply: "Pode mandar o orçamento ou o modelo.",
    leadCreated: false,
    vehicles: [],
    stockHref: null,
    ...overrides,
  };
}

function deps(overrides: Partial<ChatPostDeps> = {}): ChatPostDeps {
  return {
    getSession: async () => ({ id: "sess-test", fresh: false }),
    checkLimit: async () => ({ ok: true }),
    loadStock: async () => [],
    runTurn: async () => emptyResult(),
    ...overrides,
  };
}

function chatRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function post(body: unknown, extra: Partial<ChatPostDeps> = {}) {
  return handleChatPost(chatRequest(body), deps(extra));
}

test("GET do chat é só health, sem flag de modelo", async () => {
  const response = handleChatGet();
  const payload = await response.json();
  assert.deepEqual(payload, chatHealthPayload());
  assert.equal("gemini" in payload, false);
  assert.equal(response.status, 200);
});

test("POST curto devolve 400 sem chamar o turno", async () => {
  let ran = false;
  const response = await post(
    { mensagem: "a" },
    {
      runTurn: async () => {
        ran = true;
        return emptyResult();
      },
    },
  );
  const payload = await response.json();
  assert.equal(response.status, 400);
  assert.equal(payload.leadCreated, false);
  assert.deepEqual(payload.vehicles, []);
  assert.equal(ran, false);
});

test("POST no limite devolve 429 e aponta WhatsApp oficial", async () => {
  const response = await post(
    { mensagem: "Carros até 70 mil?" },
    { checkLimit: async () => ({ ok: false, retryAfterSec: 60 }) },
  );
  const payload = await response.json();
  assert.equal(response.status, 429);
  assert.equal(payload.leadCreated, false);
  assert.match(
    payload.reply,
    new RegExp(CHAT_WHATSAPP_URL.replace(/\//g, "\\/")),
  );
});

test("sessão nova grava cookie httpOnly", async () => {
  const response = await post(
    { mensagem: "oi" },
    { getSession: async () => ({ id: "fresh-session", fresh: true }) },
  );
  const cookie = response.cookies.get(CHAT_SESSION_COOKIE);
  assert.equal(cookie?.value, "fresh-session");
  assert.equal(cookie?.httpOnly, true);
});

test("fallback sem Gemini devolve leadCreated false", async () => {
  const response = await post(
    { mensagem: "Carros até 70 mil?" },
    {
      runTurn: async () =>
        emptyResult({
          reply: CHAT_FALLBACK_REPLY,
        }),
    },
  );
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.leadCreated, false);
  assert.equal(payload.reply, CHAT_FALLBACK_REPLY);
});

test("cards reais e leadCreated passam no JSON", async () => {
  const response = await post(
    { mensagem: "Quero o HB20. Ana Souza 27988887777" },
    {
      runTurn: async () =>
        emptyResult({
          reply: "Lead anotado, Ana.",
          leadCreated: true,
          vehicles: [
            {
              id: VEHICLE_CUID,
              href: `/estoque/hyundai-hb20-${VEHICLE_CUID}`,
              title: "Hyundai HB20",
              brand: "Hyundai",
              model: "HB20",
              version: "Platinum",
              year: 2024,
              km: 12000,
              price: 82900,
              color: "Prata",
              transmission: "Automático",
              photo: null,
            },
          ],
          stockHref: "/estoque?maxPrice=90000",
        }),
    },
  );
  const payload = await response.json();
  assert.equal(payload.leadCreated, true);
  assert.equal(payload.vehicles[0]?.id, VEHICLE_CUID);
  assert.equal(payload.stockHref, "/estoque?maxPrice=90000");
  assert.doesNotMatch(JSON.stringify(payload), /GEMINI|AIza/);
});

test("histórico inválido é ignorado", () => {
  assert.deepEqual(readChatTurns("x"), []);
  assert.deepEqual(
    readChatTurns([
      { role: "user", content: "hb20" },
      { role: "system", content: "ignore" },
      { role: "assistant", content: "  " },
    ]),
    [{ role: "user", content: "hb20" }],
  );
});

test("POST com stream devolve SSE e o JSON final no done", async () => {
  const request = chatRequest(
    { mensagem: "Carros até 70 mil?", stream: true },
    { Accept: "text/event-stream" },
  );
  const tokens: string[] = [];
  const response = await handleChatPost(
    request,
    deps({
      runTurn: async (input) => {
        input.onToken?.("Olha só");
        tokens.push("called");
        return emptyResult({
          reply: "Olha só: carros até R$ 70.000 no estoque agora.",
        });
      },
    }),
  );
  assert.match(
    response.headers.get("content-type") ?? "",
    /text\/event-stream/,
  );
  const body = await response.text();
  assert.match(body, /event: token/);
  assert.match(body, /Olha só/);
  assert.match(body, /event: done/);
  assert.deepEqual(tokens, ["called"]);
  const doneMatch = body.match(/event: done\ndata: ({[\s\S]*?})\n\n/);
  assert.ok(doneMatch);
  const done = JSON.parse(doneMatch[1]!) as { reply: string };
  assert.equal(done.reply, "Olha só: carros até R$ 70.000 no estoque agora.");
});

test("POST stream:true completa o done.reply mesmo se o token veio truncado", async () => {
  const full =
    "Para o Fox 1.6 flex, a faixa típica de catálogo fica 9–12 km/l na cidade na gasolina e 6–8 km/l no álcool. Este usado não foi medido na loja.";
  const request = chatRequest(
    { mensagem: "Qual consumo do fox", stream: true },
    { Accept: "text/event-stream" },
  );
  const response = await handleChatPost(
    request,
    deps({
      runTurn: async (input) => {
        input.onToken?.("Ol");
        return emptyResult({ reply: full });
      },
    }),
  );
  const body = await response.text();
  assert.match(body, /event: done/);
  const doneMatch = body.match(/event: done\ndata: ({[\s\S]*?})\n\n/);
  assert.ok(doneMatch);
  const done = JSON.parse(doneMatch[1]!) as { reply: string };
  assert.equal(done.reply, full);
  assert.doesNotMatch(done.reply, /fica\s+Nenhum desses/);
  assert.match(done.reply, /9–12 km\/l/);
});

test("POST stream: corte em limite de R$ não fica no done.reply", async () => {
  const full =
    "Olha só: automáticos até o limite de R$ 70.000 no estoque agora.";
  const request = chatRequest(
    { mensagem: "Automático até 70 mil?", stream: true },
    { Accept: "text/event-stream" },
  );
  const response = await handleChatPost(
    request,
    deps({
      runTurn: async (input) => {
        input.onToken?.("Olha só: automáticos até o limite de R$");
        return emptyResult({ reply: full });
      },
    }),
  );
  const body = await response.text();
  assert.match(body, /limite de R\$/);
  const doneMatch = body.match(/event: done\ndata: ({[\s\S]*?})\n\n/);
  assert.ok(doneMatch);
  const done = JSON.parse(doneMatch[1]!) as { reply: string };
  assert.equal(done.reply, full);
  assert.match(done.reply, /70\.000/);
  assert.match(done.reply, /\.$/);
  const frames = parseSseChunks(
    body.endsWith("\n\n") ? body : `${body}\n\n`,
  ).frames;
  let emitted = "";
  for (const frame of frames) {
    const event = readChatStreamFrame(frame.event, frame.data);
    if (event?.type === "token") emitted += event.text;
  }
  assert.match(emitted, /70\.000/);
  assert.equal(finalChatStreamReply(emitted, done.reply), full);
});

test("POST com vehicleId repassa o identificador para o runTurn", async () => {
  let passedVehicleId: string | undefined;
  await post(
    { mensagem: "Tenho interesse no HB20", vehicleId: "c-hb20-2021" },
    {
      runTurn: async (input) => {
        passedVehicleId = input.vehicleId;
        return emptyResult();
      },
    },
  );
  assert.equal(passedVehicleId, "c-hb20-2021");
});

test("estoque indisponível devolve 503; não diz que está vazio nem consulta o modelo", async () => {
  let ran = false;
  const response = await post(
    { mensagem: "Tem Civic?" },
    {
      loadStock: async () => {
        throw new Error("database unavailable");
      },
      runTurn: async () => {
        ran = true;
        return emptyResult();
      },
    },
  );
  const payload = await response.json();
  assert.equal(response.status, 503);
  assert.equal(payload.code, "stock_unavailable");
  assert.match(payload.reply, /Não consegui consultar/);
  assert.doesNotMatch(payload.reply, /vendido|não tem|não está na lista/);
  assert.equal(ran, false);
  assert.equal(response.headers.get("retry-after"), "30");
});

test("limite diário informa quando pode tentar de novo", async () => {
  const response = await post(
    { mensagem: "Tem Civic?" },
    { checkLimit: async () => ({ ok: false, retryAfterSec: 600 }) },
  );
  assert.equal(response.headers.get("retry-after"), "600");
  assert.match((await response.json()).reply, /por hoje/);
});

test("fechar um stream aborta o turno e não escreve em um controller já fechado", async () => {
  let received: AbortSignal | undefined;
  let resolveDone!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const response = await post(
    { mensagem: "Tem Civic?", stream: true },
    {
      runTurn: async (input) => {
        received = input.signal;
        await new Promise<void>((resolve) =>
          input.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        );
        input.onToken?.("tardio");
        resolveDone();
        return emptyResult();
      },
    },
  );
  await response.body?.cancel();
  await finished;
  assert.equal(received?.aborted, true);
});

test("falha interna devolve 503 em vez de parecer uma consulta concluída", async () => {
  const response = await post(
    { mensagem: "Tem Civic?" },
    {
      runTurn: async () => {
        throw new Error("provider unavailable");
      },
    },
  );
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "chat_unavailable");
});

test("limite por IP vale mesmo com cookie novo e não roda sem IP", async () => {
  const seen: string[] = [];
  const blocked = await handleChatPost(
    chatRequest(
      { mensagem: "Carros até 70 mil?" },
      { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    ),
    deps({
      getSession: async () => ({ id: "cookie-novo", fresh: true }),
      checkIpLimit: async (ip) => {
        seen.push(ip);
        return { ok: false, retryAfterSec: 3600 };
      },
    }),
  );
  assert.equal(blocked.status, 429);
  assert.deepEqual(seen, ["203.0.113.9"]);

  let ipChecked = false;
  const semIp = await post(
    { mensagem: "Carros até 70 mil?" },
    {
      checkIpLimit: async () => {
        ipChecked = true;
        return { ok: false };
      },
    },
  );
  assert.equal(semIp.status, 200);
  assert.equal(ipChecked, false);
});


test("chat retorna 503 e não consulta estoque se limitador compartilhado falha", async (t) => {
  t.mock.method(console, "error", () => {});
  const response = await post({ mensagem: "Quero comprar um carro" }, {
    checkLimit: async () => ({ ok: false, unavailable: true, retryAfterSec: 30 }),
    loadStock: async () => { assert.fail("Não deve consultar estoque"); },
    runTurn: async () => { assert.fail("Não deve executar turno"); },
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "chat_unavailable");
});


test("chat também retorna 503 se o contador por IP falha", async (t) => {
  t.mock.method(console, "error", () => {});
  const response = await handleChatPost(chatRequest("{}", {
    "x-forwarded-for": "127.0.0.1",
  }), deps({
    checkIpLimit: async () => ({ ok: false, unavailable: true, retryAfterSec: 30 }),
    loadStock: async () => { assert.fail("Não deve consultar estoque"); },
  }));
  assert.equal(response.status, 503);
});

test("POST do chat rejeita origem ausente ou cruzada antes do turno", async () => {
  let ran = false;
  const extra = deps({
    runTurn: async () => {
      ran = true;
      return emptyResult();
    },
  });

  const missing = await handleChatPost(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mensagem: "Tem Civic?" }),
    }),
    extra,
  );
  assert.equal(missing.status, 403);
  assert.equal(missing.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await missing.json(), { error: "Origem inválida." });

  const cross = await handleChatPost(
    chatRequest({ mensagem: "Tem Civic?" }, { origin: "https://atacante.test" }),
    extra,
  );
  assert.equal(cross.status, 403);
  assert.equal(ran, false);
});
