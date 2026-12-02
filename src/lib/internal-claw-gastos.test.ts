import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import { POST as createGastoPOST } from "@/app/api/internal/gastos/route";
import { POST as uploadSignPOST } from "@/app/api/internal/gastos/upload/route";
import { GET as searchVehiclesGET } from "@/app/api/internal/gastos/veiculos/route";
import { localDateInput } from "./admin-date";
import { hasValidClawBearerAuth, hasValidClawGastosAuth } from "./internal-auth";
import {
  CLAW_GASTOS_VEHICLE_SEARCH_SELECT,
  MAX_RECEIPT_BYTES,
  detectReceiptFileType,
  sanitizeReceiptName,
} from "./internal-claw-gastos";
import { prisma } from "./prisma";
import { clearRateLimit } from "./rate-limit";
import { mockPrismaMethod } from "./test-mock";

const FAKE_GASTOS_TOKEN = "token-ficticio-claw-gastos-teste-999999";
const FAKE_LEADS_SECRET = "segredo-ficticio-claw-leads-teste-111111";

const origEnv = {
  CLAW_GASTOS_TOKEN: process.env.CLAW_GASTOS_TOKEN,
  CLAW_LEADS_SECRET: process.env.CLAW_LEADS_SECRET,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  RATE_LIMIT_MEMORY_ONLY: process.env.RATE_LIMIT_MEMORY_ONLY,
};

let ipCounter = 1;
function uniqueIp() {
  return `10.20.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
}

function todayIso() {
  return localDateInput(new Date());
}

function addDaysIso(days: number) {
  return localDateInput(new Date(Date.now() + days * 86_400_000));
}

// Magic bytes mínimos válidos para cada formato suportado
const SAMPLE_PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const SAMPLE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const SAMPLE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const SAMPLE_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const SAMPLE_ELF = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
const SAMPLE_PE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

type StoredVehicle = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  color: string | null;
  status: string;
  // Campos sensíveis propositadamente presentes no banco fictício para testar que nunca vazam
  plate: string;
  chassis: string;
  renavam: string;
  purchasePrice: number;
};

type StoredCost = {
  id: string;
  vehicleId: string;
  kind: string;
  description: string;
  amount: number;
  incurredAt: Date;
  receiptUrl: string | null;
  receiptName: string | null;
  idempotencyKey: string | null;
  payloadHash: string | null;
  createdAt: Date;
};

function setupMockSupabaseStorage(t: TestContext) {
  const uploaded: Array<{ path: string; contentType: string; size: number }> = [];
  const removed: string[] = [];
  const signedPaths: string[] = [];
  let failUpload = false;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const url = req.url ?? "";
      const method = req.method ?? "GET";
      res.setHeader("Content-Type", "application/json");

      if (method === "GET" && url === "/storage/v1/bucket/documentos") {
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            id: "documentos",
            name: "documentos",
            public: false,
            file_size_limit: MAX_RECEIPT_BYTES,
          }),
        );
        return;
      }

      if (method === "POST" && url.startsWith("/storage/v1/object/upload/sign/documentos/")) {
        const path = decodeURIComponent(
          url.slice("/storage/v1/object/upload/sign/documentos/".length),
        );
        signedPaths.push(path);
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            url: `/object/upload/sign/documentos/${path}?token=signed-token-ficticio`,
          }),
        );
        return;
      }

      if (method === "POST" && url.startsWith("/storage/v1/object/documentos/")) {
        if (failUpload) {
          res.statusCode = 500;
          res.end(JSON.stringify({ statusCode: "500", error: "storage_down", message: "fail" }));
          return;
        }
        const path = decodeURIComponent(
          url.slice("/storage/v1/object/documentos/".length),
        );
        const body = Buffer.concat(chunks);
        uploaded.push({
          path,
          contentType: String(req.headers["content-type"] ?? ""),
          size: body.byteLength,
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ Id: "obj-1", Key: `documentos/${path}` }));
        return;
      }

      if (method === "DELETE" && url === "/storage/v1/object/documentos") {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          prefixes?: string[];
        };
        for (const p of parsed.prefixes ?? []) removed.push(p);
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: "not_found" }));
    });
  });

  const ready = new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${addr.port}`;
      process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-local-test-only";
      resolve();
    });
  });

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  return {
    ready,
    uploaded,
    removed,
    signedPaths,
    setFailUpload(value: boolean) {
      failUpload = value;
    },
  };
}

