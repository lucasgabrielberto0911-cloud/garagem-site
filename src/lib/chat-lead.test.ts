import { textoVisivelChat } from "./chat-test-text";
import assert from "node:assert/strict";
import { test } from "node:test";
import { leadArgsAreComplete, parseCriarLeadArgs } from "./chat-lead";
import {
  chatFilterIntro,
  compareChatStockPicks,
  isIncompleteStockReply,
  listStockByBudget,
  matchInterestVehicle,
  type ChatVehicleRecord,
} from "./chat-stock";
import { parsePriceLimit } from "./chat-prompt";
import {
  CHAT_GEMINI_MODEL,
  CHAT_GEMINI_FALLBACK_MODEL,
  CHAT_GEMINI_TEMPERATURE,
  chatGeminiModels,
  extractGeminiFinishReason,
  extractGeminiFunctionCall,
  extractGeminiText,
  geminiApiKey,
  normalizeGeminiKey,
  redactGeminiError,
} from "./chat-gemini";
import { runChatTurn } from "./chat-turn";
import { checkRateLimit, clearRateLimit } from "./rate-limit";

const compass: ChatVehicleRecord = {
  id: "c-compass-2022",
  brand: "Jeep",
  model: "Compass",
  version: "longitude",
  yearModel: 2022,
  km: 40000,
  price: 129900,
  color: "Branco",
  transmission: "Automático",
  fuel: "Flex",
};

const hb20: ChatVehicleRecord = {
  id: "c-hb20-2022",
  brand: "Hyundai",
  model: "HB20",
  version: "evolution 1.0",
  yearModel: 2022,
  km: 68450,
  price: 64900,
  color: "Prata",
  transmission: "Manual",
  fuel: "Flex",
};

test("recorte da pergunta vira frase falada", () => {
  assert.equal(
    chatFilterIntro("Carros até 70 mil?"),
    "Olha só: carros até R$ 70.000 no estoque agora.",
  );
  assert.equal(
    chatFilterIntro("Automático até 80 mil?"),
    "Olha só: automáticos até R$ 80.000 no estoque agora.",
  );
  assert.equal(
    chatFilterIntro("moto até 15 mil"),
    "Olha só: motos até R$ 15.000 no estoque agora.",
  );
  assert.equal(chatFilterIntro("eae"), "");
});

test("abertura de automático forte muda com o teto e não repete a regra", () => {
  const at109 = chatFilterIntro("automático forte até 109 mil");
  const at100 = chatFilterIntro("automático forte até 100 mil");
  const suv = chatFilterIntro("suv automático forte até 90 mil");
  const manual = chatFilterIntro("manual forte até 80 mil");
  assert.equal(
    at109,
    "Automático até R$ 109.000: o motor maior vem primeiro, e o preço a gente compara entre eles.",
  );
  assert.equal(
    at100,
    "Até R$ 100.000 no automático, eu começo por quem tem o motor maior.",
  );
  assert.notEqual(at109, at100);
  assert.match(suv, /90\.000/);
  assert.match(suv, /motor maior/);
  assert.match(manual, /80\.000/);
  assert.match(manual, /motor maior/);
  for (const line of [at109, at100, suv, manual]) {
    assert.doesNotMatch(line, /eu olho o motor maior antes do preço/);
  }
});

test("casa interesse com o carro do estoque e ignora texto frouxo", () => {
  assert.equal(matchInterestVehicle("hyundai hb20 2022", [hb20])?.id, hb20.id);
  assert.equal(matchInterestVehicle("porsche cayenne turbo", [hb20]), null);
});

