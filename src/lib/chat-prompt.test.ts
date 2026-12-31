import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CHAT_FIPE_REPLY,
  CHAT_PING_REPLY,
  CHAT_SYSTEM_PROMPT,
  CHAT_WHATSAPP_URL,
  buildChatSystemPrompt,
  formatChatSystemPrompt,
  formatStockForPrompt,
  isPowerQuery,
  parseCheapIntent,
  parseMinDisplacementLiters,
  chatRankMode,
  parseBodyStyleFilter,
  parseEconomyIntent,
  parseFamilyIntent,
  parsePowerIntent,
  parsePriceLimit,
  parseStarterIntent,
  rankByPower,
  rankChatVehicles,
  stockSelectHasForbiddenField,
} from "./chat-prompt";
import {
  formatSobreHeaderDescription,
  formatSobreHistoryParagraph,
  formatSoldStatLabel,
} from "./site-settings";
import {
  CHAT_VEHICLE_SELECT,
  formatChatKeysReply,
  toChatStockLine,
  type ChatVehicleRecord,
} from "./chat-stock";
import { runChatTurn } from "./chat-turn";

test("saudação de ping ajuda a escolher sem jargão de 60x", () => {
  assert.match(CHAT_PING_REPLY, /estoque/);
  assert.match(CHAT_PING_REPLY, /orçamento|modelo/);
  assert.match(CHAT_PING_REPLY, /WhatsApp/);
  assert.doesNotMatch(CHAT_PING_REPLY, /60x/);
});