function setupMockDb(
  t: TestContext,
  seed: { vehicles?: StoredVehicle[]; costs?: StoredCost[] } = {},
) {
  const vehicles: StoredVehicle[] = [...(seed.vehicles ?? [])];
  const costs: StoredCost[] = [...(seed.costs ?? [])];
  let seq = 1;
  let lastVehicleFindManySelect: Record<string, unknown> | undefined;
  let failCreateWith: unknown = null;
  let failFindUniqueWith: unknown = null;
  let beforeCreateHook: (() => void) | null = null;

  const findCostByKey = async (args: {
    where: { idempotencyKey?: string };
  }) => {
    if (failFindUniqueWith) throw failFindUniqueWith;
    const key = args.where.idempotencyKey;
    if (!key) return null;
    return costs.find((c) => c.idempotencyKey === key) ?? null;
  };

  mockPrismaMethod(t, prisma.vehicle, "findUnique", async (args: { where: { id: string } }) => {
    const found = vehicles.find((v) => v.id === args.where.id);
    return found ? { id: found.id } : null;
  });

  mockPrismaMethod(
    t,
    prisma.vehicle,
    "findMany",
    async (args?: { select?: Record<string, boolean> }) => {
      lastVehicleFindManySelect = args?.select;
      return vehicles.map((v) => {
        if (!args?.select) return v;
        const projected: Record<string, unknown> = {};
        for (const [key, enabled] of Object.entries(args.select)) {
          if (enabled && key in v) {
            projected[key] = v[key as keyof StoredVehicle];
          }
        }
        return projected;
      });
    },
  );

  mockPrismaMethod(t, prisma.vehicleCost, "findUnique", findCostByKey);

  const tx = {
    $queryRaw: async () => [],
    vehicleCost: {
      create: async (args: { data: Partial<StoredCost> }) => {
        if (beforeCreateHook) beforeCreateHook();
        if (failCreateWith) throw failCreateWith;
        if (
          args.data.idempotencyKey &&
          costs.some((c) => c.idempotencyKey === args.data.idempotencyKey)
        ) {
          throw Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          });
        }
        const row: StoredCost = {
          id: `cost-ficticio-${seq++}`,
          vehicleId: args.data.vehicleId ?? "",
          kind: args.data.kind ?? "mecanica",
          description: args.data.description ?? "",
          amount: args.data.amount ?? 0,
          incurredAt: args.data.incurredAt ?? new Date(),
          receiptUrl: args.data.receiptUrl ?? null,
          receiptName: args.data.receiptName ?? null,
          idempotencyKey: args.data.idempotencyKey ?? null,
          payloadHash: args.data.payloadHash ?? null,
          createdAt: new Date(),
        };
        costs.push(row);
        return { id: row.id, receiptUrl: row.receiptUrl };
      },
    },
  };

  mockPrismaMethod(
    t,
    prisma,
    "$transaction",
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  );

  return {
    vehicles,
    costs,
    getLastVehicleSelect: () => lastVehicleFindManySelect,
    setFailCreate(err: unknown) {
      failCreateWith = err;
    },
    setFailFindUnique(err: unknown) {
      failFindUniqueWith = err;
    },
    setBeforeCreateHook(hook: (() => void) | null) {
      beforeCreateHook = hook;
    },
  };
}

function makeMultipartRequest(options: {
  fields?: Record<string, string>;
  file?: File | null;
  auth?: string | null;
  idempotencyKey?: string | null;
  ip?: string;
  extraHeaders?: Record<string, string>;
}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(options.fields ?? {})) {
    form.append(k, v);
  }
  if (options.file) {
    form.append("receipt", options.file);
  }
  const headers = new Headers(options.extraHeaders);
  headers.set("x-forwarded-for", options.ip ?? uniqueIp());
  if (options.auth !== null) {
    headers.set("Authorization", options.auth ?? `Bearer ${FAKE_GASTOS_TOKEN}`);
  }
  if (options.idempotencyKey !== null) {
    headers.set(
      "Idempotency-Key",
      options.idempotencyKey ?? `claw-gasto-chave-${Math.random().toString(36).slice(2, 12)}12345`,
    );
  }
  return new Request("http://127.0.0.1/api/internal/gastos", {
    method: "POST",
    headers,
    body: form,
  });
}

