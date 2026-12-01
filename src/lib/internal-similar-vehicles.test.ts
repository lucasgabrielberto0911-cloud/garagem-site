import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { POST } from "@/app/api/internal/estoque/parecidos/route";
import {
  NVIDIA_EMBED_ENDPOINT,
  NVIDIA_EMBED_MODEL,
  NVIDIA_RERANK_ENDPOINT,
  NVIDIA_RERANK_MODEL,
  clearNvidiaRetrievalCacheForTests,
} from "./admin-ai/nvidia-client";
import {
  buildPublicVehiclePassage,
  sanitizePublicSearchText,
  type PublicSimilarVehicleRow,
} from "./internal-similar-vehicles";
import { prisma } from "./prisma";
import { mockPrismaMethod } from "./test-mock";

const origClawSecret = process.env.CLAW_LEADS_SECRET;
const origNvidiaKey = process.env.ADMIN_AI_NVIDIA_API_KEY;
const origNvidiaFallback = process.env.NVIDIA_API_KEY;

beforeEach(() => {
  process.env.CLAW_LEADS_SECRET = "segredo-claw-estoque-123";
  process.env.ADMIN_AI_NVIDIA_API_KEY = "chave-nvidia-mock-xyz";
  delete process.env.NVIDIA_API_KEY;
  clearNvidiaRetrievalCacheForTests();
});

afterEach(() => {
  if (origClawSecret === undefined) delete process.env.CLAW_LEADS_SECRET;
  else process.env.CLAW_LEADS_SECRET = origClawSecret;
  if (origNvidiaKey === undefined) delete process.env.ADMIN_AI_NVIDIA_API_KEY;
  else process.env.ADMIN_AI_NVIDIA_API_KEY = origNvidiaKey;
  if (origNvidiaFallback === undefined) delete process.env.NVIDIA_API_KEY;
  else process.env.NVIDIA_API_KEY = origNvidiaFallback;
  clearNvidiaRetrievalCacheForTests();
});

const stock: PublicSimilarVehicleRow[] = [
  {
    id: "cm00000000000000000000001",
    category: "carro",
    brand: "Nissan",
    model: "Kicks",
    version: "Advance 1.6 CVT",
    year: 2022,
    yearModel: 2023,
    km: 32000,
    price: 109900,
    fuel: "Flex",
    transmission: "CVT",
    color: "Prata",
    engine: "1.6",
    doors: 4,
    description: "SUV compacto bem conservado.",
    accessories: ["Ar-condicionado", "Câmera de ré"],
    status: "disponivel",
    historical: false,
  },
  {
    id: "cm00000000000000000000002",
    category: "carro",
    brand: "Hyundai",
    model: "Creta",
    version: "Comfort 1.0 Turbo",
    year: 2022,
    yearModel: 2022,
    km: 41000,
    price: 114900,
    fuel: "Flex",
    transmission: "Automático",
    color: "Branco",
    engine: "1.0 Turbo",
    doors: 4,
    description: "SUV automático completo.",
    accessories: ["Multimídia", "Direção elétrica"],
    status: "disponivel",
    historical: false,
  },
  {
    id: "cm00000000000000000000003",
    category: "carro",
    brand: "Fiat",
    model: "Strada",
    version: "Endurance 1.4",
    year: 2021,
    yearModel: 2021,
    km: 68000,
    price: 78900,
    fuel: "Flex",
    transmission: "Manual",
    color: "Branco",
    engine: "1.4",
    doors: 2,
    description: "Picape manual para trabalho.",
    accessories: ["Ar-condicionado"],
    status: "disponivel",
    historical: false,
  },
];

function req(body: unknown, auth?: string | null) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (auth !== null) {
    headers.set("Authorization", auth ?? `Bearer ${process.env.CLAW_LEADS_SECRET}`);
  }
  return new Request("http://127.0.0.1/api/internal/estoque/parecidos", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("parecidos exige CLAW_LEADS_SECRET válido (401)", async (t) => {
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Não deveria chamar NVIDIA");
  });
  assert.equal((await POST(req({ query: "Kicks" }, null))).status, 401);
  assert.equal((await POST(req({ query: "Kicks" }, "Bearer errado"))).status, 401);
  delete process.env.CLAW_LEADS_SECRET;
  assert.equal((await POST(req({ query: "Kicks" }, "Bearer qualquer"))).status, 401);
  assert.equal(fetchSpy.mock.callCount(), 0);
});

