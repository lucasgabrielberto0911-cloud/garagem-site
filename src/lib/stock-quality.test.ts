import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListingQualityCard } from "@/components/admin/ListingQualityCard";
import { PublishChecklist } from "@/components/admin/PublishChecklist";
import {
  daysInStock,
  editListingGapLine,
  editListingGaps,
  formatRelativeUpdatedAt,
  isStaleListing,
  listingGapBadges,
  publishChecklistItems,
  publishChecklistLine,
  publishMissingItems,
  publishMissingLine,
  STALE_DAYS,
} from "./stock-quality";

test("badges de lote apontam cor, fotos e preço sem inventar FIPE", () => {
  assert.deepEqual(
    listingGapBadges({ color: "", photos: [], price: 0 }),
    ["Sem cor", "Sem fotos", "Sem preço"],
  );
  assert.deepEqual(
    listingGapBadges({ color: "Prata", photos: [{ url: "a.webp" }], price: 64900 }),
    [],
  );
  assert.deepEqual(
    listingGapBadges({ color: "  ", photos: [{ url: "a.webp" }], price: 89900 }),
    ["Sem cor"],
  );
  assert.equal(
    listingGapBadges({ color: "Branco", photos: [{ url: "a.webp" }], price: 89900 }).includes(
      "FIPE",
    ),
    false,
  );
});

test("edição lista lacunas sem badge; vendido não lista", () => {
  assert.deepEqual(
    editListingGaps({
      status: "disponivel",
      color: "",
      photoCount: 0,
      price: 0,
      hasVideo: false,
    }),
    ["fotos", "preço", "cor", "vídeo"],
  );
  assert.equal(
    editListingGapLine({
      status: "disponivel",
      color: "Prata",
      photoCount: 4,
      price: 64900,
      hasVideo: false,
    }),
    "Falta no cadastro: vídeo",
  );
  assert.equal(
    editListingGapLine({
      status: "disponivel",
      color: "Prata",
      photoCount: 4,
      price: 89900,
      hasVideo: true,
      version: "EX 1.8 FLEX ONE Automático",
      transmission: "Manual",
    }),
    "Falta no cadastro: câmbio da versão",
  );
  assert.equal(
    editListingGaps({
      status: "vendido",
      color: "",
      photoCount: 0,
      price: 0,
      hasVideo: false,
    }).length,
    0,
  );
  assert.equal(
    editListingGapLine({
      status: "disponivel",
      color: "Prata",
      photoCount: 2,
      price: 50000,
      hasVideo: true,
    }),
    null,
  );
});

test("tempo relativo do lote fala em minutos, horas e dias", () => {
  const now = Date.parse("2026-09-14T20:00:00.000Z");
  assert.equal(formatRelativeUpdatedAt(new Date(now - 30_000), now), "agora");
  assert.equal(formatRelativeUpdatedAt(new Date(now - 12 * 60_000), now), "há 12 min");
  assert.equal(formatRelativeUpdatedAt(new Date(now - 2 * 60 * 60_000), now), "há 2 h");
  assert.equal(formatRelativeUpdatedAt(new Date(now - 26 * 60 * 60_000), now), "há 1 dia");
  assert.equal(formatRelativeUpdatedAt("nao-e-data", now), "");
});

test("publishMissingLine produz a linha única 'Falta: foto de capa, preço' e some quando completo", () => {
  assert.equal(
    publishMissingLine({ photoCount: 0, price: 0 }),
    "Falta: foto de capa, preço",
  );
  assert.equal(
    publishChecklistLine({ photos: [], price: "" }),
    "Falta: foto de capa, preço",
  );
  assert.equal(
    publishMissingLine({
      status: "disponivel",
      photoCount: 8,
      brand: "Honda",
      model: "Civic",
      version: "EXL",
      year: "2020",
      yearModel: "2021",
      km: "45.000",
      transmission: "Automático",
      fuel: "Flex",
      color: "Prata",
      price: 98900,
      description: "Único dono, revisado.",
      locationCity: "linhares",
    }),
    null,
  );
});

