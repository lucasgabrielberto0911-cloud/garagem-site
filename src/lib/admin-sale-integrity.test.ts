import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { beforeEach, test } from "node:test";

const vehicleId = "cadminintegridade000000001";
const date = new Date("2026-10-22T12:00:00Z");
const vehicle = (id = vehicleId) => ({
  id, brand: "Honda", model: "Civic", version: null, category: "carro",
  year: 2020, yearModel: 2020, km: 10000, price: 50000,
  fuel: "Flex", transmission: "Manual", color: "Preto", locationCity: "linhares",
  status: "vendido", historical: false, featured: false,
  updatedAt: date, createdAt: date, description: "Veículo de teste", accessories: [],
  plate: "XYZ9K88" as string | null, plateEnd: "8" as string | null,
  chassis: null, renavam: null, costs: [],
});
type Sale = {
  id: string;
  vehicleId: string;
  salePrice: number;
  customerId: string | null;
  paymentMethod?: string;
  saleDate?: Date;
  updatedAt?: Date;
  notes?: string | null;
};
type Reservation = { id: string; deposit: number; status: string; customerId: string; expiresAt?: Date; customer: { name: string; phone: string } };
let state: ReturnType<typeof fixture>;

function fixture() {
  let docSeq = 100;
  const data = {
    vehicles: [vehicle()], sales: [] as Sale[], reservation: null as Reservation | null,
    documents: [] as { id?: string; number?: number; vehicleId?: string; createdAt?: Date; kind: string; snapshot: Record<string, unknown> }[],
    calls: [] as string[], writes: [] as { model: string; args: unknown }[], cache: [] as unknown[],
    onLock: () => {},
    customer: { id: "cliente", name: "Cliente de teste", phone: "27999991234", cpf: null as string | null, address: null as string | null, chassis: null, renavam: null, rg: null as string | null },
  };
  const write = (model: string, result: unknown = { count: 1 }) => async (args: unknown) => {
    data.writes.push({ model, args });
    return result;
  };
  const getVehicle = ({ where }: { where: { id: string } }) => ({
    ...data.vehicles.find(row => row.id === where.id),
    sale: data.sales.find(sale => sale.vehicleId === where.id) ?? null,
  });
  const client = {
    $queryRaw: async (parts: TemplateStringsArray) => {
      if (parts.join("").includes("FOR UPDATE")) { data.calls.push("lock"); data.onLock(); }
      return [];
    },
    vehicle: {
      findUnique: async (args: Parameters<typeof getVehicle>[0]) => getVehicle(args),
      findUniqueOrThrow: async (args: Parameters<typeof getVehicle>[0]) => getVehicle(args),
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => data.vehicles.filter(row => where.id.in.includes(row.id)),
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        data.writes.push({ model: "vehicle", args });
        return { ...getVehicle(args), ...args.data, updatedAt: date };
      },
      updateMany: write("vehicle"),
    },
    sale: {
      findUnique: async ({ where }: { where: { id?: string; vehicleId?: string } }) => {
        data.calls.push("sale");
        const found = data.sales.find((row) =>
          where.id ? row.id === where.id : row.vehicleId === where.vehicleId,
        );
        if (!found) return null;
        const v = data.vehicles.find((row) => row.id === found.vehicleId) ?? data.vehicles[0];
        const c = found.customerId === data.customer.id ? data.customer : null;
        return {
          paymentMethod: "PIX",
          saleDate: date,
          updatedAt: date,
          notes: null,
          ...found,
          vehicle: v,
          customer: c,
        };
      },
      findFirst: async ({ where }: { where: { vehicleId: { in: string[] } } }) => {
        data.calls.push("sale");
        return data.sales.find(row => where.vehicleId.in.includes(row.vehicleId)) ?? null;
      },
      create: async (args: { data: Record<string, unknown> }) => {
        data.writes.push({ model: "sale", args });
        return { id: "venda-nova", saleDate: date, ...args.data };
      },
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        data.writes.push({ model: "sale", args });
        const existing = data.sales.find((s) => s.id === args.where.id);
        return { ...existing, ...args.data };
      },
    },
    vehicleReservation: {
      findFirst: async (args?: { where?: { status?: string | { in?: string[] }; customerId?: string } }) => {
        data.calls.push("reservation");
        const res = data.reservation;
        if (!res) return null;
        const st = args?.where?.status;
        if (typeof st === "string" && res.status !== st) return null;
        if (st && typeof st === "object" && Array.isArray(st.in) && !st.in.includes(res.status)) return null;
        if (args?.where?.customerId && res.customerId !== args.where.customerId) return null;
        return res;
      },
      updateMany: write("reservation"),
    },
    customer: {
      findUnique: async (args?: { where?: { id?: string } }) => {
        if (args?.where?.id && args.where.id !== data.customer.id) return null;
        return data.customer;
      },
      findFirst: async () => null,
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        data.writes.push({ model: "customer", args });
        Object.assign(data.customer, args.data);
        return { ...data.customer };
      },
    },
    promissoryNote: {
      findMany: async () => [],
    },
    afterSaleTask: {
      createMany: write("afterSaleTask"),
      updateMany: write("afterSaleTask"),
      deleteMany: write("afterSaleTask"),
    },
    photo: { findMany: async () => [] },
    vehiclePriceHistory: { count: async () => 1 },
    adminAudit: { create: write("audit") },
    commercialDocument: (() => {
      type DocWhere = {
        vehicleId?: string | { in?: string[] };
        kind?: string;
        snapshot?: { path?: string[]; equals?: unknown };
        OR?: Array<{ snapshot?: { path?: string[]; equals?: unknown } }>;
      };
      const queryDocs = (args?: {
        where?: DocWhere;
        orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[];
        take?: number;
      }) => {
        const vehicleFilter = args?.where?.vehicleId;
        const kind = args?.where?.kind;
        const pathKey = args?.where?.snapshot?.path?.[0];
        const equals = args?.where?.snapshot?.equals;
        const orClauses = args?.where?.OR;
        const matched = data.documents
          .map((doc, idx) => ({ doc: { id: `doc-${idx}`, number: idx + 1, createdAt: date, ...doc }, idx }))
          .filter(({ doc }) => {
            if (typeof vehicleFilter === "string" && doc.vehicleId && doc.vehicleId !== vehicleFilter) return false;
            if (vehicleFilter && typeof vehicleFilter === "object" && Array.isArray(vehicleFilter.in) && doc.vehicleId && !vehicleFilter.in.includes(doc.vehicleId)) return false;
            if (kind && doc.kind !== kind) return false;
            if (pathKey && doc.snapshot[pathKey] !== equals) return false;
            if (Array.isArray(orClauses) && orClauses.length > 0) {
              const anyOr = orClauses.some((clause) => {
                const k = clause.snapshot?.path?.[0];
                return k ? doc.snapshot[k] === clause.snapshot?.equals : false;
              });
              if (!anyOr) return false;
            }
            return true;
          });
        const orderEntries = (Array.isArray(args?.orderBy) ? args.orderBy : args?.orderBy ? [args.orderBy] : [])
          .flatMap((entry) => Object.entries(entry));
        if (orderEntries.length) {
          matched.sort((a, b) => {
            for (const [field, dir] of orderEntries) {
              const mult = dir === "desc" ? -1 : 1;
              if (field === "createdAt") {
                const ta = a.doc.createdAt?.getTime() ?? a.idx;
                const tb = b.doc.createdAt?.getTime() ?? b.idx;
                if (ta !== tb) return (ta - tb) * mult;
              } else if (field === "id") {
                const ia = a.doc.id ?? String(a.idx).padStart(6, "0");
                const ib = b.doc.id ?? String(b.idx).padStart(6, "0");
                if (ia !== ib) return ia.localeCompare(ib) * mult;
              }
            }
            return 0;
          });
        }
        const rows = matched.map((m) => m.doc);
        return typeof args?.take === "number" ? rows.slice(0, args.take) : rows;
      };
      return {
        findFirst: async (args?: { where?: DocWhere; orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[] }) =>
          queryDocs(args)[0] ?? null,
        findMany: async (args?: { where?: DocWhere; orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[]; take?: number }) =>
          queryDocs(args),
        count: async (args?: { where?: DocWhere }) => queryDocs(args).length,
        create: async (args: unknown) => {
          docSeq += 1;
          data.writes.push({ model: "document", args });
          return { id: `documento-${docSeq}`, number: docSeq, createdAt: date };
        },
        update: async (args: { where: { id: string }; data: { snapshot: Record<string, unknown> } }) => {
          data.writes.push({ model: "documentUpdate", args });
          const existing = data.documents.find((d) => d.id === args.where.id);
          if (existing) {
            existing.snapshot = args.data.snapshot;
          }
          return {
            id: args.where.id,
            number: existing?.number ?? 1,
            createdAt: existing?.createdAt ?? date,
            snapshot: args.data.snapshot,
          };
        },
      };
    })(),
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(client),
  };
  return Object.assign(data, { client });
}

