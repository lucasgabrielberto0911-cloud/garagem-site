import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import { weeklyLeadSummary } from "./lead-funnel";
import { classifyLeadActivity } from "./lead-timeline";
import {
  SALE_CLOSE_LEAD_NOTE,
  closeLinkedLeadsForSale,
  selectLinkedPurchaseLeadsToClose,
  type LinkedLeadCandidate,
} from "./sale-close-lead";

const VEHICLE_A = "cvehiclficticio0000000001";
const VEHICLE_B = "cvehiclficticio0000000002";
const BUYER_PHONE = "27999990001";
const OTHER_PHONE = "27999990002";
const BASE_DATE = new Date("2026-12-01T14:00:00Z");

function makeLead(overrides: Partial<LinkedLeadCandidate> = {}): LinkedLeadCandidate {
  return {
    id: "lead-1",
    status: "conversa",
    source: "whatsapp-claw",
    phone: BUYER_PHONE,
    phoneNormalized: BUYER_PHONE,
    interestVehicleId: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Testes puros de seleção inequívoca
// ---------------------------------------------------------------------------

test("seleciona lead aberto do comprador com interestVehicleId igual ao veículo vendido", () => {
  const leads = [
    makeLead({ id: "lead-match", interestVehicleId: VEHICLE_A, status: "visita-marcada" }),
    makeLead({ id: "lead-outro-carro", interestVehicleId: VEHICLE_B, status: "conversa" }),
    makeLead({ id: "lead-generico", interestVehicleId: null, status: "novo" }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(
    selected.map((l) => l.id),
    ["lead-match"],
  );
});

test("seleciona múltiplos leads abertos do mesmo comprador quando todos apontam para o mesmo veículo", () => {
  const leads = [
    makeLead({ id: "lead-b", source: "whatsapp:site", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-a", source: "chatbot-site", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-c", source: "whatsapp-claw", interestVehicleId: null }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(
    selected.map((l) => l.id),
    ["lead-a", "lead-b"],
  );
});

test("fecha o único lead aberto de compra sem veículo vinculado (caso padrão do Claw)", () => {
  const leads = [
    makeLead({
      id: "lead-claw",
      source: "whatsapp-claw",
      phone: "(27) 99999-0001",
      phoneNormalized: null,
      interestVehicleId: null,
      status: "novo",
    }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: `55${BUYER_PHONE}`,
  });

  assert.deepEqual(
    selected.map((l) => l.id),
    ["lead-claw"],
  );
});

test("em ambiguidade (dois leads abertos sem vínculo ao veículo), não fecha nenhum automaticamente", () => {
  const leads = [
    makeLead({ id: "lead-1", source: "whatsapp-claw", interestVehicleId: null }),
    makeLead({ id: "lead-2", source: "nao-encontrou", interestVehicleId: null }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(selected, []);
});

test("não fecha lead aberto que aponta explicitamente para outro veículo do estoque", () => {
  const leads = [
    makeLead({ id: "lead-outro", source: "whatsapp:site", interestVehicleId: VEHICLE_B }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(selected, []);
});

test("exclui avaliação (vender) e origem nula, mesmo com interestVehicleId igual; vender não bloqueia lead de compra único", () => {
  const leads = [
    makeLead({ id: "lead-vender", source: "vender", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-legado", source: null, interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-compra", source: "whatsapp-claw", interestVehicleId: null }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(
    selected.map((l) => l.id),
    ["lead-compra"],
  );
});

test("nunca seleciona lead já fechado, lead perdido nem lead de outro telefone", () => {
  const leads = [
    makeLead({ id: "lead-fechado", status: "fechado", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-perdido", status: "perdido", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-outro-cliente", phone: OTHER_PHONE, phoneNormalized: OTHER_PHONE, interestVehicleId: VEHICLE_A }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(selected, []);
});

test("se já existe lead fechado para o mesmo veículo, não cai no fallback genérico para outro lead aberto", () => {
  const leads = [
    makeLead({ id: "lead-ja-fechado", status: "fechado", interestVehicleId: VEHICLE_A }),
    makeLead({ id: "lead-outro-interesse", status: "conversa", interestVehicleId: null }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
  });

  assert.deepEqual(selected, []);
});

test("respeita createdBefore para não fechar lead aberto depois da venda original", () => {
  const leads = [
    makeLead({
      id: "lead-posterior",
      status: "novo",
      interestVehicleId: null,
      createdAt: new Date("2026-12-05T10:00:00Z"),
    }),
  ];

  const selected = selectLinkedPurchaseLeadsToClose(leads, {
    vehicleId: VEHICLE_A,
    buyerPhoneNormalized: BUYER_PHONE,
    createdBefore: BASE_DATE,
  });

  assert.deepEqual(selected, []);
});

test("atividade gravada entra no funil semanal e na linha do tempo sem PII", () => {
  const summary = weeklyLeadSummary(
    [
      {
        createdAt: new Date("2026-12-01T10:00:00-03:00"),
        status: "fechado",
        source: "whatsapp-claw",
        interestVehicleId: VEHICLE_A,
        vehicleInfo: "Honda Civic 2020",
        activities: [{ note: SALE_CLOSE_LEAD_NOTE }],
      },
    ],
    new Date("2026-12-02T12:00:00-03:00"),
  );
  assert.equal(summary.sources[0]?.vendas, 1);
  assert.equal(summary.cars[0]?.vendas, 1);

  const classified = classifyLeadActivity(SALE_CLOSE_LEAD_NOTE, "admin");
  assert.equal(classified.kind, "status");
  assert.equal(classified.badge, "Status");
  assert.doesNotMatch(SALE_CLOSE_LEAD_NOTE, /\d{10,11}/);
});

// ---------------------------------------------------------------------------
// 2. Testes com Prisma mockado (executor + actions de venda + PATCH /sell)
// ---------------------------------------------------------------------------

type StoredVehicle = {
  id: string;
  brand: string;
  model: string;
  version: string | null;
  year: number;
  yearModel: number;
  km: number;
  price: number;
  color: string | null;
  warranty: string | null;
  plate: string | null;
  chassis: string | null;
  renavam: string | null;
  status: string;
  historical: boolean;
  featured: boolean;
};

type StoredCustomer = {
  id: string;
  name: string;
  phone: string;
  cpf: string | null;
  rg: string | null;
  address: string | null;
};

type StoredSale = {
  id: string;
  vehicleId: string;
  customerId: string | null;
  salePrice: number;
  paymentMethod: string;
  saleDate: Date;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type StoredLead = {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string | null;
  source: string | null;
  status: string;
  interestVehicleId: string | null;
  nextAction: string | null;
  nextActionAt: Date | null;
  lostReason: string | null;
  createdAt: Date;
};

type StoredActivity = {
  leadId: string;
  actor: string;
  adminId: string | null;
  note: string;
};

type StoredAudit = {
  adminId: string;
  entityId: string;
  action: string;
  changes: Record<string, unknown>;
};

let db: ReturnType<typeof createMockDb>;

function createMockDb() {
  const state = {
    vehicles: [
      {
        id: VEHICLE_A,
        brand: "Honda",
        model: "Civic",
        version: "EX",
        year: 2020,
        yearModel: 2020,
        km: 45000,
        price: 95000,
        color: "Preto",
        warranty: null,
        plate: "ABC1D23",
        chassis: null,
        renavam: null,
        status: "disponivel",
        historical: false,
        featured: true,
      },
    ] as StoredVehicle[],
    customers: [
      {
        id: "cust-1",
        name: "Cliente Fictício",
        phone: BUYER_PHONE,
        cpf: null,
        rg: null,
        address: null,
      },
    ] as StoredCustomer[],
    sales: [] as StoredSale[],
    leads: [] as StoredLead[],
    activities: [] as StoredActivity[],
    audits: [] as StoredAudit[],
    documents: [] as Array<{ id: string; number: number; vehicleId: string; kind: string; snapshot: Record<string, unknown>; createdAt: Date }>,
    cacheCalls: [] as Array<{ fn: string; args: unknown[] }>,
    simulateConcurrentLeadClose: false,
    failLeadActivity: false,
    nextId: 1,
  };

  function matchesLeadWhere(lead: StoredLead, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (key === "AND") {
        if (!(cond as Record<string, unknown>[]).every((sub) => matchesLeadWhere(lead, sub))) return false;
      } else if (key === "OR") {
        if (!(cond as Record<string, unknown>[]).some((sub) => matchesLeadWhere(lead, sub))) return false;
      } else if (key === "id") {
        if (lead.id !== cond) return false;
      } else if (key === "status") {
        if (typeof cond === "string") {
          if (lead.status !== cond) return false;
        } else if (cond && typeof cond === "object" && "notIn" in cond) {
          if ((cond as { notIn: string[] }).notIn.includes(lead.status)) return false;
        }
      } else if (key === "source") {
        if (typeof cond === "string") {
          if (lead.source !== cond) return false;
        } else if (cond && typeof cond === "object" && "startsWith" in cond) {
          if (!lead.source?.startsWith((cond as { startsWith: string }).startsWith)) return false;
        }
      } else if (key === "phoneNormalized") {
        if (lead.phoneNormalized !== cond) return false;
      } else if (key === "phone") {
        if (typeof cond === "string") {
          if (lead.phone !== cond) return false;
        } else if (cond && typeof cond === "object" && "in" in cond) {
          if (!(cond as { in: string[] }).in.includes(lead.phone)) return false;
        }
      } else if (key === "interestVehicleId") {
        if (lead.interestVehicleId !== cond) return false;
      }
    }
    return true;
  }

  function buildClient(draft: typeof state) {
    const tx = {
      $queryRaw: async () => [],
      $executeRaw: async () => 0,
      vehicle: {
        findUnique: async ({ where, include }: { where: { id: string }; include?: { sale?: boolean } }) => {
          const found = draft.vehicles.find((v) => v.id === where.id);
          if (!found) return null;
          if (include?.sale) {
            return { ...found, sale: draft.sales.find((s) => s.vehicleId === found.id) ?? null };
          }
          return { ...found };
        },
        create: async ({ data }: { data: Partial<StoredVehicle> }) => {
          const created: StoredVehicle = {
            id: `veh-hist-${draft.nextId++}`,
            brand: data.brand ?? "Marca",
            model: data.model ?? "Modelo",
            version: data.version ?? null,
            year: data.year ?? 2020,
            yearModel: data.yearModel ?? 2020,
            km: data.km ?? 0,
            price: data.price ?? 0,
            color: data.color ?? null,
            warranty: data.warranty ?? null,
            plate: data.plate ?? null,
            chassis: data.chassis ?? null,
            renavam: data.renavam ?? null,
            status: data.status ?? "vendido",
            historical: Boolean(data.historical),
            featured: Boolean(data.featured),
          };
          draft.vehicles.push(created);
          return created;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<StoredVehicle> }) => {
          const found = draft.vehicles.find((v) => v.id === where.id);
          if (!found) throw new Error("VEHICLE_NOT_FOUND");
          Object.assign(found, data);
          return { ...found };
        },
      },
      customer: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          draft.customers.find((c) => c.id === where.id) ?? null,
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const notId = (where.NOT as { id?: string } | undefined)?.id;
          const matches = (c: StoredCustomer) => {
            if (notId && c.id === notId) return false;
            if (typeof where.phone === "string") return c.phone === where.phone;
            if (Array.isArray(where.OR)) {
              return (where.OR as Array<{ phone?: string; cpf?: string }>).some(
                (item) => (item.phone && c.phone === item.phone) || (item.cpf && c.cpf === item.cpf),
              );
            }
            return false;
          };
          return draft.customers.find(matches) ?? null;
        },
        create: async ({ data }: { data: Omit<StoredCustomer, "id"> }) => {
          const created: StoredCustomer = { id: `cust-${draft.nextId++}`, ...data };
          draft.customers.push(created);
          return created;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<StoredCustomer> }) => {
          const found = draft.customers.find((c) => c.id === where.id);
          if (!found) throw new Error("CUSTOMER_NOT_FOUND");
          Object.assign(found, data);
          return { ...found };
        },
      },
      sale: {
        findUnique: async ({ where, include }: { where: { id?: string; vehicleId?: string }; include?: { vehicle?: unknown } }) => {
          const found = draft.sales.find((s) =>
            where.id ? s.id === where.id : s.vehicleId === where.vehicleId,
          );
          if (!found) return null;
          if (include?.vehicle) {
            const vehicle = draft.vehicles.find((v) => v.id === found.vehicleId);
            return { ...found, vehicle };
          }
          return { ...found };
        },
        create: async ({ data }: { data: Omit<StoredSale, "id" | "createdAt" | "updatedAt"> }) => {
          const created: StoredSale = {
            id: `sale-${draft.nextId++}`,
            ...data,
            createdAt: BASE_DATE,
            updatedAt: BASE_DATE,
          };
          draft.sales.push(created);
          return created;
        },
        update: async ({ where, data }: { where: { id: string; updatedAt?: Date }; data: Partial<StoredSale> }) => {
          const found = draft.sales.find((s) => s.id === where.id);
          if (!found) throw new Error("SALE_NOT_FOUND");
          if (where.updatedAt && found.updatedAt.getTime() !== where.updatedAt.getTime()) {
            throw new Error("CONCURRENT_SALE_UPDATE");
          }
          Object.assign(found, data, { updatedAt: new Date(found.updatedAt.getTime() + 1000) });
          return { ...found };
        },
      },
      vehicleReservation: {
        findFirst: async () => null,
        updateMany: async () => ({ count: 0 }),
      },
      commercialDocument: {
        findFirst: async ({ where }: { where: { vehicleId: string; kind: string; snapshot?: { equals?: string } } }) =>
          draft.documents.find(
            (d) =>
              d.vehicleId === where.vehicleId &&
              d.kind === where.kind &&
              (!where.snapshot?.equals || d.snapshot.saleId === where.snapshot.equals),
          ) ?? null,
        create: async ({ data }: { data: { vehicleId: string; kind: string; snapshot: Record<string, unknown> } }) => {
          const doc = {
            id: `doc-${draft.nextId++}`,
            number: draft.documents.length + 1,
            createdAt: BASE_DATE,
            ...data,
          };
          draft.documents.push(doc);
          return doc;
        },
        update: async ({ where, data }: { where: { id: string }; data: { snapshot: Record<string, unknown> } }) => {
          const doc = draft.documents.find((d) => d.id === where.id)!;
          doc.snapshot = data.snapshot;
          return doc;
        },
      },
      afterSaleTask: {
        deleteMany: async () => ({ count: 0 }),
        createMany: async () => ({ count: 0 }),
        updateMany: async () => ({ count: 0 }),
      },
      promissoryNote: {
        findMany: async () => [],
        updateMany: async () => ({ count: 0 }),
      },
      leadVenda: {
        findMany: async ({ where }: { where?: Record<string, unknown> }) =>
          draft.leads.filter((lead) => matchesLeadWhere(lead, where)).map((lead) => ({ ...lead })),
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<StoredLead> }) => {
          if (draft.simulateConcurrentLeadClose) return { count: 0 };
          const targets = draft.leads.filter((lead) => matchesLeadWhere(lead, where));
          for (const target of targets) {
            Object.assign(target, data);
          }
          return { count: targets.length };
        },
      },
      leadActivity: {
        create: async ({ data }: { data: { leadId: string; actor?: string; adminId?: string | null; note: string } }) => {
          if (draft.failLeadActivity) throw new Error("FALHA_SIMULADA_ATIVIDADE");
          draft.activities.push({
            leadId: data.leadId,
            actor: data.actor ?? "admin",
            adminId: data.adminId ?? null,
            note: data.note,
          });
          return { id: `act-${draft.nextId++}` };
        },
      },
      adminAudit: {
        create: async ({ data }: { data: StoredAudit }) => {
          draft.audits.push(data);
          return { id: `audit-${draft.nextId++}` };
        },
      },
    };
    return tx;
  }

  // Transação com snapshot/rollback real em memória para testar atomicidade.
  const rootClient = {
    ...buildClient(state),
    $transaction: async <T>(run: (tx: ReturnType<typeof buildClient>) => Promise<T>): Promise<T> => {
      const snapshot = structuredClone({
        vehicles: state.vehicles,
        customers: state.customers,
        sales: state.sales,
        leads: state.leads,
        activities: state.activities,
        audits: state.audits,
        documents: state.documents,
        nextId: state.nextId,
      });
      const working = Object.assign(snapshot, {
        cacheCalls: state.cacheCalls,
        simulateConcurrentLeadClose: state.simulateConcurrentLeadClose,
        failLeadActivity: state.failLeadActivity,
      });
      const result = await run(buildClient(working));
      state.vehicles = working.vehicles;
      state.customers = working.customers;
      state.sales = working.sales;
      state.leads = working.leads;
      state.activities = working.activities;
      state.audits = working.audits;
      state.documents = working.documents;
      state.nextId = working.nextId;
      return result;
    },
  };

  return Object.assign(state, { client: rootClient });
}

const require = createRequire(import.meta.url);
const loader = Module as unknown as {
  _load: (id: string, parent: unknown, isMain: boolean) => unknown;
};
const originalLoad = loader._load;
const prismaProxy = new Proxy(
  {},
  {
    get: (_target, key) => db.client[key as keyof typeof db.client],
  },
);

loader._load = function (id, parent, isMain) {
  if (id === "@/lib/auth") {
    return { getSession: async () => ({ adminId: "admin-ficticio", email: "admin@local.test" }) };
  }
  if (id === "@/lib/prisma") return { prisma: prismaProxy };
  if (id === "next/navigation") return { redirect: () => { throw new Error("REDIRECT"); } };
  if (id === "next/cache") {
    return {
      revalidatePath: (...args: unknown[]) => db.cacheCalls.push({ fn: "revalidatePath", args }),
      revalidateTag: (...args: unknown[]) => db.cacheCalls.push({ fn: "revalidateTag", args }),
      updateTag: (...args: unknown[]) => db.cacheCalls.push({ fn: "updateTag", args }),
      unstable_cache: (fn: unknown) => fn,
    };
  }
  return originalLoad.call(this, id, parent, isMain);
};

let salesActions: typeof import("../app/admin/vendas/actions");
let sellRoute: typeof import("../app/api/admin/vehicles/[id]/sell/route");
try {
  salesActions = require("../app/admin/vendas/actions.ts");
  sellRoute = require("../app/api/admin/vehicles/[id]/sell/route.ts");
} finally {
  loader._load = originalLoad;
}

beforeEach((t) => {
  db = createMockDb();
  if ("mock" in t) t.mock.method(console, "error", () => {});
});

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

function addStoredLead(overrides: Partial<StoredLead> = {}) {
  const lead: StoredLead = {
    id: `lead-${db.leads.length + 1}`,
    name: "Cliente Fictício",
    phone: BUYER_PHONE,
    phoneNormalized: BUYER_PHONE,
    source: "whatsapp-claw",
    status: "visita-marcada",
    interestVehicleId: VEHICLE_A,
    nextAction: "Confirmar proposta",
    nextActionAt: new Date("2026-12-03T14:00:00Z"),
    lostReason: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  };
  db.leads.push(lead);
  return lead;
}

test("closeLinkedLeadsForSale sob concorrência (updateMany count=0) não duplica atividade nem auditoria", async () => {
  addStoredLead({ id: "lead-conc" });
  db.simulateConcurrentLeadClose = true;

  const closed = await closeLinkedLeadsForSale(
    db.client as unknown as Parameters<typeof closeLinkedLeadsForSale>[0],
    {
      vehicleId: VEHICLE_A,
      saleId: "sale-1",
      adminId: "admin-ficticio",
      buyerPhone: BUYER_PHONE,
    },
  );

  assert.deepEqual(closed, []);
  assert.equal(db.activities.length, 0);
  assert.equal(db.audits.length, 0);
});

test("finalizeSaleFlow fecha lead ligado na mesma transação, audita sem PII e reenvio idempotente não duplica", async () => {
  const lead = addStoredLead({ id: "lead-fluxo", status: "visitou" });
  const otherLead = addStoredLead({
    id: "lead-vender",
    source: "vender",
    status: "avaliado",
    interestVehicleId: VEHICLE_A,
  });

  const payload = JSON.stringify({
    vehicleId: VEHICLE_A,
    total: 95000,
    payments: [{ method: "pix", amount: 95000 }],
    customerId: "cust-1",
    customerName: "Cliente Fictício",
    customerPhone: BUYER_PHONE,
  });

  const first = await salesActions.finalizeSaleFlow(payload);
  assert.equal(first.ok, true, first.message);
  assert.equal(db.leads.find((l) => l.id === lead.id)?.status, "fechado");
  assert.equal(db.leads.find((l) => l.id === lead.id)?.nextAction, null);
  assert.equal(db.leads.find((l) => l.id === lead.id)?.nextActionAt, null);
  assert.equal(db.leads.find((l) => l.id === otherLead.id)?.status, "avaliado");

  assert.equal(db.activities.length, 1);
  assert.equal(db.activities[0]?.leadId, lead.id);
  assert.equal(db.activities[0]?.actor, "admin");
  assert.equal(db.activities[0]?.adminId, "admin-ficticio");
  assert.equal(db.activities[0]?.note, SALE_CLOSE_LEAD_NOTE);

  const leadAudits = db.audits.filter((a) => a.action === "lead.status");
  assert.equal(leadAudits.length, 1);
  assert.equal(leadAudits[0]?.entityId, lead.id);
  assert.deepEqual(leadAudits[0]?.changes, {
    status: { before: "visitou", after: "fechado" },
    saleId: first.saleId,
    vehicleId: VEHICLE_A,
  });
  assert.equal(JSON.stringify(leadAudits).includes(BUYER_PHONE), false);

  assert.ok(db.cacheCalls.some((c) => c.fn === "revalidatePath" && c.args[0] === "/admin/leads"));
  assert.ok(db.cacheCalls.some((c) => c.fn === "revalidateTag" && c.args[0] === "admin-new-leads"));

  // Reenvio idempotente do mesmo fluxo não duplica atividade nem auditoria.
  const replay = await salesActions.finalizeSaleFlow(payload);
  assert.equal(replay.ok, true, replay.message);
  assert.equal(replay.saleId, first.saleId);
  assert.equal(db.activities.length, 1);
  assert.equal(db.audits.filter((a) => a.action === "lead.status").length, 1);
});

test("createSale com cliente existente (sem customerPhone no formulário) fecha lead aberto e limpa próxima ação", async () => {
  const lead = addStoredLead({
    id: "lead-claw-sem-veiculo",
    source: "whatsapp-claw",
    status: "novo",
    interestVehicleId: null,
  });

  const res = await salesActions.createSale(
    form({
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "cust-1",
      salePrice: "95.000,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );

  assert.equal(res.ok, true, res.message);
  const updated = db.leads.find((l) => l.id === lead.id)!;
  assert.equal(updated.status, "fechado");
  assert.equal(updated.nextAction, null);
  assert.equal(updated.nextActionAt, null);
  assert.equal(db.activities.length, 1);
  assert.equal(db.audits.filter((a) => a.action === "lead.status").length, 1);
});

test("createSale sem cliente e venda histórica não fecham leads abertos", async () => {
  const lead = addStoredLead({ id: "lead-aberto", interestVehicleId: VEHICLE_A });

  // Venda histórica com cliente existente
  const hist = await salesActions.createSale(
    form({
      source: "historica",
      brand: "Fiat",
      model: "Uno",
      plate: "ABC1D23",
      yearModel: "2018",
      customerId: "cust-1",
      salePrice: "35.000,00",
      paymentMethod: "Pix",
      saleDate: "2024-05-10",
    }),
  );
  assert.equal(hist.ok, true, hist.message);
  assert.equal(db.leads.find((l) => l.id === lead.id)?.status, "visita-marcada");

  // Venda do estoque sem cliente
  const noBuyer = await salesActions.createSale(
    form({
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "",
      salePrice: "95.000,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );
  assert.equal(noBuyer.ok, true, noBuyer.message);
  assert.equal(db.leads.find((l) => l.id === lead.id)?.status, "visita-marcada");
  assert.equal(db.activities.length, 0);
});

test("updateSale é idempotente ao editar venda já fechada, fecha lead ao vincular cliente e preserva leads posteriores/perdidos", async () => {
  // 1. Cria venda sem cliente; existem um lead perdido, um aberto anterior e um aberto posterior.
  const lostLead = addStoredLead({
    id: "lead-perdido",
    status: "perdido",
    lostReason: "preco",
    interestVehicleId: VEHICLE_A,
  });
  const openBefore = addStoredLead({
    id: "lead-antes",
    status: "conversa",
    interestVehicleId: null,
    createdAt: new Date("2026-12-01T09:00:00Z"),
  });
  const openAfter = addStoredLead({
    id: "lead-depois",
    status: "novo",
    interestVehicleId: null,
    createdAt: new Date("2026-12-05T10:00:00Z"),
  });

  const created = await salesActions.createSale(
    form({
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "",
      salePrice: "95.000,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );
  assert.equal(created.ok, true, created.message);
  assert.equal(db.activities.length, 0);

  // 2. Edita a venda para vincular o cliente: fecha só openBefore; preserva lostLead e openAfter.
  const sale = db.sales[0]!;
  const updated1 = await salesActions.updateSale(
    form({
      saleId: sale.id,
      expectedUpdatedAt: sale.updatedAt.toISOString(),
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "cust-1",
      salePrice: "94.000,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );
  assert.equal(updated1.ok, true, updated1.message);
  assert.equal(db.leads.find((l) => l.id === openBefore.id)?.status, "fechado");
  assert.equal(db.leads.find((l) => l.id === lostLead.id)?.status, "perdido");
  assert.equal(db.leads.find((l) => l.id === lostLead.id)?.lostReason, "preco");
  assert.equal(db.leads.find((l) => l.id === openAfter.id)?.status, "novo");
  assert.equal(db.activities.length, 1);

  // 3. Re-edita a mesma venda: 0 novas atividades, 0 novas auditorias de lead.
  const refreshedSale = db.sales[0]!;
  const updated2 = await salesActions.updateSale(
    form({
      saleId: refreshedSale.id,
      expectedUpdatedAt: refreshedSale.updatedAt.toISOString(),
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "cust-1",
      salePrice: "93.500,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );
  assert.equal(updated2.ok, true, updated2.message);
  assert.equal(db.activities.length, 1);
  assert.equal(db.audits.filter((a) => a.action === "lead.status").length, 1);
});

test("PATCH /api/admin/vehicles/[id]/sell completo fecha lead ligado na mesma transação e revalida leads", async () => {
  const lead = addStoredLead({
    id: "lead-patch-sell",
    source: "whatsapp:site",
    status: "conversa",
    interestVehicleId: VEHICLE_A,
  });

  const response = await sellRoute.PATCH(
    new Request("http://localhost/api/admin/vehicles/teste/sell", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buyerName: "Cliente Fictício",
        buyerPhone: "(27) 99999-0001",
        salePrice: 95000,
        paymentMethod: "Pix",
      }),
    }),
    { params: Promise.resolve({ id: VEHICLE_A }) },
  );

  assert.equal(response.status, 200);
  const body = (await response.json()) as { ok: boolean; saleId?: string };
  assert.equal(body.ok, true);
  assert.ok(body.saleId);

  assert.equal(db.leads.find((l) => l.id === lead.id)?.status, "fechado");
  assert.equal(db.activities.length, 1);
  assert.equal(db.activities[0]?.note, SALE_CLOSE_LEAD_NOTE);
  assert.equal(db.audits.filter((a) => a.action === "lead.status").length, 1);
  assert.ok(db.cacheCalls.some((c) => c.fn === "revalidatePath" && c.args[0] === "/admin/leads"));
  assert.ok(db.cacheCalls.some((c) => c.fn === "revalidateTag" && c.args[0] === "admin-new-leads"));
});

test("PATCH /api/admin/vehicles/[id]/sell simples (sem comprador) não fecha leads", async () => {
  const lead = addStoredLead({ id: "lead-simples", interestVehicleId: VEHICLE_A });

  const response = await sellRoute.PATCH(
    new Request("http://localhost/api/admin/vehicles/teste/sell", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    { params: Promise.resolve({ id: VEHICLE_A }) },
  );

  assert.equal(response.status, 200);
  assert.equal(db.leads.find((l) => l.id === lead.id)?.status, "visita-marcada");
  assert.equal(db.activities.length, 0);
  assert.equal(db.audits.filter((a) => a.action === "lead.status").length, 0);
});

test("falha ao registrar atividade do lead faz rollback da venda inteira (atomicidade)", async () => {
  addStoredLead({ id: "lead-rollback", interestVehicleId: VEHICLE_A });
  db.failLeadActivity = true;

  const res = await salesActions.createSale(
    form({
      source: "estoque",
      vehicleId: VEHICLE_A,
      customerId: "cust-1",
      salePrice: "95.000,00",
      paymentMethod: "Pix",
      saleDate: "2026-12-01",
    }),
  );

  assert.equal(res.ok, false);
  assert.equal(db.sales.length, 0);
  assert.equal(db.vehicles[0]?.status, "disponivel");
  assert.equal(db.leads[0]?.status, "visita-marcada");
  assert.equal(db.audits.length, 0);
});
