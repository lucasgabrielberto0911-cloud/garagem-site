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