beforeEach(() => {
  process.env.CLAW_GASTOS_TOKEN = FAKE_GASTOS_TOKEN;
  process.env.CLAW_LEADS_SECRET = FAKE_LEADS_SECRET;
  process.env.RATE_LIMIT_MEMORY_ONLY = "1";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

afterEach(() => {
  for (const [key, value] of Object.entries(origEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("auth: exige CLAW_GASTOS_TOKEN válido (401 sem token, errado, CLAW_LEADS_SECRET ou var ausente) sem quebrar leads", async (t) => {
  setupMockDb(t, {
    vehicles: [
      {
        id: "veh-auth-1",
        brand: "Nissan",
        model: "Kicks",
        version: "SV",
        year: 2019,
        yearModel: 2019,
        color: "Prata",
        status: "disponivel",
        plate: "XXX0X00",
        chassis: "9BW00000000000000",
        renavam: "00000000000",
        purchasePrice: 60000,
      },
    ],
  });

  // Helper de leads continua funcionando apenas com CLAW_LEADS_SECRET
  assert.equal(
    hasValidClawBearerAuth(
      new Request("http://127.0.0.1/", {
        headers: { Authorization: `Bearer ${FAKE_LEADS_SECRET}` },
      }),
    ),
    true,
  );
  assert.equal(
    hasValidClawGastosAuth(
      new Request("http://127.0.0.1/", {
        headers: { Authorization: `Bearer ${FAKE_LEADS_SECRET}` },
      }),
    ),
    false,
  );

  // Sem token -> 401 sem corpo
  const noAuthPost = await createGastoPOST(
    makeMultipartRequest({ auth: null, fields: { vehicleId: "veh-auth-1" } }),
  );
  assert.equal(noAuthPost.status, 401);
  assert.equal(await noAuthPost.text(), "");
  assert.equal(noAuthPost.headers.get("cache-control"), "no-store");

  // Token errado -> 401
  assert.equal(
    (
      await createGastoPOST(
        makeMultipartRequest({ auth: "Bearer token-errado-123" }),
      )
    ).status,
    401,
  );

  // Token do CLAW_LEADS_SECRET não autoriza gastos (menor privilégio)
  assert.equal(
    (
      await createGastoPOST(
        makeMultipartRequest({ auth: `Bearer ${FAKE_LEADS_SECRET}` }),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await searchVehiclesGET(
        new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=kicks", {
          headers: {
            Authorization: `Bearer ${FAKE_LEADS_SECRET}`,
            "x-forwarded-for": uniqueIp(),
          },
        }),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await uploadSignPOST(
        new Request("http://127.0.0.1/api/internal/gastos/upload", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${FAKE_LEADS_SECRET}`,
            "Content-Type": "application/json",
            "x-forwarded-for": uniqueIp(),
          },
          body: JSON.stringify({ vehicleId: "veh-auth-1", type: "application/pdf", size: 100 }),
        }),
      )
    ).status,
    401,
  );

  // Variável ausente -> sempre 401
  delete process.env.CLAW_GASTOS_TOKEN;
  assert.equal(
    (
      await createGastoPOST(
        makeMultipartRequest({ auth: `Bearer ${FAKE_GASTOS_TOKEN}` }),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await searchVehiclesGET(
        new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=kicks", {
          headers: {
            Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
            "x-forwarded-for": uniqueIp(),
          },
        }),
      )
    ).status,
    401,
  );
});

test("busca de veículos: inclui em_preparacao/reservado/vendido, tokens AND sem acento, limite 10 e NUNCA vaza dados sensíveis", async (t) => {
  const sensitiveVehicles: StoredVehicle[] = [
    {
      id: "veh-kicks-prep",
      brand: "Nissan",
      model: "Kicks",
      version: "SV 1.6",
      year: 2019,
      yearModel: 2019,
      color: "Prata",
      status: "em_preparacao",
      plate: "FKT1A23",
      chassis: "94DFCA12345678901",
      renavam: "12345678901",
      purchasePrice: 68500,
    },
    {
      id: "veh-citroen-vendido",
      brand: "Citroën",
      model: "C4 Cactus",
      version: "Feel Pack",
      year: 2020,
      yearModel: 2021,
      color: "Branco Pérola",
      status: "vendido",
      plate: "FKT2B34",
      chassis: "935ZZZ00000000002",
      renavam: "98765432100",
      purchasePrice: 71000,
    },
    {
      id: "veh-kicks-res",
      brand: "Nissan",
      model: "Kicks",
      version: "SL",
      year: 2019,
      yearModel: 2019,
      color: "Cinza",
      status: "reservado",
      plate: "FKT3C45",
      chassis: "94DFCA12345678903",
      renavam: "11122233344",
      purchasePrice: 73000,
    },
    ...Array.from({ length: 12 }, (_, idx) => ({
      id: `veh-onix-${idx + 1}`,
      brand: "Chevrolet",
      model: "Onix",
      version: "LT",
      year: 2022,
      yearModel: 2022,
      color: "Branco",
      status: "disponivel",
      plate: `FKT${idx}Z99`,
      chassis: `9BG00000000000${String(idx).padStart(3, "0")}`,
      renavam: `555000000${String(idx).padStart(2, "0")}`,
      purchasePrice: 54000,
    })),
  ];

  const db = setupMockDb(t, { vehicles: sensitiveVehicles });

  // Busca sem q -> 400
  const emptyRes = await searchVehiclesGET(
    new Request("http://127.0.0.1/api/internal/gastos/veiculos", {
      headers: { Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`, "x-forwarded-for": uniqueIp() },
    }),
  );
  assert.equal(emptyRes.status, 400);

  // Busca com tokens em AND incluindo em_preparacao e reservado
  const kicksRes = await searchVehiclesGET(
    new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=KICKS%202019", {
      headers: { Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`, "x-forwarded-for": uniqueIp() },
    }),
  );
  assert.equal(kicksRes.status, 200);
  const kicksText = await kicksRes.text();
  const kicksJson = JSON.parse(kicksText) as {
    ok: boolean;
    vehicles: Array<Record<string, unknown>>;
  };
  assert.equal(kicksJson.ok, true);
  assert.equal(kicksJson.vehicles.length, 2);
  assert.deepEqual(
    kicksJson.vehicles.map((v) => v.status).sort(),
    ["em_preparacao", "reservado"],
  );
  // Verifica exatamente as 4 chaves permitidas
  for (const item of kicksJson.vehicles) {
    assert.deepEqual(Object.keys(item).sort(), ["id", "label", "status", "year"]);
  }
  // Nunca contém dados sensíveis
  for (const forbidden of [
    "FKT1A23",
    "94DFCA12345678901",
    "12345678901",
    "68500",
    "plate",
    "chassis",
    "renavam",
    "purchasePrice",
    "cpf",
  ]) {
    assert.equal(kicksText.includes(forbidden), false, `vazou ${forbidden}`);
  }
  // E o select do Prisma nunca pediu colunas sensíveis
  assert.deepEqual(db.getLastVehicleSelect(), CLAW_GASTOS_VEHICLE_SEARCH_SELECT);

  // Busca sem acento encontra Citroën vendido + cor com acento (Pérola)
  const citroenRes = await searchVehiclesGET(
    new Request(
      "http://127.0.0.1/api/internal/gastos/veiculos?q=citroen%20perola%202021",
      {
        headers: { Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`, "x-forwarded-for": uniqueIp() },
      },
    ),
  );
  assert.equal(citroenRes.status, 200);
  const citroenJson = (await citroenRes.json()) as {
    vehicles: Array<{ id: string; status: string; year: number }>;
  };
  assert.equal(citroenJson.vehicles.length, 1);
  assert.equal(citroenJson.vehicles[0]?.id, "veh-citroen-vendido");
  assert.equal(citroenJson.vehicles[0]?.status, "vendido");
  assert.equal(citroenJson.vehicles[0]?.year, 2021);

  // Limite máximo de 10 resultados
  const onixRes = await searchVehiclesGET(
    new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=onix%202022", {
      headers: { Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`, "x-forwarded-for": uniqueIp() },
    }),
  );
  assert.equal(onixRes.status, 200);
  const onixJson = (await onixRes.json()) as { vehicles: unknown[] };
  assert.equal(onixJson.vehicles.length, 10);
});

test("validação de campos: kind, outro sem descrição, amount, incurredAt, Idempotency-Key e vehicleId inexistente (404)", async (t) => {
  const storage = setupMockSupabaseStorage(t);
  await storage.ready;
  setupMockDb(t, {
    vehicles: [
      {
        id: "veh-val-1",
        brand: "Honda",
        model: "Fit",
        version: "EX",
        year: 2018,
        yearModel: 2018,
        color: "Cinza",
        status: "disponivel",
        plate: "FKT0A00",
        chassis: "93H00000000000000",
        renavam: "00000000001",
        purchasePrice: 50000,
      },
    ],
  });

  const baseFields = {
    vehicleId: "veh-val-1",
    kind: "mecanica",
    amount: "350.00",
    incurredAt: todayIso(),
    description: "Troca de óleo",
  };

  // Idempotency-Key ausente / curta / caracteres inválidos -> 400
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: baseFields, idempotencyKey: null }))).status,
    400,
  );
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: baseFields, idempotencyKey: "curta" }))).status,
    400,
  );
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: baseFields, idempotencyKey: "chave com espaco 123456" }))).status,
    400,
  );

  // kind inválido -> 400
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: { ...baseFields, kind: "combustivel" } }))).status,
    400,
  );

  // kind "outro" sem descrição -> 400
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: { ...baseFields, kind: "outro", description: "   " } }))).status,
    400,
  );

  // descrição > 500 chars -> 400
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: { ...baseFields, description: "a".repeat(501) } }))).status,
    400,
  );

  // amount inválido: NaN, Infinity, 0, negativo, > 1_000_000, > 2 casas, vírgula -> 400
  for (const badAmount of ["NaN", "Infinity", "0", "0.00", "-10", "1000000.01", "10.123", "350,00", "1e3", ""]) {
    const res = await createGastoPOST(
      makeMultipartRequest({ fields: { ...baseFields, amount: badAmount } }),
    );
    assert.equal(res.status, 400, `amount ${badAmount} deveria retornar 400`);
  }

  // incurredAt inválido: formato ruim, dia inexistente, futuro > hoje+1, data absurda -> 400
  for (const badDate of ["01/12/2026", "2026-02-30", addDaysIso(2), "1999-12-31", "1800-01-01", ""]) {
    const res = await createGastoPOST(
      makeMultipartRequest({ fields: { ...baseFields, incurredAt: badDate } }),
    );
    assert.equal(res.status, 400, `incurredAt ${badDate} deveria retornar 400`);
  }

  // vehicleId inexistente -> 404 (e NÃO sobe comprovante no Storage!)
  const pdfFile = new File([SAMPLE_PDF], "pix.pdf", { type: "application/pdf" });
  const notFoundRes = await createGastoPOST(
    makeMultipartRequest({
      fields: { ...baseFields, vehicleId: "veh-nao-existe" },
      file: pdfFile,
    }),
  );
  assert.equal(notFoundRes.status, 404);
  assert.equal(storage.uploaded.length, 0);

  // kind "outro" COM descrição e data hoje+1 (sem comprovante) -> 201 sem receiptUrl
  const okOutro = await createGastoPOST(
    makeMultipartRequest({
      fields: {
        ...baseFields,
        kind: "outro",
        description: "Chaveiro reserva",
        incurredAt: addDaysIso(1),
        amount: "1000000",
      },
    }),
  );
  assert.equal(okOutro.status, 201);
  const okOutroJson = (await okOutro.json()) as Record<string, unknown>;
  assert.equal(okOutroJson.ok, true);
  assert.equal(okOutroJson.duplicate, false);
  assert.equal("receiptUrl" in okOutroJson, false);

  // Arquivo vazio -> 400
  const emptyFile = new File([], "vazio.pdf", { type: "application/pdf" });
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: baseFields, file: emptyFile }))).status,
    400,
  );

  // Enviar receipt e receiptRef simultaneamente -> 400 sem subir arquivo
  assert.equal(
    (
      await createGastoPOST(
        makeMultipartRequest({
          fields: {
            ...baseFields,
            receiptRef:
              "private://documentos/veh-val-1/1700000000000-00000000-0000-4000-8000-000000000001.pdf",
          },
          file: new File([SAMPLE_PDF], "pix.pdf", { type: "application/pdf" }),
        }),
      )
    ).status,
    400,
  );
  assert.equal(storage.uploaded.length, 0);
});

test("arquivo: rejeita executável disfarçado e > 12 MB; aceita PDF/JPEG/PNG/WEBP válidos com magic bytes e sanitiza nome", async (t) => {
  const storage = setupMockSupabaseStorage(t);
  await storage.ready;
  const db = setupMockDb(t, {
    vehicles: [
      {
        id: "veh-file-1",
        brand: "Toyota",
        model: "Corolla",
        version: "XEi",
        year: 2020,
        yearModel: 2020,
        color: "Prata",
        status: "disponivel",
        plate: "FKT0F01",
        chassis: "9BR00000000000001",
        renavam: "00000000002",
        purchasePrice: 95000,
      },
    ],
  });

  // Unidade pura de magic bytes e sanitização
  assert.equal(detectReceiptFileType(SAMPLE_ELF), null);
  assert.equal(detectReceiptFileType(SAMPLE_PE), null);
  assert.deepEqual(detectReceiptFileType(SAMPLE_PDF), { mime: "application/pdf", ext: "pdf" });
  assert.deepEqual(detectReceiptFileType(SAMPLE_JPEG), { mime: "image/jpeg", ext: "jpg" });
  assert.deepEqual(detectReceiptFileType(SAMPLE_PNG), { mime: "image/png", ext: "png" });
  assert.deepEqual(detectReceiptFileType(SAMPLE_WEBP), { mime: "image/webp", ext: "webp" });
  assert.equal(
    sanitizeReceiptName("../../etc/passwd\u0000pix.pdf", "pdf"),
    "passwdpix.pdf",
  );
  assert.equal(sanitizeReceiptName("C:\\Users\\Lucas\\..\\.hidden", "jpg").includes(".."), false);
  assert.ok(sanitizeReceiptName(`${"a".repeat(300)}.pdf`, "pdf").length <= 250);

  const baseFields = {
    vehicleId: "veh-file-1",
    kind: "mecanica",
    amount: "220.50",
    incurredAt: todayIso(),
    description: "Alinhamento",
  };

  // Executável ELF disfarçado com Content-Type image/jpeg e nome .jpg -> 400 sem subir ao Storage
  const fakeJpg = new File([SAMPLE_ELF], "comprovante.jpg", { type: "image/jpeg" });
  const fakeRes = await createGastoPOST(
    makeMultipartRequest({ fields: baseFields, file: fakeJpg }),
  );
  assert.equal(fakeRes.status, 400);
  assert.equal(storage.uploaded.length, 0);

  // Executável Windows PE/MZ disfarçado de PDF -> 400 sem subir
  const fakePdf = new File([SAMPLE_PE], "pix.pdf", { type: "application/pdf" });
  assert.equal(
    (await createGastoPOST(makeMultipartRequest({ fields: baseFields, file: fakePdf }))).status,
    400,
  );
  assert.equal(storage.uploaded.length, 0);

  // Content-Length > 12 MB rejeitado ANTES de ler o corpo -> 413
  const tooBigHeaderRes = await createGastoPOST(
    makeMultipartRequest({
      fields: baseFields,
      extraHeaders: { "content-length": String(MAX_RECEIPT_BYTES + 100_000) },
    }),
  );
  assert.equal(tooBigHeaderRes.status, 413);

  // Arquivo real > 12 MB (12 MB + 1 byte) -> 413 sem subir ao Storage
  const oversizedBytes = new Uint8Array(MAX_RECEIPT_BYTES + 1);
  oversizedBytes.set(SAMPLE_PDF, 0);
  const oversizedFile = new File([oversizedBytes], "gigante.pdf", {
    type: "application/pdf",
  });
  const tooBigFileRes = await createGastoPOST(
    makeMultipartRequest({ fields: baseFields, file: oversizedFile }),
  );
  assert.equal(tooBigFileRes.status, 413);
  assert.equal(storage.uploaded.length, 0);

  // Os 4 formatos válidos (PDF, JPEG, PNG, WEBP) sobem com nome gerado no servidor (mesmo se MIME do cliente vier errado)
  const validCases = [
    { bytes: SAMPLE_PDF, name: "../../pix-oficina.pdf", expectedExt: "pdf", expectedMime: "application/pdf" },
    { bytes: SAMPLE_JPEG, name: "foto.jpeg", expectedExt: "jpg", expectedMime: "image/jpeg" },
    { bytes: SAMPLE_PNG, name: "print.png", expectedExt: "png", expectedMime: "image/png" },
    { bytes: SAMPLE_WEBP, name: "recibo.webp", expectedExt: "webp", expectedMime: "image/webp" },
  ];

  for (const item of validCases) {
    // Envia propositalmente application/octet-stream para provar que o servidor confia só nos magic bytes
    const file = new File([item.bytes], item.name, { type: "application/octet-stream" });
    const res = await createGastoPOST(
      makeMultipartRequest({ fields: baseFields, file }),
    );
    assert.equal(res.status, 201, `formato ${item.expectedExt} deveria criar 201`);
    const json = (await res.json()) as {
      ok: boolean;
      costId: string;
      receiptUrl: string;
      duplicate: boolean;
    };
    assert.equal(json.ok, true);
    assert.equal(json.duplicate, false);
    assert.match(
      json.receiptUrl,
      new RegExp(`^private://documentos/veh-file-1/\\d+-[0-9a-f-]+\\.${item.expectedExt}$`),
    );
    const lastUpload: { path: string; contentType: string; size: number } | undefined =
      storage.uploaded[storage.uploaded.length - 1];
    assert.equal(lastUpload?.contentType, item.expectedMime);
  }

  // Confirma sanitização do receiptName salvo no banco (sem ../)
  assert.equal(db.costs[0]?.receiptName, "pix-oficina.pdf");
});

test("idempotência: repetição devolve 200 duplicate sem reenviar arquivo, payload diferente devolve 409, e corrida P2002 limpa arquivo duplicado", async (t) => {
  const storage = setupMockSupabaseStorage(t);
  await storage.ready;
  const db = setupMockDb(t, {
    vehicles: [
      {
        id: "veh-idem-1",
        brand: "Volkswagen",
        model: "T-Cross",
        version: "Comfortline",
        year: 2021,
        yearModel: 2021,
        color: "Branco",
        status: "disponivel",
        plate: "FKT0I01",
        chassis: "9BW00000000000002",
        renavam: "00000000003",
        purchasePrice: 89000,
      },
    ],
  });

  const fields = {
    vehicleId: "veh-idem-1",
    kind: "estetica",
    amount: "450.00",
    incurredAt: todayIso(),
    description: "Polimento cristalizado",
  };
  const key = "claw-idem-20261201-abc12345";

  // 1ª chamada -> 201 e sobe 1 arquivo
  const firstRes = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_PDF], "comprovante-pix.pdf", { type: "application/pdf" }),
      idempotencyKey: key,
    }),
  );
  assert.equal(firstRes.status, 201);
  const firstJson = (await firstRes.json()) as {
    ok: boolean;
    costId: string;
    receiptUrl: string;
    duplicate: boolean;
  };
  assert.equal(firstJson.duplicate, false);
  assert.equal(storage.uploaded.length, 1);
  assert.equal(db.costs.length, 1);

  // 2ª chamada idêntica -> 200 duplicate:true SEM criar gasto e SEM subir arquivo de novo
  const dupRes = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_PDF], "comprovante-pix.pdf", { type: "application/pdf" }),
      idempotencyKey: key,
    }),
  );
  assert.equal(dupRes.status, 200);
  const dupJson = (await dupRes.json()) as {
    ok: boolean;
    costId: string;
    receiptUrl: string;
    duplicate: boolean;
  };
  assert.deepEqual(dupJson, {
    ok: true,
    costId: firstJson.costId,
    receiptUrl: firstJson.receiptUrl,
    duplicate: true,
  });
  assert.equal(storage.uploaded.length, 1);
  assert.equal(db.costs.length, 1);

  // Mesma chave com payload diferente (valor mudou) -> 409 sem subir arquivo
  const conflictRes = await createGastoPOST(
    makeMultipartRequest({
      fields: { ...fields, amount: "499.00" },
      file: new File([SAMPLE_PDF], "comprovante-pix.pdf", { type: "application/pdf" }),
      idempotencyKey: key,
    }),
  );
  assert.equal(conflictRes.status, 409);
  assert.equal(storage.uploaded.length, 1);

  // Simula corrida simultânea: chave ainda não existe na leitura inicial, mas outra requisição insere antes do create -> P2002
  const raceKey = "claw-race-20261201-xyz98765";
  const uploadsBeforeRace = storage.uploaded.length;
  let winnerInserted = false;
  db.setBeforeCreateHook(() => {
    if (winnerInserted) return;
    winnerInserted = true;
    // Outra requisição concorrente grava primeiro com o mesmo payloadHash
    const original = db.costs[0]!;
    db.costs.push({
      ...original,
      id: "cost-vencedor-corrida",
      idempotencyKey: raceKey,
      receiptUrl: "private://documentos/veh-idem-1/1700000000000-00000000-0000-4000-8000-000000000001.pdf",
    });
  });

  const raceRes = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_PDF], "comprovante-pix.pdf", { type: "application/pdf" }),
      idempotencyKey: raceKey,
    }),
  );
  db.setBeforeCreateHook(null);

  assert.equal(raceRes.status, 200);
  const raceJson = (await raceRes.json()) as {
    ok: boolean;
    costId: string;
    receiptUrl: string;
    duplicate: boolean;
  };
  assert.equal(raceJson.duplicate, true);
  assert.equal(raceJson.costId, "cost-vencedor-corrida");
  // O arquivo subido pela requisição perdedora da corrida foi apagado do Storage!
  assert.equal(storage.uploaded.length, uploadsBeforeRace + 1);
  const orphanPath = storage.uploaded[storage.uploaded.length - 1]!.path;
  assert.ok(storage.removed.includes(orphanPath), "arquivo duplicado da corrida deveria ser apagado");

  // Corrida simultânea com payload DIVERGENTE -> 409 e apaga o arquivo recém-subido
  const raceConflictKey = "claw-race-conflict-20261201-9999";
  let conflictWinnerInserted = false;
  db.setBeforeCreateHook(() => {
    if (conflictWinnerInserted) return;
    conflictWinnerInserted = true;
    db.costs.push({
      ...db.costs[0]!,
      id: "cost-vencedor-conflito",
      idempotencyKey: raceConflictKey,
      payloadHash: "hash-completamente-diferente-de-outra-req",
    });
  });
  const raceConflictRes = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_JPEG], "foto.jpg", { type: "image/jpeg" }),
      idempotencyKey: raceConflictKey,
    }),
  );
  db.setBeforeCreateHook(null);
  assert.equal(raceConflictRes.status, 409);
  const conflictOrphanPath = storage.uploaded[storage.uploaded.length - 1]!.path;
  assert.ok(storage.removed.includes(conflictOrphanPath));
});

