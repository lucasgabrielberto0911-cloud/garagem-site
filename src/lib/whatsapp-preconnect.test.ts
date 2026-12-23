import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TrackedWhatsAppLink } from "@/components/site/TrackedWhatsAppLink";
import { WhatsAppButton } from "@/components/site/ui";
import {
  preconnectWhatsAppHref,
  resolveWhatsAppPreconnectOrigin,
  whatsappPreconnectHandlers,
  type PreconnectDocument,
  type PreconnectLinkElement,
} from "./whatsapp-preconnect";

function createFakeDocument(initialLinks: PreconnectLinkElement[] = []) {
  const links: PreconnectLinkElement[] = [...initialLinks];
  const doc: PreconnectDocument = {
    head: {
      appendChild(node: PreconnectLinkElement) {
        links.push(node);
        return node;
      },
      querySelector(selector: string) {
        const match = selector.match(
          /^link\[rel="preconnect"\]\[href="([^"]+)"\]$/,
        );
        if (!match) return null;
        return (
          links.find((l) => l.rel === "preconnect" && l.href === match[1]) ??
          null
        );
      },
    },
    createElement(tagName: "link"): PreconnectLinkElement {
      assert.equal(tagName, "link");
      return { rel: "", href: "" };
    },
  };
  return { doc, links };
}

function withGlobalDocument<T>(doc: PreconnectDocument, fn: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    value: doc,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, "document", descriptor);
    } else {
      delete (globalThis as { document?: unknown }).document;
    }
  }
}

