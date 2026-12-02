import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import {
  extractVisitorPhone,
  isValidCnpj,
  isValidCpf,
  redactChatForModel,
  redactChatHistory,
} from "./chat-redact";
import {
  CHAT_GEMINI_MODEL,
  CRIAR_LEAD_DECLARATION,
  chatProviders,
  confirmAfterLead,
  forcedChatFallback,
  generateChatReply,
  generateChatReplyStream,
  redactGeminiError,
  resetChatModelHealth,
} from "./chat-gemini";
import { CHAT_WHATSAPP_URL } from "./chat-prompt";
import { runChatTurn } from "./chat-turn";
import type { ChatVehicleRecord } from "./chat-stock";

const realFetch = globalThis.fetch;
const ENV_NAMES = [
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_FALLBACK_MODEL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "CHAT_FORCE_FALLBACK",
  "VERCEL_ENV",
] as const;
const savedEnv = Object.fromEntries(ENV_NAMES.map((k) => [k, process.env[k]]));

beforeEach(() => {
  for (const k of ENV_NAMES) delete process.env[k];
  process.env.GEMINI_API_KEY = "fixture-local";
  resetChatModelHealth();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_NAMES) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  resetChatModelHealth();
});

const hb20: ChatVehicleRecord = {
  id: "c-hb20-2022",
  brand: "Hyundai",
  model: "HB20",
  version: "Evolution 1.0",
  yearModel: 2022,
  km: 45000,
  price: 64900,
  color: "Prata",
  transmission: "Manual",
  fuel: "Flex",
};

test("redactChatForModel: placas antigas e Mercosul em formatos variados", () => {
  const cases = [
    "Minha placa é ABC-1234",
    "placa abc-1234",
    "placa ABC1234",
    "placa abc1234",
    "placa ABC 1234",
    "troco carro PPD 9876",
    "Mercosul ABC1D23",
    "mercosul abc1d23",
    "placa ABC-1D23",
    "placa ABC 1D23",
    "placa GOL 2020",
    "placa: uno 2018",
  ];
  for (const input of cases) {
    const out = redactChatForModel(input);
    assert.match(out, /\[placa\]/, input);
    assert.doesNotMatch(
      out,
      /ABC-?1234|ABC 1234|PPD 9876|ABC[- ]?1D23|GOL 2020|uno 2018/i,
      input,
    );
  }
});

test("redactChatForModel: CPF (com/sem pontuação) e CNPJ com validação de dígitos", () => {
  assert.equal(isValidCpf("123.456.789-09"), true);
  assert.equal(isValidCpf("52998224725"), true);
  assert.equal(isValidCpf("111.111.111-11"), false);
  assert.equal(isValidCpf("123.456.789-00"), false);

  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("11222333000181"), true);
  assert.equal(isValidCnpj("00000000000000"), false);
  assert.equal(isValidCnpj("11222333000180"), false);

  assert.equal(redactChatForModel("CPF 123.456.789-09"), "CPF [cpf]");
  assert.equal(redactChatForModel("123.456.789-09"), "[cpf]");
  assert.equal(redactChatForModel("123.456.789-00"), "[cpf]");
  assert.equal(redactChatForModel("meu cpf é 12345678909"), "meu cpf é [cpf]");
  assert.equal(redactChatForModel("52998224725"), "[cpf]");
  assert.equal(redactChatForModel("123 456 789 09"), "[cpf]");
  assert.equal(redactChatForModel("cpf: 12345678900"), "cpf: [cpf]");

  assert.equal(redactChatForModel("CNPJ 11.222.333/0001-81"), "CNPJ [cnpj]");
  assert.equal(redactChatForModel("12.345.678/0001-99"), "[cnpj]");
  assert.equal(redactChatForModel("empresa 11222333000181"), "empresa [cnpj]");
  assert.equal(redactChatForModel("cnpj: 12345678000199"), "cnpj: [cnpj]");
});

test("redactChatForModel: telefone BR em formatos variados, preservando wa.me oficial da loja", () => {
  const phones = [
    "(27) 99999-0000",
    "(27) 9 9999-0000",
    "+55 27 99999-0000",
    "+55 (27) 99999-0000",
    "(+55) 27 99999-0000",
    "5527999990000",
    "27 99999-0000",
    "27 99999 0000",
    "27999990000",
    "27 3371-1234",
    "2733711234",
    "99999-0000",
    "9 9999-0000",
    "3371-1234",
    "999990000",
  ];
  for (const phone of phones) {
    const out = redactChatForModel(`Me chama no ${phone} por favor`);
    assert.equal(out, "Me chama no [telefone] por favor", phone);
  }
  // Link wa.me de um visitante ainda é redigido; o link oficial da loja permanece.
  assert.match(redactChatForModel("https://wa.me/5527988887777"), /\[telefone\]/);
  assert.doesNotMatch(redactChatForModel("https://wa.me/5527988887777"), /988887777/);
  assert.equal(
    redactChatForModel(`Fale no WhatsApp: ${CHAT_WHATSAPP_URL}`),
    `Fale no WhatsApp: ${CHAT_WHATSAPP_URL}`,
  );
  // Mesmo junto ao link oficial, dado pessoal em query string sai redigido.
  const withQueryPii = redactChatForModel(`${CHAT_WHATSAPP_URL}?text=CPF+123.456.789-09`);
  assert.ok(withQueryPii.includes(CHAT_WHATSAPP_URL));
  assert.doesNotMatch(withQueryPii, /123\.456\.789-09/);
});