test("falha na gravação apaga o arquivo recém-subido (sem órfão) e migration pendente falha fechado com 503", async (t) => {
  const storage = setupMockSupabaseStorage(t);
  await storage.ready;
  const db = setupMockDb(t, {
    vehicles: [
      {
        id: "veh-err-1",
        brand: "Fiat",
        model: "Toro",
        version: "Freedom",
        year: 2022,
        yearModel: 2022,
        color: "Vermelho",
        status: "disponivel",
        plate: "FKT0E01",
        chassis: "98800000000000001",
        renavam: "00000000004",
        purchasePrice: 110000,
      },
    ],
  });

  const capturedLogs: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    capturedLogs.push(args.map(String).join(" "));
  });

  const fields = {
    vehicleId: "veh-err-1",
    kind: "laudo",
    amount: "320.00",
    incurredAt: todayIso(),
    description: "Laudo cautelar completo",
  };

  // 1. Erro inesperado no banco ao gravar -> apaga arquivo subido e devolve 500 sem vazar token/valores/nome
  db.setFailCreate(new Error("connection reset"));
  const failRes = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_PNG], "comprovante-sigiloso-987.png", { type: "image/png" }),
      idempotencyKey: "claw-fail-20261201-cleanup01",
    }),
  );
  assert.equal(failRes.status, 500);
  assert.equal(storage.uploaded.length, 1);
  assert.equal(storage.removed.length, 1);
  assert.equal(storage.removed[0], storage.uploaded[0]!.path);
  db.setFailCreate(null);

  // 2. Coluna ausente (P2022 — migration pendente) -> 503 sem subir arquivo e sem gravar nada
  db.setFailFindUnique(
    Object.assign(new Error("column VehicleCost.idempotencyKey does not exist"), {
      code: "P2022",
      meta: { column: "VehicleCost.idempotencyKey" },
    }),
  );
  const p2022Res = await createGastoPOST(
    makeMultipartRequest({
      fields,
      file: new File([SAMPLE_PDF], "pix-pendente.pdf", { type: "application/pdf" }),
      idempotencyKey: "claw-p2022-20261201-failclos",
    }),
  );
  assert.equal(p2022Res.status, 503);
  const p2022Text = await p2022Res.text();
  assert.match(p2022Text, /migration/i);
  assert.equal(storage.uploaded.length, 1); // não subiu arquivo novo!
  assert.equal(db.costs.length, 0);
  db.setFailFindUnique(null);

  // Garante que token, valor monetário e nome do arquivo nunca vazaram em logs ou respostas
  const allOutput = [...capturedLogs, p2022Text].join("\n");
  assert.equal(allOutput.includes(FAKE_GASTOS_TOKEN), false);
  assert.equal(allOutput.includes("comprovante-sigiloso-987.png"), false);
  assert.equal(allOutput.includes("320.00"), false);
});