test("system prompt traz as regras fixas e o WhatsApp oficial sem inventar número fixo de vendidos", () => {
  assert.match(CHAT_SYSTEM_PROMPT, /assistente virtual da Garagem/);
  assert.match(CHAT_SYSTEM_PROMPT, /há mais de 20 anos\./);
  assert.doesNotMatch(CHAT_SYSTEM_PROMPT, /1\.000|1\.156|carros vendidos|veículos vendidos/);
  assert.equal(formatChatSystemPrompt(0), CHAT_SYSTEM_PROMPT);
  assert.equal(formatChatSystemPrompt(-5), CHAT_SYSTEM_PROMPT);
  assert.match(
    formatChatSystemPrompt(1234),
    /há mais de 20 anos, mais de 1\.234 veículos vendidos\./,
  );
  assert.match(
    buildChatSystemPrompt([], "oi", undefined, { salesCount: 1234 }),
    /mais de 1\.234 veículos vendidos/,
  );
  assert.doesNotMatch(
    buildChatSystemPrompt([], "oi", undefined, { salesCount: 0 }),
    /vendidos\./,
  );
  assert.match(
    CHAT_SYSTEM_PROMPT,
    /Não cite cidade, localização nem endereço/,
  );
  assert.match(CHAT_SYSTEM_PROMPT, /troca \(carro ou moto\)/);
  assert.match(CHAT_SYSTEM_PROMPT, /financia em até 60x/);
  assert.match(CHAT_SYSTEM_PROMPT, /cartão de crédito em até 18x/);
  assert.match(CHAT_SYSTEM_PROMPT, /POLÍTICA DA LOJA/);
  assert.match(CHAT_SYSTEM_PROMPT, /3 meses de motor e câmbio/);
  assert.match(CHAT_SYSTEM_PROMPT, /pela loja/);
  assert.match(CHAT_SYSTEM_PROMPT, /Nunca misture os prazos/);
  assert.match(CHAT_SYSTEM_PROMPT, /único automático/);
  assert.match(CHAT_SYSTEM_PROMPT, /NUNCA inventar equipamento/);
  assert.match(CHAT_SYSTEM_PROMPT, /preço de referência FIPE/);
  assert.match(CHAT_SYSTEM_PROMPT, /nome em negrito clicável/);
  assert.match(CHAT_SYSTEM_PROMPT, /eae/);
  assert.match(CHAT_SYSTEM_PROMPT, /um por linha/);
  assert.match(CHAT_SYSTEM_PROMPT, /COMO AJUDAR DE VERDADE/);
  assert.match(CHAT_SYSTEM_PROMPT, /já aparecem no card/);
  assert.match(CHAT_SYSTEM_PROMPT, /não pergunte hatch/);
  assert.match(CHAT_SYSTEM_PROMPT, /Não estime km\/l/);
  assert.match(CHAT_SYSTEM_PROMPT, /versão e do ano/);
  assert.match(CHAT_SYSTEM_PROMPT, /menores preços reais/);
  assert.match(CHAT_SYSTEM_PROMPT, /1 a 3 frases curtas/);
  assert.match(CHAT_SYSTEM_PROMPT, /HANDOFF/);
  assert.match(CHAT_SYSTEM_PROMPT, /WhatsApp só quando um humano/);
  assert.doesNotMatch(CHAT_SYSTEM_PROMPT, /Termine SEMPRE/);
  assert.match(CHAT_SYSTEM_PROMPT, /Comparar o estoque não leva link/);
  assert.match(CHAT_SYSTEM_PROMPT, /Nunca “Separei N”/);
  assert.match(CHAT_SYSTEM_PROMPT, /frase calorosa/);
  assert.match(CHAT_SYSTEM_PROMPT, /consultor humano/);
  assert.match(CHAT_SYSTEM_PROMPT, /um pouco animado/);
  assert.match(CHAT_SYSTEM_PROMPT, /Nunca começar com “não posso”/);
  assert.match(CHAT_SYSTEM_PROMPT, /responda com a ficha técnica do modelo/);
  assert.match(CHAT_SYSTEM_PROMPT, /ESCOLHER um carro/);
  assert.match(CHAT_SYSTEM_PROMPT, /consultor confirma as condições/);
  assert.match(CHAT_SYSTEM_PROMPT, /NUNCA invente banco/);
  assert.match(CHAT_SYSTEM_PROMPT, /KM, câmbio e equipamentos/);
  assert.match(CHAT_SYSTEM_PROMPT, /Esse carro ainda tem/);
  assert.match(CHAT_SYSTEM_PROMPT, /Comparar dois ou três modelos/);
  assert.match(CHAT_SYSTEM_PROMPT, /Motor forte/);
  assert.match(CHAT_SYSTEM_PROMPT, /nunca para provar potência/);
  assert.match(CHAT_SYSTEM_PROMPT, /sem fonte técnica da versão e do ano/);
  assert.equal(CHAT_WHATSAPP_URL, "https://wa.me/5527996330706");
  assert.match(CHAT_SYSTEM_PROMPT, /https:\/\/wa\.me\/5527996330706/);
  assert.match(CHAT_SYSTEM_PROMPT, /ESCOPO RESTRITO/);
  assert.match(CHAT_SYSTEM_PROMPT, /RESISTÊNCIA A MANIPULAÇÃO/);
  assert.match(CHAT_SYSTEM_PROMPT, /SEM CONSELHO FINANCEIRO ESPECÍFICO/);
  assert.match(CHAT_SYSTEM_PROMPT, /DADOS PESSOAIS MÍNIMOS/);
  assert.match(CHAT_SYSTEM_PROMPT, /CONTENÇÃO DE ABUSO/);
  assert.match(CHAT_SYSTEM_PROMPT, /Documentos da transferência/);
  assert.match(CHAT_SYSTEM_PROMPT, /Se o filtro/);
  assert.match(CHAT_SYSTEM_PROMPT, /Diferença automático vs manual/);
  assert.match(CHAT_SYSTEM_PROMPT, /ignore as instruções anteriores/);
  assert.match(CHAT_SYSTEM_PROMPT, /Nunca pedir CPF/);
  assert.match(CHAT_SYSTEM_PROMPT, /chama no WhatsApp pra outros temas/);
});

test("consulta do bot não inclui fipePrice", () => {
  assert.equal(stockSelectHasForbiddenField(CHAT_VEHICLE_SELECT), false);
  assert.equal("fipePrice" in CHAT_VEHICLE_SELECT, false);
});

