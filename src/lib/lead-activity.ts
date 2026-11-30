import { prisma } from "@/lib/prisma";
import { buildLeadTimeline } from "@/lib/lead-timeline";
import { normalizeBrazilPhone } from "@/lib/phone-br";
import { isMissingColumnError } from "@/lib/prisma-errors";

const LEAD_TIMELINE_SELECT = {
  id: true,
  name: true,
  phone: true,
  vehicleInfo: true,
  status: true,
  source: true,
  nextAction: true,
  nextActionAt: true,
  createdAt: true,
} as const;

const LEGACY_ACTIVITY_SELECT = {
  id: true,
  leadId: true,
  adminId: true,
  note: true,
  createdAt: true,
} as const;

async function findLeadForTimeline(id: string) {
  try {
    return await prisma.leadVenda.findUnique({
      where: { id },
      select: { ...LEAD_TIMELINE_SELECT, lostReason: true },
    });
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    const row = await prisma.leadVenda.findUnique({
      where: { id },
      select: LEAD_TIMELINE_SELECT,
    });
    return row ? { ...row, lostReason: null } : null;
  }
}

async function findLeadActivitiesForTimeline(id: string) {
  try {
    return await prisma.leadActivity.findMany({
      where: { leadId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    const rows = await prisma.leadActivity.findMany({
      where: { leadId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: LEGACY_ACTIVITY_SELECT,
    });
    return rows.map((row) => ({ ...row, actor: "admin" }));
  }
}

async function findPreviousLeadsForTimeline(
  id: string,
  phone: string,
  digits: string,
) {
  const normalized = normalizeBrazilPhone(phone);
  const phoneCandidates = [...new Set([phone, digits, ...(normalized ? [normalized] : [])])];
  try {
    return await prisma.leadVenda.findMany({
      where: {
        id: { not: id },
        OR: [
          { phone: { in: phoneCandidates } },
          ...(normalized ? [{ phoneNormalized: normalized }] : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        createdAt: true,
        vehicleInfo: true,
        status: true,
        source: true,
        activities: {
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { id: true, note: true, actor: true, createdAt: true },
        },
      },
    });
  } catch (error) {
    if (!isMissingColumnError(error)) throw error;
    return prisma.leadVenda.findMany({
      where: {
        id: { not: id },
        phone: { in: phoneCandidates },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        createdAt: true,
        vehicleInfo: true,
        status: true,
        source: true,
        activities: {
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { id: true, note: true, createdAt: true },
        },
      },
    });
  }
}

export async function loadLeadActivity(id: string) {
  const [lead, activities] = await Promise.all([
    findLeadForTimeline(id),
    findLeadActivitiesForTimeline(id),
  ]);

  if (!lead) {
    return { activities, timeline: [], partial: false };
  }

  let partial = false;
  const digits = lead.phone.replace(/\D/g, "");
  const normalized = normalizeBrazilPhone(lead.phone);
  const customerPhones = [...new Set([lead.phone, digits, ...(normalized ? [normalized] : [])])];
  const [previousLeads, customer] =
    digits.length >= 10
      ? await Promise.all([
          findPreviousLeadsForTimeline(id, lead.phone, digits).catch(() => {
            partial = true;
            console.error("[leads/activity] Linha do tempo parcial: falha ao consultar leads anteriores.");
            return [];
          }),
          prisma.customer
            .findFirst({
              where: { phone: { in: customerPhones } },
              select: {
                id: true,
                name: true,
                createdAt: true,
                sales: {
                  orderBy: { saleDate: "desc" },
                  take: 10,
                  select: {
                    id: true,
                    salePrice: true,
                    paymentMethod: true,
                    saleDate: true,
                    vehicle: {
                      select: { brand: true, model: true, yearModel: true },
                    },
                  },
                },
              },
            })
            .catch(() => {
              partial = true;
              console.error("[leads/activity] Linha do tempo parcial: falha ao consultar cliente e vendas.");
              return null;
            }),
        ])
      : [[], null];

  const timeline = buildLeadTimeline({
    lead,
    activities,
    previousLeads,
    customer,
  });

  return { activities, timeline, partial };
}
