import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { VehicleMobileSummary } from "@/components/site/VehicleMobileDossier";
import { VehicleTrustNotes } from "@/components/site/VehicleTrustNotes";

test("faixa de confiança cita financiamento em até 60x sem valor de parcela", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleTrustNotes, { warranty: null }),
  );
  assert.match(html, /Financiamos em até 60x/);
  assert.doesNotMatch(html, /parcela/i);
  assert.doesNotMatch(html, /R\$\s*\d/);
});

test("resumo mobile da ficha mostra 60x abaixo do preço quando o carro está à venda", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleMobileSummary, {
      title: "Honda CG",
      price: 15900,
      sold: false,
      facts: [],
      warranty: null,
    }),
  );
  assert.match(html, /Financiamos em até 60x/);
  assert.doesNotMatch(html, /parcela/i);
  const sold = renderToStaticMarkup(
    createElement(VehicleMobileSummary, {
      title: "Honda CG",
      price: 15900,
      sold: true,
      facts: [],
      warranty: null,
    }),
  );
  assert.doesNotMatch(sold, /Financiamos em até 60x/);
});

test("Financiamos em até 60x não fica na 3ª posição li (ocultada no mobile pelo globals.css)", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleTrustNotes, { warranty: null }),
  );
  const items = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[0]);
  assert.equal(items.length, 4);
  assert.match(items[2], /Linhares\/ES/);
  assert.match(items[2], /lg:order-4/);
  assert.match(items[3], /Financiamos em até 60x/);
  assert.match(items[3], /lg:order-3/);
});

test("veículo elétrico mostra garantia do conjunto elétrico e 60x sem motor e câmbio", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleTrustNotes, { warranty: null, electric: true }),
  );
  assert.match(html, /Garantia de 3 meses \(conjunto elétrico\)/);
  assert.match(html, /Financiamos em até 60x/);
  assert.doesNotMatch(html, /motor e câmbio/i);
  assert.doesNotMatch(html, /parcela/i);
});