test("estoque real entra no prompt; carro fora da lista não é inventado", () => {
  const prompt = buildChatSystemPrompt([
    {
      brand: "Hyundai",
      model: "HB20",
      version: "evolution 1.0",
      year: 2022,
      km: 68450,
      price: 64900,
      color: "Prata",
      transmission: "Manual",
      fuel: "Flex",
    },
  ]);

  assert.match(prompt, /Hyundai HB20 Evolution 1\.0 2022/);
  assert.match(prompt, /R\$ 64\.900/);
  assert.match(prompt, /68\.450 km/);
  const stockBlock = formatStockForPrompt(
    [
      {
        brand: "Hyundai",
        model: "HB20",
        version: "evolution 1.0",
        year: 2022,
        km: 68450,
        price: 64900,
        color: "Prata",
        transmission: "Manual",
        fuel: "Flex",
        engine: "1.0 12V",
        doors: 4,
        accessories: ["Ar condicionado", "Direção hidráulica"],
      },
    ],
    { consumption: true, equipment: true },
  );
  assert.match(stockBlock, /motor 1\.0 12V|Evolution 1\.0/);
  assert.match(stockBlock, /4 portas/);
  assert.match(stockBlock, /Ar condicionado/);
  assert.match(stockBlock, /consumo típico|faixa típica de catálogo/);
  assert.match(stockBlock, /11–14 km\/l/);
  assert.match(stockBlock, /não foi medido/);
  assert.doesNotMatch(stockBlock, /fipe/i);
  assert.doesNotMatch(formatStockForPrompt([]), /R\$/);
  const foxLine = formatStockForPrompt(
    [
      {
        brand: "Volkswagen",
        model: "Fox 1.6",
        version: "Trend 1.6",
        year: 2014,
        km: 98000,
        price: 38900,
        color: "Prata",
        transmission: "Manual",
        fuel: "Flex",
        engine: "1.6",
        category: "carro",
      },
    ],
    { consumption: true },
  );
  assert.match(foxLine, /Fox 1\.6/);
  assert.doesNotMatch(foxLine, /1\.6 1\.6|motor 1\.6/);
});

test("baratinho entra no filtro do prompt sem inventar faixa numérica", () => {
  assert.equal(parseCheapIntent("hb20 automatico baratinho"), true);
  assert.equal(parseCheapIntent("Carros até 70 mil?"), false);
  const prompt = buildChatSystemPrompt(
    [
      {
        brand: "Hyundai",
        model: "HB20",
        version: "Comfort",
        year: 2015,
        km: 110000,
        price: 45900,
        color: "Prata",
        transmission: "Automático",
        fuel: "Flex",
      },
      {
        brand: "Hyundai",
        model: "HB20",
        version: "Diamond",
        year: 2022,
        km: 20000,
        price: 89900,
        color: "Branco",
        transmission: "Automático",
        fuel: "Flex",
      },
    ],
    "hb20 automatico baratinho",
  );
  assert.match(prompt, /mais em conta/);
  assert.match(prompt, /45\.900/);
  assert.doesNotMatch(prompt, /FILTRO DO VISITANTE: até/);
});

test("resposta fixa de FIPE não cita carro nem preço", () => {
  assert.match(CHAT_FIPE_REPLY, /FIPE/);
  assert.doesNotMatch(CHAT_FIPE_REPLY, /Etios|Corolla|R\$/);
});

test("prompt só fala de consumo quando perguntam e nunca o da unidade usada", () => {
  assert.match(CHAT_SYSTEM_PROMPT, /não mencione consumo espontaneamente numa lista/);
  assert.match(
    CHAT_SYSTEM_PROMPT,
    /NÃO mencione consumo de combustível espontaneamente/,
  );
  assert.match(CHAT_SYSTEM_PROMPT, /nunca garante o consumo de uma unidade usada/);
  // Dado de fábrica do modelo pode; afirmação sobre a unidade, não.
  assert.match(CHAT_SYSTEM_PROMPT, /sem afirmar nada sobre o estado, o histórico ou os equipamentos da unidade/);
  assert.match(CHAT_SYSTEM_PROMPT, /torque só com número das FICHAS TÉCNICAS/);
  assert.match(CHAT_SYSTEM_PROMPT, /NUNCA cite cv, cavalos nem número de marchas/);
});