// Os módulos reais rodam com sessão/cache simulados e banco em memória, sem integrações.
const require = createRequire(import.meta.url);
const loader = Module as unknown as { _load: (id: string, parent: unknown, isMain: boolean) => unknown };
const originalLoad = loader._load;
const database = new Proxy({}, { get: (_target, key) => state.client[key as keyof typeof state.client] });
loader._load = function (id, parent, isMain) {
  if (id === "@/lib/auth") return { getSession: async () => ({ adminId: "admin", email: "teste@local.test" }) };
  if (id === "@/lib/prisma") return { prisma: database };
  if (id === "@/lib/listing-score-store") return { scoreListingAfterSave: async () => {} };
  if (id === "next/cache") return {
    revalidatePath: (...args: unknown[]) => state.cache.push(args),
    revalidateTag: (...args: unknown[]) => state.cache.push(args),
    updateTag: (...args: unknown[]) => state.cache.push(args),
    unstable_cache: (fn: unknown) => fn,
  };
  return originalLoad.call(this, id, parent, isMain);
};
let actions: typeof import("../app/admin/veiculos/actions");
let commercial: typeof import("../app/admin/veiculos/commercial-actions");
let vendas: typeof import("../app/admin/vendas/actions");
let sell: typeof import("../app/api/admin/vehicles/[id]/sell/route");
try {
  actions = require("../app/admin/veiculos/actions.ts");
  commercial = require("../app/admin/veiculos/commercial-actions.ts");
  vendas = require("../app/admin/vendas/actions.ts");
  sell = require("../app/api/admin/vehicles/[id]/sell/route.ts");
} finally { loader._load = originalLoad; }

beforeEach(t => { state = fixture(); if ("mock" in t) t.mock.method(console, "error", () => {}); });
function addSale(amount = 50000) { state.sales.push({ id: "venda", vehicleId, customerId: "cliente", salePrice: amount }); }
function form(values: Record<string, unknown>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, String(value));
  return result;
}
function editForm() {
  return form({ ...vehicle(), status: "disponivel", photoUrls: "[]", expectedUpdatedAt: date.toISOString() });
}
function documentForm(amount = "50.000,00", kind = "contrato") {
  return form({ operation: "document", customerId: "cliente", kind, amount, payment: "Pix" });
}
function untouched() { assert.equal(state.writes.length, 0); assert.equal(state.cache.length, 0); }
function underLock(operation: string) {
  assert.ok(state.calls.indexOf("lock") >= 0);
  assert.ok(state.calls.indexOf(operation) > state.calls.indexOf("lock"));
}

