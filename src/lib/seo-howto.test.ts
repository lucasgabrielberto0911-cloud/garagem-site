import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  COMO_FUNCIONA_HOWTO_DESCRIPTION,
  COMO_FUNCIONA_HOWTO_NAME,
  COMO_FUNCIONA_PATH,
  COMO_FUNCIONA_STEPS,
  comoFuncionaHowToJsonLd,
  howToJsonLd,
} from "./seo-howto";
import { site } from "./site";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel: string) => readFileSync(join(srcRoot, rel), "utf8");

test("comoFuncionaHowToJsonLd emite os 5 passos visíveis na ordem exata com âncoras", () => {
  const data = comoFuncionaHowToJsonLd();
  const expectedUrl = `${site.url}${COMO_FUNCIONA_PATH}`;

  assert.equal(data["@context"], "https://schema.org");
  assert.equal(data["@type"], "HowTo");
  assert.equal(data["@id"], `${expectedUrl}#como-funciona`);
  assert.equal(data.name, COMO_FUNCIONA_HOWTO_NAME);
  assert.equal(data.description, COMO_FUNCIONA_HOWTO_DESCRIPTION);
  assert.equal(data.url, expectedUrl);
  assert.equal(data.inLanguage, "pt-BR");
  assert.deepEqual(data.mainEntityOfPage, {
    "@type": "WebPage",
    "@id": expectedUrl,
  });
  assert.deepEqual(data.isPartOf, {
    "@id": `${site.url}/#website`,
  });

  assert.equal(data.step.length, COMO_FUNCIONA_STEPS.length);
  assert.equal(data.step.length, 5);
  assert.deepEqual(
    data.step.map((step) => step.position),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    data.step.map((step) => step.name),
    [
      "Vistoria e procedência",
      "Preparação do carro",
      "Vídeo detalhado e atendimento no WhatsApp",
      "Documentação para transferência",
      "Entrega combinada",
    ],
  );

  COMO_FUNCIONA_STEPS.forEach((visibleStep, index) => {
    const schemaStep = data.step[index];
    assert.ok(schemaStep);
    assert.equal(schemaStep["@type"], "HowToStep");
    assert.equal(schemaStep.position, index + 1);
    assert.equal(schemaStep.name, visibleStep.title);
    assert.equal(schemaStep.text, visibleStep.text);
    assert.equal(schemaStep.url, `${expectedUrl}#${visibleStep.id}`);
  });

  const serialized = JSON.stringify(data);
  assert.doesNotMatch(serialized, /\bparcela\w*\b|R\$\s*\d|\bsimul\w*\b/i);
  assert.equal("review" in data, false);
  assert.equal("aggregateRating" in data, false);
});

test("howToJsonLd mantém a ordem dos passos, ignora entradas vazias e retorna null sem passos válidos", () => {
  const data = howToJsonLd({
    name: "  Como funciona  ",
    description: "  Descrição  do processo  ",
    path: "como-funciona",
    steps: [
      { id: "#primeiro", name: "  Passo A ", text: " Texto A " },
      { name: "   ", text: "Sem título" },
      { name: "Sem texto", text: "   " },
      { id: "segundo", name: "Passo B", text: "Texto B" },
      { name: "Passo C", text: "Texto C" },
    ],
  });

  assert.ok(data);
  assert.equal(data.name, "Como funciona");
  assert.equal(data.description, "Descrição do processo");
  assert.equal(data.url, `${site.url}/como-funciona`);
  assert.deepEqual(data.step, [
    {
      "@type": "HowToStep",
      position: 1,
      name: "Passo A",
      text: "Texto A",
      url: `${site.url}/como-funciona#primeiro`,
    },
    {
      "@type": "HowToStep",
      position: 2,
      name: "Passo B",
      text: "Texto B",
      url: `${site.url}/como-funciona#segundo`,
    },
    {
      "@type": "HowToStep",
      position: 3,
      name: "Passo C",
      text: "Texto C",
    },
  ]);

  assert.equal(
    howToJsonLd({
      name: "Sem passos",
      description: "Nenhum passo válido",
      path: "/como-funciona",
      steps: [],
    }),
    null,
  );
  assert.equal(
    howToJsonLd({
      name: "   ",
      description: "Sem título",
      path: "/como-funciona",
      steps: [{ name: "Passo 1", text: "Texto 1" }],
    }),
    null,
  );
});

test("página /como-funciona usa os mesmos passos visíveis no HTML e no HowTo e mantém Breadcrumb", () => {
  const pageSrc = readSrc("app/(site)/como-funciona/page.tsx");
  assert.ok(pageSrc.includes("COMO_FUNCIONA_STEPS"));
  assert.ok(pageSrc.includes("comoFuncionaHowToJsonLd()"));
  assert.ok(pageSrc.includes("breadcrumbJsonLd("));
  assert.ok(pageSrc.includes("id={id}"));
});
