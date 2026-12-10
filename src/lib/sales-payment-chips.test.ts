import test from "node:test";
import assert from "node:assert/strict";
import {
  matchesSalePaymentFilter,
  parseSalePaymentChips,
} from "./sales-payment-chips";

test("parseSalePaymentChips: gera chips curtos em sentence case para pagamento combinado longo", () => {
  const raw =
    "Troca Honda Biz 125 25/26 (R$ 12.000,00) + Financiamento Banco Pan 60x de R$ 1.490,00 entrada R$ 18.000,00 (R$ 68.900,00) + À vista/PIX (R$ 38.000,00)";
  const parsed = parseSalePaymentChips(raw);

  assert.equal(parsed.chips.length, 3);
  assert.equal(parsed.visibleChips.length, 3);
  assert.equal(parsed.overflowCount, 0);
  assert.equal(parsed.hasExpandableDetails, true);
  assert.deepEqual(
    parsed.visibleChips.map((c) => c.chipText),
    [
      "Troca · R$ 12.000",
      "Financiamento · R$ 68.900",
      "PIX/À vista · R$ 38.000",
    ],
  );
});

test("parseSalePaymentChips: limita a 3 chips visíveis e calcula +N no overflow", () => {
  const raw =
    "Troca Fiat Argo (R$ 42.000,00) + Financiamento Santander 60x (R$ 47.500,00) + Promissória (R$ 4.000,00) + Cartão 6x (R$ 3.000,00)";
  const parsed = parseSalePaymentChips(raw);

  assert.equal(parsed.chips.length, 4);
  assert.equal(parsed.visibleChips.length, 3);
  assert.equal(parsed.overflowCount, 1);
  assert.equal(parsed.hasExpandableDetails, true);
  assert.equal(parsed.chips[2].chipText, "Promissória · R$ 4.000");
  assert.equal(parsed.chips[3].chipText, "Cartão · R$ 3.000");
});

test("parseSalePaymentChips: trata formas simples sem detalhes extras", () => {
  const pix = parseSalePaymentChips("À vista (Pix/dinheiro)");
  assert.equal(pix.visibleChips[0].chipText, "PIX/À vista");
  assert.equal(pix.hasExpandableDetails, false);

  const trocaValor = parseSalePaymentChips("Troca + valor");
  assert.equal(trocaValor.chips.length, 1);
  assert.equal(trocaValor.visibleChips[0].chipText, "Troca + valor");

  const carta = parseSalePaymentChips("Carta de crédito (R$ 45.000,00)");
  assert.equal(carta.visibleChips[0].chipText, "Carta de crédito · R$ 45.000");
  assert.equal(carta.hasExpandableDetails, false);
});

test("matchesSalePaymentFilter: casa pagamentos simples e combinados", () => {
  const combined =
    "Carta de crédito (R$ 45.000,00) + Financiamento Banco Pan 48x (R$ 30.000,00)";
  assert.equal(matchesSalePaymentFilter(combined, "Carta de crédito"), true);
  assert.equal(matchesSalePaymentFilter(combined, "Financiamento"), true);
  assert.equal(matchesSalePaymentFilter(combined, "Consórcio"), false);
  assert.equal(matchesSalePaymentFilter("Pix", "À vista (Pix/dinheiro)"), true);
});
