import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatBubbleBody } from "../components/site/ChatBubbleBody";
import { combinedChatRanking, formatChatCarBlocks } from "./chat-multicriterio";
import { vehiclePath } from "./vehicle-slug";
import { toChatVehicleCard } from "./chat-cards";
import {
  cleanChatAccessoriesForProse,
  formatAccessoryForProse,
  searchChatInventory,
  stripAccessoryCategoryPrefix,
  type ChatVehicleRecord,
} from "./chat-stock";
import { runChatTurn, formatChatResult } from "./chat-turn";
import { findVehicleSpec, specMaxCv, specCityKmL } from "./chat-specs";

const car = (id: string, brand: string, model: string, version: string, yearModel: number, price: number, transmission = "Automático"): ChatVehicleRecord =>
  ({ id, brand, model, version, yearModel, price, transmission, km: 80000, color: "Prata", fuel: "Flex", category: "carro" });
const stock = [
  car("c", "Honda", "Civic", "LXR 2.0", 2015, 79000),
  car("h", "Hyundai", "HB20", "1.6", 2015, 55000),
  car("m", "Fiat", "Mobi", "Like 1.0", 2024, 57000, "Manual"),
  car("k", "Nissan", "Kicks", "SL 1.6", 2019, 86000),
];

test("SUVs para família têm frases completas e aberturas distintas em todas as variações", () => {
  const duster = car("cmuobm8ka0000jg04pe8ybs5n", "Renault", "Duster", "Dynamique 2.0", 2014, 54900);
  const hrv = car("cmud192iz0000l6041ewv0ki6", "Honda", "HR-V", "EXL 1.8", 2016, 84900);
  const openings = new Set<string>();
  for (let variation = 0; variation < 8; variation++) {
    const picks = [duster, hrv].map(v => ({ ...v, id: `${v.id}${variation}` }));
    const reply = formatChatCarBlocks(picks, "SUV para família");
    assert.doesNotMatch(reply, /\bcom\s+com\b|SUV com|SUV com a bagagem/i);
    const prose = reply.split("\n").filter(line => line.startsWith("•")).map(line => line.split(" — ")[1]!);
    assert.equal(prose.length, 2);
    assert.match(prose[0]!, /475 litros/);
    assert.match(prose[1]!, /437 litros/);
    const starts = prose.map(text => text.replace(/\d+/g, "n").split(/\s+/).slice(0, 2).join(" "));
    assert.notEqual(starts[0], starts[1]);
    starts.forEach(start => openings.add(start));
  }
  assert.ok(openings.size >= 4);
});

test("recomendação acolhedora mantém consumo e potência reais com fonte uma vez no fechamento", () => {
  const city = car("city", "Honda", "City", "EX 1.5", 2016, 69900, "CVT");
  for (let variation = 0; variation < 8; variation++) {
    const picks = [stock[0]!, city].map(v => ({ ...v, id: `${v.id}${variation}` }));
    const reply = formatChatCarBlocks(picks, "quero um carro forte e econômico");
    const blocks = reply.split("\n").filter(line => line.startsWith("•"));
    for (const [index, block] of blocks.entries()) {
      const spec = findVehicleSpec(picks[index]!)!;
      assert.ok(block.includes(`${specCityKmL(spec)!.toLocaleString("pt-BR")} km/l`));
      assert.doesNotMatch(block, /\bcv\b|cavalos/i);
      assert.match(block, /motor/i);
      assert.match(block, /na cidade.*gasolina/);
      assert.doesNotMatch(block, /Inmetro|de fábrica/);
    }
    assert.equal((reply.match(/Inmetro/g) ?? []).length, 1);
    assert.match(reply, /Inmetro e varia conforme o uso\.$/);
    assert.doesNotMatch(reply.split("\n")[0]!, /com economizar|com mais fôlego e economizar/);
  }
});