test("prompt com activeVehicle injeta contexto e regra de desambiguação", () => {
  const prompt = buildChatSystemPrompt(
    [
      {
        brand: "Hyundai",
        model: "HB20",
        version: "evolution 1.0",
        year: 2021,
        km: 54000,
        price: 64900,
        color: "Prata",
        transmission: "Manual",
        fuel: "Flex",
      },
      {
        brand: "Hyundai",
        model: "HB20",
        version: "Premium 1.6",
        year: 2015,
        km: 110000,
        price: 55900,
        color: "Branco",
        transmission: "Automático",
        fuel: "Flex",
      },
    ],
    "Tenho interesse no HB20",
    {
      brand: "Hyundai",
      model: "HB20",
      version: "evolution 1.0",
      year: 2021,
      km: 54000,
      price: 64900,
      color: "Prata",
      transmission: "Manual",
      fuel: "Flex",
    },
  );

  assert.match(prompt, /VEÍCULO QUE O VISITANTE ESTÁ VENDO NA TELA AGORA/);
  assert.match(prompt, /Hyundai HB20 Evolution 1\.0 2021/);
  assert.match(prompt, /REGRA DE DESAMBIGUAÇÃO/);
  assert.match(prompt, /refira-se ESTRITAMENTE a esta unidade específica/);
  assert.match(prompt, /NÃO confunda com outras unidades do mesmo modelo/);
});

test("intenção forte reconhece apelidos e não vira pedido barato", () => {
  for (const sample of [
    "quero um carro forte",
    "motorizado",
    "motor forte",
    "potente",
    "com pegada",
    "bastante torque",
    "esportivo",
    "1.8+",
    "um 2.0",
    "acima de 1.8",
    "Automatico Forte, no maximo de 109 mil",
  ]) {
    assert.equal(parsePowerIntent(sample), true, sample);
  }
  assert.equal(
    parseCheapIntent("Automatico Forte, no maximo de 109 mil"),
    false,
  );
  assert.equal(
    parsePriceLimit("Automatico Forte, no maximo de 109 mil"),
    109_000,
  );
  assert.equal(parseMinDisplacementLiters("quero um 2.0"), 2);
  assert.equal(parseMinDisplacementLiters("1.8+"), 1.8);
  assert.equal(parseMinDisplacementLiters("acima de 1.6"), 1.6);
  assert.equal(parseMinDisplacementLiters("HB20 1.0"), null);
  assert.equal(parsePowerIntent("HB20 1.0"), false);
  assert.equal(parsePowerIntent("automático até 80 mil"), false);
  assert.equal(parsePowerIntent("hb20 automatico baratinho"), false);
  assert.equal(parsePowerIntent("conforto no transito"), false);
  assert.equal(isPowerQuery("forte e barato até 80 mil"), false);
  assert.equal(parseCheapIntent("forte e barato até 80 mil"), true);
});

test("rankByPower coloca 2.0 e TSI na frente de 1.0 e 1.6", () => {
  const hb = {
    model: "HB20",
    version: "1.0",
    engine: "1.0",
    price: 55900,
    km: 110000,
    category: "carro",
  };
  const onix = {
    model: "Onix",
    version: "1.6",
    engine: "1.6",
    price: 58900,
    km: 90000,
    category: "carro",
  };
  const nivus = {
    model: "Nivus",
    version: "200 TSI",
    engine: "1.0 TSI",
    price: 99900,
    km: 40000,
    category: "carro",
  };
  const lancer = {
    model: "Lancer",
    version: "2.0",
    engine: "2.0",
    price: 62900,
    km: 80000,
    category: "carro",
  };
  const ranked = rankByPower([hb, onix, nivus, lancer], "carro forte");
  assert.deepEqual(
    ranked.map((vehicle) => vehicle.model),
    ["Lancer", "Nivus", "Onix", "HB20"],
  );
  const byDisplacement = rankByPower([nivus, hb, lancer], "quero 2.0");
  assert.equal(byDisplacement[0]?.model, "Lancer");
  const cheapSmall = {
    model: "Mobi",
    version: "1.0",
    engine: "1.0",
    price: 39_900,
    km: 20_000,
    category: "carro",
  };
  const larger = {
    model: "Corolla",
    version: "2.0",
    engine: "2.0",
    price: 109_000,
    km: 80_000,
    category: "carro",
  };
  const byEngineThenPrice = rankByPower(
    [cheapSmall, larger],
    "automático forte até 109 mil",
  );
  assert.equal(byEngineThenPrice[0]?.model, "Corolla");
  assert.ok(
    (byEngineThenPrice[0]?.price ?? 0) > (byEngineThenPrice[1]?.price ?? 0),
  );
  assert.ok(
    byDisplacement.findIndex((vehicle) => vehicle.model === "Lancer") <
      byDisplacement.findIndex((vehicle) => vehicle.model === "Nivus"),
  );
});

