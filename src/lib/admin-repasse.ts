import { Prisma } from "@prisma/client";
import { adminDate } from "@/lib/admin-date";
import { prisma } from "@/lib/prisma";
import { PROMISSORY_COMPAT_OMIT } from "@/lib/promissory-notes";
import {
  REPASSE_CONTRACT_KIND,
  REPASSE_DOCUMENT_KINDS,
  REPASSE_RECEIPT_KIND,
  REPASSE_SALE_WHERE,
  REPASSE_STATUS,
  parseRepasseBuyerProfile,
  type RepasseBuyerProfile,
} from "@/lib/repasse";
import {
  salesPeriodWhere,
  type SalesPeriod,
} from "@/lib/admin-vehicles";
import {
  type ContractPaymentItem,
  type EarlyReleaseConditions,
} from "@/lib/admin-commercial";
import {
  isSignalReceiptSnapshot,
  resolveLockedSaleSignal,
  type ResolvedSaleSignal,
} from "@/lib/sale-flow-validation";

export const ADMIN_REPASSE_PAGE_SIZE = 20;

export type RepasseDocumentRecord = {
  id: string;
  kind: string;
  number: number;
  createdAt: string;
  dateLabel: string;
  buyerProfile: RepasseBuyerProfile;
  vehicleCondition: string;
  conditions: string;
  payments?: ContractPaymentItem[];
  earlyRelease?: EarlyReleaseConditions;
  signal?: { amount?: number; receiptId?: string; date?: string };
  amount?: number;
};

export type AdminRepasseListItem = {
  id: string;
  salePrice: number;
  paymentMethod: string;
  saleDate: string;
  updatedAt: string;
  notes: string | null;
  buyerProfile: RepasseBuyerProfile;
  vehicle: {
    id: string;
    brand: string;
    model: string;
    version: string | null;
    year: number;
    yearModel: number;
    color: string | null;
    plate: string | null;
    chassis: string | null;
    renavam: string | null;
    km: number;
    fuel: string;
    transmission: string;
    description: string | null;
  };
  customer: {
    id: string;
    name: string;
    phone: string;
    cpf: string | null;
    rg: string | null;
    address: string | null;
  } | null;
  latestContract: RepasseDocumentRecord | null;
  latestReceipt: RepasseDocumentRecord | null;
  contractCount: number;
  receiptCount: number;
  documents: RepasseDocumentRecord[];
};

export type AdminRepasseDetail = AdminRepasseListItem & {
  signalProtection: ResolvedSaleSignal;
  linkedPromissories: Array<{
    id: string;
    number: number;
    amount: number;
    dueDate: string;
    status: string;
  }>;
};

type RawDocRow = {
  id: string;
  vehicleId: string;
  kind: string;
  number: number;
  createdAt: Date;
  snapshot: Prisma.JsonValue;
};

function mapRepasseDoc(doc: RawDocRow): RepasseDocumentRecord {
  const snap = (doc.snapshot ?? {}) as {
    buyerProfile?: string;
    vehicleCondition?: string;
    conditions?: string;
    payments?: ContractPaymentItem[];
    earlyRelease?: EarlyReleaseConditions;
    signal?: { amount?: number; receiptId?: string; date?: string };
    amount?: number;
  };
  return {
    id: doc.id,
    kind: doc.kind,
    number: doc.number,
    createdAt: doc.createdAt.toISOString(),
    dateLabel: adminDate(doc.createdAt),
    buyerProfile: parseRepasseBuyerProfile(snap.buyerProfile),
    vehicleCondition: typeof snap.vehicleCondition === "string" ? snap.vehicleCondition : "",
    conditions: typeof snap.conditions === "string" ? snap.conditions : "",
    payments: Array.isArray(snap.payments) ? snap.payments : undefined,
    earlyRelease: snap.earlyRelease,
    signal: snap.signal,
    amount: typeof snap.amount === "number" ? snap.amount : undefined,
  };
}

function buildRepasseSearchWhere(q?: string | null): Prisma.SaleWhereInput {
  const term = (q ?? "").trim();
  if (!term) return {};
  const plateClean = term.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const digits = term.replace(/\D/g, "");
  return {
    OR: [
      { vehicle: { brand: { contains: term, mode: "insensitive" } } },
      { vehicle: { model: { contains: term, mode: "insensitive" } } },
      { vehicle: { version: { contains: term, mode: "insensitive" } } },
      ...(plateClean.length >= 2
        ? [{ vehicle: { plate: { contains: plateClean, mode: "insensitive" as const } } }]
        : []),
      { customer: { name: { contains: term, mode: "insensitive" } } },
      ...(digits.length >= 3
        ? [
            { customer: { phone: { contains: digits } } },
            { customer: { cpf: { contains: digits } } },
          ]
        : []),
      { notes: { contains: term, mode: "insensitive" } },
    ],
  };
}

