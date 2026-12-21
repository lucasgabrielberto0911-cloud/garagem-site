import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { Section } from "@/components/site/ui";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

function stripCssComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * Extrai pares `{ selector, body }` de blocos CSS simples (inclusive internos a @media),
 * suficiente para auditar regras de `content-visibility` em `globals.css`.
 */
function extractDeclarationBlocks(css: string) {
  const clean = stripCssComments(css);
  const blocks: Array<{ selector: string; body: string }> = [];
  const regex = /([^{}@]+)\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(clean)) !== null) {
    blocks.push({
      selector: match[1].trim(),
      body: match[2].trim(),
    });
  }
  return blocks;
}

test("CSS de abaixo da dobra: [data-below-fold] declara content-visibility: auto e contain-intrinsic-size", () => {
  const css = readSrc("app/globals.css");
  const blocks = extractDeclarationBlocks(css);

  const baseRule = blocks.find((block) => block.selector === "[data-below-fold]");
  assert.ok(baseRule, "seletor [data-below-fold] deve existir em globals.css");
  assert.match(baseRule.body, /content-visibility:\s*auto\s*;/);
  assert.match(
    baseRule.body,
    /contain-intrinsic-size:\s*1px\s+var\(--below-fold-size,\s*\d+px\)\s*;/,
  );
  assert.match(
    baseRule.body,
    /contain-intrinsic-block-size:\s*auto\s+var\(--below-fold-size,\s*\d+px\)\s*;/,
  );

  const compactRule = blocks.find(
    (block) => block.selector === '[data-below-fold="compact"]',
  );
  const tallRule = blocks.find(
    (block) => block.selector === '[data-below-fold="tall"]',
  );
  assert.ok(compactRule, 'seletor [data-below-fold="compact"] deve existir');
  assert.ok(tallRule, 'seletor [data-below-fold="tall"] deve existir');
  assert.match(compactRule.body, /--below-fold-size:\s*\d+px\s*;/);
  assert.match(tallRule.body, /--below-fold-size:\s*\d+px\s*;/);

  // Impressão / PDF volta para visible para não omitir seções fora da tela.
  assert.match(
    stripCssComments(css),
    /@media\s+print\s*\{\s*\[data-below-fold\]\s*\{\s*content-visibility:\s*visible\s*;\s*\}\s*\}/,
  );
});

test("Proibido aplicar content-visibility em .listing-card / .listing-card-item (subgrid)", () => {
  const css = readSrc("app/globals.css");
  const blocks = extractDeclarationBlocks(css);

  const listingCardBlocks = blocks.filter((block) =>
    /\.listing-card(?:-item|-grid)?\b/.test(block.selector),
  );
  assert.ok(listingCardBlocks.length > 0, "regras de .listing-card devem existir");

  for (const block of listingCardBlocks) {
    assert.doesNotMatch(
      block.body,
      /content-visibility\s*:/,
      `regra "${block.selector}" não pode declarar content-visibility (quebra subgrid)`,
    );
  }

  // Nenhuma regra global genérica recebe content-visibility: só [data-below-fold].
  const contentVisibilityBlocks = blocks.filter((block) =>
    /content-visibility\s*:/.test(block.body),
  );
  assert.ok(contentVisibilityBlocks.length > 0);
  for (const block of contentVisibilityBlocks) {
    assert.equal(
      block.selector,
      "[data-below-fold]",
      `content-visibility deve ficar isolado em [data-below-fold], encontrado em "${block.selector}"`,
    );
  }
});

test("Section só emite data-below-fold quando belowFold é pedido", () => {
  const plain = renderToStaticMarkup(Section({ children: "Topo" }));
  assert.doesNotMatch(plain, /data-below-fold/);

  const defaultBelow = renderToStaticMarkup(
    Section({ belowFold: true, children: "Abaixo" }),
  );
  assert.match(defaultBelow, /<section[^>]*data-below-fold=""/);

  const compactBelow = renderToStaticMarkup(
    Section({ belowFold: "compact", children: "Curto" }),
  );
  assert.match(compactBelow, /<section[^>]*data-below-fold="compact"/);

  const tallBelow = renderToStaticMarkup(
    Section({ belowFold: "tall", children: "Longo" }),
  );
  assert.match(tallBelow, /<section[^>]*data-below-fold="tall"/);
});

