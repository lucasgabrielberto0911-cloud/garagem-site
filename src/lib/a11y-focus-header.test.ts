import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

function listTsxFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listTsxFiles(full, acc);
    else if (entry.name.endsWith(".tsx")) acc.push(full);
  }
  return acc;
}

function relativeLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const [l1, l2] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

test("WCAG 2.4.11: páginas públicas definem scroll-padding coerente com SiteHeader, MobileBottomNav e VehicleMobileBar", () => {
  const css = readSrc("app/globals.css");
  const siteLayout = readSrc("app/(site)/layout.tsx");
  const adminLayout = readSrc("app/admin/layout.tsx");
  const linksLayout = readSrc("app/links/layout.tsx");

  // Escopo isolado em `.site-shell`: não vaza para /admin nem para /links.
  assert.match(siteLayout, /className="[^"]*\bsite-shell\b/);
  assert.doesNotMatch(adminLayout, /\bsite-shell\b/);
  assert.doesNotMatch(linksLayout, /\bsite-shell\b/);

  // Altura do SiteHeader fixo alinhada no mobile (72px + borda + safe-area) e desktop (76px + borda + safe-area).
  assert.match(
    css,
    /--site-header-h:\s*calc\(4\.5rem \+ 2px \+ env\(safe-area-inset-top, 0px\)\);/,
  );
  assert.match(
    css,
    /@media \(min-width: 1024px\)\s*\{\s*:root\s*\{\s*--site-header-h:\s*calc\(4\.75rem \+ 1px \+ env\(safe-area-inset-top, 0px\)\);/,
  );

  // Documento público compensa o header e zera o padding inferior no desktop (barra inferior é lg:hidden).
  assert.match(
    css,
    /html:has\(\.site-shell\)\s*\{\s*scroll-padding-top:\s*calc\(var\(--site-header-h\) \+ 0\.75rem\);\s*scroll-padding-bottom:\s*0;\s*\}/,
  );

  // No celular (<1024px), compensa MobileBottomNav e, na ficha, a VehicleMobileBar (--ficha-sticky-bar).
  const mobileMediaStart = css.indexOf("@media (max-width: 1023px) {\n  html:has(.site-shell)");
  assert.ok(mobileMediaStart >= 0, "bloco mobile de scroll-padding não encontrado");
  const mobileBlock = css.slice(mobileMediaStart, mobileMediaStart + 700);
  assert.match(
    mobileBlock,
    /html:has\(\.site-shell\)\s*\{\s*scroll-padding-bottom:\s*calc\(\s*var\(--site-bottom-nav\) \+ env\(safe-area-inset-bottom, 0px\)\s*\);/,
  );
  assert.match(
    mobileBlock,
    /html:has\(\.site-shell \[data-ficha-page\]\),\s*html:has\(\.site-shell \[data-vehicle-mobile-bar\]\)\s*\{\s*scroll-padding-bottom:\s*calc\(var\(--ficha-sticky-bar\) \+ 0\.75rem\);/,
  );
});

test("chat aberto em tela cheia e teclado virtual (data-chat-keyboard) zeram scroll-padding do documento", () => {
  const css = readSrc("app/globals.css");

  assert.match(
    css,
    /html:has\(\.site-shell \.site-chat\.is-open\)\s*\{\s*scroll-padding-top:\s*0;\s*scroll-padding-bottom:\s*0;\s*\}/,
  );
  assert.match(
    css,
    /html:has\(body\[data-chat-keyboard\] \.site-shell\)\s*\{\s*scroll-padding-top:\s*0;\s*scroll-padding-bottom:\s*0;\s*\}/,
  );
});

test("skip link único respeita safe-area, alvo mínimo de 44px e mantém foco visível em cards com overflow hidden", () => {
  const layout = readSrc("app/(site)/layout.tsx");
  const css = readSrc("app/globals.css");

  // Apenas um skip link para #conteudo, acima do SiteHeader (z-[80]) e com alvo >= 44px.
  const skipMatches = layout.match(/href="#conteudo"/g) ?? [];
  assert.equal(skipMatches.length, 1);
  assert.match(layout, /min-h-11/);
  assert.match(layout, /z-\[80\]/);
  assert.match(layout, /focus:translate-y-\[calc\(1rem\+env\(safe-area-inset-top,0px\)\)\]/);
  assert.match(layout, /focus-visible:outline/);
  assert.match(layout, /<main id="conteudo" tabIndex=\{-1\} className="flex-1 pt-site-header outline-none">/);

  // Anel de foco global preservado em vermelho da marca e não recortado em cards.
  assert.match(css, /:focus-visible\s*\{\s*outline:\s*2px solid #e8181c;\s*outline-offset:\s*3px;\s*\}/);
  assert.match(
    css,
    /\.listing-card \.listing-card-main:focus-visible,\s*\.listing-card \.listing-card-interest a:focus-visible\s*\{\s*outline:\s*2px solid #e8181c;\s*outline-offset:\s*-2px;\s*\}/,
  );
  assert.match(
    css,
    /\.listing-card \.listing-card-interest a\[aria-label\^="Tenho interesse"\]:focus-visible\s*\{\s*outline:\s*2px solid #0d0d0f;\s*outline-offset:\s*-3px;\s*\}/,
  );
});

test("WCAG 2.4.7 e 1.4.11: botão Enviar pedido mantém visual normal/hover e usa anel de foco contrastante sobre ink", () => {
  const form = readSrc("components/site/MissingModelForm.tsx");
  const sectionMatch = form.match(/<section\s+data-missing-model-form=""\s+className="([^"]+)"/);
  assert.ok(sectionMatch, "seção do formulário MissingModelForm não encontrada");
  assert.ok(sectionMatch[1].split(/\s+/).includes("bg-ink"), "formulário deve continuar sobre bg-ink");

  const submitMatch = form.match(
    /<button[\s\S]*?type="submit"[\s\S]*?className="([^"]+)"[\s\S]*?>\s*\{isPending \? "Enviando…" : "Enviar pedido"\}/,
  );
  assert.ok(submitMatch, 'botão submit "Enviar pedido" não encontrado');
  const tokens = submitMatch[1].split(/\s+/);

  // Estado normal e hover preservados sem alteração de cor, tamanho ou layout.
  assert.ok(tokens.includes("bg-brand"));
  assert.ok(tokens.includes("text-cream"));
  assert.ok(tokens.includes("hover:bg-brand/90"));
  assert.ok(tokens.includes("min-h-[48px]"));

  // Foco visível com anel branco de 2px e offset de 2px na cor real do fundo (ink),
  // alinhado ao padrão do botão de envio de SellForm.tsx.
  assert.ok(tokens.includes("focus-visible:outline-none"));
  assert.ok(tokens.includes("focus-visible:ring-2"));
  assert.ok(tokens.includes("focus-visible:ring-white"));
  assert.ok(tokens.includes("focus-visible:ring-offset-2"));
  assert.ok(tokens.includes("focus-visible:ring-offset-ink"));
  assert.ok(
    !tokens.includes("focus-visible:ring-brand"),
    "não usar focus-visible:ring-brand colado em botão bg-brand",
  );

  // Contraste WCAG 2.2 (SC 1.4.11 >= 3:1; referência SC 2.4.13 >= 3:1 e 2px de espessura).
  const ink = "#17171A";
  const white = "#FFFFFF";
  const brand = "#D91519";
  assert.ok(contrastRatio(white, ink) >= 3.0, "anel branco sobre ink deve ter >= 3:1");
  assert.ok(contrastRatio(brand, ink) >= 3.0, "separação ink contra bg-brand deve ter >= 3:1");
});

test("WCAG 2.4.7 e 1.4.11: nenhum botão bg-brand público usa focus-visible:ring-brand sem offset", () => {
  const publicDirs = [
    "components/site",
    "app/(site)",
    "app/(catalog)",
    "app/(vehicle)",
    "app/offline",
    "app/links",
  ];
  const violations: string[] = [];

  for (const relDir of publicDirs) {
    for (const file of listTsxFiles(join(srcRoot, relDir))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g)) {
        const classes = (match[1] ?? match[2] ?? "").split(/\s+/);
        const hasSolidBrandBg = classes.includes("bg-brand") || classes.includes("bg-brand-dark");
        const hasSameColorRing = classes.includes("focus-visible:ring-brand");
        const hasRingOffset = classes.some((token) => /^focus-visible:ring-offset-/.test(token));
        if (hasSolidBrandBg && hasSameColorRing && !hasRingOffset) {
          violations.push(`${file.slice(srcRoot.length + 1)}: ${match[1] ?? match[2]}`);
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});