test("parecidos usa Embed + Rerank apenas no estoque disponível e devolve formato completo", async (t) => {
  const findMany = mockPrismaMethod(t, prisma.vehicle, "findMany", async () => stock);
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  t.mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ url: String(url), body });

    if (String(url) === NVIDIA_EMBED_ENDPOINT) {
      assert.equal(body.model, NVIDIA_EMBED_MODEL);
      if (body.input_type === "query") {
        return Response.json({
          data: [{ index: 0, embedding: [1, 0] }],
        });
      }
      assert.equal(body.input_type, "passage");
      return Response.json({
        data: [
          { index: 0, embedding: [0.95, 0.05] }, // Kicks
          { index: 1, embedding: [0.92, 0.08] }, // Creta
          { index: 2, embedding: [0.1, 0.99] }, // Strada
        ],
      });
    }

    assert.equal(String(url), NVIDIA_RERANK_ENDPOINT);
    assert.equal(body.model, NVIDIA_RERANK_MODEL);
    // Rerank coloca Creta (índice 1) acima de Kicks (índice 0) para validar que a ordem vem do rerank.
    return Response.json({
      rankings: [
        { index: 1, logit: 4.2 },
        { index: 0, logit: 3.9 },
        { index: 2, logit: -1.5 },
      ],
    });
  });

  const res = await POST(req({ query: "Kicks automático", limit: 2 }));
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.equal(json.items.length, 2);

  assert.equal(json.items[0].id, stock[1]!.id);
  assert.equal(json.items[0].transmission, "Automático");
  assert.equal(json.items[0].price, 114900);
  assert.equal(json.items[0].year, 2022);
  assert.equal(json.items[0].yearModel, 2022);
  assert.equal(json.items[0].km, 41000);
  assert.match(json.items[0].url, /^https:\/\/www\.suagaragem\.net\/estoque\/hyundai-creta-/);

  assert.equal(json.items[1].id, stock[0]!.id);
  assert.equal(json.items[1].transmission, "Automático"); // CVT normalizado para Automático

  // Confirma que consultou apenas estoque público disponível (não histórico).
  const whereArg = (findMany.mock.calls[0]!.arguments[0] as { where: Record<string, unknown> }).where;
  assert.equal(whereArg.status, "disponivel");
  assert.equal(whereArg.historical, false);
  assert.equal(calls.length, 3);
});

test("sanitizePublicSearchText remove nomes próprios típicos e PII preservando marca/modelo", () => {
  const kicksQuery = sanitizePublicSearchText("João Silva quer um Kicks");
  assert.ok(!kicksQuery.includes("João"), kicksQuery);
  assert.ok(!kicksQuery.includes("Silva"), kicksQuery);
  assert.ok(kicksQuery.includes("Kicks"), kicksQuery);

  const civicQuery = sanitizePublicSearchText(
    "Maria da Silva procura Honda Civic Touring automático",
  );
  assert.ok(!civicQuery.includes("Maria"), civicQuery);
  assert.ok(!civicQuery.includes("Silva"), civicQuery);
  assert.ok(civicQuery.includes("Honda Civic Touring"), civicQuery);

  const hb20Query = sanitizePublicSearchText(
    "Pedro Henrique de Souza quer HB20 2022 telefone (27) 99999-1234 maria@exemplo.com CPF 123.456.789-01",
  );
  for (const forbidden of [
    "Pedro",
    "Henrique",
    "Souza",
    "99999",
    "maria@exemplo.com",
    "123.456",
  ]) {
    assert.ok(!hb20Query.includes(forbidden), `Vazou ${forbidden} em: ${hb20Query}`);
  }
  assert.ok(hb20Query.includes("HB20"), hb20Query);

  const uncommonName = sanitizePublicSearchText(
    "Waldemar Mendonça procura Nissan Kicks Advance 1.6 CVT",
  );
  assert.ok(!uncommonName.includes("Waldemar"), uncommonName);
  assert.ok(!uncommonName.includes("Mendonça"), uncommonName);
  assert.ok(uncommonName.includes("Nissan Kicks Advance 1.6 CVT"), uncommonName);

  const lowerName = sanitizePublicSearchText("joão silva quer um kicks");
  assert.ok(!lowerName.includes("joão"), lowerName);
  assert.ok(!lowerName.includes("silva"), lowerName);
  assert.ok(lowerName.includes("kicks"), lowerName);

  const introName = sanitizePublicSearchText("meu nome é Carlos Eduardo quero um Corolla");
  assert.ok(!introName.includes("Carlos"), introName);
  assert.ok(!introName.includes("Eduardo"), introName);
  assert.ok(introName.includes("Corolla"), introName);
});

