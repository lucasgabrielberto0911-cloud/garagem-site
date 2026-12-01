import assert from "node:assert/strict";
import fs from "node:fs";
import Module, { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  applyPainelLojaFetchAttempt,
  buildPainelLojaPayload,
  extractPainelLojaToken,
  isValidPainelLojaPayload,
  verifyPainelLojaToken,
  type PainelLojaPayload,
  type PainelSnapshotState,
  type PainelVehicleInput,
} from "./painel-loja";

const FAKE_TOKEN = "token-teste-ficticio-painel-garagem-001";

test("extractPainelLojaToken lê Bearer e X-Painel-Token sem aceitar valores vazios", () => {
  assert.equal(
    extractPainelLojaToken(new Headers({ Authorization: `Bearer ${FAKE_TOKEN}` })),
    FAKE_TOKEN,
  );
  assert.equal(
    extractPainelLojaToken(new Headers({ authorization: `bearer   ${FAKE_TOKEN}  ` })),
    FAKE_TOKEN,
  );
  assert.equal(
    extractPainelLojaToken(new Headers({ "X-Painel-Token": ` ${FAKE_TOKEN} ` })),
    FAKE_TOKEN,
  );
  assert.equal(extractPainelLojaToken(new Headers({ Authorization: "Basic abc" })), null);
  assert.equal(extractPainelLojaToken(new Headers({ Authorization: "Bearer   " })), null);
  assert.equal(extractPainelLojaToken(new Headers()), null);
});

test("verifyPainelLojaToken compara em tempo constante e rejeita tokens vazios ou divergentes", () => {
  assert.equal(verifyPainelLojaToken(FAKE_TOKEN, FAKE_TOKEN), true);
  assert.equal(verifyPainelLojaToken(` ${FAKE_TOKEN} `, FAKE_TOKEN), true);
  assert.equal(verifyPainelLojaToken("token-diferente", FAKE_TOKEN), false);
  assert.equal(verifyPainelLojaToken("", FAKE_TOKEN), false);
  assert.equal(verifyPainelLojaToken(FAKE_TOKEN, ""), false);
  assert.equal(verifyPainelLojaToken(null, FAKE_TOKEN), false);
});