test("status individual rejeita venda ativa antes de alterar reserva ou cache", async () => {
  addSale();
  const result = await actions.setVehicleStatus(vehicleId, "disponivel");
  assert.equal(result.ok, false); assert.match(result.message, /cancele.*venda/i);
  underLock("sale"); untouched();
});
test("venda criada enquanto o status aguarda a trava também bloqueia a volta", async () => {
  state.onLock = () => { if (!state.sales.length) addSale(); };
  assert.equal((await actions.setVehicleStatus(vehicleId, "disponivel")).ok, false);
  untouched();
});
test("lote com venda ativa rejeita tudo sem modificar o veículo sem venda", async () => {
  state.vehicles.push(vehicle("cadminintegridade000000002")); addSale();
  const result = await actions.setVehiclesStatus(state.vehicles.map(row => row.id), "disponivel");
  assert.equal(result.ok, false); assert.match(result.message, /cancele.*venda/i);
  assert.equal(state.calls.filter(call => call === "lock").length, 2);
  assert.equal(state.calls.filter(call => call === "sale").length, 1); untouched();
});
test("formulário completo não reabre veículo com venda", async () => {
  addSale();
  const result = await actions.updateVehicle(vehicleId, {}, editForm());
  assert.match(result.error ?? "", /cancele.*venda/i); underLock("sale"); untouched();
});
for (const mode of ["individual", "lote", "formulário"] as const) {
  test(`${mode} permite desfazer marcação simples sem Sale`, async () => {
    const result = mode === "individual" ? await actions.setVehicleStatus(vehicleId, "disponivel")
      : mode === "lote" ? await actions.setVehiclesStatus([vehicleId], "disponivel")
      : await actions.updateVehicle(vehicleId, {}, editForm());
    assert.ok("ok" in result ? result.ok : result.success, JSON.stringify(result));
    assert.ok(state.writes.some(write => write.model === "vehicle")); assert.ok(state.cache.length > 0);
  });
}
for (const amount of ["40.000,00", "50.000,01", "49.999,99"]) {
  test(`contrato de ${amount} diverge da venda de 50 mil e não gera documento`, async () => {
    addSale();
    const result = await commercial.saveCommercial(vehicleId, documentForm(amount));
    assert.equal(result.ok, false); assert.match(result.message, /valor.*venda|venda.*valor/i); untouched();
  });
}
test("contrato usa total da venda mesmo se o status legado estiver disponível", async () => {
  addSale(); state.vehicles[0].status = "disponivel";
  assert.equal((await commercial.saveCommercial(vehicleId, documentForm("40.000,00"))).ok, false);
  untouched();
});
test("contrato igual à venda, inclusive centavos, gera snapshot correto", async () => {
  addSale(50000.01);
  const result = await commercial.saveCommercial(vehicleId, documentForm("50.000,01"));
  assert.equal(result.ok, true, result.message);
  const written = state.writes.find(write => write.model === "document")!.args as { data: { snapshot: { total: number; amount: number; saleId: string } } };
  assert.equal(written.data.snapshot.total, 50000.01); assert.equal(written.data.snapshot.amount, 50000.01);
  assert.equal(written.data.snapshot.saleId, "venda");
});
test("proposta anterior à venda mantém valor negociado diferente do anúncio", async () => {
  state.vehicles[0].status = "disponivel";
  assert.equal((await commercial.saveCommercial(vehicleId, documentForm("40.000,00", "proposta"))).ok, true);
});
test("recibo parcial ligado à venda não exige valor integral", async () => {
  addSale();
  assert.equal((await commercial.saveCommercial(vehicleId, documentForm("1.000,00", "recibo"))).ok, true);
});
test("reemissão valida carta de crédito, 1º contrato manual, legado sem banco, proteção de parcelas, sem vehicle.sale e tipos estritos", async () => {
  addSale(80000);
  const badAdmin = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "pix", amount: 29000 }, { method: "carta_credito", amount: 51000, administrator: "A" }]),
  });
  const r1 = await commercial.saveCommercial(vehicleId, badAdmin);
  assert.equal(r1.ok, false);
  assert.match(r1.message, /administradora/i);

  const badDate = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "pix", amount: 29000 }, { method: "carta_credito", amount: 51000, administrator: "Porto Seguro", expectedDate: "2026-02-30" }]),
  });
  const r2 = await commercial.saveCommercial(vehicleId, badDate);
  assert.equal(r2.ok, false);
  assert.match(r2.message, /data prevista/i);

  const okCarta = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "pix", amount: 29000 }, { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" }]),
  });
  const r3 = await commercial.saveCommercial(vehicleId, okCarta);
  assert.equal(r3.ok, true, r3.message);

  // Primeiro contrato manual (sem documento anterior): aplica validateNewFinancingPayment (exige banco, parcelas e valor da parcela).
  const firstManualIncomplete = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, installments: 48 }]),
  });
  const rFirstFail = await commercial.saveCommercial(vehicleId, firstManualIncomplete);
  assert.equal(rFirstFail.ok, false);
  assert.match(rFirstFail.message, /banco/i);

  const firstManualOk = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, bank: "Santander", installments: 48, installmentAmount: 1890.5 }]),
  });
  const rFirstOk = await commercial.saveCommercial(vehicleId, firstManualOk);
  assert.equal(rFirstOk.ok, true, rFirstOk.message);

  // Contrato anterior legado (sem banco nem valor da parcela, mas com 48 parcelas).
  state.documents.push({
    id: "doc-1-legado",
    vehicleId,
    createdAt: new Date("2026-10-01T12:00:00Z"),
    kind: "contrato",
    snapshot: {
      saleId: "venda",
      customerId: "cliente",
      payments: [{ method: "financiamento", amount: 80000, installments: 48 }],
    },
  });

  // Legado sem banco/parcela mantém compatibilidade quando conserva as parcelas.
  const okLegacyFin = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, installments: 48 }]),
  });
  const r4 = await commercial.saveCommercial(vehicleId, okLegacyFin);
  assert.equal(r4.ok, true, r4.message);

  // Mesmo no legado, apagar/zerar o número de parcelas que existia no contrato anterior é rejeitado.
  const writesBeforeEraseInst = state.writes.length;
  const eraseLegacyInstallments = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, installments: 0 }]),
  });
  const rEraseLegacyInst = await commercial.saveCommercial(vehicleId, eraseLegacyInstallments);
  assert.equal(rEraseLegacyInst.ok, false);
  assert.match(rEraseLegacyInst.message, /parcelas/i);
  assert.equal(state.writes.length, writesBeforeEraseInst);

  // Legado sem banco/parcela rejeita preenchimento parcial (só banco ou só valor da parcela).
  const partialOnlyBank = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, bank: "Santander", installments: 48 }]),
  });
  const r5 = await commercial.saveCommercial(vehicleId, partialOnlyBank);
  assert.equal(r5.ok, false);
  assert.match(r5.message, /parcela/i);

  const partialOnlyInstallment = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, installmentAmount: 1890.5, installments: 48 }]),
  });
  const r6 = await commercial.saveCommercial(vehicleId, partialOnlyInstallment);
  assert.equal(r6.ok, false);
  assert.match(r6.message, /banco/i);

  // Novo contrato mais recente COM banco/parcela/parcelas: orderBy desc deve escolher este em vez do legado antigo.
  state.documents.push({
    id: "doc-2-completo",
    vehicleId,
    createdAt: new Date("2026-10-20T12:00:00Z"),
    kind: "contrato",
    snapshot: {
      saleId: "venda",
      customerId: "cliente",
      payments: [{ method: "financiamento", amount: 80000, bank: "BV Financeira", installments: 48, installmentAmount: 1890.5 }],
    },
  });
  const eraseBoth = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, installments: 48 }]),
  });
  const r7 = await commercial.saveCommercial(vehicleId, eraseBoth);
  assert.equal(r7.ok, false);
  assert.match(r7.message, /banco/i);

  const eraseInstallment = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, bank: "BV Financeira", installments: 48 }]),
  });
  const r8 = await commercial.saveCommercial(vehicleId, eraseInstallment);
  assert.equal(r8.ok, false);
  assert.match(r8.message, /parcela/i);

  const eraseInstallmentCount = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, bank: "BV Financeira", installmentAmount: 1890.5 }]),
  });
  const r8b = await commercial.saveCommercial(vehicleId, eraseInstallmentCount);
  assert.equal(r8b.ok, false);
  assert.match(r8b.message, /parcelas/i);

  // Tipos inválidos (string/boolean) em installmentAmount ou installments são rejeitados sem gravar documento.
  const writesBeforeInvalidTypes = state.writes.length;
  for (const badPayload of [
    { method: "financiamento", amount: 80000, bank: "BV Financeira", installments: 48, installmentAmount: "1890.5" },
    { method: "financiamento", amount: 80000, bank: "BV Financeira", installments: 48, installmentAmount: true },
    { method: "financiamento", amount: 80000, bank: "BV Financeira", installments: "48", installmentAmount: 1890.5 },
    { method: "financiamento", amount: 80000, bank: "BV Financeira", installments: true, installmentAmount: 1890.5 },
  ]) {
    const badTypeForm = form({
      operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
      payments: JSON.stringify([badPayload]),
    });
    const badRes = await commercial.saveCommercial(vehicleId, badTypeForm);
    assert.equal(badRes.ok, false, `esperava rejeição para ${JSON.stringify(badPayload)}`);
  }
  assert.equal(state.writes.length, writesBeforeInvalidTypes);

  const keepBothSanitized = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "80.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 80000, bank: "\uFEFFBV\u0000Financeira\u200B", installments: 48, installmentAmount: 1950 }]),
  });
  const r9 = await commercial.saveCommercial(vehicleId, keepBothSanitized);
  assert.equal(r9.ok, true, r9.message);
  const lastWrite = [...state.writes].reverse().find((w) => w.model === "document")!.args as { data: { snapshot: { payments: { bank?: string }[] } } };
  assert.equal(lastWrite.data.snapshot.payments[0].bank, "BV Financeira");
});