test("Home, ficha e rodapé marcam só blocos abaixo da 1ª dobra sem tocar 1ª dobra nem cards", () => {
  const home = readSrc("app/(catalog)/page.tsx");
  const ficha = readSrc("app/(vehicle)/estoque/[id]/page.tsx");
  const footer = readSrc("components/site/SiteFooter.tsx");
  const testimonials = readSrc("components/site/Testimonials.tsx");

  // Home: hero e seção de destaques não têm data-below-fold / belowFold.
  const heroTag = home.match(/<section[^>]*data-home-page=""[^>]*>/)?.[0] ?? "";
  assert.ok(heroTag, "hero da home deve existir");
  assert.doesNotMatch(heroTag, /data-below-fold|belowFold/);

  const highlightsTag = home.match(/<Section[^>]*id="destaques"[^>]*>/)?.[0] ?? "";
  assert.ok(highlightsTag, "seção destaques deve existir");
  assert.doesNotMatch(highlightsTag, /data-below-fold|belowFold/);

  // Home: blocos abaixo da dobra marcados (depoimentos, vender/troca, FAQ, etc.).
  assert.match(home, /\{\/\* 5\. DEPOIMENTOS \*\/\}\s*<Section belowFold="tall"/);
  assert.match(home, /\{\/\* 7\. VENDER OU TROCAR \*\/\}\s*<Section belowFold="compact"/);
  assert.match(home, /\{\/\* 8\. DÚVIDAS \*\/\}\s*<Section belowFold="tall"/);
  assert.match(home, /data-below-fold="compact"[^>]*>\s*<WantedVehicleCta \/>/);

  // Depoimentos não são alterados internamente; o wrapper fica na seção da home.
  assert.doesNotMatch(testimonials, /data-below-fold|content-visibility/);

  // Ficha: carros da mesma faixa e "não encontrou o modelo?" abaixo da dobra; 1ª dobra intacta.
  // Folga interna para sombra/foco compensada por margem negativa equivalente (-mx-2 px-2 pb-2 -mb-2).
  assert.match(
    ficha,
    /<div data-below-fold="tall" className="-mx-2 px-2 pb-2 -mb-2">\s*<Suspense[\s\S]*?<DeferredSimilarVehicles/,
  );
  assert.match(
    ficha,
    /<div\s+data-below-fold="compact"\s+className="-mx-2 px-2 pb-2 -mb-2 \[&_\.text-xs\]:text-sm"\s*>\s*<MissingModelDisclosure>/,
  );
  assert.doesNotMatch(
    ficha.match(/<div[^>]*id="fotos"[^>]*>/)?.[0] ?? "",
    /data-below-fold/,
  );
  assert.doesNotMatch(
    ficha.match(/<aside[^>]*ficha-aside[^>]*>/)?.[0] ?? "",
    /data-below-fold/,
  );

  // Rodapé longo usa data-below-fold.
  assert.match(footer, /<footer\s+data-below-fold="tall"/);

  // Componentes de navegação, barra fixa, galeria e cards nunca usam content-visibility.
  const forbiddenFiles = [
    "components/site/SiteHeader.tsx",
    "components/site/MobileBottomNav.tsx",
    "components/site/VehicleGallery.tsx",
    "components/site/VehicleMobileBar.tsx",
    "components/site/VehicleGrid.tsx",
    "components/site/VehicleCard.tsx",
    "components/site/EstoqueBrowse.tsx",
  ];
  for (const file of forbiddenFiles) {
    const src = readSrc(file);
    assert.doesNotMatch(
      src,
      /data-below-fold|content-visibility/,
      `${file} não pode usar data-below-fold nem content-visibility`,
    );
  }
});