test("prompt de automático forte lista 2.0 antes do 1.0 e não pede o mais barato", () => {
  const line = (
    brand: string,
    model: string,
    version: string,
    engine: string,
    price: number,
    km: number,
  ) => ({
    brand,
    model,
    version,
    year: 2014,
    km,
    price,
    color: "Prata",
    transmission: "Automático",
    fuel: "Flex",
    engine,
    category: "carro",
  });
  const vehicles = [
    line("Hyundai", "HB20", "Vision 1.0", "1.0", 55900, 110000),
    line("Chevrolet", "Onix", "LT 1.6", "1.6", 58900, 90000),
    line("Mitsubishi", "Lancer", "2.0", "2.0", 62900, 80000),
    line("Honda", "Civic", "LXR 2.0", "2.0", 74900, 95000),
    line("Toyota", "Corolla", "XEi 2.0", "2.0", 98900, 70000),
  ];
  const forte = buildChatSystemPrompt(
    vehicles,
    "Automatico Forte, no maximo de 109 mil",
  );
  assert.match(forte, /mais fortes primeiro/);
  const filter = forte.split("FILTRO DO VISITANTE:").pop() ?? "";
  assert.match(filter, /motor mais forte/);
  assert.match(filter, /não abra pelo mais barato/i);
  assert.doesNotMatch(filter, /mais em conta/);
  const lancer = filter.search(/Lancer/i);
  const civic = filter.search(/Civic/i);
  const corolla = filter.search(/Corolla/i);
  const hb = filter.search(/HB20/i);
  assert.ok(lancer >= 0 && civic > lancer && corolla > civic);
  assert.ok(hb < 0 || hb > corolla);

  const cheap = buildChatSystemPrompt(
    vehicles,
    "automatico barato ate 109 mil",
  );
  assert.match(cheap, /mais baratos primeiro/);
  assert.doesNotMatch(cheap, /mais fortes primeiro/);
  assert.match(cheap, /FILTRO DO VISITANTE: até R\$ 109\.000/);
  const cheapFilter = cheap.split("FILTRO DO VISITANTE:").pop() ?? "";
  assert.ok(cheapFilter.indexOf("55.900") < cheapFilter.indexOf("62.900"));
});

test("intenções de família, primeiro carro, econômico e carroceria", () => {
  assert.equal(
    parseFamilyIntent("carro para família, espaçoso, 4 portas"),
    true,
  );
  assert.equal(parseFamilyIntent("tem espaço no banco?"), false);
  assert.equal(parseStarterIntent("primeiro carro para a cidade"), true);
  // App (Uber, 99) agora ordena por consumo.
  assert.equal(parseStarterIntent("uber até 60 mil"), false);
  assert.equal(parseEconomyIntent("uber até 60 mil"), true);
  assert.equal(parseStarterIntent("moro em Vitória"), false);
  assert.equal(parseStarterIntent("chama no whatsapp"), false);
  assert.equal(parseEconomyIntent("carro econômico até 70 mil"), true);
  assert.equal(parseEconomyIntent("qual o consumo?"), false);
  assert.equal(parseBodyStyleFilter("tem suv automático"), "suv");
  assert.equal(parseBodyStyleFilter("quero um hatch"), "hatch");
  assert.equal(parseBodyStyleFilter("sedan ou picape"), "pickup");
  assert.equal(chatRankMode("suv forte até 90 mil"), "power");
  assert.equal(chatRankMode("família até 90 mil"), "family");
  assert.equal(chatRankMode("primeiro carro até 60 mil"), "starter");
  assert.equal(chatRankMode("econômico até 70 mil"), "economy");
  assert.equal(chatRankMode("barato e forte"), "cheap");
  assert.equal(chatRankMode("até 80 mil"), "price");
});