test("reemissão sem vehicle.sale localiza contrato anterior mais recente por veículo/cliente e protege financiamento", async () => {
  state.vehicles[0].status = "disponivel";
  // Documento antigo sem detalhes + documento mais recente com banco, parcelas e valor da parcela (sem saleId).
  state.documents.push(
    {
      id: "doc-sem-sale-1",
      vehicleId,
      createdAt: new Date("2026-10-05T12:00:00Z"),
      kind: "contrato",
      snapshot: {
        customerId: "cliente",
        payments: [{ method: "financiamento", amount: 50000, installments: 36 }],
      },
    },
    {
      id: "doc-sem-sale-2",
      vehicleId,
      createdAt: new Date("2026-10-15T12:00:00Z"),
      kind: "contrato",
      snapshot: {
        customerId: "cliente",
        payments: [{ method: "financiamento", amount: 50000, bank: "Itaú", installments: 36, installmentAmount: 1750 }],
      },
    },
  );

  // Tentar apagar banco ou parcelas sem vehicle.sale deve ser bloqueado.
  const eraseBankNoSale = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "50.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 50000, installments: 36 }]),
  });
  const r1 = await commercial.saveCommercial(vehicleId, eraseBankNoSale);
  assert.equal(r1.ok, false);
  assert.match(r1.message, /banco/i);
  untouched();

  const eraseInstallmentsNoSale = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "50.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 50000, bank: "Itaú", installmentAmount: 1750 }]),
  });
  const r2 = await commercial.saveCommercial(vehicleId, eraseInstallmentsNoSale);
  assert.equal(r2.ok, false);
  assert.match(r2.message, /parcelas/i);
  untouched();

  const keepAllNoSale = form({
    operation: "document", customerId: "cliente", kind: "contrato", amount: "50.000,00",
    payments: JSON.stringify([{ method: "financiamento", amount: 50000, bank: "Itaú", installments: 36, installmentAmount: 1750 }]),
  });
  const r3 = await commercial.saveCommercial(vehicleId, keepAllNoSale);
  assert.equal(r3.ok, true, r3.message);
});