test("publishMissingItems mapeia cada pendência ao campo, seção e etapa corretos", () => {
  const items = publishMissingItems({
    status: "disponivel",
    photoCount: 0,
    brand: " ",
    model: "",
    year: "",
    yearModel: "2021",
    km: "",
    transmission: "",
    fuel: "",
    color: "",
    price: 0,
    locationCity: "",
  });

  assert.deepEqual(
    items.map((item) => ({
      id: item.id,
      label: item.label,
      field: item.field,
      section: item.section,
      step: item.step,
    })),
    [
      { id: "fotos", label: "foto de capa", field: "photos", section: "fotos", step: 1 },
      { id: "marca", label: "marca", field: "brand", section: "identificacao", step: 2 },
      { id: "modelo", label: "modelo", field: "model", section: "identificacao", step: 2 },
      { id: "preco", label: "preço", field: "priceDisplay", section: "essencial", step: 3 },
      { id: "ano", label: "ano", field: "year", section: "ficha", step: 2 },
      { id: "km", label: "km", field: "kmDisplay", section: "ficha", step: 2 },
      { id: "cambio", label: "câmbio", field: "transmission", section: "ficha", step: 2 },
      { id: "combustivel", label: "combustível", field: "fuel", section: "ficha", step: 2 },
      { id: "cor", label: "cor", field: "color", section: "identificacao", step: 2 },
      { id: "cidade", label: "cidade", field: "locationCity", section: "essencial", step: 4 },
    ],
  );
});

test("publishMissingItems respeita km zero, vendido sem preço, câmbio divergente e preço na legenda", () => {
  // Vendido nunca lista pendências nem preço
  assert.deepEqual(
    publishChecklistItems({
      status: "vendido",
      photoCount: 0,
      price: null,
      brand: "",
      model: "",
    }),
    [],
  );
  assert.equal(
    publishMissingLine({ status: "vendido", photoCount: 0, price: null }),
    null,
  );

  // KM 0 é válido (seminovo zero km)
  assert.deepEqual(publishMissingItems({ km: 0 }), []);
  assert.deepEqual(publishMissingItems({ km: "0" }), []);

  // Ano modelo faltando aponta para yearModel
  const missingYearModel = publishMissingItems({ year: 2020, yearModel: "" });
  assert.equal(missingYearModel.length, 1);
  assert.equal(missingYearModel[0]?.field, "yearModel");

  // Conflito entre versão e câmbio e divergência de preço na descrição
  const conflicts = publishMissingItems({
    status: "disponivel",
    version: "EX 1.8 Automático",
    transmission: "Manual",
    price: 59900,
    description: "Oferta por R$ 69.900 à vista.",
  });
  assert.deepEqual(
    conflicts.map((item) => item.label),
    ["câmbio da versão", "preço na legenda"],
  );
});

test("ListingQualityCard usa miniatura da capa e PublishChecklist sem cartão extra", () => {
  const root = new URL("../../", import.meta.url);
  const card = readFileSync(
    new URL("src/components/admin/ListingQualityCard.tsx", root),
    "utf8",
  );
  const checklist = readFileSync(
    new URL("src/components/admin/PublishChecklist.tsx", root),
    "utf8",
  );

  assert.match(card, /coverAssessmentSrc/);
  assert.match(card, /PublishChecklist/);
  assert.match(checklist, /if \(resolved\.length === 0\) return null/);
  assert.match(checklist, /Falta:/);
});

