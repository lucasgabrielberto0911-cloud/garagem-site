import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { AeoDirectAnswer } from "@/components/site/AeoDirectAnswer";
import {
  buildVehicleMarkdown,
  type VehicleMarkdownInput,
} from "@/lib/vehicle-markdown";

const readSrc = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8");

const FORBIDDEN_PUBLIC_TERMS =
  /placa|chassis?|renavam|\bcpf\b|\bfipe\b|\bparcel\w*\b|consignad\w*|consigna[cç][aã]o|loja f[ií]sica|loja digital|pontos de venda|hora marcada/i;

function assertBrandRule(text: string) {
  const withoutAllowedHandles = text
    .replaceAll("https://www.suagaragem.net", "")
    .replaceAll("suagaragem.net", "")
    .replaceAll("suagaragem2@gmail.com", "")
    .replaceAll("instagram.com/suagaragem1", "");
  assert.doesNotMatch(withoutAllowedHandles, /sua\s+garagem/i);
}

const baseAvailable: VehicleMarkdownInput & { locationCity?: string } = {
  id: "cmtmd00000000000000000001",
  category: "carro",
  brand: "Hyundai",
  model: "HB20",
  version: "Evolution 1.0",
  year: 2021,
  yearModel: 2022,
  km: 42500,
  price: 68900,
  fuel: "Flex",
  transmission: "CVT",
  color: "Branco",
  engine: "1.0 Turbo 120 cv 6 marchas",
  doors: 4,
  warranty: "6 meses motor e câmbio",
  accessories: ["Ar-condicionado", "Multimídia", "ar-condicionado", "Câmera de ré"],
  hasSpareKey: true,
  hasManual: true,
  hasVideo: true,
  description: "Veículo bem conservado. Aceitamos troca.",
  status: "disponivel",
  historical: false,
  locationCity: "serra",
};