test("espaço com economia não cria prefixo de SUV sobre o consumo", () => {
  const duster = car("duster", "Renault", "Duster", "Dynamique 2.0", 2014, 54900);
  const reply = formatChatCarBlocks([duster], "SUV espaçoso e econômico");
  assert.match(reply, /8,5 km\/l/);
  assert.match(reply, /475 litros/);
  assert.doesNotMatch(reply, /SUV com|\bcom\s+com\b/i);
});
for (const question of ["quero um carro forte e economico", "carro potente que gaste pouco", "espaçoso e barato", "automático econômico"]) {
  test(question + ": critérios preservados até a resposta e os cards", async () => {
    const found = searchChatInventory(question, stock)!;
    assert.ok(found);
    assert.equal(found.picks.length, 2);
    assert.match(found.reply, /• \*\*\[/);
    assert.doesNotMatch(found.reply, /Mais fortes|Linhares|taxa|parcela/i);
    if (/econom|econôm|gaste/.test(question)) assert.match(found.reply, /km\/l/);
    if (/espaçoso/.test(question)) { assert.match(found.reply, /porta-malas/); assert.doesNotMatch(found.reply, /R\$/); }
    if (/automático/.test(question)) assert.ok(found.picks.every(v => v.transmission === "Automático"));
    const result = await runChatTurn({ mensagem: question, historico: [], stock, readIntent: async () => null, generate: async () => { throw new Error("Busca deve resolver os critérios"); } });
    assert.doesNotMatch(result.reply, /equilibrando|vale conhecer|R\$/);
    assert.equal(result.vehicles.length, 2);
    assert.equal(result.reply.split("\n").filter(line => line.startsWith("• **[")).length, 2);
  });
}
test("ranking é a soma normalizada de potência e consumo, não só potência", () => {
  const pool = stock.filter(v => findVehicleSpec(v));
  const powers = pool.map(v => specMaxCv(findVehicleSpec(v)!));
  const consumption = pool.map(v => specCityKmL(findVehicleSpec(v)!)!);
  const norm = (n: number, values: number[]) => (n - Math.min(...values)) / (Math.max(...values) - Math.min(...values));
  const expected = [...pool].sort((a,b) => {
    const score = (v: ChatVehicleRecord) => norm(specMaxCv(findVehicleSpec(v)!), powers) + norm(specCityKmL(findVehicleSpec(v)!)!, consumption);
    return score(b) - score(a) || a.price - b.price;
  });
  assert.deepEqual(combinedChatRanking(pool, "forte e econômico")!.picks.map(v => v.id), expected.slice(0,2).map(v => v.id));
});
test("ranking de força no estoque mantém motor 1.0 elegível sem divulgar cv", async () => {
  const turbo = car("turbo", "Hyundai", "HB20S", "1.0 TGDI", 2020, 70000);
  const aspirado = car("aspirado", "Nissan", "Kicks", "SL 1.6", 2019, 55000);
  const result = await runChatTurn({
    mensagem: "qual automático mais forte do estoque até 80 mil?", historico: [], stock: [aspirado, turbo],
    readIntent: async () => null, generate: async () => { throw new Error("Ranking pela ficha"); },
  });
  assert.deepEqual(result.vehicles.map(v => v.id), [turbo.id, aspirado.id]);
  const rows = result.reply.split("\n").filter(line => line.startsWith("• **["));
  assert.equal(rows.length, 2);
  assert.doesNotMatch(rows[0]!, /\bcv\b|cavalos|potência/i);
  assert.doesNotMatch(rows[1]!, /\bcv\b|cavalos|potência/i);
  assert.match(rows[1]!, /Motor 1,6|motor 1,6/i);
});
test("ranking de consumo dos cards respeita teto explícito e teto do follow-up", async () => {
  const pool = [stock[0]!, stock[1]!, {...stock[2]!, transmission: "Automático"}];
  for (const mensagem of ["qual desses é o mais econômico?", "qual desses é o mais econômico até 60 mil?"]) {
    const result = await runChatTurn({
      mensagem, historico: [{role: "user", content: "automático até 60 mil"}], stock: pool,
      previousVehicleIds: pool.map(v => v.id), readIntent: async () => null,
      generate: async () => { throw new Error("Ranking pela ficha"); },
    });
    assert.deepEqual(result.vehicles.map(v => v.id), [stock[1]!.id]);
    assert.ok(result.vehicles.every(v => v.price <= 60000 && v.transmission === "Automático"));
    assert.doesNotMatch(result.reply, /Civic|Mobi/);
  }
});
test("motor 1.0 não divulga cv e ficha ausente não inventa consumo", () => {
  assert.doesNotMatch(combinedChatRanking([stock[2]!], "forte e econômico")!.reply, /\bcv\b/);
  const unknown = {...stock[0]!, model: "Desconhecido", version: null};
  assert.match(combinedChatRanking([unknown], "forte e econômico")!.reply, /consumo na ficha/);
  assert.doesNotMatch(combinedChatRanking([unknown], "forte e econômico")!.reply, /km\/l|\bcv\b/);
});
test("bolha renderiza links simples, negrito, inline e streaming com segurança", () => {
  for (const text of ["• [Civic](/estoque/civic) — bom para viajar", "• **[Civic](/estoque/civic)** — bom", "• [**Civic**](/estoque/civic) — bom", "Conheça [Civic](/estoque/civic)."]) {
    const html = renderToStaticMarkup(createElement(ChatBubbleBody, {text}));
    assert.match(html, /<a[^>]+href="\/estoque\/civic"/);
    assert.doesNotMatch(html, /\]\(/);
  }
  for (const text of ["• **[Civic](/estoque/civ", "[Clique](javascript:alert)", "[Clique](https://evil.test)"]) {
    const html = renderToStaticMarkup(createElement(ChatBubbleBody, {text}));
    assert.doesNotMatch(html, /\]\(|href=/);
  }
});

test("opções explícitas usam três blocos completos, variados e sem preço", async () => {
  const result = await runChatTurn({ mensagem: "me mostra opções de carro econômico", historico: [], stock, readIntent: async () => null, generate: async () => { throw new Error("Busca local"); } });
  assert.equal(result.vehicles.length, 3);
  const rows = result.reply.split("\n").filter(line => line.startsWith("• **["));
  assert.equal(rows.length, 3);
  for (const [index, row] of rows.entries()) {
    assert.ok(row.includes(result.vehicles[index]!.href));
    const prose = row.split(" — ")[1]!;
    assert.ok(prose.length >= 25 && prose.length <= 260);
    assert.ok(prose.split(/(?<=[.!?])\s/).length <= 2);
    assert.doesNotMatch(prose, /R\$|Linhares|cidade de|simulador|parcela|taxa|vale conhecer|equilibrando/i);
  }
  assert.notEqual(rows[0]!.split(" — ")[1]!.split(/\.\s/)[0], rows[1]!.split(" — ")[1]!.split(/\.\s/)[0]);
});

test("nome e prosa são blocos distintos sem bullet ou travessão visíveis", () => {
  const text = "Olha estas opções.\n• **[Honda Civic 2015](/estoque/civic)** — Motor da ficha. Câmbio automático.\n• **[Hyundai HB20 2015](/estoque/hb20)** — Consumo da ficha. Tem ar-condicionado.\n\nOs números variam conforme o uso.";
  const html = renderToStaticMarkup(createElement(ChatBubbleBody, { text }));
  assert.equal((html.match(/data-chat-car-block=""/g) ?? []).length, 2);
  assert.match(html, /data-chat-car-prose/);
  assert.doesNotMatch(html, /•|—|\*\*|data-chat-rank-list/);
  assert.match(html, /font-display/);
  const rank = renderToStaticMarkup(createElement(ChatBubbleBody, { text: "• Civic EXL 2020 — 155 cv\n• Fit 2019 — automático" }));
  assert.match(rank, /data-chat-rank-list/);
});

test("polimento mantém os três blocos longos e o fechamento", async () => {
  const { polishChatReplyWithCards, toChatVehicleCard } = await import("./chat-cards");
  const picks = stock.slice(0, 3);
  const text = "Olha estes três.\n" + picks.map(v => `• **[${v.model}](${toChatVehicleCard(v).href})** — ${"Uma frase concreta da ficha. ".repeat(9)}`).join("\n");
  const polished = polishChatReplyWithCards(text, picks.map(toChatVehicleCard));
  assert.equal((polished.match(/• \*\*\[/g) ?? []).length, 3);
});

test("LLM: cards seguem apenas links reais, sem duplicatas ou blocos excedentes", () => {
  const cards = stock.map(v => ({ ...v }));
  const input = { mensagem: "quero sugestões para a rotina", historico: [], stock };
  const paths = stock.map(v => vehiclePath(v));
  const reply = "Olha estas sugestões.\n" + [2, 0, 3, 1].map(i => `• **[${stock[i]!.model}](${paths[i]})** — Câmbio ${stock[i]!.transmission.toLowerCase()}, pra acompanhar sua rotina.`).join("\n") + `\n• **[Inventado](/estoque/inventado)** — Dado inventado.\n• **[Duplicado](${paths[2]})** — Não repetir esta unidade.`;
  const result = formatChatResult({ reply, vehicles: stock.map(toChatVehicleCard), leadCreated: false, stockHref: null }, input, cards);
  assert.deepEqual(result.vehicles.map(v => v.id), [stock[2]!.id, stock[0]!.id]);
  const rows = result.reply.split("\n").filter(line => line.startsWith("•"));
  assert.equal(rows.length, 2);
  rows.forEach((row, index) => assert.ok(row.includes(result.vehicles[index]!.href)));
  assert.doesNotMatch(result.reply, /Inventado|Duplicado/);
});

test("LLM: protege motor 1.0 e preço, preservando só o carro linkado", () => {
  const v = stock[2]!;
  const reply = `Olha este.\n• **[Mobi](${vehiclePath(v)})** — Tem 74 cv e potência pra estrada. Custa R$ 57.000.`;
  const result = formatChatResult({ reply, vehicles: stock.map(toChatVehicleCard), leadCreated: false, stockHref: null }, { mensagem: "forte e econômico", historico: [], stock }, stock);
  assert.equal(result.vehicles.length, 1);
  assert.equal(result.vehicles[0]!.id, v.id);
  assert.doesNotMatch(result.reply, /\bcv\b|potência|R\$/);
  assert.match(result.reply, /km\/l/);
});

test("um resultado de busca tem bloco e card, sem preço na prosa", async () => {
  const result = await runChatTurn({ mensagem: "automático até 100 mil", historico: [], stock: [stock[0]!], readIntent: async () => null, generate: async () => { throw new Error("Local"); } });
  assert.equal(result.vehicles.length, 1);
  const rows = result.reply.split("\n").filter(line => line.startsWith("•"));
  assert.equal(rows.length, 1);
  assert.doesNotMatch(rows[0]!, /R\$/);
});

test("fechamento usa feminino quando todas as sugestões são motos", () => {
  const bikes = ["Biz 125", "CG 160 Start"].map((model, index) => ({
    ...car(`moto${index}`, "Honda", model, "", 2023, 12000),
    category: "moto" as const,
  }));
  const input = { mensagem: "tem moto?", historico: [], stock: bikes };
  const result = formatChatResult(
    { reply: "Olha estas opções.", vehicles: bikes.map(toChatVehicleCard), leadCreated: false, stockHref: null, meta: { policy: "inventory-search" } },
    input,
    bikes,
  );
  assert.match(result.reply, /Qual delas você quer conhecer melhor\?/);
});

test("acessórios em prosa removem prefixos de categoria, deduplicam e preservam siglas", () => {
  assert.equal(stripAccessoryCategoryPrefix("Conforto: Ar-condicionado"), "Ar-condicionado");
  assert.equal(stripAccessoryCategoryPrefix("segurança: Freios ABS"), "Freios ABS");
  assert.equal(stripAccessoryCategoryPrefix("Outros opcionais: Multimídia"), "Multimídia");
  assert.equal(formatAccessoryForProse("Conforto: Ar-condicionado"), "ar-condicionado");
  assert.equal(formatAccessoryForProse("Segurança: Freios abs"), "freios ABS");
  assert.equal(formatAccessoryForProse("Tecnologia: apple carplay e android auto"), "Apple CarPlay e Android Auto");
  assert.equal(formatAccessoryForProse("Multimídia: Bluetooth e usb"), "Bluetooth e USB");
  assert.equal(formatAccessoryForProse("Performance: Tração 4x4"), "tração 4x4");
  assert.deepEqual(
    cleanChatAccessoriesForProse([
      "Conforto: Ar-condicionado",
      "Ar-condicionado",
      "Aceitamos troca",
      "Conforto: Direção elétrica",
      "Segurança: Freios ABS",
    ], 3),
    ["ar-condicionado", "direção elétrica", "freios ABS"],
  );
  assert.deepEqual(
    cleanChatAccessoriesForProse(["Tecnologia: ISOFIX e gps", "Estética: Faróis de led"], 3),
    ["ISOFIX e GPS", "faróis de LED"],
  );
});

test("acessórios proibidos em prosa (marchas, cv, parcelas/R$) não vazam", () => {
  assert.deepEqual(
    cleanChatAccessoriesForProse([
      "Câmbio automático de 6 marchas",
      "Motor 130 cv",
      "Parcelas de R$ 999",
      "Entrada de 10%",
      "Conforto: Ar-condicionado",
    ], 5),
    ["ar-condicionado"],
  );
  const blocked: ChatVehicleRecord = {
    ...car("b1", "VW", "T-Cross", "Comfortline 1.0 Turbo", 2022, 112900, "Automático"),
    km: 32000,
    accessories: [
      "Câmbio automático de 6 marchas",
      "Motor 130 cv",
      "Parcelas de R$ 999",
      "Conforto: Ar-condicionado digital",
    ],
  };
  const reply = formatChatCarBlocks([blocked], "quero um carro 1.0 turbo");
  assert.doesNotMatch(reply, /6 marchas|130 cv|parcelas?|R\$\s*999|na ficha/i);
  assert.match(reply, /motor 1,0 turbo/i);
  assert.match(reply, /ar digital/i);
});

test("formatChatCarBlocks usa prosa natural de vendedor sem repetir ano, km ou preço do card", () => {
  const suvs: ChatVehicleRecord[] = [
    {
      ...car("s1", "Jeep", "Renegade", "Sport 1.8", 2020, 89900, "Automático"),
      km: 79000,
      accessories: ["Aceitamos troca", "Conforto: Ar-condicionado", "ar-condicionado", "Conforto: Direção elétrica"],
    },
    {
      ...car("s2", "Hyundai", "Creta", "Action 1.6", 2018, 84900, "Automático"),
      km: 70000,
      accessories: ["Segurança: Freios ABS", "Tecnologia: Câmera de ré"],
    },
    {
      ...car("s3", "Nissan", "Kicks", "S 1.6", 2019, 86900, "Automático"),
      km: 78000,
      accessories: ["Interior: Direção elétrica", "Multimídia: Multimídia"],
    },
  ];
  const reply = formatChatCarBlocks(suvs, "quero ver SUVs");
  assert.doesNotMatch(reply, /Conforto:|Segurança:|Tecnologia:|Interior:|Multimídia:/i);
  assert.doesNotMatch(reply, /Aceitamos troca/i);
  assert.doesNotMatch(reply, /A unidade é de|em uma unidade|é uma unidade|na ficha\./i);
  assert.doesNotMatch(reply, /79\.000 km|70\.000 km|78\.000 km|R\$/);
  const introLine = reply.split("\n")[0]!;
  assert.match(introLine, /SUVs automáticos/i);
  const prose = reply.split("\n").filter(line => line.startsWith("•")).map(line => line.split(" — ")[1]!);
  assert.equal(prose.length, 3);
  for (const line of prose) {
    assert.doesNotMatch(line, /\b20(18|19|20)\b/);
    assert.doesNotMatch(line, /desta trio|\btrio\b|rodagem|menor investimento/i);
    assert.doesNotMatch(line, /automátic/i);
  }
  assert.match(reply, /mais nov[oa]/i);
  assert.match(reply, /menos rodad[oa]/i);
  assert.match(reply, /multimídia/i);
});

test("formatChatCarBlocks não inventa equipamentos a partir de termos parecidos", () => {
  const cars: ChatVehicleRecord[] = [
    {
      ...car("e1", "Honda", "Civic", "LXR 2.0", 2015, 74900, "Automático"),
      km: 90000,
      accessories: ["Controle de tração", "Volante em couro", "Partida elétrica"],
    },
    {
      ...car("e2", "Toyota", "Corolla", "XEi 2.0", 2016, 82900, "Automático"),
      km: 85000,
      accessories: ["Ar-condicionado digital"],
    },
  ];
  const reply = formatChatCarBlocks(cars, "quero ver sedãs");
  assert.doesNotMatch(reply, /bancos de couro/i);
  assert.doesNotMatch(reply, /chave presencial/i);
  assert.doesNotMatch(reply, /controle de estabilidade/i);

  const startStopReply = formatChatCarBlocks(
    [
      {
        ...car("e3", "Fiat", "Pulse", "Drive 1.3", 2023, 95900, "Automático"),
        km: 30000,
        accessories: ["Start/Stop", "Partida por botão"],
      },
    ],
    "quero ver carro",
  );
  assert.doesNotMatch(startStopReply, /chave presencial/i);
  assert.match(startStopReply, /start\/stop/i);
  assert.match(startStopReply, /partida por botão/i);
});

test("formatChatCarBlocks não declara líder de porta-malas ou economia quando falta dado de outro carro", () => {
  const cars: ChatVehicleRecord[] = [
    { ...car("d1", "Honda", "Civic", "LXR 2.0", 2015, 74900, "Automático"), km: 90000 },
    { ...car("d2", "MarcaX", "ModeloZ", "1.0", 2018, 69900, "Manual"), km: 50000 },
  ];
  const econReply = formatChatCarBlocks(cars, "quero carro econômico");
  assert.doesNotMatch(econReply, /mais econômico/i);
  const spaceReply = formatChatCarBlocks(cars, "quero porta-malas para família");
  assert.doesNotMatch(spaceReply, /maior porta-malas/i);
});

test("LLM: troca abertura de contagem e faixa de preço não solicitada", () => {
  const picks = stock.slice(0, 2);
  for (const intro of ["Separei 2 ótimas opções.", "Temos duas ótimas opções.", "Equilibrando tudo para você.", "Carros até R$ 100.000."]) {
    const reply = intro + "\n" + picks.map(v => `• **[${v.model}](${vehiclePath(v)})** — Câmbio automático, pra acompanhar sua rotina.`).join("\n");
    const result = formatChatResult({ reply, vehicles: picks.map(toChatVehicleCard), leadCreated: false, stockHref: null }, { mensagem: "quero um carro", historico: [], stock }, picks);
    assert.doesNotMatch(result.reply, /Separei 2|Temos duas ótimas|Equilibrando|R\$/);
    assert.equal((result.reply.match(/• \*\*\[/g) ?? []).length, 2);
  }
});