async function patch(body: unknown = {}) {
  return sell.PATCH(new Request("http://localhost/api/admin/vehicles/teste/sell", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: vehicleId }) });
}
for (const mode of ["simples", "completa"]) {
  test(`falha interna da venda ${mode} retorna mensagem própria e não grava`, async () => {
    state.onLock = () => { throw new Error("detalhe privado do banco"); };
    const body = mode === "simples" ? {} : {
      buyerName: "Cliente de teste", buyerPhone: "27999991234", salePrice: 50000, paymentMethod: "Pix",
    };
    const response = await patch(body);
    assert.equal(response.status, 500);
    assert.equal((await response.json()).message, mode === "simples"
      ? "Não foi possível marcar o veículo como vendido."
      : "Não foi possível registrar a venda.");
    untouched();
  });
}
for (const status of ["ativa", "convertida"]) {
  test(`venda simples com sinal na reserva ${status} retorna 409 sem gravar`, async () => {
    state.vehicles[0].status = "reservado";
    state.reservation = { id: "reserva", deposit: 1000, status, customerId: "cliente", customer: state.customer };
    const response = await patch();
    assert.equal(response.status, 409); assert.match((await response.json()).message, /sinal/);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    underLock("reservation"); untouched();
  });
}
for (const deposit of [null, 0]) {
  test(`venda simples com ${deposit === null ? "nenhuma reserva" : "reserva sem sinal"} continua permitida`, async () => {
    state.vehicles[0].status = deposit === null ? "disponivel" : "reservado";
    if (deposit !== null) state.reservation = { id: "reserva", deposit, status: "ativa", customerId: "cliente", customer: state.customer };
    assert.equal((await patch()).status, 200);
    assert.ok(state.writes.some(write => write.model === "vehicle")); assert.ok(state.cache.length > 0);
  });
}
test("venda completa mantém bloqueio de sinal já existente", async () => {
  state.vehicles[0].status = "reservado";
  state.reservation = { id: "reserva", deposit: 1000, status: "ativa", customerId: "cliente", customer: state.customer };
  assert.equal((await patch({ buyerName: "Cliente de teste", buyerPhone: "27999991234", salePrice: 50000, paymentMethod: "Pix" })).status, 409);
  untouched();
});

test("saveCommercial (reemissão de contrato): exige placa se veículo não tiver, grava no cadastro e nunca sobrescreve placa existente", async () => {
  addSale(50000);
  state.vehicles[0].plate = null;
  state.vehicles[0].plateEnd = null;

  const missing = await commercial.saveCommercial(vehicleId, documentForm("50.000,00"));
  assert.equal(missing.ok, false);
  assert.match(missing.message, /placa do veículo/i);
  untouched();

  const invalidForm = documentForm("50.000,00");
  invalidForm.set("plate", "ABC1D234");
  const invalid = await commercial.saveCommercial(vehicleId, invalidForm);
  assert.equal(invalid.ok, false);
  assert.match(invalid.message, /Placa do veículo inválida/i);
  untouched();

  const okForm = documentForm("50.000,00");
  okForm.set("plate", "abc-1d23");
  const created = await commercial.saveCommercial(vehicleId, okForm);
  assert.equal(created.ok, true, created.message);
  const docWrite = state.writes.find((w) => w.model === "document")!.args as { data: { snapshot: { plate: string } } };
  assert.equal(docWrite.data.snapshot.plate, "ABC1D23");
  const vehicleWrite = state.writes.find((w) => w.model === "vehicle")!.args as { data: { plate?: string; plateEnd?: string } };
  assert.equal(vehicleWrite.data.plate, "ABC1D23");
  assert.equal(vehicleWrite.data.plateEnd, "3");

  // Recibo continua funcionando mesmo quando o veículo não tem placa cadastrada.
  state.writes.length = 0;
  const receiptRes = await commercial.saveCommercial(vehicleId, documentForm("1.000,00", "recibo"));
  assert.equal(receiptRes.ok, true, receiptRes.message);

  // Quando o veículo já tem placa cadastrada, nunca sobrescreve mesmo se o form enviar outra placa.
  state.writes.length = 0;
  state.vehicles[0].plate = "XYZ9K88";
  const overwriteAttempt = documentForm("50.000,00");
  overwriteAttempt.set("plate", "ABC1234");
  const preserved = await commercial.saveCommercial(vehicleId, overwriteAttempt);
  assert.equal(preserved.ok, true, preserved.message);
  const preservedDoc = state.writes.find((w) => w.model === "document")!.args as { data: { snapshot: { plate: string } } };
  assert.equal(preservedDoc.data.snapshot.plate, "XYZ9K88");
  assert.equal(state.writes.some((w) => w.model === "vehicle"), false);
});