export async function getAdminRepassePage(options?: {
  id?: string;
  page?: number;
  pageSize?: number;
  period?: SalesPeriod;
  q?: string | null;
}) {
  const pageSize = Math.min(80, Math.max(1, Math.trunc(options?.pageSize ?? ADMIN_REPASSE_PAGE_SIZE)));
  const page = Math.max(1, Math.trunc(options?.page ?? 1));
  const period = options?.period ?? "all";

  const clauses: Prisma.SaleWhereInput[] = [REPASSE_SALE_WHERE];
  if (options?.id) {
    clauses.push({ id: options.id });
  } else {
    const periodClause = salesPeriodWhere(period);
    if (Object.keys(periodClause).length > 0) clauses.push(periodClause);
    const searchClause = buildRepasseSearchWhere(options?.q);
    if (Object.keys(searchClause).length > 0) clauses.push(searchClause);
  }
  const where: Prisma.SaleWhereInput = clauses.length === 1 ? clauses[0] : { AND: clauses };

  const [total, sales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      orderBy: [{ saleDate: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        vehicle: {
          select: {
            id: true,
            brand: true,
            model: true,
            version: true,
            year: true,
            yearModel: true,
            color: true,
            plate: true,
            chassis: true,
            renavam: true,
            km: true,
            fuel: true,
            transmission: true,
            description: true,
          },
        },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            cpf: true,
            rg: true,
            address: true,
          },
        },
      },
    }),
  ]);

  const vehicleIds = sales.map((s) => s.vehicleId);
  const docs: RawDocRow[] =
    vehicleIds.length > 0
      ? await prisma.commercialDocument.findMany({
          where: {
            vehicleId: { in: vehicleIds },
            kind: { in: [...REPASSE_DOCUMENT_KINDS] },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            vehicleId: true,
            kind: true,
            number: true,
            createdAt: true,
            snapshot: true,
          },
        })
      : [];

  const docsByVehicle = new Map<string, RepasseDocumentRecord[]>();
  for (const doc of docs) {
    const list = docsByVehicle.get(doc.vehicleId) ?? [];
    list.push(mapRepasseDoc(doc));
    docsByVehicle.set(doc.vehicleId, list);
  }

  const items: AdminRepasseListItem[] = sales.map((sale) => {
    const list = docsByVehicle.get(sale.vehicleId) ?? [];
    const contracts = list.filter((d) => d.kind === REPASSE_CONTRACT_KIND);
    const receipts = list.filter((d) => d.kind === REPASSE_RECEIPT_KIND);
    const latestContract = contracts[0] ?? null;
    const latestReceipt = receipts[0] ?? null;
    return {
      id: sale.id,
      salePrice: sale.salePrice,
      paymentMethod: sale.paymentMethod,
      saleDate: sale.saleDate.toISOString(),
      updatedAt: sale.updatedAt.toISOString(),
      notes: sale.notes,
      buyerProfile: latestContract?.buyerProfile ?? latestReceipt?.buyerProfile ?? "consumidor",
      vehicle: sale.vehicle,
      customer: sale.customer,
      latestContract,
      latestReceipt,
      contractCount: contracts.length,
      receiptCount: receipts.length,
      documents: list,
    };
  });

  return {
    items,
    total,
    page,
    pageSize,
    hasMore: page * pageSize < total,
  };
}

export async function getAdminRepasseTotals(period: SalesPeriod) {
  const where = salesPeriodWhere(period);
  const start = "saleDate" in where ? where.saleDate?.gte : null;
  const end =
    "saleDate" in where && where.saleDate && "lt" in where.saleDate
      ? where.saleDate.lt
      : null;
  const periodSql =
    start && end
      ? Prisma.sql`AND s."saleDate" >= ${start} AND s."saleDate" < ${end}`
      : start
        ? Prisma.sql`AND s."saleDate" >= ${start}`
        : Prisma.empty;

  const [row] = await prisma.$queryRaw<Array<{ count: number; revenue: number }>>(Prisma.sql`
    SELECT count(*)::int AS "count",
      coalesce(sum(round(s."salePrice"::numeric, 2)), 0)::float8 AS "revenue"
    FROM "Sale" s
    JOIN "Vehicle" v ON v.id = s."vehicleId"
    WHERE v.status = ${REPASSE_STATUS} ${periodSql}
  `);
  return row ?? { count: 0, revenue: 0 };
}

export async function findRepasseSignalProtection(
  client: Pick<typeof prisma, "commercialDocument">,
  input: { vehicleId: string; saleId: string; customerId: string | null },
): Promise<ResolvedSaleSignal> {
  const receiptRows = await client.commercialDocument.findMany({
    where: { vehicleId: input.vehicleId, kind: REPASSE_RECEIPT_KIND },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { number: true, snapshot: true },
  });
  const matchingReceipt = receiptRows.find((row) => {
    if (!isSignalReceiptSnapshot(row.snapshot)) return false;
    const snap = row.snapshot as {
      saleId?: string | null;
      customerId?: string | null;
      amount?: number;
    } | null;
    if (!snap || !(Number(snap.amount) > 0)) return false;
    if (snap.saleId && snap.saleId !== input.saleId) return false;
    if (input.customerId && snap.customerId && snap.customerId !== input.customerId) {
      return false;
    }
    return true;
  });
  const snap = matchingReceipt?.snapshot as { amount?: number; date?: string } | null;
  return resolveLockedSaleSignal({
    reservationDeposit: null,
    receipt: matchingReceipt && snap && Number(snap.amount) > 0
      ? {
          amount: Number(snap.amount),
          number: matchingReceipt.number,
          date: snap.date,
        }
      : null,
  });
}

export async function getAdminRepasseDetail(saleId: string): Promise<AdminRepasseDetail | null> {
  const id = saleId.trim();
  if (!id) return null;
  const page = await getAdminRepassePage({ id, pageSize: 1 });
  const item = page.items[0];
  if (!item) return null;

  const [signalProtection, linkedNotes] = await Promise.all([
    findRepasseSignalProtection(prisma, {
      vehicleId: item.vehicle.id,
      saleId: item.id,
      customerId: item.customer?.id ?? null,
    }),
    prisma.promissoryNote.findMany({
      where: { saleId: item.id, status: { not: "cancelada" } },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
      omit: PROMISSORY_COMPAT_OMIT,
    }),
  ]);

  return {
    ...item,
    signalProtection,
    linkedPromissories: linkedNotes.map((note) => ({
      id: note.id,
      number: note.number,
      amount: Number(note.amount),
      dueDate: note.dueDate.toISOString().slice(0, 10),
      status: note.status,
    })),
  };
}