test("redactChatForModel: e-mail, chassi/VIN e RENAVAM (com e sem rótulo)", () => {
  assert.equal(
    redactChatForModel("Manda no ana.silva+1@exemplo.com.br"),
    "Manda no [email]",
  );
  assert.equal(
    redactChatForModel("Chassi 9BWZZZ377VT004251"),
    "Chassi [chassi]",
  );
  assert.equal(
    redactChatForModel("chassi: 9BW ZZZ 377 VT 004251 do carro"),
    "chassi: [chassi] do carro",
  );
  assert.equal(
    redactChatForModel("vin 1hgcm82633a004352"),
    "vin [chassi]",
  );
  assert.equal(
    redactChatForModel("RENAVAM 12345678901"),
    "RENAVAM [renavam]",
  );
  assert.equal(
    redactChatForModel("meu renavam é 00123456789"),
    "meu renavam é [renavam]",
  );
  assert.equal(
    redactChatForModel("renavam antigo 123456789"),
    "renavam antigo 123456789",
  );
  assert.equal(
    redactChatForModel("renavam: 123456789"),
    "renavam: [renavam]",
  );
  assert.equal(
    redactChatForModel("documento 12345678901"),
    "documento [renavam]",
  );
  // Palavra comum de 17 letras sem I/O/Q não é confundida com chassi.
  assert.equal(
    redactChatForModel("desempenhadamente bem na estrada"),
    "desempenhadamente bem na estrada",
  );
});

test("redactChatForModel: casos negativos — preserva preço, ano, km, modelo, versão, nome, 60x e links do estoque", () => {
  const safeMessages = [
    "Meu nome é Maria Silva, quero um HB20 2020 até R$ 85 mil",
    "Civic EXL 2019/2020 com 45.000 km por R$ 115.000",
    "Tem Gol 2020 ou Fox 2014 ou Uno 2018 até 45.000?",
    "Quero SUV 2021, Fit 2022, Biz 2023 ou HRV 2020 automático",
    "Onix LTZ 2022, Corolla XEi 2020, 68450 km, R$ 64.900",
    "Aceita financiamento em até 60x e cartão em até 18x?",
    "Entre 2019-2020 ou 2020 2021, com 5000 km ou 95000 2020",
    "Precisa de RG/CPF? Posso pagar entrada no pix?",
    "Olha esse link: /estoque/volkswagen-gol-2020-cmt0ewzpg0000lc0493fl02h7",
  ];
  for (const msg of safeMessages) {
    assert.equal(redactChatForModel(msg), msg, msg);
  }

  // Idempotência
  const mixed = "Sou Ana Souza, quero HB20 2020 até R$ 85 mil, placa ABC1D23, CPF 123.456.789-09, tel (27) 99999-0000";
  const once = redactChatForModel(mixed);
  assert.equal(redactChatForModel(once), once);
  assert.match(once, /Ana Souza/);
  assert.match(once, /HB20 2020/);
  assert.match(once, /R\$ 85 mil/);
});