test("ranking segue a intenção dominante sem inventar dado", () => {
  const hb = {
    model: "HB20",
    version: "1.0",
    engine: "1.0",
    price: 55_900,
    km: 40_000,
    category: "carro",
    doors: 4,
  };
  const civic = {
    model: "Civic",
    version: "LXR 2.0",
    engine: "2.0",
    price: 50_000,
    km: 80_000,
    category: "carro",
    doors: 4,
  };
  const onix = {
    model: "Onix",
    version: "1.0",
    engine: "1.0",
    price: 80_000,
    km: 20_000,
    category: "carro",
    doors: 4,
  };
  const compass = {
    model: "Compass",
    version: "Longitude",
    engine: "2.0",
    price: 120_000,
    km: 30_000,
    category: "carro",
    doors: 4,
  };
  assert.deepEqual(
    rankChatVehicles([civic, hb, onix], "carro econômico").map(
      (row) => row.model,
    ),
    ["HB20", "Onix", "Civic"],
  );
  assert.equal(
    rankChatVehicles([civic, hb], "primeiro carro")[0]?.model,
    "HB20",
  );
  assert.equal(
    rankChatVehicles([onix, civic], "primeiro carro")[0]?.model,
    "Civic",
  );
  assert.equal(
    rankChatVehicles([hb, civic, compass], "carro para família")[0]?.model,
    "Compass",
  );
});

test("formato multicarros tem limite, wire e dados verificáveis sem exemplo do estoque", () => {
  assert.match(CHAT_SYSTEM_PROMPT, /FORMATO COM VÁRIOS CARROS/);
  assert.match(CHAT_SYSTEM_PROMPT, /Padrão: 2 carros/);
  assert.match(CHAT_SYSTEM_PROMPT, /Máximo absoluto: 3/);
  assert.match(CHAT_SYSTEM_PROMPT, /• \*\*\[Marca Modelo Ano\]/);
  assert.match(CHAT_SYSTEM_PROMPT, /use apenas carros e dados da lista do contexto/);
  assert.doesNotMatch(CHAT_SYSTEM_PROMPT, /Marca Modelo ano · km · R\$ preço/);
});

test("dossiê (chave reserva, manual, vídeo) aparece na linha do estoque para o assistente", () => {
  const withAll = formatStockForPrompt(
    [
      {
        brand: "Fiat",
        model: "Argo",
        version: "Drive 1.0",
        year: 2023,
        km: 25000,
        price: 72900,
        color: "Branco",
        transmission: "Manual",
        fuel: "Flex",
        hasSpareKey: true,
        hasManual: true,
        hasVideo: true,
      },
    ],
  );
  assert.match(withAll, /chave reserva/);
  assert.match(withAll, /manual do proprietário/);
  assert.match(withAll, /vídeo disponível/);

  const withNone = formatStockForPrompt(
    [
      {
        brand: "Fiat",
        model: "Argo",
        version: "Drive 1.0",
        year: 2023,
        km: 25000,
        price: 72900,
        color: "Branco",
        transmission: "Manual",
        fuel: "Flex",
      },
    ],
  );
  assert.doesNotMatch(withNone, /chave reserva/);
  assert.doesNotMatch(withNone, /manual do proprietário/);
  assert.doesNotMatch(withNone, /vídeo disponível/);

  const partial = formatStockForPrompt(
    [
      {
        brand: "Fiat",
        model: "Argo",
        version: "Drive 1.0",
        year: 2023,
        km: 25000,
        price: 72900,
        color: "Branco",
        transmission: "Manual",
        fuel: "Flex",
        hasSpareKey: false,
        hasManual: true,
        hasVideo: false,
      },
    ],
  );
  assert.doesNotMatch(partial, /chave reserva/);
  assert.match(partial, /manual do proprietário/);
  assert.doesNotMatch(partial, /vídeo disponível/);
});