test("finalizeSaleFlow: exige placa quando veículo está sem placa, grava no cadastro/contrato/recibo e não sobrescreve placa existente", async () => {
  state.vehicles[0].status = "disponivel";
  state.vehicles[0].plate = null;
  state.vehicles[0].plateEnd = null;

  const basePayload = {
    vehicleId,
    customerId: "cliente",
    customerName: "Cliente de teste",
    customerPhone: "27999991234",
    total: 50000,
    signal: true,
    payments: [
      { method: "sinal", amount: 5000 },
      { method: "pix", amount: 45000 },
    ],
  };

  const missing = await vendas.finalizeSaleFlow(JSON.stringify(basePayload));
  assert.equal(missing.ok, false);
  assert.match(missing.message, /placa do veículo/i);
  untouched();

  const created = await vendas.finalizeSaleFlow(JSON.stringify({ ...basePayload, plate: "abc-1d23" }));
  assert.equal(created.ok, true, created.message);
  const docWrites = state.writes.filter((w) => w.model === "document").map((w) => w.args as { data: { kind: string; snapshot: { plate: string } } });
  const receiptDoc = docWrites.find((d) => d.data.kind === "recibo");
  const contractDoc = docWrites.find((d) => d.data.kind === "contrato");
  assert.equal(receiptDoc?.data.snapshot.plate, "ABC1D23");
  assert.equal(contractDoc?.data.snapshot.plate, "ABC1D23");
  const vehicleWrite = state.writes.find((w) => w.model === "vehicle")!.args as { data: { plate?: string; plateEnd?: string } };
  assert.equal(vehicleWrite.data.plate, "ABC1D23");
  assert.equal(vehicleWrite.data.plateEnd, "3");

  // Quando o veículo já tem placa cadastrada, preserva-a e não sobrescreve.
  state.writes.length = 0;
  state.vehicles[0].status = "disponivel";
  state.vehicles[0].plate = "XYZ9K88";
  state.vehicles[0].plateEnd = "8";
  const preserved = await vendas.finalizeSaleFlow(JSON.stringify({ ...basePayload, plate: "ABC1234" }));
  assert.equal(preserved.ok, true, preserved.message);
  const preservedDocs = state.writes.filter((w) => w.model === "document").map((w) => w.args as { data: { kind: string; snapshot: { plate: string } } });
  assert.equal(preservedDocs.find((d) => d.data.kind === "contrato")?.data.snapshot.plate, "XYZ9K88");
  assert.equal(preservedDocs.find((d) => d.data.kind === "recibo")?.data.snapshot.plate, "XYZ9K88");
  const preservedVehicleWrite = state.writes.find((w) => w.model === "vehicle")!.args as { data: Record<string, unknown> };
  assert.equal("plate" in preservedVehicleWrite.data, false);
  assert.equal("plateEnd" in preservedVehicleWrite.data, false);
});

function editSaleForm(overrides: Record<string, unknown> = {}) {
  return form({
    saleId: "venda",
    source: "estoque",
    vehicleId,
    customerId: "cliente",
    salePrice: "50.000,00",
    paymentMethod: "À vista/PIX",
    payments: JSON.stringify([{ method: "pix", amount: 50000 }]),
    saleDate: "2026-10-20",
    expectedUpdatedAt: date.toISOString(),
    notes: "Revisão geral inclusa.",
    ...overrides,
  });
}

test("updateSale e getSaleContractContext (2.1): ignora recibo comum/quitação e bloqueia divergência reserva × recibo de sinal", async () => {
  addSale(50000);
  // Recibo de quitação pós-venda (não é sinal!) não deve travar o sinal nem contaminar o contrato
  state.documents.push({
    id: "recibo-quitacao",
    number: 10,
    vehicleId,
    kind: "recibo",
    createdAt: new Date("2026-10-23T12:00:00Z"),
    snapshot: {
      saleId: "venda",
      customerId: "cliente",
      amount: 50000,
      total: 50000,
      payment: "À vista/PIX",
    },
  });

  const ctxClean = await vendas.getSaleContractContext("venda");
  assert.equal(ctxClean?.existingSignalReceipt, null);
  assert.deepEqual(ctxClean?.signalLock, { status: "none" });

  const editOk = await vendas.updateSale(editSaleForm());
  assert.equal(editOk.ok, true, editOk.message);
  const createdDocs = state.writes
    .filter((w) => w.model === "document")
    .map((w) => w.args as { data: { kind: string; snapshot: { signal?: unknown } } });
  assert.equal(createdDocs.length, 1);
  assert.equal(createdDocs[0].data.kind, "contrato");
  assert.equal(createdDocs[0].data.snapshot.signal, undefined);

  // Agora existe reserva (R$ 2.000) divergindo do recibo de sinal (R$ 3.000) -> bloqueio explícito
  state.writes.length = 0;
  state.cache.length = 0;
  state.reservation = {
    id: "res-1",
    deposit: 2000,
    status: "convertida",
    customerId: "cliente",
    customer: state.customer,
  };
  state.documents.push({
    id: "recibo-sinal-div",
    number: 11,
    vehicleId,
    kind: "recibo",
    createdAt: new Date("2026-10-24T12:00:00Z"),
    snapshot: {
      saleId: "venda",
      reservationId: "res-1",
      customerId: "cliente",
      amount: 3000,
      total: 50000,
      payment: "Sinal",
      payments: [{ method: "sinal", amount: 3000 }],
    },
  });

  const ctxConflict = await vendas.getSaleContractContext("venda");
  assert.equal(ctxConflict?.signalLock.status, "conflict");

  const blocked = await vendas.updateSale(
    editSaleForm({
      payments: JSON.stringify([
        { method: "sinal", amount: 2000 },
        { method: "pix", amount: 48000 },
      ]),
    }),
  );
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /diverge/i);
  untouched();
});