test("PublishChecklist e ListingQualityCard renderizam apenas o essencial (regra de tela limpa)", () => {
  // Quando nada falta, PublishChecklist some (retorna null)
  assert.equal(
    renderToStaticMarkup(createElement(PublishChecklist, { items: [] })),
    "",
  );

  // Quando faltam foto de capa e preço, renderiza uma única linha clicável
  const checklistHtml = renderToStaticMarkup(
    createElement(PublishChecklist, {
      draft: { photoCount: 0, price: 0 },
    }),
  );
  assert.match(checklistHtml, /data-testid="publish-checklist"/);
  assert.match(checklistHtml, /Falta:/);
  assert.match(checklistHtml, /<button[^>]*>foto de capa<\/button>/);
  assert.match(checklistHtml, /<button[^>]*>preço<\/button>/);

  const completeDraft = {
    brand: "Honda",
    model: "Civic",
    version: "EXL 2.0",
    year: "2020",
    yearModel: "2021",
    km: "45.000",
    transmission: "Automático",
    fuel: "Flex",
    color: "Prata",
    price: 98900,
    description:
      "Único dono, revisões em dia na concessionária autorizada até os 40 mil km, quatro pneus novos, manual, chave reserva e laudo cautelar aprovado sem retoque.",
    accessories: [
      "Ar-condicionado",
      "Direção elétrica",
      "Central multimídia",
      "Sensor de estacionamento",
    ],
    photoCount: 10,
    status: "disponivel",
    category: "carro",
  };

  // Completo e sem nota ainda: não ocupa espaço nenhum na tela
  assert.equal(
    renderToStaticMarkup(
      createElement(ListingQualityCard, {
        draft: completeDraft,
        coverUrl: "/branding/placeholder-car.png",
        judgment: null,
        scoredAt: null,
        dirty: false,
        saving: false,
        onJump: () => {},
      }),
    ),
    "",
  );

  // Vendido nunca exibe qualidade ou preço
  assert.equal(
    renderToStaticMarkup(
      createElement(ListingQualityCard, {
        draft: { ...completeDraft, status: "vendido", price: null, photoCount: 0 },
        coverUrl: "",
        judgment: {
          captionScore: 3,
          captionConfidence: 0.9,
          thinOptions: 0.1,
          focus: "nada",
        },
        scoredAt: "2026-10-30T12:00:00.000Z",
        dirty: false,
        saving: false,
        onJump: () => {},
      }),
    ),
    "",
  );

  // Completo e com nota do Jev: exibe resumo compacto em uma linha
  const scoredHtml = renderToStaticMarkup(
    createElement(ListingQualityCard, {
      draft: completeDraft,
      coverUrl: "/branding/placeholder-car.png",
      judgment: {
        captionScore: 3,
        captionConfidence: 0.9,
        thinOptions: 0.1,
        focus: "nada",
      },
      scoredAt: "2026-10-30T12:00:00.000Z",
      dirty: false,
      saving: false,
      onJump: () => {},
    }),
  );
  assert.match(scoredHtml, /Nota do anúncio:/);
  assert.match(scoredHtml, /10,0\/10 \(Forte\)/);
  assert.doesNotMatch(scoredHtml, /Falta:/);

  // Com sugestões opcionais (ex.: poucas fotos), fica recolhido em <details>
  const detailsHtml = renderToStaticMarkup(
    createElement(ListingQualityCard, {
      draft: { ...completeDraft, photoCount: 3 },
      coverUrl: "/branding/placeholder-car.png",
      judgment: null,
      scoredAt: null,
      dirty: false,
      saving: false,
      onJump: () => {},
    }),
  );
  assert.match(detailsHtml, /<details/);
  assert.match(detailsHtml, /poucas fotos/i);
});