test("payload enviado ao Gemini (3.5, fallback 2.5 e confirmação) nunca contém dado pessoal da mensagem nem do histórico", async () => {
  const secrets = [
    "ABC1D23",
    "ABC-1234",
    "123.456.789-09",
    "11.222.333/0001-81",
    "98888-7777",
    "977776666",
    "ana@exemplo.com",
    "9BWZZZ377VT004251",
    "12345678901",
  ];
  const history = [
    {
      role: "user" as const,
      content: "Meu carro na troca é placa ABC1D23, chassi 9BWZZZ377VT004251, RENAVAM 12345678901 e tel +55 27 97777-6666",
    },
    {
      role: "assistant" as const,
      content: `Beleza! Veja o HB20 no WhatsApp ${CHAT_WHATSAPP_URL} ou /estoque/hyundai-hb20-2022-cmt0ewzpg0000lc0493fl02h7`,
    },
  ];
  const mensagem =
    "Sou Ana Souza, quero o HB20 2022 de R$ 64.900 com 45.000 km em até 60x. CPF 123.456.789-09, CNPJ 11.222.333/0001-81, placa ABC-1234, email ana@exemplo.com, zap (27) 98888-7777.";

  const sentPayloads: Array<{ url: string; body: string }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const body = String(init?.body ?? "");
    sentPayloads.push({ url: u, body });
    // Força 3.5 falhar com 503 para validar também o payload do fallback 2.5!
    if (u.includes(CHAT_GEMINI_MODEL)) {
      return Response.json({ error: { message: "overload 123.456.789-09" } }, { status: 503 });
    }
    return Response.json({
      candidates: [
        { content: { role: "model", parts: [{ text: "Claro, Ana! O HB20 2022 está disponível." }] }, finishReason: "STOP" },
      ],
    });
  }) as typeof fetch;

  const reply = await generateChatReply({
    systemPrompt: "Assistente da Garagem.",
    history,
    mensagem,
  });

  assert.equal(sentPayloads.length, 2, "tentou 3.5 e caiu no 2.5");
  assert.equal(reply.model, "gemini-2.5-flash-lite");

  for (const sent of sentPayloads) {
    for (const secret of secrets) {
      assert.equal(sent.body.includes(secret), false, `vazou ${secret} para ${sent.url}`);
    }
    // Contexto útil preservado
    assert.ok(sent.body.includes("Ana Souza"));
    assert.ok(sent.body.includes("HB20 2022"));
    assert.ok(sent.body.includes("64.900"));
    assert.ok(sent.body.includes("45.000 km"));
    assert.ok(sent.body.includes("60x"));
    assert.ok(sent.body.includes(CHAT_WHATSAPP_URL));
    assert.ok(sent.body.includes("/estoque/hyundai-hb20-2022-cmt0ewzpg0000lc0493fl02h7"));
  }

  // Confirmação pós-lead também redige mensagem e histórico
  sentPayloads.length = 0;
  await confirmAfterLead({
    systemPrompt: "Assistente da Garagem.",
    history,
    mensagem,
    modelContent: {
      candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "criar_lead", args: { nome: "Ana Souza" } } }] } }],
    },
    functionName: "criar_lead",
    functionResult: { ok: true, leadId: "lead-1" },
    model: "gemini-2.5-flash-lite",
  });
  assert.equal(sentPayloads.length, 1);
  for (const secret of secrets) {
    assert.equal(sentPayloads[0]!.body.includes(secret), false, `vazou ${secret} na confirmação`);
  }

  // Erro do Gemini sanitizado para logs não expõe PII nem chave
  assert.doesNotMatch(
    redactGeminiError("key=AIzaSecret12345678 CPF 123.456.789-09 tel (27) 98888-7777"),
    /AIzaSecret|123\.456|98888/,
  );
});

test("runChatTurn: redige antes do modelo, Jev e atalho de seguro, mas grava lead com telefone original do servidor", async () => {
  const seenGenerate: Array<{ mensagem: string; history: Array<{ role: string; content: string }> }> = [];
  const seenJev: Array<{ mensagem: string; historico: Array<{ role: string; content: string }> }> = [];
  const createdLeads: Array<{ nome: string | undefined; telefone: string | undefined }> = [];

  // Ferramenta criar_lead não pede mais telefone do modelo
  assert.equal("telefone" in CRIAR_LEAD_DECLARATION.parameters.properties, false);
  assert.deepEqual(CRIAR_LEAD_DECLARATION.parameters.required, ["nome"]);

  const turn = await runChatTurn({
    mensagem: "Quero o HB20. Meu nome é Ana Souza, zap (27) 98888-7777, CPF 123.456.789-09, placa ABC1D23.",
    historico: [{ role: "user", content: "Meu chassi é 9BWZZZ377VT004251 e email ana@exemplo.com" }],
    stock: [hb20],
    readIntent: async (req) => {
      seenJev.push({ mensagem: req.mensagem, historico: req.historico });
      return null;
    },
    generate: async (req) => {
      seenGenerate.push({ mensagem: req.mensagem, history: req.history });
      return {
        text: "",
        functionCall: {
          name: "criar_lead",
          // Mesmo se o modelo omitir ou inventar telefone, o servidor ignora e usa o original!
          args: { nome: "Ana Souza", telefone: "11911112222", veiculo_interesse: "HB20" },
        },
      };
    },
    confirm: async (req) => {
      seenGenerate.push({ mensagem: req.mensagem, history: req.history });
      return "Lead registrado, Ana!";
    },
    createLead: async (args) => {
      createdLeads.push({ nome: args.nome, telefone: args.telefone });
      return { id: "lead-local", matchedVehicleId: hb20.id };
    },
  });

  assert.equal(turn.leadCreated, true);
  // Servidor gravou o telefone REAL original, ignorando o inventado pelo modelo
  assert.deepEqual(createdLeads, [{ nome: "Ana Souza", telefone: "27988887777" }]);

  // Nem Jev nem generate nem confirm viram dado sensível
  for (const seen of [...seenGenerate, ...seenJev.map((j) => ({ mensagem: j.mensagem, history: j.historico }))]) {
    const blob = JSON.stringify(seen);
    assert.doesNotMatch(blob, /98888|123\.456|ABC1D23|9BWZZZ|ana@exemplo/);
    assert.match(blob, /Ana Souza/);
  }

  // Sem telefone real do visitante (só CPF), não cria lead mesmo se o modelo devolver criar_lead
  const noPhoneLeads: Array<{ nome: string | undefined; telefone: string | undefined }> = [];
  const noPhone = await runChatTurn({
    mensagem: "Quero ver o HB20 no sábado, meu nome é Ana Souza, CPF 123.456.789-09",
    historico: [],
    stock: [hb20],
    generate: async () => ({
      text: "Combinado!",
      functionCall: {
        name: "criar_lead",
        args: { nome: "Ana Souza", telefone: "27999990000" },
      },
    }),
    createLead: async (args) => {
      noPhoneLeads.push({ nome: args.nome, telefone: args.telefone });
      return { id: "nao-deveria", matchedVehicleId: null };
    },
  });
  assert.equal(noPhone.leadCreated, false);
  assert.equal(noPhoneLeads.length, 0);

  // Atalho de seguro também redige antes de chamar generate
  let insurancePayload = "";
  await runChatTurn({
    mensagem: "O carro já vem com seguro? Placa ABC1D23 e CPF 123.456.789-09",
    historico: [{ role: "user", content: "Meu email é teste@exemplo.com" }],
    stock: [hb20],
    generate: async (req) => {
      insurancePayload = JSON.stringify({ mensagem: req.mensagem, history: req.history });
      return { text: "O seguro é contratado à parte.", functionCall: null };
    },
  });
  assert.doesNotMatch(insurancePayload, /ABC1D23|123\.456|teste@exemplo/);
});