test("até 70 mil lista o HB20 e deixa o Compass de fora", () => {
  assert.equal(parsePriceLimit("Quais carros temos ate 70 mil?"), 70_000);
  assert.equal(parsePriceLimit("carros de 70 mil"), 70_000);
  assert.equal(parsePriceLimit("orcamento 80 mil"), 80_000);
  assert.equal(parsePriceLimit("Aceita cartão de crédito até 18x?"), null);
  assert.equal(parsePriceLimit("financia em até 60 vezes"), null);
  const listed = listStockByBudget("Quais carros temos ate 70 mil?", [
    hb20,
    compass,
  ]);
  assert.match(listed ?? "", /HB20/);
  assert.match(listed ?? "", /64\.900/);
  assert.doesNotMatch(listed ?? "", /Compass/);
  assert.match(listed ?? "", /mais em conta/);
  assert.doesNotMatch(listed ?? "", /consumo|catálogo|catalogo/);
  const listedWithConsumption = listStockByBudget(
    "Quais carros de bom consumo temos ate 70 mil?",
    [hb20, compass],
  );
  assert.match(listedWithConsumption ?? "", /consumo|catálogo|catalogo/);
  assert.match(listedWithConsumption ?? "", /não foi medido/);
  assert.equal(
    isIncompleteStockReply("Temos ótimas opções até R$ 70 mil no momento:"),
    true,
  );
  assert.equal(
    isIncompleteStockReply(
      "Temos estas opções até R$ 70.000 no estoque: Chevrolet Prisma Sed. Joy/LS 1.0 8V FlexPower 4p",
    ),
    true,
  );
  assert.equal(
    isIncompleteStockReply(
      "Até R$ 70.000:\nHyundai HB20 2022 · 68.450 km · R$ 64.900\nChevrolet Onix 2014 · 32.500 km · R$ 56.900",
    ),
    false,
  );
  assert.equal(
    isIncompleteStockReply("Olha só: automáticos até o limite de R$"),
    true,
  );
});

test("criar_lead só fecha com nome e telefone válidos", () => {
  assert.equal(
    leadArgsAreComplete(
      parseCriarLeadArgs({ nome: "Maria Silva", telefone: "(27) 99999-0000" }),
    ),
    true,
  );
  assert.equal(
    leadArgsAreComplete(parseCriarLeadArgs({ nome: "Li", telefone: "9999" })),
    false,
  );
});