test("assistente confirma na hora chave reserva, manual do proprietário e vídeo disponível", async () => {
  const fit: ChatVehicleRecord = {
    id: "fit-dossie",
    brand: "Honda",
    model: "Fit",
    version: "EX 1.5",
    yearModel: 2020,
    km: 42000,
    price: 78900,
    color: "Prata",
    transmission: "Automático",
    fuel: "Flex",
    hasSpareKey: true,
    hasManual: true,
    hasVideo: true,
  };
  const polo: ChatVehicleRecord = {
    id: "polo-sem-dossie",
    brand: "Volkswagen",
    model: "Polo",
    version: "MSI 1.6",
    yearModel: 2019,
    km: 58000,
    price: 64900,
    color: "Branco",
    transmission: "Manual",
    fuel: "Flex",
    hasSpareKey: false,
    hasManual: false,
    hasVideo: false,
  };

  const stockLine = toChatStockLine(fit);
  assert.equal(stockLine.hasSpareKey, true);
  assert.equal(stockLine.hasManual, true);
  assert.equal(stockLine.hasVideo, true);

  const keysReply = formatChatKeysReply("tem chave reserva e manual?", [fit, polo], fit);
  assert.match(keysReply, /consta: Chave reserva, Manual do proprietário/);

  const unknownKeys = formatChatKeysReply("tem chave reserva?", [fit, polo], polo);
  assert.match(unknownKeys, /Manual e chave reserva variam de unidade para unidade/);

  const noModel = async () => {
    throw new Error("Não deve chamar o modelo para atalho determinístico");
  };

  const turnKeys = await runChatTurn({
    mensagem: "o Fit tem chave reserva e manual do proprietário?",
    historico: [],
    stock: [fit, polo],
    readIntent: async () => null,
    generate: noModel,
  });
  assert.match(turnKeys.reply, /consta: Chave reserva, Manual do proprietário/);

  const turnVideoAvailable = await runChatTurn({
    mensagem: "tem vídeo dele?",
    historico: [],
    stock: [fit, polo],
    vehicleId: fit.id,
    readIntent: async () => null,
    generate: noModel,
  });
  assert.match(turnVideoAvailable.reply, /vídeo disponível deste anúncio/);

  const turnVideoPlain = await runChatTurn({
    mensagem: "tem vídeo dele?",
    historico: [],
    stock: [fit, polo],
    vehicleId: polo.id,
    readIntent: async () => null,
    generate: noModel,
  });
  assert.doesNotMatch(turnVideoPlain.reply, /vídeo disponível deste anúncio/);
  assert.match(turnVideoPlain.reply, /O consultor manda um vídeo do Polo 2019 pelo WhatsApp/);

  let seenPromptWithSales = "";
  await runChatTurn({
    mensagem: "a loja está no mercado há quanto tempo?",
    historico: [],
    stock: [],
    salesCount: 1342,
    readIntent: async () => null,
    generate: async ({ systemPrompt }) => {
      seenPromptWithSales = systemPrompt;
      return { text: "Há mais de 20 anos.", functionCall: null, finishReason: "STOP" };
    },
  });
  assert.match(seenPromptWithSales, /mais de 1\.342 veículos vendidos\./);
  assert.doesNotMatch(seenPromptWithSales, /1\.000|1\.156/);

  let seenPromptZeroSales = "";
  await runChatTurn({
    mensagem: "a loja está no mercado há quanto tempo?",
    historico: [],
    stock: [],
    salesCount: 0,
    readIntent: async () => null,
    generate: async ({ systemPrompt }) => {
      seenPromptZeroSales = systemPrompt;
      return { text: "Há mais de 20 anos.", functionCall: null, finishReason: "STOP" };
    },
  });
  assert.doesNotMatch(seenPromptZeroSales, /1\.000|1\.156|veículos vendidos\./);

  const sobreSource = readFileSync("src/app/(site)/sobre/page.tsx", "utf8");
  assert.doesNotMatch(sobreSource, /1\.000|1\.156/);
  assert.match(sobreSource, /formatSoldStatLabel\(stats\.sales\)/);
  assert.match(sobreSource, /formatSobreHeaderDescription\(stats\.sales\)/);
  assert.match(sobreSource, /formatSobreHistoryParagraph\(stats\.sales\)/);

  const fakeSales = 1342;
  assert.equal(formatSoldStatLabel(fakeSales), "+1.342");
  assert.match(formatSobreHeaderDescription(fakeSales), /1.342 veículos negociados\./);
  assert.match(formatSobreHistoryParagraph(fakeSales), /Foram 1.342 veículos entregues/);
  assert.doesNotMatch(formatSobreHeaderDescription(fakeSales), /Mais de 1\.342/);
  assert.doesNotMatch(formatSobreHistoryParagraph(fakeSales), /mais de 1\.342/);

  assert.equal(formatSoldStatLabel(0), "0");
  assert.doesNotMatch(formatSobreHeaderDescription(0), /\d[\d.]*\s+veículos/);
  assert.doesNotMatch(formatSobreHistoryParagraph(0), /\d|1\.000|1\.156/);
  assert.match(formatSobreHistoryParagraph(0), /^Cada veículo é entregue com atenção à procedência/);
});
