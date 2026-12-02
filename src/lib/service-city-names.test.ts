import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { SERVICE_CITIES } from "./service-cities";
import { SERVICE_CITY_NAMES, serviceCityName } from "./service-city-names";
import { WHATSAPP_MESSAGES } from "./site";
import { pageWhatsAppHref, pageWhatsAppMessage } from "./whatsapp-cta";

const SRC_ROOT = path.resolve(import.meta.dirname, "..");

function resolveLocalImport(fromFile: string, specifier: string): string | null {
  let base: string | null = null;
  if (specifier.startsWith("@/")) {
    base = path.join(SRC_ROOT, specifier.slice(2));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  }
  if (!base) return null;

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function collectStaticImportGraph(entryFile: string): Set<string> {
  const visited = new Set<string>();
  const stack = [path.resolve(entryFile)];
  // Captura `import ... from "..."` e `export ... from "..."` (ignorando `import type`).
  const importPattern = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[\s\S]*?\bfrom\s+["']([^"']+)["']/g;

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);

    const source = fs.readFileSync(current, "utf8");
    for (const match of source.matchAll(importPattern)) {
      const resolved = resolveLocalImport(current, match[1]);
      if (resolved && !visited.has(resolved)) {
        stack.push(resolved);
      }
    }
  }
  return visited;
}

test("índice de nomes das cidades espelha SERVICE_CITIES um a um, sem divergência", () => {
  assert.equal(SERVICE_CITY_NAMES.length, SERVICE_CITIES.length);

  const expected = SERVICE_CITIES.map(({ slug, name }) => ({ slug, name }));
  const actual = SERVICE_CITY_NAMES.map(({ slug, name }) => ({ slug, name }));
  assert.deepEqual(actual, expected);

  const uniqueSlugs = new Set(SERVICE_CITY_NAMES.map((city) => city.slug));
  assert.equal(uniqueSlugs.size, SERVICE_CITY_NAMES.length);

  for (const city of SERVICE_CITIES) {
    assert.equal(
      serviceCityName(city.slug),
      city.name,
      `slug ${city.slug} deve resolver para ${city.name}`,
    );
  }

  assert.equal(serviceCityName("inexistente"), null);
  assert.equal(serviceCityName(""), null);
});

test("mensagem de WhatsApp de cada página de cidade preserva o texto exato e a campanha cidade", () => {
  for (const city of SERVICE_CITIES) {
    const pathname = `/seminovos/${city.slug}`;
    assert.equal(
      pageWhatsAppMessage(null, pathname),
      `Oi! Vi a página de seminovos em ${city.name} no site da Garagem e quero ver opções no estoque.`,
    );
    const href = pageWhatsAppHref({ pathname, vehicle: null });
    assert.match(href, /utm_campaign=cidade/);
  }

  assert.equal(
    pageWhatsAppMessage(null, "/seminovos/aracruz?utm_source=teste"),
    "Oi! Vi a página de seminovos em Aracruz no site da Garagem e quero ver opções no estoque.",
  );
  assert.equal(
    pageWhatsAppMessage(null, "/seminovos/inexistente"),
    WHATSAPP_MESSAGES.general,
  );
});

test("cadeia de cliente do WhatsApp (header/float) nunca importa o texto longo de service-cities.ts", () => {
  const forbidden = path.join(SRC_ROOT, "lib", "service-cities.ts");
  const indexFile = path.join(SRC_ROOT, "lib", "service-city-names.ts");

  const entries = [
    path.join(SRC_ROOT, "components", "site", "usePageWhatsAppHref.ts"),
    path.join(SRC_ROOT, "lib", "whatsapp-cta.ts"),
  ];

  for (const entry of entries) {
    const graph = collectStaticImportGraph(entry);
    assert.equal(
      graph.has(forbidden),
      false,
      `${path.relative(SRC_ROOT, entry)} não pode importar service-cities.ts`,
    );
    assert.equal(
      graph.has(indexFile),
      true,
      `${path.relative(SRC_ROOT, entry)} deve usar o índice leve service-city-names.ts`,
    );
  }

  // O índice leve deve permanecer autossuficiente (sem imports).
  const indexGraph = collectStaticImportGraph(indexFile);
  assert.deepEqual([...indexGraph], [indexFile]);
});