test("usa o Gemini 3.5 Flash-Lite por padrão e o 2.5 Flash-Lite de reserva", () => {
  assert.equal(CHAT_GEMINI_MODEL, "gemini-3.5-flash-lite");
  assert.equal(CHAT_GEMINI_FALLBACK_MODEL, "gemini-2.5-flash-lite");
  // A temperatura 0,7 vale só para o 2.x; nos Gemini 3.x o pedido não leva temperature.
  assert.equal(CHAT_GEMINI_TEMPERATURE, 0.7);
  const prev = process.env.GEMINI_MODEL;
  delete process.env.GEMINI_MODEL;
  try {
    assert.equal(chatGeminiModels()[0], "gemini-3.5-flash-lite");
    assert.equal(chatGeminiModels()[1], "gemini-2.5-flash-lite");
    process.env.GEMINI_MODEL = "gemini-2.5-pro";
    assert.equal(chatGeminiModels()[0], "gemini-3.5-flash-lite");
    assert.equal(chatGeminiModels().includes("gemini-2.5-pro"), true);
    assert.equal(chatGeminiModels().at(-1), "gemini-2.5-pro");
    // O env pode apontar para outro modelo barato e ele passa a ser o primeiro.
    process.env.GEMINI_MODEL = "gemini-2.5-flash-lite";
    assert.equal(chatGeminiModels()[0], "gemini-2.5-flash-lite");
    assert.equal(chatGeminiModels().filter((m) => m === "gemini-2.5-flash-lite").length, 1);
  } finally {
    if (prev === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prev;
  }
});

test("chave Gemini aceita nome alternativo e o erro não vaza segredo", () => {
  assert.equal(normalizeGeminiKey("  GEMINI_API_KEY=abc123  "), "abc123");
  assert.match(redactGeminiError("failed key=super-secret-token"), /redacted/);
  const prev = process.env.GEMINI_API_KEY;
  const prevAlt = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = "alt-key";
  try {
    assert.equal(geminiApiKey(), "alt-key");
  } finally {
    if (prev === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prev;
    if (prevAlt === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevAlt;
  }
});

test("Gemini devolve texto e function call criar_lead", () => {
  const payload = {
    candidates: [
      {
        content: {
          parts: [
            { text: "Anota aí que vou registrar." },
            {
              functionCall: {
                name: "criar_lead",
                args: {
                  nome: "João Costa",
                  telefone: "27996330706",
                  veiculo_interesse: "Hyundai HB20 2022",
                  mensagem: "Quer financiar",
                },
              },
            },
          ],
        },
      },
    ],
  };
  assert.match(extractGeminiText(payload), /registrar/);
  const call = extractGeminiFunctionCall(payload);
  assert.equal(call?.name, "criar_lead");
  assert.equal(
    extractGeminiFinishReason({
      candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }],
    }),
    "MAX_TOKENS",
  );
});

test("turno com carro do estoque, carro inexistente e lead", async () => {
  const existing = await runChatTurn({
    mensagem: "Tem o HB20 2022? Qual o preço e a km?",
    historico: [],
    stock: [hb20],
    generate: async ({ systemPrompt }) => {
      assert.match(systemPrompt, /Hyundai HB20 Evolution 1\.0 2022/);
      assert.match(systemPrompt, /R\$ 64\.900/);
      return {
        text: "Temos o Hyundai HB20 evolution 1.0 2022, 68450 km, R$ 64900, Prata.",
        functionCall: null,
      };
    },
  });
  assert.match(textoVisivelChat(existing.reply), /64900/);
  assert.match(textoVisivelChat(existing.reply), /68450/);
  assert.equal(existing.leadCreated, false);
  assert.equal(existing.vehicles.length, 1);
  assert.equal(existing.vehicles[0]?.id, hb20.id);
  assert.match(existing.vehicles[0]?.href ?? "", /estoque/);

  const missing = await runChatTurn({
    mensagem: "Tem Porsche Cayenne 2024?",
    historico: [],
    stock: [hb20],
    generate: async () => {
      throw new Error("modelo fora do estoque não deve ir ao Gemini");
    },
  });
  assert.match(textoVisivelChat(missing.reply), /não está no estoque agora/i);
  assert.match(textoVisivelChat(missing.reply), /wa\.me\/5527996330706/);
  assert.match(decodeURIComponent(missing.reply), /porsche cayenne/i);
  assert.equal(missing.vehicles[0]?.id, hb20.id);

  const created: Array<{ source: string; name: string; status?: string }> = [];
  const lead = await runChatTurn({
    mensagem: "Quero o HB20. Meu nome é Ana Souza, telefone 27988887777.",
    historico: [],
    stock: [hb20],
    generate: async () => ({
      text: "",
      functionCall: {
        name: "criar_lead",
        args: {
          nome: "Ana Souza",
          telefone: "27988887777",
          veiculo_interesse: "Hyundai HB20 2022",
          mensagem: "Quer o HB20",
        },
      },
    }),
    confirm: async () => "Lead anotado, Ana. Um consultor te chama.",
    createLead: async (args) => {
      created.push({ source: "chatbot-site", name: args.nome ?? "" });
      return { id: "lead_test", matchedVehicleId: hb20.id };
    },
  });
  assert.equal(lead.leadCreated, true);
  assert.equal(created[0]?.source, "chatbot-site");
  assert.match(textoVisivelChat(lead.reply), /Ana/);
});

test("lista vazia do modelo é preenchida com o estoque até o valor", async () => {
  const result = await runChatTurn({
    mensagem: "Quais carros temos ate 70 mil?",
    historico: [],
    stock: [hb20, compass],
    generate: async ({ systemPrompt }) => {
      assert.match(systemPrompt, /FILTRO DO VISITANTE: até R\$ 70\.000/);
      assert.match(systemPrompt, /Hyundai HB20/);
      return {
        text: "Temos ótimas opções até R$ 70 mil no momento:",
        functionCall: null,
      };
    },
  });
  assert.match(textoVisivelChat(result.reply), /HB20/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /Compass/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /consumo|catálogo/);
  assert.equal(result.vehicles.length, 1);
  assert.equal(result.vehicles[0]?.id, hb20.id);
});

test("comparação com consumo usa anúncios atuais e pesquisa com fontes", async () => {
  const palio: ChatVehicleRecord = {
    id: "c-palio-2016",
    brand: "Fiat",
    model: "Palio Weekend",
    version: "Adventure 1.8 Flex 16V",
    yearModel: 2016,
    km: 156400,
    price: 47900,
    color: "Branca",
    transmission: "Manual",
    fuel: "Flex",
    engine: "1.8 16V",
    category: "carro",
  };
  const prismaJoy: ChatVehicleRecord = {
    id: "c-prisma-2019",
    brand: "Chevrolet",
    model: "Prisma",
    version: "Sed. Joy/LS 1.0",
    yearModel: 2019,
    km: 152000,
    price: 52900,
    color: "Prata",
    transmission: "Manual",
    fuel: "Flex",
    engine: "1.0",
    category: "carro",
  };
  const hb20Auto: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-2015-auto",
    yearModel: 2015,
    km: 127000,
    price: 55900,
    transmission: "Automático",
    version: "Comfort 1.0",
    engine: "1.0",
  };
  const compared = compareChatStockPicks([palio, prismaJoy, hb20Auto], {
    includeConsumption: true,
  });
  assert.match(compared, /^São ótimas escolhas, cada um tem seu ponto forte:\n• /);
  assert.match(compared, /• Palio Weekend [^\n]* — mais em conta/);
  assert.match(compared, /• (?:[^\n]* )?Prisma [^\n]* — mais novo/);
  assert.match(compared, /• (?:[^\n]* )?HB20 [^\n]* — [^\n]*automático/);
  assert.match(compared, /Prisma e HB20/);
  assert.doesNotMatch(compared, /R\$|\d+ mil km/);
  assert.match(compared, /11–14/);
  assert.match(compared, /8–11/);
  assert.match(compared, /foi medido na loja/i);
  assert.match(compared, /\n\n/);
  assert.doesNotMatch(compared, /Entre esses/);
  assert.doesNotMatch(compared, /Todos são automático/);
  assert.doesNotMatch(compared, /Fiat Palio Weekend é o mais em conta/);

  const result = await runChatTurn({
    mensagem: "Quais carros até 70 mil e qual o consumo deles?",
    historico: [],
    stock: [palio, prismaJoy, hb20Auto],
    generate: async () => ({
      text: `Até R$ 70.000 eu começaria por estes:
Fiat Palio Weekend Adventure 1.8 Flex 16V 2016 · 156.400 km · R$ 47.900
Chevrolet Prisma Sed. Joy/LS 1.0 2019 · 152.000 km · R$ 52.900
Hyundai HB20 Comfort 1.0 2015 · 127.000 km · R$ 55.900`,
      functionCall: null,
    }),
  });
  assert.ok(result.vehicles.every(vehicle => vehicle.price <= 70_000));
  assert.equal(result.vehicles[0]?.id, palio.id);
  assert.match(textoVisivelChat(result.reply), /Prisma/);
  assert.match(textoVisivelChat(result.reply), /HB20/);
  assert.match(textoVisivelChat(result.reply), /• (?:[^\n]* )?Prisma 2019 — /);
  assert.doesNotMatch(textoVisivelChat(result.reply), /11–14|km\/l/);
  assert.match(textoVisivelChat(result.reply), /automático/);
  assert.equal(result.reply.split("\n").filter(line => line.startsWith("• ")).length, 3);
  assert.equal(result.vehicles.length, 3);
});

