import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

test("WCAG 2.4.11: páginas públicas definem scroll-padding coerente com SiteHeader, MobileBottomNav e VehicleMobileBar", () => {
  const css = readSrc("app/globals.css");
  const siteLayout = readSrc("components/site/SiteShell.tsx");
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
  const layout = readSrc("components/site/SiteShell.tsx");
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