test("buildVehicleMarkdown gera ficha completa para veículo disponível sem locationCity", () => {
  const md = buildVehicleMarkdown(baseAvailable);

  assert.match(md, /^# Hyundai HB20 Evolution 1\.0 2022$/m);
  assert.match(md, /- Status: Disponível/);
  assert.match(md, /- Preço: R\$\s?68\.900/);
  assert.match(md, /- Ano: 2021\/2022/);
  assert.match(md, /- Quilometragem: 42\.500 km/);
  assert.match(md, /- Câmbio: Automático/);
  assert.match(md, /- Combustível: Flex/);
  assert.match(md, /- Cor: Branco/);
  assert.match(md, /- Carroceria: Hatch/);
  assert.match(md, /- Motor: 1\.0 Turbo$/m);
  assert.match(md, /- Portas: 4/);
  assert.match(md, /- Garantia: Garantia deste veículo: 6 meses motor e câmbio/);
  assert.match(md, /- Chave reserva: Sim/);
  assert.match(md, /- Manual do proprietário: Sim/);
  assert.match(md, /- Vídeo: Disponível sob pedido pelo WhatsApp/);
  assert.match(md, /## Opcionais/);
  assert.equal((md.match(/- Ar-condicionado/gi) ?? []).length, 1);
  assert.match(md, /- Multimídia/);
  assert.match(md, /- Câmera de ré/);
  assert.match(md, /Veículo bem conservado\. Aceitamos troca\./);
  assert.match(md, /https:\/\/www\.suagaragem\.net\/estoque\/hyundai-hb20-.*cmtmd00000000000000000001/);
  assert.match(md, /https:\/\/wa\.me\/5527996330706\?text=/);
  assert.match(md, /\(27\) 99633-0706/);
  assert.doesNotMatch(md, /\bserra\b/i);
  assert.doesNotMatch(md, /locationCity/i);
  assert.doesNotMatch(md, /\b120\s*cv\b|\b6\s*marchas\b/i);
  assert.doesNotMatch(md, FORBIDDEN_PUBLIC_TERMS);
  assertBrandRule(md);
});

const renderWithCity = (input: VehicleMarkdownInput & { locationCity?: string }) =>
  buildVehicleMarkdown(input);

test("buildVehicleMarkdown omite preço e garantia em veículo vendido e aguardando_entrega", () => {
  for (const status of ["vendido", "aguardando_entrega"] as const) {
    const md = renderWithCity({
      ...baseAvailable,
      id: status === "vendido" ? "cmtmd00000000000000000002" : "cmtmd00000000000000000003",
      brand: "Honda",
      model: "Civic",
      version: "EXL 2.0",
      year: 2020,
      yearModel: 2020,
      km: 55000,
      price: 112900,
      color: "Preto",
      engine: "2.0",
      warranty: "Garantia estendida de 12 meses",
      accessories: ["Bancos de couro", "Garantia extra de 1 ano"],
      description: [
        "R$ 112.900 à vista. Por apenas 112.900 hoje.",
        "Garantia de fábrica vigente. Interior muito conservado.",
      ].join("\n"),
      status,
      locationCity: "colatina",
    });

    assert.match(md, /^# Honda Civic EXL 2\.0 2020 \(vendido\)$/m);
    assert.match(
      md,
      status === "aguardando_entrega"
        ? /- Status: Vendido, aguardando entrega/
        : /- Status: Vendido$/m,
    );
    assert.match(md, /https:\/\/www\.suagaragem\.net\/estoque/);
    assert.match(md, /Interior muito conservado\./);
    assert.doesNotMatch(md, /112\.?900/);
    assert.doesNotMatch(md, /R\$|\bBRL\b/i);
    assert.doesNotMatch(md, /garantia/i);
    assert.doesNotMatch(md, /v[ií]deo/i);
    assert.doesNotMatch(md, /\bcolatina\b/i);
    assert.doesNotMatch(md, FORBIDDEN_PUBLIC_TERMS);
    assertBrandRule(md);
  }
});

test("buildVehicleMarkdown sanitiza placa, chassi, RENAVAM, CPF, FIPE, parcela, consignado e marca antiga", () => {
  const md = renderWithCity({
    ...baseAvailable,
    id: "cmtmd00000000000000000004",
    version: "LTZ 1.4 ABC-1234 FIPE",
    warranty: "Garantia com FIPE e parcela ABC1D23",
    accessories: [
      "Direção elétrica",
      "Placa Mercosul ABC1D23",
      "Tabela FIPE abaixo",
      "Consignado particular",
      "Entrada + 36x",
    ],
    description: [
      "Placa ABC-1234 e Mercosul ABC1D23.",
      "Chassi 9BWZZZ377VT004251 e RENAVAM 12345678901.",
      "CPF do antigo dono 123.456.789-00.",
      "Preço de compra R$ 54.000.",
      "Abaixo da FIPE, parcela fixa em 48x de R$ 1.299.",
      "Veículo consignado em loja física com hora marcada na Sua Garagem.",
      "Revisado na Sua Garagem e pronto para transferência.",
    ].join("\n"),
    locationCity: "cachoeiro",
  });

  // Mantém a URL canônica idêntica a vehiclePath(vehicle); todo o conteúdo textual e WhatsApp é sanitizado.
  const contentWithoutCanonicalUrl = md.replace(/^- Ficha canônica: .+$/m, "");
  assert.match(md, /^- Ficha canônica: https:\/\/www\.suagaragem\.net\/estoque\/.*cmtmd00000000000000000004$/m);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /ABC[-\s]?1234|ABC1D23/i);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /9BWZZZ377VT004251/);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /12345678901/);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /123\.456\.789-00/);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /54\.000|pre[cç]o de compra/i);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /1\.299|48x|36x/i);
  assert.doesNotMatch(contentWithoutCanonicalUrl, /\bcachoeiro\b/i);
  assert.doesNotMatch(contentWithoutCanonicalUrl, FORBIDDEN_PUBLIC_TERMS);
  assert.match(md, /- Garantia: Garantia de 3 meses \(motor e câmbio\)/);
  assert.match(md, /- Direção elétrica/);
  assert.match(md, /Revisado na Garagem e pronto para transferência\./);
  assertBrandRule(md);
});