test("comparação fala dos cards na tela, não de um Onix que o modelo inventou", async () => {
  const palio: ChatVehicleRecord = {
    id: "c-palio-2016-b",
    brand: "Fiat",
    model: "Palio Weekend",
    version: "Adventure 1.8 Flex 16V",
    yearModel: 2016,
    km: 156400,
    price: 47900,
    color: "Branca",
    transmission: "Manual",
    fuel: "Flex",
    engine: "1.8 16V",
    category: "carro",
  };
  const prismaJoy: ChatVehicleRecord = {
    id: "c-prisma-2019-b",
    brand: "Chevrolet",
    model: "Prisma",
    version: "Sed. Joy/LS 1.0",
    yearModel: 2019,
    km: 152000,
    price: 52900,
    color: "Prata",
    transmission: "Manual",
    fuel: "Flex",
    engine: "1.0",
    category: "carro",
  };
  const hb20Auto: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-2015-b",
    yearModel: 2015,
    km: 127000,
    price: 55900,
    transmission: "Automático",
    version: "Premium Automatico 1.6",
    engine: "1.6",
  };
  const result = await runChatTurn({
    mensagem: "Preciso de um carro até 70 mil, o que você sugere?",
    historico: [],
    stock: [palio, prismaJoy, hb20Auto],
    generate: async () => ({
      text: `Separei 3 opções até R$ 70.000. A Palio é mais em conta. O Onix lt/ltz é automático com 32 mil km. O HB20 Evolution 1.0 faz 11 a 14 km/l.
Fiat Palio Weekend Adventure 1.8 Flex 16V 2016 · 156.400 km · R$ 47.900
Chevrolet Prisma Sed. Joy/LS 1.0 2019 · 152.000 km · R$ 52.900
Hyundai HB20 Premium Automatico 1.6 2015 · 127.000 km · R$ 55.900`,
      functionCall: null,
    }),
  });
  assert.ok(result.vehicles.every(vehicle => vehicle.price <= 70_000));
  assert.equal(result.reply.split("\n").filter(line => line.startsWith("• **[")).length, result.vehicles.length);
  assert.match(textoVisivelChat(result.reply), /Prisma/);
  assert.match(textoVisivelChat(result.reply), /Palio Weekend/);
  assert.match(textoVisivelChat(result.reply), /HB20/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /Onix/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /Evolution/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /Separei 3/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /não foi medido/);
});