test("fluxo em 2 passos (/api/internal/gastos/upload + receiptRef): gera URL assinada e valida pertencimento ao veículo", async (t) => {
  const storage = setupMockSupabaseStorage(t);
  await storage.ready;
  setupMockDb(t, {
    vehicles: [
      {
        id: "veh-2step-1",
        brand: "Hyundai",
        model: "HB20",
        version: "Comfort",
        year: 2023,
        yearModel: 2023,
        color: "Preto",
        status: "em_preparacao",
        plate: "FKT0S01",
        chassis: "9BH00000000000001",
        renavam: "00000000005",
        purchasePrice: 62000,
      },
    ],
  });

  // Passo 1: pedir URL assinada para PDF de 6 MB (> limite de 4,5 MB da Vercel, <= 12 MB do bucket)
  const signRes = await uploadSignPOST(
    new Request("http://127.0.0.1/api/internal/gastos/upload", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
        "Content-Type": "application/json",
        "x-forwarded-for": uniqueIp(),
      },
      body: JSON.stringify({
        vehicleId: "veh-2step-1",
        type: "application/pdf",
        size: 6 * 1024 * 1024,
        name: "nota-oficina-grande.pdf",
      }),
    }),
  );
  assert.equal(signRes.status, 200);
  const signJson = (await signRes.json()) as {
    ok: boolean;
    signedUrl: string;
    receiptRef: string;
    receiptName: string;
  };
  assert.equal(signJson.ok, true);
  assert.match(signJson.receiptRef, /^private:\/\/documentos\/veh-2step-1\/\d+-[0-9a-f-]+\.pdf$/);
  assert.equal(signJson.receiptName, "nota-oficina-grande.pdf");

  // Rejeita tamanho > 12 MB (413) e veículo inexistente (404)
  assert.equal(
    (
      await uploadSignPOST(
        new Request("http://127.0.0.1/api/internal/gastos/upload", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
            "Content-Type": "application/json",
            "x-forwarded-for": uniqueIp(),
          },
          body: JSON.stringify({
            vehicleId: "veh-2step-1",
            type: "application/pdf",
            size: MAX_RECEIPT_BYTES + 1,
          }),
        }),
      )
    ).status,
    413,
  );
  assert.equal(
    (
      await uploadSignPOST(
        new Request("http://127.0.0.1/api/internal/gastos/upload", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
            "Content-Type": "application/json",
            "x-forwarded-for": uniqueIp(),
          },
          body: JSON.stringify({
            vehicleId: "veh-inexistente",
            type: "application/pdf",
            size: 1024,
          }),
        }),
      )
    ).status,
    404,
  );

  // Passo 2: gravar gasto via JSON usando o receiptRef do mesmo veículo -> 201
  const createRes = await createGastoPOST(
    new Request("http://127.0.0.1/api/internal/gastos", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
        "Idempotency-Key": "claw-2step-20261201-aaa11122",
        "Content-Type": "application/json",
        "x-forwarded-for": uniqueIp(),
      },
      body: JSON.stringify({
        vehicleId: "veh-2step-1",
        kind: "mecanica",
        amount: "1250.90",
        incurredAt: todayIso(),
        description: "Revisão completa",
        receiptRef: signJson.receiptRef,
        receiptName: signJson.receiptName,
      }),
    }),
  );
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as {
    ok: boolean;
    receiptUrl: string;
    duplicate: boolean;
  };
  assert.equal(createJson.receiptUrl, signJson.receiptRef);
  assert.equal(createJson.duplicate, false);

  // Rejeita receiptRef de outro veículo -> 400
  const otherVehicleRef = signJson.receiptRef.replace("veh-2step-1", "outro-veiculo-99");
  const wrongOwnerRes = await createGastoPOST(
    new Request("http://127.0.0.1/api/internal/gastos", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
        "Idempotency-Key": "claw-2step-20261201-bbb22233",
        "Content-Type": "application/json",
        "x-forwarded-for": uniqueIp(),
      },
      body: JSON.stringify({
        vehicleId: "veh-2step-1",
        kind: "mecanica",
        amount: "100.00",
        incurredAt: todayIso(),
        receiptRef: otherVehicleRef,
      }),
    }),
  );
  assert.equal(wrongOwnerRes.status, 400);

  // Rejeita URL externa/pública como receiptRef -> 400
  const externalRefRes = await createGastoPOST(
    new Request("http://127.0.0.1/api/internal/gastos", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
        "Idempotency-Key": "claw-2step-20261201-ccc33344",
        "Content-Type": "application/json",
        "x-forwarded-for": uniqueIp(),
      },
      body: JSON.stringify({
        vehicleId: "veh-2step-1",
        kind: "mecanica",
        amount: "100.00",
        incurredAt: todayIso(),
        receiptRef: "https://evil.example/arquivo.pdf",
      }),
    }),
  );
  assert.equal(externalRefRes.status, 400);
});

test("rate limit: limita tentativas por IP inclusive em falhas de autenticação (429 + Retry-After) sem Upstash", async () => {
  const ip = "198.51.100.77";
  clearRateLimit(`claw-gastos:${ip}`);

  // 60 tentativas com token errado -> 401
  for (let i = 0; i < 60; i++) {
    const res = await searchVehiclesGET(
      new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=kicks", {
        headers: {
          Authorization: "Bearer token-invalido",
          "x-forwarded-for": ip,
        },
      }),
    );
    assert.equal(res.status, 401);
  }

  // 61ª tentativa do mesmo IP -> 429 com Retry-After
  const blocked = await searchVehiclesGET(
    new Request("http://127.0.0.1/api/internal/gastos/veiculos?q=kicks", {
      headers: {
        Authorization: `Bearer ${FAKE_GASTOS_TOKEN}`,
        "x-forwarded-for": ip,
      },
    }),
  );
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  clearRateLimit(`claw-gastos:${ip}`);
});