test("daysInStock e isStaleListing usam stockEnteredAt com fallback para createdAt e respeitam virada do dia em America/Sao_Paulo", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const now = new Date("2026-12-02T15:00:00.000Z");
  const daysAgo = (days: number, extraMs = 0) =>
    new Date(now.getTime() - days * DAY_MS - extraMs);

  // Rascunho criado há 80 dias, mas entrada real há 10 dias -> 10 dias e não stale
  assert.equal(
    daysInStock({ createdAt: daysAgo(80), stockEnteredAt: daysAgo(10) }, now),
    10,
  );
  assert.equal(
    isStaleListing(
      {
        createdAt: daysAgo(80),
        stockEnteredAt: daysAgo(10),
        status: "disponivel",
      },
      now,
    ),
    false,
  );

  // Sem stockEnteredAt (null ou undefined) -> usa createdAt
  assert.equal(
    daysInStock({ createdAt: daysAgo(61), stockEnteredAt: null }, now),
    61,
  );
  assert.equal(
    daysInStock({ createdAt: daysAgo(61) }, now),
    61,
  );
  assert.equal(
    isStaleListing(
      { createdAt: daysAgo(61), stockEnteredAt: null, status: "disponivel" },
      now,
    ),
    true,
  );

  // stockEnteredAt vazio ou inválido -> cai em createdAt
  assert.equal(
    daysInStock({ createdAt: daysAgo(18), stockEnteredAt: "" }, now),
    18,
  );
  assert.equal(
    daysInStock({ createdAt: daysAgo(18), stockEnteredAt: "data-invalida" }, now),
    18,
  );

  // Disponível na fronteira de STALE_DAYS (60 dias)
  assert.equal(STALE_DAYS, 60);
  assert.equal(
    isStaleListing(
      {
        createdAt: daysAgo(10),
        stockEnteredAt: new Date(daysAgo(60).getTime() + 1000),
        status: "disponivel",
      },
      now,
    ),
    false,
  );
  assert.equal(
    isStaleListing(
      {
        createdAt: daysAgo(10),
        stockEnteredAt: daysAgo(60),
        status: "disponivel",
      },
      now,
    ),
    true,
  );

  // Vendido ou reservado nunca é stale
  assert.equal(
    isStaleListing(
      { createdAt: daysAgo(90), stockEnteredAt: daysAgo(75), status: "vendido" },
      now,
    ),
    false,
  );
  assert.equal(
    isStaleListing(
      {
        createdAt: daysAgo(90),
        stockEnteredAt: daysAgo(75),
        status: "reservado",
      },
      now,
    ),
    false,
  );

  // Compatibilidade com chamada legada (Date isolada) e data futura nunca negativa
  assert.equal(daysInStock(daysAgo(12), now), 12);
  assert.equal(daysInStock(new Date(now.getTime() + DAY_MS), now), 0);
  assert.equal(isStaleListing(daysAgo(60), "disponivel", now), true);
  assert.equal(isStaleListing(daysAgo(60), "vendido", now), false);

  // Datas na virada do dia em America/Sao_Paulo (-03:00) vs UTC:
  // 2026-10-03 + 60 dias = 2026-12-02. Às 23:59:59-03:00 de 01/12 (02:59:59Z de 02/12) ainda são 59 dias.
  const beforeSpMidnight = new Date("2026-12-02T02:59:59.000Z");
  const atSpMidnight = new Date("2026-12-02T03:00:00.000Z");
  assert.equal(
    daysInStock(
      { createdAt: "2026-08-01", stockEnteredAt: "2026-10-03" },
      beforeSpMidnight,
    ),
    59,
  );
  assert.equal(
    isStaleListing(
      {
        createdAt: "2026-08-01",
        stockEnteredAt: "2026-10-03",
        status: "disponivel",
      },
      beforeSpMidnight,
    ),
    false,
  );
  assert.equal(
    daysInStock(
      { createdAt: "2026-08-01", stockEnteredAt: "2026-10-03" },
      atSpMidnight,
    ),
    60,
  );
  assert.equal(
    isStaleListing(
      {
        createdAt: "2026-08-01",
        stockEnteredAt: "2026-10-03",
        status: "disponivel",
      },
      atSpMidnight,
    ),
    true,
  );
});

test("ficha do admin e ação comercial buscam apenas stockEnteredAt e usam o helper único daysInStock", () => {
  const root = new URL("../../", import.meta.url);
  const editPage = readFileSync(
    new URL("src/app/admin/veiculos/[id]/page.tsx", root),
    "utf8",
  );
  const commercialActions = readFileSync(
    new URL("src/app/admin/veiculos/commercial-actions.ts", root),
    "utf8",
  );

  // Ficha lê apenas stockEnteredAt de vehicleAcquisitionMetadata e mantém o rótulo intacto
  assert.match(editPage, /vehicleAcquisitionMetadata[\s\S]*select:\s*\{\s*stockEnteredAt:\s*true\s*\}/);
  assert.match(editPage, /daysInStock\(\{[\s\S]*createdAt:\s*vehicle\.createdAt[\s\S]*stockEnteredAt:/);
  assert.match(editPage, /No estoque há \$\{days\} dia\(s\)/);

  // Ação comercial de sugestão de preço usa o mesmo helper único, sem cálculo manual por createdAt
  assert.match(commercialActions, /vehicleAcquisitionMetadata[\s\S]*select:\s*\{\s*stockEnteredAt:\s*true\s*\}/);
  assert.match(commercialActions, /days:\s*daysInStock\(\{\s*createdAt:\s*vehicle\.createdAt,\s*stockEnteredAt\s*\}\)/);
  assert.doesNotMatch(commercialActions, /Date\.now\(\)\s*-\s*vehicle\.createdAt\.getTime\(\)/);
});
