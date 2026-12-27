import assert from "node:assert/strict";
import { test } from "node:test";
import { BUYING_GUIDES } from "@/lib/buying-guides";
import { buildLlmsFullTxt, buildLlmsTxt, type LlmsVehicleInput } from "@/lib/llms-txt";
import { SEO_GUIDES } from "@/lib/seo-guides";
import { SERVICE_CITIES } from "@/lib/service-cities";

const FORBIDDEN_COPY =
  /loja f[ií]sica|loja digital|hora marcada|consignad\w*|\bparcelas?\b|\bfipe\b/i;

function assertBrandRule(text: string) {
  const withoutDomainAndEmail = text
    .replaceAll("https://www.suagaragem.net", "")
    .replaceAll("suagaragem.net", "")
    .replaceAll("suagaragem2@gmail.com", "")
    .replaceAll("instagram.com/suagaragem1", "");
  assert.doesNotMatch(withoutDomainAndEmail, /sua\s+garagem/i);
}

test("buildLlmsTxt traz identidade, páginas atuais, 13 cidades, guias e marcas sem termos proibidos", () => {
  const output = buildLlmsTxt({
    brandLinks: [
      { path: "/marca/honda", label: "Honda" },
      { path: "/modelo/honda-civic", label: "Ignorar modelo aqui" },
    ],
  });

  assert.match(output, /^# Garagem — seminovos com procedência/m);
  assert.match(output, /https:\/\/www\.suagaragem\.net\/financiamento\)/);
  assert.doesNotMatch(output, /\/faq#financiamento/);
  for (const path of [
    "/estoque",
    "/modelos",
    "/financiamento",
    "/troca",
    "/vender",
    "/como-funciona",
    "/vendidos",
    "/faq",
    "/sobre",
    "/contato",
    "/cidades",
    "/seminovos",
    "/guias",
    "/privacidade",
    "/llms-full.txt",
  ]) {
    assert.ok(output.includes(`https://www.suagaragem.net${path})`), `falta ${path}`);
  }
  for (const city of SERVICE_CITIES) {
    assert.ok(output.includes(`/seminovos/${city.slug})`), `falta cidade ${city.slug}`);
  }
  for (const guide of SEO_GUIDES) {
    assert.ok(output.includes(`/guia/${guide.slug})`), `falta guia ${guide.slug}`);
  }
  for (const guide of BUYING_GUIDES) {
    assert.ok(output.includes(`/guias/${guide.slug})`), `falta buying guide ${guide.slug}`);
  }
  assert.match(output, /\[Honda\]\(https:\/\/www\.suagaragem\.net\/marca\/honda\)/);
  assert.doesNotMatch(output, /Ignorar modelo aqui/);
  assert.doesNotMatch(output, /Google Maps \/ Perfil da Empresa:/);
  assert.match(output, /## Quando usar a Garagem \(When to use\)/);
  assert.match(output, /\/ficha-md\/\[id\]/);
  assertBrandRule(output);
  assert.doesNotMatch(output, FORBIDDEN_COPY);
});

test("buildLlmsTxt inclui Google Maps somente quando configurado com URL válida", () => {
  const withMaps = buildLlmsTxt({
    google: { rating: 5, reviewCount: 12, profileUrl: "https://maps.google.com/?cid=12345" },
  });
  assert.match(withMaps, /Google Maps \/ Perfil da Empresa: https:\/\/maps\.google\.com\/\?cid=12345/);
});

test("buildLlmsFullTxt lista apenas disponíveis, sanitiza dados sensíveis e nunca expõe vendido ou cidade do veículo", () => {
  const vehicles: (LlmsVehicleInput & { locationCity?: string })[] = [
    {
      id: "cmtllms000000000000000001",
      category: "carro",
      brand: "Hyundai",
      model: "HB20",
      version: "Evolution 1.0 ABC-1234",
      year: 2021,
      yearModel: 2022,
      km: 42500,
      price: 68900,
      fuel: "Flex",
      transmission: "Manual",
      color: "Branco",
      warranty: "6 meses motor e câmbio",
      status: "disponivel",
      historical: false,
      locationCity: "serra",
    },
    {
      id: "cmtllms000000000000000002",
      category: "carro",
      brand: "Honda",
      model: "Civic",
      version: "EXL 2.0",
      year: 2020,
      yearModel: 2020,
      km: 55000,
      price: 112900,
      fuel: "Flex",
      transmission: "CVT",
      color: "Preto",
      status: "vendido",
      historical: false,
    },
    {
      id: "cmtllms000000000000000003",
      category: "carro",
      brand: "Toyota",
      model: "Corolla",
      version: "XEi 2.0",
      year: 2021,
      yearModel: 2021,
      km: 39000,
      price: 129900,
      fuel: "Flex",
      transmission: "CVT",
      color: "Prata",
      status: "aguardando_entrega",
      historical: false,
    },
    {
      id: "cmtllms000000000000000004",
      category: "carro",
      brand: "Fiat",
      model: "Argo",
      version: "Drive 1.0",
      year: 2022,
      yearModel: 2022,
      km: 31000,
      price: 61500,
      fuel: "Flex",
      transmission: "Manual",
      color: "Cinza",
      status: "reservado",
      historical: false,
    },
    {
      id: "cmtllms000000000000000005",
      category: "carro",
      brand: "Ford",
      model: "Ka",
      version: "SE 1.0",
      year: 2019,
      yearModel: 2019,
      km: 70000,
      price: 49900,
      fuel: "Flex",
      transmission: "Manual",
      color: "Vermelho",
      status: "disponivel",
      historical: true,
    },
    {
      id: "cmtllms000000000000000006",
      category: "carro",
      brand: "Volkswagen",
      model: "Gol",
      version: "1.0",
      year: 2018,
      yearModel: 2018,
      km: 88000,
      price: 38900,
      fuel: "Flex",
      transmission: "Manual",
      color: "Preto",
      status: "repasse",
      historical: false,
    },
    {
      id: "cmtllms000000000000000007",
      category: "carro",
      brand: "Chevrolet",
      model: "Onix",
      version: "LT 1.0",
      year: 2023,
      yearModel: 2023,
      km: 15000,
      price: 0,
      fuel: "Flex",
      transmission: "Manual",
      color: "Prata",
      warranty: "Garantia com FIPE e parcela ABC-1234",
      status: "disponivel",
      historical: false,
    },
  ];

  const output = buildLlmsFullTxt({
    vehicles,
    faqs: [
      {
        question: "Vocês aceitam troca?",
        answer: "Sim, avaliamos seu usado na troca pelo WhatsApp.",
      },
    ],
  });

  assert.match(output, /## Estoque disponível agora \(2 veículos\)/);
  assert.match(output, /\[Hyundai HB20 Evolution 1\.0 2022\]/);
  assert.match(output, /R\$\s*68\.900/);
  assert.match(output, /42\.500 km/);
  assert.match(output, /Hatch/);
  assert.match(output, /Garantia deste veículo: 6 meses motor e câmbio/);
  assert.match(output, /Chevrolet Onix/);
  assert.match(output, /Garantia de 3 meses \(motor e câmbio\)/);
  assert.doesNotMatch(output, /R\$\s*0\b/);
  assert.doesNotMatch(output, /Civic|112\.900|Corolla|129\.900|Argo|61\.500|Ford Ka|49\.900|Gol|38\.900|serra/i);
  assert.doesNotMatch(output, /Garantia com FIPE|ABC-1234/);
  assert.match(output, /### Vocês aceitam troca\?/);
  assertBrandRule(output);
  assert.doesNotMatch(output, FORBIDDEN_COPY);
});

test("buildLlmsFullTxt lida com estoque vazio de forma objetiva", () => {
  const output = buildLlmsFullTxt({ vehicles: [] });
  assert.match(output, /## Estoque disponível agora \(0 veículos\)/);
  assert.match(output, /No momento não há veículos listados nesta leitura\./);
});