function readSrc(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

test("resolveWhatsAppPreconnectOrigin aceita wa.me e hosts oficiais *.whatsapp.com em HTTPS", () => {
  assert.equal(
    resolveWhatsAppPreconnectOrigin(
      "https://wa.me/5527996330706?text=Oi&utm_source=site",
    ),
    "https://wa.me",
  );
  assert.equal(
    resolveWhatsAppPreconnectOrigin(
      "https://api.whatsapp.com/send?phone=5527996330706&text=Oi",
    ),
    "https://api.whatsapp.com",
  );
  assert.equal(
    resolveWhatsAppPreconnectOrigin(
      "https://web.whatsapp.com/send?phone=5527996330706",
    ),
    "https://web.whatsapp.com",
  );
  assert.equal(
    resolveWhatsAppPreconnectOrigin("https://chat.whatsapp.com/abc123"),
    "https://chat.whatsapp.com",
  );
  assert.equal(
    resolveWhatsAppPreconnectOrigin("https://whatsapp.com/channel/123"),
    "https://whatsapp.com",
  );

  // Rejeita HTTP inseguro, caminhos relativos, hosts de terceiros e entradas inválidas
  assert.equal(
    resolveWhatsAppPreconnectOrigin("http://wa.me/5527996330706"),
    null,
  );
  assert.equal(resolveWhatsAppPreconnectOrigin("/atalho/whatsapp"), null);
  assert.equal(resolveWhatsAppPreconnectOrigin("https://example.com"), null);
  assert.equal(resolveWhatsAppPreconnectOrigin("https://evil-wa.me/1"), null);
  assert.equal(
    resolveWhatsAppPreconnectOrigin("https://wa.me.evil.com/1"),
    null,
  );
  assert.equal(resolveWhatsAppPreconnectOrigin("javascript:alert(1)"), null);
  assert.equal(resolveWhatsAppPreconnectOrigin(""), null);
  assert.equal(resolveWhatsAppPreconnectOrigin(null), null);
  assert.equal(resolveWhatsAppPreconnectOrigin(undefined), null);
});

test("preconnectWhatsAppHref injeta <link rel=preconnect> uma única vez por origem e nunca duplica", () => {
  // SSR / sem document não falha
  assert.equal(
    preconnectWhatsAppHref("https://wa.me/5527996330706", undefined),
    false,
  );

  const { doc, links } = createFakeDocument();

  // Primeira chamada injeta o <link>
  assert.equal(
    preconnectWhatsAppHref(
      "https://wa.me/5527996330706?text=Oi&utm_source=site",
      doc,
    ),
    true,
  );
  assert.deepEqual(links, [{ rel: "preconnect", href: "https://wa.me" }]);

  // Segunda chamada para a mesma origem (mesmo com outro caminho/query) não duplica
  assert.equal(
    preconnectWhatsAppHref(
      "https://wa.me/5527996330706?text=Outro&utm_medium=ficha",
      doc,
    ),
    false,
  );
  assert.equal(links.length, 1);

  // Outro host real do WhatsApp gera seu próprio preconnect, também uma vez só
  assert.equal(
    preconnectWhatsAppHref(
      "https://api.whatsapp.com/send?phone=5527996330706",
      doc,
    ),
    true,
  );
  assert.equal(
    preconnectWhatsAppHref(
      "https://api.whatsapp.com/send?phone=5527999999999",
      doc,
    ),
    false,
  );
  assert.deepEqual(links, [
    { rel: "preconnect", href: "https://wa.me" },
    { rel: "preconnect", href: "https://api.whatsapp.com" },
  ]);

  // URL não-WhatsApp não injeta nada
  assert.equal(preconnectWhatsAppHref("https://suagaragem.net/estoque", doc), false);
  assert.equal(links.length, 2);
});

test("preconnectWhatsAppHref respeita <link rel=preconnect> já existente no <head>", () => {
  const { doc, links } = createFakeDocument([
    { rel: "preconnect", href: "https://wa.me" },
  ]);

  assert.equal(preconnectWhatsAppHref("https://wa.me/5527996330706", doc), false);
  assert.equal(links.length, 1);

  const withSlash = createFakeDocument([
    { rel: "preconnect", href: "https://api.whatsapp.com/" },
  ]);
  assert.equal(
    preconnectWhatsAppHref(
      "https://api.whatsapp.com/send?phone=5527996330706",
      withSlash.doc,
    ),
    false,
  );
  assert.equal(withSlash.links.length, 1);
});

test("whatsappPreconnectHandlers dispara na primeira interação (pointer, toque, hover, foco) e não na criação", () => {
  const events = [
    "onPointerDown",
    "onTouchStart",
    "onMouseEnter",
    "onFocus",
  ] as const;

  for (const eventName of events) {
    const { doc, links } = createFakeDocument();
    withGlobalDocument(doc, () => {
      const handlers = whatsappPreconnectHandlers(
        "https://wa.me/5527996330706?text=Oi",
      );
      // Apenas criar os handlers (montagem/render) não dispara preconnect
      assert.equal(links.length, 0, `montagem não deve preconnectar (${eventName})`);

      // Primeira interação dispara
      handlers[eventName]();
      assert.deepEqual(
        links,
        [{ rel: "preconnect", href: "https://wa.me" }],
        `${eventName} deve injetar preconnect`,
      );

      // Segunda interação (mesmo evento e os demais) não duplica
      handlers[eventName]();
      handlers.onPointerDown();
      handlers.onTouchStart();
      handlers.onMouseEnter();
      handlers.onFocus();
      assert.equal(links.length, 1, `não deve duplicar após ${eventName}`);
    });
  }

  // Se o <a> já estiver no DOM com outro host real do WhatsApp em currentTarget.href, usa essa origem
  const { doc, links } = createFakeDocument();
  withGlobalDocument(doc, () => {
    const handlers = whatsappPreconnectHandlers("https://wa.me/5527996330706");
    handlers.onMouseEnter({
      currentTarget: {
        href: "https://api.whatsapp.com/send?phone=5527996330706",
      },
    });
    assert.deepEqual(links, [
      { rel: "preconnect", href: "https://api.whatsapp.com" },
    ]);
  });
});

test("TrackedWhatsAppLink e WhatsAppButton não disparam preconnect na montagem/renderização", () => {
  const { doc, links } = createFakeDocument();
  withGlobalDocument(doc, () => {
    const trackedHtml = renderToStaticMarkup(
      createElement(
        TrackedWhatsAppLink,
        {
          href: "https://wa.me/5527996330706?text=Oi",
          trackingLabel: "ficha",
        },
        "Falar no WhatsApp",
      ),
    );
    const buttonHtml = renderToStaticMarkup(
      createElement(WhatsAppButton, { trackingLabel: "home" }, "Falar no WhatsApp"),
    );

    assert.equal(links.length, 0, "montagem/SSR não deve injetar preconnect");
    assert.doesNotMatch(trackedHtml, /rel="preconnect"/i);
    assert.doesNotMatch(buttonHtml, /rel="preconnect"/i);
  });
});

test("preconnect do WhatsApp não entra nos layouts e cobre os wrappers de CTA sem alterar VehicleQuickActions", () => {
  const rootLayout = readSrc("app/layout.tsx");
  const siteLayout = readSrc("app/(site)/layout.tsx");
  const catalogLayout = readSrc("app/(catalog)/layout.tsx");
  const siteShell = readSrc("components/site/SiteShell.tsx");

  for (const layout of [rootLayout, siteLayout, catalogLayout, siteShell]) {
    assert.doesNotMatch(layout, /preconnect.*(wa\.me|whatsapp)/i);
    assert.doesNotMatch(layout, /whatsapp-preconnect/);
  }

  const wrappers = [
    "components/site/TrackedWhatsAppLink.tsx",
    "components/site/VehicleMobileBar.tsx",
    "components/site/MobileBottomNav.tsx",
    "components/site/SiteHeader.tsx",
    "components/site/WhatsAppFloat.tsx",
    "components/site/WantedVehicleCta.tsx",
    "components/site/VehicleCardWhatsApp.tsx",
    "components/site/SiteChat.tsx",
  ];
  for (const rel of wrappers) {
    const src = readSrc(rel);
    assert.match(src, /whatsappPreconnectHandlers/, `${rel} deve usar whatsappPreconnectHandlers`);
  }

  // VehicleQuickActions continua herdando pelo TrackedWhatsAppLink sem precisar duplicar
  const quickActions = readSrc("components/site/VehicleQuickActions.tsx");
  assert.match(quickActions, /<TrackedWhatsAppLink\b/);
});
