import assert from "node:assert/strict";
import { test } from "node:test";
import { splitReplyForVehicleCards } from "./chat-unified-cards";

const vehicles = [
  { id: "v1", href: "/estoque/nissan-kicks-2020-v1" },
  { id: "v2", href: "/estoque/chevrolet-tracker-2018-v2" },
];

test("extrai intro, explicações por href e fechamento para cards unificados", () => {
  const reply = [
    "Olha o que tenho de SUVs pro seu pedido:",
    "",
    "• **[Nissan Kicks 2020](/estoque/nissan-kicks-2020-v1)** — É a opção mais nova entre os dois. Facilita o trânsito com câmbio automático.",
    "",
    "• **[Chevrolet Tracker 2018](/estoque/chevrolet-tracker-2018-v2)** — Menor rodagem da dupla. Traz bancos de couro e multimídia.",
    "",
    "O consumo é referência do Inmetro e varia conforme o uso.",
  ].join("\n");

  const split = splitReplyForVehicleCards(reply, vehicles);
  assert.equal(split.introText, "Olha o que tenho de SUVs pro seu pedido:");
  assert.equal(
    split.closingText,
    "O consumo é referência do Inmetro e varia conforme o uso.",
  );
  assert.equal(split.streamingCarBlocks, false);
  assert.equal(
    split.explanationsById.v1,
    "É a opção mais nova entre os dois. Facilita o trânsito com câmbio automático.",
  );
  assert.equal(
    split.explanationsById.v2,
    "Menor rodagem da dupla. Traz bancos de couro e multimídia.",
  );
});

test("sem vehicles oculta bullets parciais durante streaming", () => {
  const partial =
    "Olha o que tenho de SUVs:\n\n• **[Nissan Kicks 2020](/estoque/nissan";
  const split = splitReplyForVehicleCards(partial, []);
  assert.equal(split.introText, "Olha o que tenho de SUVs:");
  assert.equal(split.closingText, "");
  assert.equal(split.streamingCarBlocks, true);
  assert.deepEqual(split.explanationsById, {});
});

test("sem vehicles e sem bullets preserva texto integral", () => {
  const plain = "Aceitamos carro ou moto na troca e financiamos em até 60x.";
  const split = splitReplyForVehicleCards(plain, []);
  assert.equal(split.introText, plain);
  assert.equal(split.closingText, "");
  assert.equal(split.streamingCarBlocks, false);
});

test("não usa fallback por ordem quando href não casa (evita explicação no carro errado)", () => {
  const reply = [
    "Opções para você:",
    "• **[Carro A](/estoque/alias-a)** — Explicação A.",
    "• **[Carro B](/estoque/alias-b)** — Explicação B.",
  ].join("\n");
  const split = splitReplyForVehicleCards(reply, vehicles);
  assert.deepEqual(split.explanationsById, {});
  assert.equal(split.introText, reply);
});

test("preserva linha original não casada em closingText sem associar ao carro errado", () => {
  const reply = [
    "Opções para você:",
    "• **[Nissan Kicks 2020](/estoque/nissan-kicks-2020-v1)** — Explicação Kicks.",
    "• **[Carro Outro](/estoque/outro-carro)** — Explicação Outro.",
  ].join("\n");
  const split = splitReplyForVehicleCards(reply, vehicles);
  assert.equal(split.explanationsById.v1, "Explicação Kicks.");
  assert.equal(split.explanationsById.v2, undefined);
  assert.equal(
    split.closingText,
    "• **[Carro Outro](/estoque/outro-carro)** — Explicação Outro.",
  );
});

test("acrescenta segunda explicação quando a mesma URL aparece duas vezes", () => {
  const reply = [
    "Opções para você:",
    "• **[Nissan Kicks 2020](/estoque/nissan-kicks-2020-v1)** — Primeira nota.",
    "• **[Nissan Kicks 2020](/estoque/nissan-kicks-2020-v1)** — Segunda nota.",
  ].join("\n");
  const split = splitReplyForVehicleCards(reply, vehicles);
  assert.equal(split.explanationsById.v1, "Primeira nota. Segunda nota.");
  assert.equal(split.explanationsById.v2, undefined);
  assert.equal(split.closingText, "");
});

test("mantém texto intacto quando há vehicles mas nenhum bullet de carro", () => {
  const reply = "Estas opções atendem ao que você procura.";
  const split = splitReplyForVehicleCards(reply, vehicles);
  assert.equal(split.introText, reply);
  assert.equal(split.closingText, "");
  assert.equal(split.streamingCarBlocks, false);
});