test("buildPainelLojaPayload aplica regras canônicas de vitrine, consignados, preparação, parados e vendas do mês", () => {
  const now = new Date("2026-11-30T21:30:00.000Z"); // 18:30 em America/Sao_Paulo

  const payload = buildPainelLojaPayload({
    now,
    vehicles: [
      // Próprio disponível recente (10 dias)
      {
        id: "v1",
        status: "disponivel",
        price: 85000,
        consigned: false,
        historical: false,
        createdAt: new Date("2026-11-20T15:00:00.000Z"),
      },
      // Próprio disponível parado há >30 dias via stockEnteredAt (mesmo com createdAt recente)
      {
        id: "v2",
        status: "disponivel",
        price: 115000.5,
        consigned: false,
        historical: false,
        createdAt: new Date("2026-11-25T15:00:00.000Z"),
        stockEnteredAt: new Date("2026-10-15T15:00:00.000Z"),
      },
      // Consignado disponível (entra na vitrine e no total de estoque, mas NÃO entra no valor de venda)
      {
        id: "v3",
        status: "disponivel",
        price: 92000,
        consigned: true,
        historical: false,
        createdAt: new Date("2026-10-01T15:00:00.000Z"),
      },
      // Reservado não histórico (conta em reservados, NÃO entra na vitrine nem no valor disponível)
      {
        id: "v4",
        status: "reservado",
        price: 70000,
        consigned: false,
        historical: false,
        createdAt: new Date("2026-10-01T15:00:00.000Z"),
      },
      // Histórico ignorado em todos os contadores
      {
        id: "v5",
        status: "disponivel",
        price: 50000,
        consigned: false,
        historical: true,
        createdAt: new Date("2026-09-01T15:00:00.000Z"),
      },
      // Vendido ignorado
      {
        id: "v6",
        status: "vendido",
        price: 60000,
        consigned: false,
        historical: false,
        createdAt: new Date("2026-09-01T15:00:00.000Z"),
      },
    ],
    preparations: [
      { ready: true },
      { ready: true },
      { ready: false },
      { ready: false },
      { ready: false },
    ],
    monthSales: {
      count: 7,
      revenue: 489500.4,
    },
  });

  assert.equal(payload.versao, 1);
  assert.equal(payload.modo, "ao_vivo");
  assert.equal(payload.fusoHorario, "America/Sao_Paulo");
  assert.equal(payload.atualizadoEm, now.toISOString());

  assert.equal(payload.anunciadosNoSite, 3);
  assert.deepEqual(payload.estoque, {
    total: 3,
    proprios: 2,
    consignados: 1,
  });
  assert.equal(payload.valorVendaEstoque, 200000.5);
  assert.deepEqual(payload.emPreparacao, {
    total: 5,
    prontos: 2,
    emPreparo: 3,
    postados: 0,
  });
  assert.deepEqual(payload.vendasNoMes, {
    mesReferencia: "2026-11",
    quantidade: 7,
    valorTotal: 489500.4,
  });
  assert.deepEqual(payload.vendasPorMes, [
    { mes: "2026-06", quantidade: 0 },
    { mes: "2026-07", quantidade: 0 },
    { mes: "2026-08", quantidade: 0 },
    { mes: "2026-09", quantidade: 0 },
    { mes: "2026-10", quantidade: 0 },
    { mes: "2026-11", quantidade: 7 },
  ]);
  assert.deepEqual(payload.ultimosAnunciados, []);
  assert.equal(payload.reservados, 1);
  assert.equal(payload.paradosMais30Dias, 2);

  assert.deepEqual(payload.whatsapp, {
    aguardandoResposta: null,
    status: "em_breve",
  });
  assert.deepEqual(payload.anuncios, {
    site: { quantidade: 3, status: "ativo" },
    facebook: { quantidade: null, status: "em_breve" },
    olx: { quantidade: null, status: "em_breve" },
    instagram: { quantidade: null, status: "em_breve" },
  });

  // Garante ausência de campos proibidos (PII / placa / compra / lucro)
  const serialized = JSON.stringify(payload);
  for (const forbidden of [
    "plate",
    "placa",
    "cpf",
    "chassis",
    "chassi",
    "renavam",
    "purchasePrice",
    "profit",
    "customer",
    "phone",
    "telefone",
  ]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("buildPainelLojaPayload respeita virada de mês no fuso America/Sao_Paulo", () => {
  // 2026-12-01T01:30:00Z ainda é 30/11/2026 22:30 em Brasília
  const lateBrazilMonthEnd = new Date("2026-12-01T01:30:00.000Z");
  const payload = buildPainelLojaPayload({
    now: lateBrazilMonthEnd,
    vehicles: [],
    preparations: [],
    monthSales: { count: 0, revenue: null },
  });
  assert.equal(payload.vendasNoMes.mesReferencia, "2026-11");
  assert.equal(payload.vendasNoMes.quantidade, 0);
  assert.equal(payload.vendasNoMes.valorTotal, 0);
  assert.equal(payload.vendasPorMes.length, 6);
  assert.equal(payload.vendasPorMes[0]?.mes, "2026-06");
  assert.equal(payload.vendasPorMes[5]?.mes, "2026-11");
});

test("buildPainelLojaPayload agrega etapas de preparação, série mensal e últimos anunciados sem PII", () => {
  const now = new Date("2026-02-15T15:00:00.000Z"); // 12:00 em Brasília (cruza virada de ano)

  const payload = buildPainelLojaPayload({
    now,
    vehicles: [
      {
        id: "veh001",
        brand: "Volkswagen",
        model: "T-Cross",
        version: "Highline 250 TSI",
        yearModel: 2023,
        coverPhotoId: "photo001",
        status: "disponivel",
        price: 134900,
        consigned: false,
        createdAt: new Date("2026-02-14T15:00:00.000Z"),
      },
      {
        id: "veh002",
        brand: "Toyota",
        model: "Corolla",
        version: "XEi 2.0",
        yearModel: 2022,
        coverPhotoId: "photo002",
        status: "disponivel",
        price: 129900,
        consigned: false,
        createdAt: new Date("2026-02-13T15:00:00.000Z"),
      },
      {
        id: "veh003",
        brand: "Hyundai",
        model: "HB20",
        version: "Comfort Plus",
        yearModel: 2024,
        coverPhotoId: null,
        status: "disponivel",
        price: 84900,
        consigned: true,
        createdAt: new Date("2026-02-12T15:00:00.000Z"),
      },
      {
        id: "veh004",
        brand: "Fiat",
        model: "Toro",
        version: "Volcano",
        yearModel: 2022,
        coverPhotoId: "photo004",
        status: "disponivel",
        price: 142000,
        consigned: false,
        createdAt: new Date("2026-02-11T15:00:00.000Z"),
      },
      {
        id: "veh005",
        brand: "Chevrolet",
        model: "Onix",
        version: "LTZ",
        yearModel: 2021,
        coverPhotoId: "photo005",
        status: "disponivel",
        price: 76900,
        consigned: false,
        createdAt: new Date("2026-02-10T15:00:00.000Z"),
      },
      {
        id: "veh-res",
        brand: "Jeep",
        model: "Compass",
        version: "Longitude",
        yearModel: 2023,
        coverPhotoId: "photo-res",
        status: "reservado",
        price: 149900,
        consigned: false,
        createdAt: new Date("2026-02-15T14:00:00.000Z"),
      },
    ],
    preparations: [
      { ready: false, posted: false },
      { ready: false, posted: false },
      { ready: false, posted: false },
      { ready: true, posted: false },
      { ready: true, posted: false },
      { ready: true, posted: true },
    ],
    monthSales: { count: 9, revenue: 612000 },
    monthlySales: [
      { mes: "2025-09", quantidade: 5 },
      { mes: "2025-10", quantidade: 7 },
      { mes: "2025-11", quantidade: 6 },
      { mes: "2025-12", quantidade: 11 },
      { mes: "2026-01", quantidade: 8 },
      { mes: "2026-02", quantidade: 9 },
    ],
  });

  assert.deepEqual(payload.emPreparacao, {
    total: 6,
    emPreparo: 3,
    prontos: 2,
    postados: 1,
  });

  assert.deepEqual(payload.vendasPorMes, [
    { mes: "2025-09", quantidade: 5 },
    { mes: "2025-10", quantidade: 7 },
    { mes: "2025-11", quantidade: 6 },
    { mes: "2025-12", quantidade: 11 },
    { mes: "2026-01", quantidade: 8 },
    { mes: "2026-02", quantidade: 9 },
  ]);

  assert.equal(payload.ultimosAnunciados.length, 4);
  assert.deepEqual(
    payload.ultimosAnunciados.map((item) => item.id),
    ["veh001", "veh002", "veh003", "veh004"],
  );
  assert.equal(payload.ultimosAnunciados[0]?.fotoUrl, "/api/catalog-jpg/veh001/photo001");
  assert.equal(payload.ultimosAnunciados[2]?.fotoUrl, null);
  assert.equal(payload.ultimosAnunciados[0]?.preco, 134900);

  const serialized = JSON.stringify(payload);
  for (const forbidden of [
    "plate",
    "placa",
    "cpf",
    "chassis",
    "chassi",
    "renavam",
    "purchasePrice",
    "profit",
    "customer",
    "phone",
    "telefone",
    "locationCity",
    "supabase.co",
  ]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

// ===== Testes da rota HTTP GET /api/painel-loja =====

const loader = Module as unknown as {
  _load: (id: string, parent: unknown, main: boolean) => unknown;
};
const originalLoad = loader._load;
let loaderCalls = 0;
let loaderFailure: Error | null = null;
const mockPayload: PainelLojaPayload = buildPainelLojaPayload({
  now: new Date("2026-11-30T18:00:00.000Z"),
  vehicles: [
    {
      id: "demo-1",
      status: "disponivel",
      price: 75000,
      consigned: false,
      createdAt: new Date("2026-11-20T12:00:00.000Z"),
    },
  ],
  preparations: [{ ready: false }],
  monthSales: { count: 2, revenue: 150000 },
});

loader._load = function (id, parent, main) {
  if (id === "@/lib/painel-loja-data") {
    return {
      getPainelLojaData: async () => {
        loaderCalls += 1;
        if (loaderFailure) throw loaderFailure;
        return mockPayload;
      },
    };
  }
  return originalLoad.call(this, id, parent, main);
};

let routeModule: typeof import("../app/api/painel-loja/route");
try {
  routeModule = createRequire(import.meta.url)(
    "../app/api/painel-loja/route.ts",
  );
} finally {
  loader._load = originalLoad;
}
const getRoute = routeModule.GET;

const originalEnvToken = process.env.PAINEL_LOJA_TOKEN;

beforeEach(() => {
  loaderCalls = 0;
  loaderFailure = null;
  process.env.PAINEL_LOJA_TOKEN = FAKE_TOKEN;
});

afterEach(() => {
  if (originalEnvToken === undefined) {
    delete process.env.PAINEL_LOJA_TOKEN;
  } else {
    process.env.PAINEL_LOJA_TOKEN = originalEnvToken;
  }
});

test("GET /api/painel-loja retorna 503 quando PAINEL_LOJA_TOKEN não está configurado", async () => {
  delete process.env.PAINEL_LOJA_TOKEN;
  const response = await getRoute(
    new Request("https://loja.test/api/painel-loja", {
      headers: { Authorization: `Bearer ${FAKE_TOKEN}` },
    }),
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(loaderCalls, 0);
});

test("GET /api/painel-loja exige token válido e bloqueia requisições sem ou com token incorreto", async () => {
  const noHeader = await getRoute(
    new Request("https://loja.test/api/painel-loja"),
  );
  assert.equal(noHeader.status, 401);
  assert.equal(noHeader.headers.get("Cache-Control"), "private, no-store");

  const wrongToken = await getRoute(
    new Request("https://loja.test/api/painel-loja", {
      headers: { Authorization: "Bearer token-errado" },
    }),
  );
  assert.equal(wrongToken.status, 401);
  assert.equal(loaderCalls, 0);
});

test("GET /api/painel-loja aceita Bearer ou X-Painel-Token e responde agregados sem cache público", async () => {
  const bearerRes = await getRoute(
    new Request("https://loja.test/api/painel-loja", {
      headers: { Authorization: `Bearer ${FAKE_TOKEN}` },
    }),
  );
  assert.equal(bearerRes.status, 200);
  assert.equal(bearerRes.headers.get("Cache-Control"), "private, no-store");
  assert.equal(bearerRes.headers.get("X-Robots-Tag"), "noindex, nofollow");
  const body = (await bearerRes.json()) as PainelLojaPayload;
  assert.equal(body.anunciadosNoSite, 1);
  assert.equal(body.valorVendaEstoque, 75000);
  assert.equal(body.whatsapp.status, "em_breve");

  const headerRes = await getRoute(
    new Request("https://loja.test/api/painel-loja", {
      headers: { "X-Painel-Token": FAKE_TOKEN },
    }),
  );
  assert.equal(headerRes.status, 200);
  assert.equal(loaderCalls, 2);
});

test("GET /api/painel-loja oculta detalhes internos quando o banco falha", async () => {
  loaderFailure = new Error("segredo-conexao-banco-postgres://user:pass@host");
  const response = await getRoute(
    new Request("https://loja.test/api/painel-loja", {
      headers: { Authorization: `Bearer ${FAKE_TOKEN}` },
    }),
  );
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.equal(text.includes("segredo"), false);
  assert.equal(text.includes("postgres"), false);
});

test("rota /api/painel-loja é estritamente somente leitura (apenas GET)", () => {
  const exported = Object.keys(routeModule).sort();
  assert.deepEqual(exported, ["GET"]);
});

test("consignado nunca entra no valor de venda do estoque (nem em estoque 100% consignado)", () => {
  const now = new Date("2026-11-30T15:00:00.000Z");

  const onlyConsigned = buildPainelLojaPayload({
    now,
    vehicles: [
      {
        id: "c1",
        brand: "Honda",
        model: "HR-V",
        yearModel: 2023,
        status: "disponivel",
        price: 145000,
        consigned: true,
        createdAt: new Date("2026-11-28T12:00:00.000Z"),
      },
      {
        id: "c2",
        brand: "Jeep",
        model: "Compass",
        yearModel: 2022,
        status: "disponivel",
        price: 155000,
        consigned: true,
        createdAt: new Date("2026-11-27T12:00:00.000Z"),
      },
    ],
    preparations: [],
    monthSales: { count: 0, revenue: 0 },
  });

  assert.equal(onlyConsigned.anunciadosNoSite, 2);
  assert.deepEqual(onlyConsigned.estoque, { total: 2, proprios: 0, consignados: 2 });
  assert.equal(onlyConsigned.valorVendaEstoque, 0);

  const mixed = buildPainelLojaPayload({
    now,
    vehicles: [
      {
        id: "p1",
        status: "disponivel",
        price: 100000,
        consigned: false,
        createdAt: new Date("2026-11-20T12:00:00.000Z"),
      },
      {
        id: "c3",
        status: "disponivel",
        price: 250000,
        consigned: true,
        createdAt: new Date("2026-11-21T12:00:00.000Z"),
      },
      {
        id: "r1",
        status: "reservado",
        price: 180000,
        consigned: false,
        createdAt: new Date("2026-11-22T12:00:00.000Z"),
      },
    ],
    preparations: [],
    monthSales: { count: 0, revenue: 0 },
  });

  assert.equal(mixed.valorVendaEstoque, 100000);
  assert.deepEqual(mixed.estoque, { total: 2, proprios: 1, consignados: 1 });
  assert.equal(mixed.reservados, 1);
});

test("buildPainelLojaPayload descarta qualquer campo de PII, placa, cidade ou custo mesmo se vier na entrada", () => {
  const leakyVehicle = {
    id: "v-pii",
    brand: "Volkswagen",
    model: "Nivus",
    version: "Highline",
    yearModel: 2024,
    coverPhotoId: "capa-01",
    status: "disponivel",
    price: 132900,
    consigned: false,
    createdAt: new Date("2026-11-29T12:00:00.000Z"),
    plate: "ABC1D23",
    placa: "XYZ9K88",
    cpf: "123.456.789-00",
    chassis: "9BWZZZ377VT004251",
    renavam: "00123456789",
    purchasePrice: 99000,
    customerName: "Fulano Teste",
    phone: "27999990000",
    locationCity: "Linhares",
  } as unknown as PainelVehicleInput;

  const payload = buildPainelLojaPayload({
    now: new Date("2026-11-30T15:00:00.000Z"),
    vehicles: [leakyVehicle],
    preparations: [],
    monthSales: { count: 1, revenue: 132900 },
  });

  assert.equal(payload.ultimosAnunciados.length, 1);
  assert.deepEqual(
    Object.keys(payload.ultimosAnunciados[0]!).sort(),
    ["anoModelo", "fotoUrl", "id", "marca", "modelo", "preco", "versao"],
  );

  const serialized = JSON.stringify(payload);
  for (const leak of [
    "ABC1D23",
    "XYZ9K88",
    "123.456.789-00",
    "9BWZZZ377VT004251",
    "00123456789",
    "99000",
    "Fulano",
    "27999990000",
    "Linhares",
    "plate",
    "placa",
    "cpf",
    "chassis",
    "renavam",
    "purchasePrice",
    "customerName",
    "locationCity",
  ]) {
    assert.equal(serialized.includes(leak), false, `Não deve vazar "${leak}"`);
  }
});

test("série vendasPorMes expõe apenas totais agregados mensais (mes e quantidade) e higieniza entradas inválidas", () => {
  const payload = buildPainelLojaPayload({
    now: new Date("2026-11-30T18:00:00.000Z"),
    vehicles: [],
    preparations: [],
    monthSales: { count: 4, revenue: 310000 },
    monthlySales: [
      { mes: "2026-06", quantidade: 5 },
      { mes: "2026-07", quantidade: -3 },
      { mes: "2026-08", quantidade: Number.NaN },
      { mes: "2026-09", quantidade: 7.9 },
      { mes: "invalido", quantidade: 99 },
      { mes: "2026-10", quantidade: 6 },
    ],
  });

  assert.equal(payload.vendasPorMes.length, 6);
  for (const row of payload.vendasPorMes) {
    assert.deepEqual(Object.keys(row).sort(), ["mes", "quantidade"]);
  }

  assert.deepEqual(payload.vendasPorMes, [
    { mes: "2026-06", quantidade: 5 },
    { mes: "2026-07", quantidade: 0 },
    { mes: "2026-08", quantidade: 0 },
    { mes: "2026-09", quantidade: 7 },
    { mes: "2026-10", quantidade: 6 },
    { mes: "2026-11", quantidade: 4 },
  ]);
});

test("fallback offline mantém últimos números e horário bom em todas as falhas e volta ao vivo na recuperação", () => {
  const initialPayload = buildPainelLojaPayload({
    now: new Date("2026-11-30T21:30:00.000Z"),
    vehicles: [
      {
        id: "v1",
        brand: "Toyota",
        model: "Corolla",
        yearModel: 2023,
        status: "disponivel",
        price: 130000,
        consigned: false,
        createdAt: new Date("2026-11-25T12:00:00.000Z"),
      },
    ],
    preparations: [{ ready: false }],
    monthSales: { count: 5, revenue: 420000 },
  });

  const emptyState: PainelSnapshotState = {
    isOffline: false,
    failureKind: "none",
    payload: null,
    lastGoodAt: null,
    statusNote: "",
  };

  // 1) Carga inicial bem-sucedida
  const liveState = applyPainelLojaFetchAttempt(emptyState, {
    kind: "ok",
    body: initialPayload,
  });
  assert.equal(liveState.isOffline, false);
  assert.equal(liveState.failureKind, "none");
  assert.equal(liveState.payload?.anunciadosNoSite, 1);
  assert.equal(liveState.payload?.valorVendaEstoque, 130000);
  assert.equal(liveState.lastGoodAt, initialPayload.atualizadoEm);

  // 2) Cada tipo de falha preserva integralmente o último payload e o horário bom
  const failureCases: Array<{
    outcome: Parameters<typeof applyPainelLojaFetchAttempt>[1];
    expectedKind: PainelSnapshotState["failureKind"];
  }> = [
    { outcome: { kind: "network_error" }, expectedKind: "network_error" },
    { outcome: { kind: "timeout" }, expectedKind: "timeout" },
    { outcome: { kind: "http_error", status: 401 }, expectedKind: "unauthorized" },
    { outcome: { kind: "http_error", status: 503 }, expectedKind: "service_unavailable" },
    { outcome: { kind: "missing_token" }, expectedKind: "not_configured" },
    { outcome: { kind: "invalid_json" }, expectedKind: "invalid_payload" },
    // HTTP 200 com objeto vazio {} ou payload corrompido NÃO pode zerar o painel
    { outcome: { kind: "ok", body: {} }, expectedKind: "invalid_payload" },
    { outcome: { kind: "ok", body: { versao: 99, atualizadoEm: "invalid" } }, expectedKind: "invalid_payload" },
  ];

  let current = liveState;
  for (const { outcome, expectedKind } of failureCases) {
    current = applyPainelLojaFetchAttempt(current, outcome);
    assert.equal(current.isOffline, true);
    assert.equal(current.failureKind, expectedKind);
    assert.equal(current.payload?.anunciadosNoSite, 1);
    assert.equal(current.payload?.valorVendaEstoque, 130000);
    assert.equal(current.lastGoodAt, initialPayload.atualizadoEm);
    assert.ok(current.statusNote.length > 0);
  }

  // 3) API volta ao ar: transita de volta para ao vivo com os novos números
  const recoveredPayload = buildPainelLojaPayload({
    now: new Date("2026-11-30T21:45:00.000Z"),
    vehicles: [
      {
        id: "v1",
        brand: "Toyota",
        model: "Corolla",
        yearModel: 2023,
        status: "disponivel",
        price: 130000,
        consigned: false,
        createdAt: new Date("2026-11-25T12:00:00.000Z"),
      },
      {
        id: "v2",
        brand: "Hyundai",
        model: "HB20",
        yearModel: 2024,
        status: "disponivel",
        price: 85000,
        consigned: false,
        createdAt: new Date("2026-11-30T12:00:00.000Z"),
      },
    ],
    preparations: [],
    monthSales: { count: 6, revenue: 510000 },
  });

  const recovered = applyPainelLojaFetchAttempt(current, {
    kind: "ok",
    body: recoveredPayload,
  });
  assert.equal(recovered.isOffline, false);
  assert.equal(recovered.failureKind, "none");
  assert.equal(recovered.payload?.anunciadosNoSite, 2);
  assert.equal(recovered.payload?.valorVendaEstoque, 215000);
  assert.equal(recovered.lastGoodAt, recoveredPayload.atualizadoEm);
});

test("arquivo demo do app WPF (metricas-demo.json) segue o contrato válido e sem PII ou placa", () => {
  const demoPath = path.resolve(
    process.cwd(),
    "painel-windows/src/PainelGaragem/demo/metricas-demo.json",
  );
  const raw = fs.readFileSync(demoPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;

  assert.equal(isValidPainelLojaPayload(parsed), true);
  if (!isValidPainelLojaPayload(parsed)) return;

  assert.equal(parsed.modo, "demo");
  assert.equal(parsed.fusoHorario, "America/Sao_Paulo");
  assert.equal(parsed.vendasPorMes.length, 6);
  for (const row of parsed.vendasPorMes) {
    assert.deepEqual(Object.keys(row).sort(), ["mes", "quantidade"]);
  }
  assert.equal(parsed.whatsapp.status, "em_breve");
  assert.equal(parsed.anuncios.facebook.status, "em_breve");
  assert.equal(parsed.anuncios.olx.status, "em_breve");
  assert.equal(parsed.anuncios.instagram.status, "em_breve");

  for (const forbidden of ["placa", "plate", "cpf", "chassi", "renavam", "telefone", "cliente"]) {
    assert.equal(raw.toLowerCase().includes(forbidden), false);
  }
});