test("buildVehicleMarkdown trata veículo reservado sem vazar locationCity", () => {
  const md = renderWithCity({
    ...baseAvailable,
    id: "cmtmd00000000000000000005",
    status: "reservado",
    locationCity: "guarapari",
  });
  assert.match(md, /^# Hyundai HB20 Evolution 1\.0 2022 \(reservado\)$/m);
  assert.match(md, /- Status: Reservado/);
  assert.doesNotMatch(md, /guarapari/i);
  assertBrandRule(md);
});

test("rota /ficha-md/[id] usa ISR 3600, Content-Type markdown, Cache-Control longo e barra historical/repasse com 404", () => {
  const route = readSrc("app/ficha-md/[id]/route.ts");
  assert.match(route, /export const revalidate = 3600;/);
  assert.match(route, /getVehicleByParam\(id\)/);
  assert.match(route, /isPublicVisibleVehicle\(vehicle\)/);
  assert.match(route, /text\/markdown; charset=utf-8/);
  assert.match(route, /public, s-maxage=3600, stale-while-revalidate=86400/);
  assert.match(route, /status:\s*404/);
  assert.doesNotMatch(route, /force-dynamic/);
});

test("títulos regionais <= 60 chars, og:image real em /vender, /troca e /contato, e blocos AEO limpos", () => {
  const expectedTitles = [
    ["app/(site)/vender/page.tsx", "Vender seu carro em Linhares/ES | Garagem", true],
    ["app/(site)/troca/page.tsx", "Troca de seminovo em Linhares/ES | Garagem", true],
    ["app/(site)/contato/page.tsx", "Contato da Garagem em Linhares/ES", true],
    ["app/(site)/sobre/page.tsx", "Sobre a Garagem em Linhares/ES", false],
    ["app/(site)/pedido/page.tsx", "Peça um seminovo em Linhares/ES | Garagem", false],
  ] as const;

  for (const [rel, expectedTitle, needsStockOg] of expectedTitles) {
    assert.ok(expectedTitle.length <= 60, `${rel}: title > 60 chars (${expectedTitle.length})`);
    const src = readSrc(rel);
    const titlePattern = expectedTitle.replace("Garagem", "\\$\\{site\\.name\\}").replace(/[|()]/g, "\\$&");
    assert.match(src, new RegExp(`title:\\s*\`${titlePattern}\``), rel);
    assert.match(src, /export const revalidate = 3600;/, rel);
    assert.doesNotMatch(src, /force-dynamic/, rel);
    if (needsStockOg) {
      assert.match(src, /export async function generateMetadata\(/, rel);
      assert.match(src, /buildStockPageMetadata\(\{/, rel);
      assert.match(src, /getStockPage\(\{\s*page:\s*1\s*\}\)/, rel);
    }
  }

  const pedido = readSrc("app/(site)/pedido/page.tsx");
  assert.match(pedido, /Linhares, Aracruz e Grande Vitória/);

  const aeoHtml = renderToStaticMarkup(
    createElement(AeoDirectAnswer, {
      text: "A Garagem atende Linhares, Aracruz e Grande Vitória.",
    }),
  );
  assert.match(aeoHtml, /Resumo direto/);
  assert.match(aeoHtml, /data-aeo-direct-answer=""/);
  assertBrandRule(aeoHtml);

  const aeoLargeHtml = renderToStaticMarkup(
    createElement(AeoDirectAnswer, {
      size: "large",
      text: "Avaliação de troca pelo WhatsApp.",
    }),
  );
  assert.doesNotMatch(aeoLargeHtml, /\btext-(?:xs|sm)\b/);

  for (const rel of [
    "app/(site)/financiamento/page.tsx",
    "app/(site)/troca/page.tsx",
    "app/(site)/como-funciona/page.tsx",
    "app/(site)/seminovos/[cidade]/page.tsx",
  ]) {
    const src = readSrc(rel);
    assert.match(src, /<AeoDirectAnswer\b/, rel);
    const aeoMatch = src.match(/<AeoDirectAnswer[\s\S]*?\/>/);
    assert.ok(aeoMatch, `bloco AeoDirectAnswer ausente em ${rel}`);
    assert.doesNotMatch(
      aeoMatch[0],
      /\bsimul\w*\b|\bparcelas?\b|loja f[ií]sica|loja digital|hora marcada|Sua Garagem/i,
      rel,
    );
  }
});