test("DeepSeek/OpenRouter nunca é chamado no chat público quando Gemini 3.5 e 2.5 falham", async () => {
  process.env.OPENROUTER_API_KEY = "or-chave-ficticia-proibida";
  process.env.OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash";
  process.env.CHAT_FORCE_FALLBACK = "openrouter";

  assert.equal(forcedChatFallback(), null);
  assert.deepEqual(
    chatProviders().map((p) => p.kind),
    ["gemini", "gemini"],
  );

  const calledUrls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    calledUrls.push(String(url));
    return Response.json({ error: { message: "quota" } }, { status: 429 });
  }) as typeof fetch;

  await assert.rejects(
    generateChatReply({
      systemPrompt: "Assistente da Garagem.",
      history: [],
      mensagem: "Qual a diferença entre os dois?",
    }),
  );
  await assert.rejects(
    generateChatReplyStream({
      systemPrompt: "Assistente da Garagem.",
      history: [],
      mensagem: "Qual a diferença entre os dois?",
    }),
  );

  assert.equal(
    calledUrls.some((url) => url.includes("openrouter")),
    false,
    "OpenRouter não pode ser chamado no chat público",
  );

  // No fluxo completo do turno, quando ambos os Gemini falham, o chat cai no fallback local
  calledUrls.length = 0;
  const fallbackTurn = await runChatTurn({
    mensagem: "Quero ver o HB20 no sábado",
    historico: [],
    stock: [hb20],
    readIntent: async () => null,
  });
  assert.equal(
    calledUrls.some((url) => url.includes("openrouter")),
    false,
  );
  assert.equal(fallbackTurn.meta?.policy, "stock-fallback");
  assert.ok(fallbackTurn.reply.length > 0);
});

test("extractVisitorPhone ignora assistente, wa.me da loja e CPF, e extrai telefone real mais recente", () => {
  assert.equal(
    extractVisitorPhone("CPF 123.456.789-09", [
      { role: "assistant", content: `Chama no ${CHAT_WHATSAPP_URL}` },
    ]),
    null,
  );
  assert.equal(
    extractVisitorPhone("Meu nome é Ana", [
      { role: "user", content: "Meu zap é (27) 9 8888-7777" },
      { role: "assistant", content: "Qual seu nome?" },
    ]),
    "27988887777",
  );
  assert.equal(
    extractVisitorPhone("Na verdade é +55 27 99999-1111", [
      { role: "user", content: "Meu zap é (27) 98888-7777" },
    ]),
    "27999991111",
  );
  assert.deepEqual(
    redactChatHistory([
      { role: "user", content: "Tel (27) 98888-7777" },
      { role: "assistant", content: `Oi! ${CHAT_WHATSAPP_URL}` },
    ]),
    [
      { role: "user", content: "Tel [telefone]" },
      { role: "assistant", content: `Oi! ${CHAT_WHATSAPP_URL}` },
    ],
  );
});