test("dois carros no mesmo preço não viram meio do preço", () => {
  const i30: ChatVehicleRecord = {
    ...hb20,
    id: "c-i30-same-price",
    brand: "Hyundai",
    model: "I30",
    yearModel: 2011,
    km: 140000,
    price: 47900,
    transmission: "Automático",
    engine: "2.0",
    category: "carro",
  };
  const palioSame: ChatVehicleRecord = {
    ...hb20,
    id: "c-palio-same-price",
    brand: "Fiat",
    model: "Palio Weekend",
    yearModel: 2016,
    km: 156400,
    price: 47900,
    transmission: "Manual",
    engine: "1.8 16V",
    category: "carro",
  };
  const prismaMid: ChatVehicleRecord = {
    ...hb20,
    id: "c-prisma-same-price",
    brand: "Chevrolet",
    model: "Prisma",
    yearModel: 2019,
    km: 152000,
    price: 52900,
    transmission: "Manual",
    engine: "1.0",
    category: "carro",
  };
  const compared = compareChatStockPicks([i30, palioSame, prismaMid]);
  assert.match(compared, /• I30 [^\n]* — [^\n]*automático/);
  assert.doesNotMatch(compared, /R\$/);
  assert.doesNotMatch(compared, /mais em conta/);
  assert.doesNotMatch(compared, /também está em/);
  assert.doesNotMatch(compared, /meio do preço/);
});

test("Pulse e HR-V no mesmo preço comparam km e ano, não mais em conta", () => {
  const pulse: ChatVehicleRecord = {
    ...hb20,
    id: "c-pulse-same-price",
    brand: "Fiat",
    model: "Pulse",
    yearModel: 2022,
    km: 41000,
    price: 89900,
    transmission: "Automático",
    category: "carro",
  };
  const hrv: ChatVehicleRecord = {
    ...hb20,
    id: "c-hrv-same-price",
    brand: "Honda",
    model: "HR-V",
    yearModel: 2018,
    km: 65000,
    price: 89900,
    transmission: "Automático",
    category: "carro",
  };
  const compared = compareChatStockPicks([pulse, hrv]);
  assert.match(compared, /^Os dois são ótimas escolhas, cada um tem seu ponto forte:/);
  assert.match(compared, /menos km/);
  assert.match(compared, /mais novo/);
  assert.doesNotMatch(compared, /mais em conta/);
  assert.doesNotMatch(compared, /também está em/);
});

test("comparação fala Lancer, não LANCER", () => {
  const hb20Auto: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-auto-case",
    yearModel: 2015,
    km: 127300,
    price: 55900,
    transmission: "Automático",
    engine: "1.6",
    category: "carro",
  };
  const onixAuto: ChatVehicleRecord = {
    ...hb20,
    id: "c-onix-auto-case",
    brand: "Chevrolet",
    model: "Onix",
    yearModel: 2014,
    km: 32500,
    price: 56900,
    transmission: "Automático",
    engine: "1.4",
    category: "carro",
  };
  const lancer: ChatVehicleRecord = {
    ...hb20,
    id: "c-lancer-auto-case",
    brand: "Mitsubishi",
    model: "LANCER",
    yearModel: 2014,
    km: 80000,
    price: 62900,
    transmission: "Automático",
    engine: "2.0",
    category: "carro",
  };
  const compared = compareChatStockPicks([hb20Auto, onixAuto, lancer]);
  assert.match(compared, /Lancer/);
  assert.doesNotMatch(compared, /LANCER/);
  assert.match(compared, /HB20/);
  assert.match(compared, /Onix/);
  assert.match(compared, /• (?:[^\n]* )?Lancer [^\n]* — /);
  assert.doesNotMatch(compared, /Entre esses/);
  assert.doesNotMatch(compared, /meio do preço/);
});

test("dois automáticos na lista não viram o único automático", () => {
  const hb20Auto: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-auto-mix",
    transmission: "Automático",
    price: 55900,
    km: 80000,
  };
  const onixAuto: ChatVehicleRecord = {
    ...hb20,
    id: "c-onix-auto-mix",
    brand: "Chevrolet",
    model: "Onix",
    transmission: "Automático",
    price: 58900,
    km: 40000,
  };
  const prismaManual: ChatVehicleRecord = {
    ...hb20,
    id: "c-prisma-manual-mix",
    brand: "Chevrolet",
    model: "Prisma",
    transmission: "Manual",
    price: 52900,
    km: 90000,
  };
  const compared = compareChatStockPicks([prismaManual, hb20Auto, onixAuto]);
  assert.doesNotMatch(compared, /é o automático da lista/);
  assert.match(compared, /automático/);
});