test("updateSale (2.2): edição estruturada com sinal sempre gera nova versão do recibo com data escolhida e dados atualizados", async () => {
  addSale(50000);
  state.documents.push({
    id: "recibo-antigo",
    number: 7,
    vehicleId,
    kind: "recibo",
    createdAt: new Date("2026-10-22T12:00:00Z"),
    snapshot: {
      saleId: "venda",
      customerId: "cliente",
      customer: "Cliente de teste",
      phone: "27999991234",
      rg: "",
      address: "",
      chassis: "",
      renavam: "",
      plate: "XYZ9K88",
      amount: 5000,
      total: 50000,
      payment: "Sinal",
      payments: [{ method: "sinal", amount: 5000 }],
      conditions: "Revisão geral inclusa.",
      date: "2026-10-22T15:00:00.000Z",
    },
  });

  const res = await vendas.updateSale(
    editSaleForm({
      saleDate: "2026-10-18",
      chassis: "9BWZZZ377VT004251",
      renavam: "12345678901",
      customerName: "Cliente Atualizado",
      customerPhone: "27988887777",
      customerRg: "MG123456",
      customerAddress: "Rua Nova, 55, Linhares/ES",
      payments: JSON.stringify([
        { method: "sinal", amount: 5000 },
        { method: "pix", amount: 45000 },
      ]),
    }),
  );
  assert.equal(res.ok, true, res.message);
  assert.ok(res.receiptId, "deve criar nova versão do recibo preservando a antiga");
  assert.ok(res.contractId, "deve criar nova versão do contrato");

  const docWrites = state.writes
    .filter((w) => w.model === "document")
    .map((w) => w.args as { data: { kind: string; snapshot: Record<string, unknown> } });
  const newReceipt = docWrites.find((d) => d.data.kind === "recibo");
  const newContract = docWrites.find((d) => d.data.kind === "contrato");
  assert.ok(newReceipt);
  assert.ok(newContract);
  assert.equal(String(newReceipt.data.snapshot.date).slice(0, 10), "2026-10-18");
  assert.equal(newReceipt.data.snapshot.chassis, "9BWZZZ377VT004251");
  assert.equal(newReceipt.data.snapshot.renavam, "12345678901");
  assert.equal(newReceipt.data.snapshot.customer, "Cliente Atualizado");
  assert.equal(newReceipt.data.snapshot.rg, "MG123456");
  assert.equal(newReceipt.data.snapshot.address, "Rua Nova, 55, Linhares/ES");
  const contractSignal = newContract.data.snapshot.signal as { receiptId?: string; date?: string; amount?: number };
  assert.equal(contractSignal.amount, 5000);
  assert.equal(String(contractSignal.date).slice(0, 10), "2026-10-18");
  assert.notEqual(contractSignal.receiptId, "7");
});

test("updateSale (2.3): bloqueia remoção/falta de comprador quando havia cliente ou contrato; avisa quando venda legada nunca teve comprador", async () => {
  // 1) Venda já tinha comprador -> remover comprador na edição estruturada deve falhar sem persistir
  addSale(50000);
  const removedBuyer = await vendas.updateSale(
    editSaleForm({ customerId: "", customerName: "", customerPhone: "" }),
  );
  assert.equal(removedBuyer.ok, false);
  assert.match(removedBuyer.message, /comprador/i);
  untouched();

  // 2) customerId aponta para cliente inexistente -> falha sem persistir
  const missingBuyer = await vendas.updateSale(
    editSaleForm({ customerId: "cliente-inexistente" }),
  );
  assert.equal(missingBuyer.ok, false);
  assert.match(missingBuyer.message, /Comprador não encontrado/i);
  untouched();

  // 3) Venda legada sem comprador e sem contrato anterior -> salva edição, mas avisa claramente que não gerou contrato
  state.sales = [{ id: "venda", vehicleId, customerId: null, salePrice: 50000 }];
  const noBuyerLegacy = await vendas.updateSale(
    editSaleForm({ customerId: "", customerName: "", customerPhone: "" }),
  );
  assert.equal(noBuyerLegacy.ok, true, noBuyerLegacy.message);
  assert.equal(noBuyerLegacy.contractId, undefined);
  assert.match(noBuyerLegacy.message, /nenhum contrato foi gerado/i);
  assert.equal(state.writes.some((w) => w.model === "document"), false);
});

test("getSaleContractContext e updateSale (2.4): paridade cliente/servidor para reserva convertida sem recibo", async () => {
  addSale(50000);
  state.reservation = {
    id: "res-conv",
    deposit: 2500,
    status: "convertida",
    customerId: "cliente",
    customer: state.customer,
  };

  const ctx = await vendas.getSaleContractContext("venda");
  assert.equal(ctx?.reservation?.status, "convertida");
  assert.equal(ctx?.reservation?.deposit, 2500);
  assert.equal(ctx?.existingSignalReceipt, null);
  assert.deepEqual(ctx?.signalLock, {
    status: "locked",
    amount: 2500,
    source: "reservation",
  });

  // Tentar remover o sinal na edição -> bloqueado no servidor
  const dropSignal = await vendas.updateSale(
    editSaleForm({ payments: JSON.stringify([{ method: "pix", amount: 50000 }]) }),
  );
  assert.equal(dropSignal.ok, false);
  assert.match(dropSignal.message, /2500,00/);
  untouched();

  // Manter o sinal de R$ 2.500 -> aceito
  const keepSignal = await vendas.updateSale(
    editSaleForm({
      payments: JSON.stringify([
        { method: "sinal", amount: 2500 },
        { method: "pix", amount: 47500 },
      ]),
    }),
  );
  assert.equal(keepSignal.ok, true, keepSignal.message);
});

