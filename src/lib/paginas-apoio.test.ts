import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { SECONDARY_LINKS, SERVICES } from "./site";
import { soldFichaNavLinks } from "./sold-ficha-nav";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("links secundários trazem as páginas de apoio e o topo (desktop) não muda", async () => {
  const hrefs: string[] = SECONDARY_LINKS.map((l) => l.href);
  for (const h of ["/vendidos", "/como-funciona", "/financiamento"]) assert.ok(hrefs.includes(h), h);
  const labels: Record<string, string> = Object.fromEntries(SECONDARY_LINKS.map((l) => [l.href, l.label]));
  assert.equal(labels["/vendidos"], "Vendidos e entregas");
  const { DESKTOP_NAV_LINKS } = await import("./site");
  for (const h of ["/vendidos", "/como-funciona", "/financiamento"])
    assert.ok(!DESKTOP_NAV_LINKS.some((l) => l.href === h), `${h} fora do topo`);
});

test("serviço Financiamento aponta para /financiamento e Troca para /troca", () => {
  assert.equal(SERVICES.find((s) => s.label === "Financiamento")?.href, "/financiamento");
  assert.equal(SERVICES.find((s) => s.label === "Troca")?.href, "/troca");
});

test("sitemap lista as três rotas novas", () => {
  const src = read("src/app/sitemap.ts");
  for (const p of ["/vendidos", "/como-funciona", "/financiamento"]) assert.ok(src.includes(`path: "${p}"`), p);
});

test("subdomínios redirecionam permanente na borda (vercel.json) e no Next", () => {
  const vercel = JSON.parse(read("vercel.json")) as {
    redirects: { source: string; has?: { value: string }[]; destination: string; permanent?: boolean }[];
  };
  for (const sub of ["vendidos", "vender", "links"]) {
    const rule = vercel.redirects.find((r) => r.has?.some((h) => h.value === `${sub}.suagaragem.net`));
    assert.ok(rule, sub);
    assert.equal(rule.destination, `https://www.suagaragem.net/${sub}`);
    assert.equal(rule.permanent, true);
  }
  const next = read("next.config.mjs");
  assert.ok(next.includes('["vendidos", "vender", "links"]'));
});

test("trust anchors redirecionam 301 em vercel.json e next.config.mjs, /privacidade anuncia Link e (site)/loading.tsx não existe", () => {
  const vercel = JSON.parse(read("vercel.json")) as {
    redirects: { source: string; destination: string; statusCode?: number }[];
  };
  const next = read("next.config.mjs");
  for (const [source, destination] of [
    ["/about", "/sobre"],
    ["/contact", "/contato"],
    ["/privacy", "/privacidade"],
  ] as const) {
    for (const candidate of [source, `${source}/`]) {
      const rule = vercel.redirects.find((r) => r.source === candidate);
      assert.ok(rule, `vercel.json sem ${candidate}`);
      assert.equal(rule.destination, destination);
      assert.equal(rule.statusCode, 301);
    }
    assert.ok(next.includes(`["${source}", "${destination}"]`), `next.config.mjs sem ${source}`);
  }
  assert.match(next, /"\/privacidade"/);
  assert.equal(existsSync(new URL("../../src/app/(site)/loading.tsx", import.meta.url)), false);
});

test("páginas de apoio usam ISR de 1 h, metadata e breadcrumb", () => {
  for (const [dir, path] of [["como-funciona", "/como-funciona"], ["financiamento", "/financiamento"]]) {
    const src = read(`src/app/(site)/${dir}/page.tsx`);
    assert.match(src, /export const revalidate = 3600/);
    assert.ok(src.includes(`path: "${path}"`));
    assert.ok(src.includes("breadcrumbJsonLd"));
    assert.ok(!src.includes('"use client"'));
  }
});

test("ficha vendida: links de marca, categoria e /vendidos, sem preço", () => {
  const car = soldFichaNavLinks({ brand: "Honda", category: "carro" });
  assert.deepEqual(car.map((l) => l.href), ["/estoque?brand=Honda", "/estoque", "/vendidos"]);
  assert.equal(car[2].label, "Ver entregas e histórico da loja");
  const moto = soldFichaNavLinks({ brand: "Yamaha Motor", category: "moto" });
  assert.deepEqual(moto.map((l) => l.href), [
    "/estoque?brand=Yamaha+Motor&category=moto",
    "/estoque?category=moto",
    "/vendidos",
  ]);
  for (const l of [...car, ...moto]) assert.ok(!/preco|price|R\$|\d{2}\.\d{3}/i.test(l.href + l.label));
});

test("financiamento tem atalhos de intenção, praças de SEO local e sem simular, simulador ou parcela", () => {
  const fin = read("src/app/(site)/financiamento/page.tsx");
  for (const t of [
    "WHATSAPP_MESSAGES.finance",
    "WHATSAPP_MESSAGES.sell",
    'href="/vender"',
    "Falar sobre financiamento no WhatsApp",
    "Quero avaliar meu usado na troca",
    "Financiamento de seminovos em Linhares, Aracruz e Grande Vitória",
    "Atendemos Linhares, Aracruz e Grande Vitória",
    "Combinamos o atendimento pelo WhatsApp",
  ])
    assert.ok(fin.includes(t), t);
  assert.doesNotMatch(
    fin,
    /\bsimul\w*\b|\bparcelas?\b|R\$\s*\d|loja física|loja digital|pontos de venda|hora marcada/i,
  );
  const how = read("src/app/(site)/como-funciona/page.tsx");
  for (const h of ["/estoque", "/financiamento", "/vendidos", "/guias"]) assert.ok(how.includes(`href: "${h}"`), h);

  for (const pagePath of [
    "src/app/(site)/como-funciona/page.tsx",
    "src/app/(site)/faq/page.tsx",
    "src/app/(site)/privacidade/page.tsx",
    "src/app/(site)/contato/page.tsx",
  ]) {
    assert.doesNotMatch(read(pagePath), /\bsimul\w*\b/i, pagePath);
  }
});