test("eae recusado pelo modelo vira cumprimento da loja", async () => {
  const result = await runChatTurn({
    mensagem: "eae",
    historico: [],
    stock: [],
    generate: async () => ({
      text: "Posso ajudar só com assuntos da Garagem: estoque, compra, venda, troca, financiamento e garantia.",
      functionCall: null,
    }),
  });
  assert.match(textoVisivelChat(result.reply), /estoque/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /só com assuntos da Garagem/);
});

test("Gemini fora do ar ainda responde o estoque e o financiamento", async () => {
  const stock = await runChatTurn({
    mensagem: "Tem o HB20 2022? Qual o preço, km e consumo?",
    historico: [],
    stock: [hb20],
    generate: async () => {
      throw new Error("quota");
    },
  });
  assert.match(textoVisivelChat(stock.reply), /64\.900/);
  assert.match(textoVisivelChat(stock.reply), /68\.450/);
  assert.match(textoVisivelChat(stock.reply), /Pelo Inmetro, o HB20 1\.0 faz cerca de 9,8 km\/l na cidade/);
  assert.doesNotMatch(textoVisivelChat(stock.reply), /Achei|No estoque:/);
  assert.equal(stock.leadCreated, false);

  const finance = await runChatTurn({
    mensagem: "Vocês financiam em quantas vezes?",
    historico: [],
    stock: [],
    generate: async () => {
      throw new Error("quota");
    },
  });
  assert.match(textoVisivelChat(finance.reply), /análise de crédito/);
  assert.match(textoVisivelChat(finance.reply), /WhatsApp/);
  assert.match(textoVisivelChat(finance.reply), /WhatsApp/);

  const card = await runChatTurn({
    mensagem: "Aceita cartão de crédito até 18x?",
    historico: [],
    stock: [],
    generate: async () => {
      throw new Error("quota");
    },
  });
  assert.match(textoVisivelChat(card.reply), /18 vezes/);
  assert.match(textoVisivelChat(card.reply), /cartão/);
});

test("sessão do chat bloqueia depois de 30 mensagens", () => {
  const key = `chat-test-${Date.now()}`;
  try {
    for (let i = 0; i < 30; i += 1) {
      assert.equal(checkRateLimit(key, { windowMs: 60_000, max: 30 }).ok, true);
    }
    assert.equal(checkRateLimit(key, { windowMs: 60_000, max: 30 }).ok, false);
  } finally {
    clearRateLimit(key);
  }
});

test("pergunta de troca de seminovo não injeta catálogo duplicado", async () => {
  const biz: ChatVehicleRecord = {
    ...hb20,
    id: "c-biz-trade-test",
    brand: "Honda",
    model: "BIZ 125",
    version: "EX 125 FLEX",
    yearModel: 2023,
    km: 22000,
    price: 17900,
    transmission: "Semi-automático",
    engine: "125cc",
    category: "moto",
  };
  const result = await runChatTurn({
    mensagem: "Vocês aceitam meu veículo usado na troca pelo Honda BIZ 125 EX 125 FLEX 2023?",
    historico: [],
    stock: [biz],
    generate: async () => ({
      text: "Com certeza, a gente aceita veículo na troca sim, seja carro ou moto, inclusive para abater na Biz 125. Para avaliar o seu veículo, o consultor faz tudo pelo WhatsApp.",
      functionCall: null,
    }),
  });
  assert.doesNotMatch(textoVisivelChat(result.reply), /Achei (?:ele )?no estoque/);
  assert.match(
    result.reply,
    /Aceitamos sim/,
  );
});

const foxFixture = (id: string, extra: Partial<ChatVehicleRecord> = {}): ChatVehicleRecord => ({
  ...hb20,
  id,
  brand: "Volkswagen",
  model: "Fox",
  version: "Trend 1.6",
  yearModel: 2014,
  km: 98000,
  price: 38900,
  transmission: "Manual",
  engine: "1.6",
  category: "carro",
  fuel: "Flex",
  ...extra,
});

