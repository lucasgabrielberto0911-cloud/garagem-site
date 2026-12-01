import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUYING_GUIDES } from "./buying-guides";
import {
  ARTICLE_PUBLISHER_LOGO_PATH,
  ARTICLE_PUBLISHER_LOGO_SIZE,
  articleJsonLd,
} from "./seo-article";
import { SEO_GUIDES } from "./seo-guides";
import { site } from "./site";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel: string) => readFileSync(join(srcRoot, rel), "utf8");

test("articleJsonLd emite Article com headline, description, url canônico, pt-BR, author/publisher e mainEntityOfPage sem data inventada", () => {
  const data = articleJsonLd({
    headline: "Documentos para comprar seminovo no ES",
    description:
      "Veja quais documentos preparar e confirme as exigências antes de fechar a compra.",
    path: "guias/documentos-comprar-seminovo-es",
  });

  const expectedUrl = `${site.url}/guias/documentos-comprar-seminovo-es`;
  assert.equal(data["@context"], "https://schema.org");
  assert.equal(data["@type"], "Article");
  assert.equal(data["@id"], `${expectedUrl}#artigo`);
  assert.equal(data.headline, "Documentos para comprar seminovo no ES");
  assert.equal(
    data.description,
    "Veja quais documentos preparar e confirme as exigências antes de fechar a compra.",
  );
  assert.equal(data.url, expectedUrl);
  assert.equal(data.inLanguage, "pt-BR");
  assert.deepEqual(data.mainEntityOfPage, {
    "@type": "WebPage",
    "@id": expectedUrl,
  });
  assert.deepEqual(data.isPartOf, {
    "@id": `${site.url}/#website`,
  });
  assert.deepEqual(data.author, {
    "@type": "Organization",
    "@id": `${site.url}/#loja`,
    name: site.name,
    url: `${site.url}/`,
  });
  assert.deepEqual(data.publisher, {
    "@type": "Organization",
    "@id": `${site.url}/#loja`,
    name: site.name,
    url: `${site.url}/`,
    logo: {
      "@type": "ImageObject",
      url: `${site.url}${ARTICLE_PUBLISHER_LOGO_PATH}`,
      width: ARTICLE_PUBLISHER_LOGO_SIZE,
      height: ARTICLE_PUBLISHER_LOGO_SIZE,
    },
  });
  assert.equal("datePublished" in data, false);
  assert.equal("dateModified" in data, false);
  assert.equal("offers" in data, false);
  assert.equal("review" in data, false);
  assert.equal("aggregateRating" in data, false);
});

test("articleJsonLd só emite datas quando recebe ISO válido e ignora datas inválidas", () => {
  const valid = articleJsonLd({
    headline: "Guia de exemplo",
    description: "Descrição editorial limpa.",
    path: "/guias/exemplo",
    datePublished: "2026-10-15",
    dateModified: "2026-10-20T12:00:00-03:00",
  });
  assert.equal(valid.datePublished, "2026-10-15");
  assert.equal(valid.dateModified, "2026-10-20T12:00:00-03:00");

  const invalid = articleJsonLd({
    headline: "Guia de exemplo",
    description: "Descrição editorial limpa.",
    path: "/guias/exemplo",
    datePublished: "2026-02-31",
    dateModified: "ontem",
  });
  assert.equal("datePublished" in invalid, false);
  assert.equal("dateModified" in invalid, false);
});

test("articleJsonLd nunca inclui parcela, preço em reais nem dados sensíveis", () => {
  const data = articleJsonLd({
    headline: "Guia de compra sem parcela 60x R$ 59.900 AAA-0000",
    description:
      "Confira a documentação oficial antes de assinar. Parcelas a partir de R$ 990 em 48x sem juros. Cliente 000.000.000-00 (00) 90000-0000 teste@example.invalid 9BWZZZ000VT000000 00000000000.",
    path: "/guia/teste-editorial",
  });

  const serialized = JSON.stringify(data);
  assert.doesNotMatch(
    serialized,
    /parcela|60x|48x|R\$\s*\d|AAA-?0000|000\.000\.000-00|90000-0000|example\.invalid|9BWZZZ000VT000000|00000000000/i,
  );
  assert.match(data.description, /Confira a documentação oficial antes de assinar\./);
});

test("todos os guias em /guia/[slug] e /guias/[slug] geram Article fiel sem parcela nem data inventada", () => {
  for (const guide of SEO_GUIDES) {
    const data = articleJsonLd({
      headline: guide.h1,
      description: guide.description,
      path: `/guia/${guide.slug}`,
    });
    assert.equal(data.headline, guide.h1);
    assert.equal(data.description, guide.description);
    assert.equal(data.url, `${site.url}/guia/${guide.slug}`);
    assert.equal(data.publisher.name, site.name);
    assert.equal("datePublished" in data, false);
    assert.doesNotMatch(JSON.stringify(data), /\bparcela\w*\b|R\$\s*\d|\b\d{1,3}x\b/i);
  }

  for (const guide of BUYING_GUIDES) {
    const data = articleJsonLd({
      headline: guide.title,
      description: guide.description,
      path: `/guias/${guide.slug}`,
    });
    assert.equal(data.headline, guide.title);
    assert.equal(data.description, guide.description);
    assert.equal(data.url, `${site.url}/guias/${guide.slug}`);
    assert.equal(data.publisher.name, site.name);
    assert.equal("datePublished" in data, false);
    assert.doesNotMatch(JSON.stringify(data), /\bparcela\w*\b|R\$\s*\d|\b\d{1,3}x\b/i);
  }
});

test("páginas /guia/[slug] e /guias/[slug] emitem Article e preservam Breadcrumb e FAQ", () => {
  const guiaPage = readSrc("app/(site)/guia/[slug]/page.tsx");
  assert.ok(guiaPage.includes("articleJsonLd("));
  assert.ok(guiaPage.includes("breadcrumbJsonLd("));
  assert.ok(guiaPage.includes("faqJsonLd("));

  const guiasPage = readSrc("app/(site)/guias/[slug]/page.tsx");
  assert.ok(guiasPage.includes("articleJsonLd("));
  assert.ok(guiasPage.includes("breadcrumbJsonLd("));
});
