import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VehicleNextSteps } from "@/components/site/VehicleNextSteps";

test("VehicleNextSteps exibe 3 passos apenas para veículo disponível", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleNextSteps, { status: "disponivel" }),
  );
  assert.match(html, /data-next-steps=""/);
  assert.match(html, /Próximos passos/);
  assert.match(html, /Peça o vídeo no WhatsApp/);
  assert.match(html, /Avalie troca ou financiamento/);
  assert.match(html, /Combine visita ou entrega/);
  assert.equal((html.match(/<li\b/g) ?? []).length, 3);
  assert.match(html, /bg-ink/);
  assert.match(html, /border-white\/15/);
  assert.match(html, /text-cream/);
  assert.match(html, /text-muted/);
  assert.match(html, /text-brand-light/);
});

test("VehicleNextSteps fica oculto em vendido, aguardando entrega, reservado ou ausente", () => {
  for (const status of [
    "vendido",
    "aguardando_entrega",
    "reservado",
    "repasse",
    "",
    null,
    undefined,
  ]) {
    const html = renderToStaticMarkup(
      createElement(VehicleNextSteps, { status }),
    );
    assert.equal(html, "", `status=${String(status)}`);
  }
});

test("VehicleNextSteps não usa termos proibidos, hex solto nem sticky", () => {
  const html = renderToStaticMarkup(
    createElement(VehicleNextSteps, { status: "disponivel" }),
  );
  const src = readFileSync("src/components/site/VehicleNextSteps.tsx", "utf8");

  for (const forbidden of [
    /loja\s+f[ií]sica/i,
    /loja\s+digital/i,
    /hora\s+marcada/i,
    /parcela/i,
    /simular|simula[cç][aã]o|simulador/i,
    /\bfipe\b/i,
    /sua\s+garagem/i,
    /consignado/i,
    /R\$\s*\d/,
  ]) {
    assert.doesNotMatch(html, forbidden);
  }
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(src, /\bsticky\b/);
  assert.doesNotMatch(src, /\btext-xs\b/);
});

test("ficha integra VehicleNextSteps sem sticky e somente fora de vendido/aguardando entrega", () => {
  const page = readFileSync("src/app/(vehicle)/estoque/[id]/page.tsx", "utf8");
  const asideTag = page.slice(
    page.indexOf("<aside"),
    page.indexOf(">", page.indexOf("<aside")),
  );
  assert.doesNotMatch(asideTag, /sticky/);
  assert.match(page, /!soldOrAwaiting && vehicle\.status === "disponivel" \? \(\s*<VehicleNextSteps/);
  assert.ok(
    page.indexOf("<VehicleNextSteps") < page.indexOf("<VehicleConditions"),
  );
});