test("consumo do Fox, sem ficha na base, vai ao modelo com aviso e sem estimativa da cilindrada", async () => {
  const fox = foxFixture("c-fox-consumo");
  let prompt = "";
  const result = await runChatTurn({
    mensagem: "Qual consumo do fox",
    historico: [],
    stock: [fox],
    generate: async ({ systemPrompt }) => {
      prompt = systemPrompt;
      return {
        text: "Do Fox 1.6 eu não tenho o consumo de fábrica aqui com segurança; o consultor confere com você no WhatsApp.",
        functionCall: null,
      };
    },
  });
  assert.match(prompt, /Sem ficha na base: Volkswagen Fox Trend 1\.6 2014/);
  assert.doesNotMatch(prompt, /FICHAS TÉCNICAS DE REFERÊNCIA/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /\d+.*km\/l/);
  assert.equal(result.vehicles.length, 1);
  assert.equal(result.vehicles[0]?.id, fox.id);
  // Se o modelo de linguagem cair, a reserva também não inventa número.
  const offline = await runChatTurn({
    mensagem: "Qual consumo do fox",
    historico: [],
    stock: [fox],
    generate: async () => {
      throw new Error("quota");
    },
  });
  assert.match(textoVisivelChat(offline.reply), /Fox 2014 eu não tenho esse dado de fábrica/);
  assert.doesNotMatch(textoVisivelChat(offline.reply), /\d+.*km\/l/);
});

test("consumo no stream usa o modelo, preserva a unidade e não publica km/l inventado", async () => {
  const fox = foxFixture("c-fox-home-stream", { km: 100000 });
  let streamed = false;
  const tokens: string[] = [];
  const result = await runChatTurn({
    mensagem: "Qual consumo do fox",
    historico: [],
    stock: [fox],
    onToken: (text) => tokens.push(text),
    generateStream: async (_input, opts) => {
      streamed = true;
      opts?.onToken?.("Do Fox 1.6 eu não tenho o número de fábrica aqui. ");
      opts?.onToken?.("O consultor confirma no WhatsApp.");
      return {
        text: "Do Fox 1.6 eu não tenho o número de fábrica aqui. O consultor confirma no WhatsApp.",
        functionCall: null,
      };
    },
  });
  assert.equal(streamed, true);
  assert.equal(tokens.join(""), result.reply);
  assert.doesNotMatch(textoVisivelChat(result.reply), /\d+.*km\/l/);
  assert.equal(result.vehicles[0]?.id, fox.id);
});

test("consumo do HB20 Premium foca o Premium e não a shortlist", async () => {
  const premium: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-premium",
    version: "Premium 1.6",
    yearModel: 2015,
    km: 110000,
    price: 55900,
    transmission: "Automático",
    engine: "1.6",
  };
  const evolution: ChatVehicleRecord = {
    ...hb20,
    id: "c-hb20-evolution",
    version: "Evolution 1.0",
    engine: "1.0",
  };
  const result = await runChatTurn({
    mensagem: "Qual consumo do HB20 Premium",
    historico: [],
    stock: [evolution, premium],
    generate: async () => {
      throw new Error("a ficha responde sozinha");
    },
  });
  assert.match(textoVisivelChat(result.reply), /Pelo Inmetro, o HB20 1\.6 faz cerca de 7 km\/l na cidade e 8,3 km\/l na estrada com etanol/);
  assert.doesNotMatch(textoVisivelChat(result.reply), /Evolution 1\.0|9,8 km\/l/);
  assert.equal(result.vehicles.length, 1);
  assert.equal(result.vehicles[0]?.id, premium.id);
});

test("consumo dele com vehicleId do card único usa o modelo e não repete o card", async () => {
  const fox = foxFixture("c-fox-anaphora");
  let called = false;
  let prompt = "";
  const result = await runChatTurn({
    mensagem: "qual o consumo dele?",
    historico: [],
    stock: [fox],
    vehicleId: fox.id,
    generate: async ({ systemPrompt }) => {
      called = true;
      prompt = systemPrompt;
      return {
        text: "Esse eu não tenho o consumo de fábrica aqui; o consultor confere no WhatsApp.",
        functionCall: null,
      };
    },
  });
  assert.equal(called, true);
  assert.match(prompt, /Sem ficha na base: Volkswagen Fox/);
  assert.equal(result.vehicles.length, 0, "o carro aberto na tela não vira card repetido");
});