test("parecidos nunca envia nome de cliente, PII nem texto de veículo vendido para a NVIDIA", async (t) => {
  const soldRef: PublicSimilarVehicleRow = {
    ...stock[0]!,
    id: "cm00000000000000000000099",
    brand: "Renault",
    model: "Captur",
    description: "Texto secreto de carro vendido",
    status: "vendido",
    price: 99999,
  };
  const findFirst = mockPrismaMethod(t, prisma.vehicle, "findFirst", async () => soldRef);
  mockPrismaMethod(t, prisma.vehicle, "findMany", async () => [stock[1]!]);

  const sentBodies: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    const raw = String(init?.body ?? "");
    sentBodies.push(raw);
    if (String(url) === NVIDIA_EMBED_ENDPOINT) {
      return Response.json({ data: [{ index: 0, embedding: [1, 0] }] });
    }
    return Response.json({ rankings: [{ index: 0, logit: 2.5 }] });
  });

  // Passa nome solto sem prefixo, dado pessoal misturado na query, vehicleId vendido e campos extras proibidos.
  const res = await POST(
    req({
      query:
        "João Silva quer um Kicks automático CPF 123.456.789-01 (27) 99999-1234 teste@exemplo.com placa ABC1D23",
      vehicleId: soldRef.id,
      name: "Maria Secreta",
      phone: "27988887777",
      cpf: "111.222.333-44",
    }),
  );
  assert.equal(res.status, 200);

  // Confirma que a busca da referência exige estoque público disponível (status disponivel, historical false).
  const refWhere = (findFirst.mock.calls[0]!.arguments[0] as { where: Record<string, unknown> }).where;
  assert.equal(refWhere.id, soldRef.id);
  assert.equal(refWhere.status, "disponivel");
  assert.equal(refWhere.historical, false);

  const combined = sentBodies.join("\n");
  assert.ok(combined.includes("Kicks"), "Modelo da busca deve ser preservado");
  for (const forbidden of [
    "João",
    "Silva",
    "Maria",
    "123.456",
    "111.222",
    "99999",
    "98888",
    "teste@exemplo.com",
    "ABC1D23",
    "99.999",
    "Captur",
    "Texto secreto de carro vendido",
  ]) {
    assert.ok(!combined.includes(forbidden), `Dado proibido enviado à NVIDIA: ${forbidden}`);
  }
  assert.ok(!buildPublicVehiclePassage(soldRef).includes("99.999"));
});

test("parecidos com vehicleId vendido e sem query responde 404 sem chamar a NVIDIA", async (t) => {
  const soldRef: PublicSimilarVehicleRow = {
    ...stock[0]!,
    id: "cm00000000000000000000088",
    status: "vendido",
    historical: false,
  };
  const findFirst = mockPrismaMethod(t, prisma.vehicle, "findFirst", async () => soldRef);
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Não deveria chamar NVIDIA para referência vendida");
  });

  const res = await POST(req({ vehicleId: soldRef.id }));
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.match(body.error, /não encontrado/i);
  assert.equal(fetchSpy.mock.callCount(), 0);

  const refWhere = (findFirst.mock.calls[0]!.arguments[0] as { where: Record<string, unknown> }).where;
  assert.equal(refWhere.status, "disponivel");
  assert.equal(refWhere.historical, false);
});

test("parecidos retorna 503 claro sem chave NVIDIA ou quando provedor falha, sem vazar segredo", async (t) => {
  mockPrismaMethod(t, prisma.vehicle, "findMany", async () => [stock[0]!]);

  // 1. Sem chave configurada -> 503 sem chamar rede.
  delete process.env.ADMIN_AI_NVIDIA_API_KEY;
  const fetchSpy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Não deveria chamar rede sem chave");
  });
  const noKeyRes = await POST(req({ query: "SUV" }));
  assert.equal(noKeyRes.status, 503);
  const noKeyBody = await noKeyRes.json();
  assert.equal(noKeyBody.ok, false);
  assert.match(noKeyBody.error, /indisponível/i);
  assert.equal(fetchSpy.mock.callCount(), 0);

  // 2. Provedor retorna 500 -> 503 sem vazar a chave.
  process.env.ADMIN_AI_NVIDIA_API_KEY = "nvapi-segredo-ultra-confidencial";
  fetchSpy.mock.mockImplementation(async () => new Response("erro interno", { status: 500 }));
  const failRes = await POST(req({ query: "SUV" }));
  assert.equal(failRes.status, 503);
  const failText = await failRes.text();
  assert.ok(!failText.includes("nvapi-segredo-ultra-confidencial"));
});