test("saveCommercial: aplica limite de 3.000 caracteres após limpar metadados internos", async () => {
  addSale(50000);
  const publicBody = "A".repeat(2980);
  const withMetadata = `${publicBody}\n[vendedor: Vendedor Ficticio Com Nome Longo | comissao: 1500]`;
  assert.ok(withMetadata.length > 3000);
  const okForm = documentForm("50.000,00", "contrato");
  okForm.set("conditions", withMetadata);
  const res = await commercial.saveCommercial(vehicleId, okForm);
  assert.equal(res.ok, true, res.message);

  state.writes.length = 0;
  state.cache.length = 0;
  const tooLongForm = documentForm("50.000,00", "contrato");
  tooLongForm.set("conditions", "B".repeat(3001));
  const failRes = await commercial.saveCommercial(vehicleId, tooLongForm);
  assert.equal(failRes.ok, false);
  assert.match(failRes.message, /3\.000/);
});

test("finalizeSaleFlow: ao reutilizar recibo de reserva com data da venda passada, recibo e contrato usam a mesma data escolhida", async () => {
  state.vehicles[0].status = "reservado";
  state.vehicles[0].plate = "ABC1D23";
  state.reservation = {
    id: "res-1",
    deposit: 3000,
    status: "ativa",
    customerId: "cliente",
    expiresAt: new Date(Date.now() + 86_400_000),
    customer: state.customer,
  };
  state.documents.push({
    id: "doc-recibo-reserva",
    vehicleId,
    kind: "recibo",
    number: 11,
    createdAt: new Date("2026-10-25T15:00:00.000Z"),
    snapshot: {
      reservationId: "res-1",
      customerId: "cliente",
      amount: 3000,
      payment: "Sinal",
      payments: [{ method: "sinal", amount: 3000 }],
      date: "2026-10-25T15:00:00.000Z",
    },
  });

  const res = await vendas.finalizeSaleFlow(
    JSON.stringify({
      vehicleId,
      total: 50000,
      payments: [
        { method: "sinal", amount: 3000 },
        { method: "pix", amount: 47000 },
      ],
      signal: true,
      customerId: "cliente",
      customerName: state.customer.name,
      customerPhone: state.customer.phone,
      saleDate: "2026-10-15",
      conditions: "Entrega revisada.",
    }),
  );
  assert.equal(res.ok, true, res.message);

  const updatedReceipt = state.writes.find((w) => w.model === "documentUpdate")?.args as
    | { data: { snapshot: Record<string, unknown> } }
    | undefined;
  const createdContract = state.writes
    .filter((w) => w.model === "document")
    .map((w) => w.args as { data: { kind: string; snapshot: Record<string, unknown> } })
    .find((d) => d.data.kind === "contrato");

  assert.ok(updatedReceipt, "deve reutilizar e atualizar o recibo retido");
  assert.ok(createdContract, "deve criar contrato");
  const receiptDate = String(updatedReceipt.data.snapshot.date);
  const contractSignal = createdContract.data.snapshot.signal as { receiptId?: string; date?: string };
  assert.equal(receiptDate.slice(0, 10), "2026-10-15");
  assert.equal(contractSignal.receiptId, "11");
  assert.equal(contractSignal.date, receiptDate);
});

test("saveCommercial: reemissão de recibo usa saleDate quando há venda vinculada", async () => {
  const pastSaleDate = new Date("2026-10-12T15:00:00.000Z");
  state.sales = [{ id: "venda", vehicleId, customerId: "cliente", salePrice: 50000, saleDate: pastSaleDate }];
  state.vehicles[0].status = "vendido";
  state.vehicles[0].plate = "ABC1D23";

  const receiptForm = documentForm("5.000,00", "recibo");
  const res = await commercial.saveCommercial(vehicleId, receiptForm);
  assert.equal(res.ok, true, res.message);

  const createdDoc = state.writes.find((w) => w.model === "document")?.args as
    | { data: { kind: string; snapshot: { date?: string } } }
    | undefined;
  assert.equal(createdDoc?.data.kind, "recibo");
  assert.equal(createdDoc?.data.snapshot.date, pastSaleDate.toISOString());
});

test("finalizeSaleFlow e updateSale: retornam erro de campo quando observações públicas excedem 3.000 caracteres", async () => {
  state.vehicles[0].plate = "ABC1D23";
  const failFlow = await vendas.finalizeSaleFlow(
    JSON.stringify({
      vehicleId,
      total: 50000,
      payments: [{ method: "pix", amount: 50000 }],
      customerId: "cliente",
      customerName: state.customer.name,
      customerPhone: state.customer.phone,
      conditions: "X".repeat(3001),
    }),
  );
  assert.equal(failFlow.ok, false);
  assert.match(failFlow.message, /3\.000/);
  assert.ok(failFlow.fieldErrors?.conditions);
  untouched();

  addSale(50000);
  const failUpdate = await vendas.updateSale(
    editSaleForm({ notes: "Y".repeat(3001) }),
  );
  assert.equal(failUpdate.ok, false);
  assert.match(failUpdate.message, /3\.000/);
  assert.ok(failUpdate.fieldErrors?.notes);
  untouched();

  // Texto público <= 3.000 com metadados internos passando de 3.000 no bruto -> aceito sem truncar
  const publicBody = "Z".repeat(2990);
  const okUpdate = await vendas.updateSale(
    editSaleForm({
      notes: `${publicBody}\n[vendedor: Vendedor Ficticio | comissao: 500]`,
    }),
  );
  assert.equal(okUpdate.ok, true, okUpdate.message);
});