test("consumo sem modelo identificado pergunta de qual carro, sem faixa estimada", async () => {
  const fox = foxFixture("c-fox-gemini-stub");
  let prompt = "";
  const asked = await runChatTurn({
    mensagem: "qual o consumo?",
    historico: [],
    stock: [fox],
    generate: async ({ systemPrompt }) => {
      prompt = systemPrompt;
      return { text: "De qual carro você quer saber o consumo?", functionCall: null };
    },
  });
  assert.match(prompt, /A pergunta não diz de qual carro/);
  assert.equal(asked.vehicles.length, 0);
  const offline = await runChatTurn({
    mensagem: "qual o consumo?",
    historico: [],
    stock: [fox],
    generate: async () => {
      throw new Error("quota");
    },
  });
  assert.doesNotMatch(textoVisivelChat(offline.reply), /9–12 km\/l|\d+.*km\/l/);
  assert.match(textoVisivelChat(offline.reply), /De qual carro você quer saber/);
  assert.equal(offline.vehicles.length, 0);
});

test("Fox tem ar-condicionado responde a ficha da unidade", async () => {
  const fox: ChatVehicleRecord = {
    ...hb20,
    id: "c-fox-ar",
    brand: "Volkswagen",
    model: "Fox",
    version: "Trend 1.6",
    engine: "1.6",
    accessories: ["Ar-condicionado", "Direção hidráulica"],
  };
  const result = await runChatTurn({
    mensagem: "Fox tem ar-condicionado?",
    historico: [],
    stock: [fox],
    generate: async () => ({
      text: "O Fox tem ar-condicionado, direção",
      functionCall: null,
    }),
  });
  assert.match(textoVisivelChat(result.reply), /ar-condicionado/i);
  assert.doesNotMatch(textoVisivelChat(result.reply), /direção$/);
  assert.equal(result.vehicles[0]?.id, fox.id);
});

test("Esse carro ainda tem? responde da ficha da unidade", async () => {
  let called = false;
  const result = await runChatTurn({
    mensagem: "Esse carro ainda tem?",
    historico: [],
    stock: [hb20],
    vehicleId: hb20.id,
    generate: async () => {
      called = true;
      return { text: "não deveria gerar", functionCall: null };
    },
  });
  assert.equal(called, false);
  assert.match(textoVisivelChat(result.reply), /ainda está no estoque/);
  assert.equal(result.vehicles[0]?.id, hb20.id);
  assert.equal(result.meta?.policy, "availability");
});

test("ainda tem? com vehicleId fora do estoque diz que já vendeu", async () => {
  let called = false;
  const result = await runChatTurn({
    mensagem: "Esse carro ainda tem?",
    historico: [],
    stock: [hb20],
    vehicleId: "c-siena-vendido",
    generate: async () => {
      called = true;
      return { text: "não deveria gerar", functionCall: null };
    },
  });
  assert.equal(called, false);
  assert.match(textoVisivelChat(result.reply), /já saiu do estoque/);
  assert.equal(result.vehicles.length, 0);
  assert.equal(result.meta?.policy, "availability");
});

test("HB20 ou Onix compara duas unidades reais", async () => {
  const onix: ChatVehicleRecord = {
    ...hb20,
    id: "c-onix-compare",
    brand: "Chevrolet",
    model: "Onix",
    version: "LT 1.0",
    yearModel: 2021,
    km: 41000,
    price: 59900,
    color: "Branco",
    transmission: "Automático",
  };
  let called = false;
  const result = await runChatTurn({
    mensagem: "HB20 ou Onix?",
    historico: [],
    stock: [hb20, onix],
    generate: async () => {
      called = true;
      return { text: "não deveria gerar", functionCall: null };
    },
  });
  assert.equal(called, false);
  assert.equal(result.meta?.policy, "compare");
  assert.equal(result.vehicles.length, 2);
  assert.deepEqual(result.vehicles.map((vehicle) => vehicle.model).sort(), [
    "HB20",
    "Onix",
  ]);
  assert.match(textoVisivelChat(result.reply), /mais em conta|estoque/i);
});

test("quantos km do HB20 usa o hodômetro da ficha", async () => {
  let called = false;
  const result = await runChatTurn({
    mensagem: "quantos km tem o HB20?",
    historico: [],
    stock: [hb20],
    generate: async () => {
      called = true;
      return { text: "não deveria gerar", functionCall: null };
    },
  });
  assert.equal(called, false);
  assert.match(textoVisivelChat(result.reply), /68 mil km/);
  assert.match(textoVisivelChat(result.reply), /hodômetro/);
  assert.equal(result.vehicles[0]?.id, hb20.id);
});

