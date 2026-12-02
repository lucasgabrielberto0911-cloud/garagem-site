import type { Prisma } from "@prisma/client";
import { recordAdminAudit } from "@/lib/admin-audit";
import { normalizeAdminPhone } from "@/lib/admin-phone";
import { formatPhoneBR } from "@/lib/format";
import { funnelActivity } from "@/lib/lead-funnel";
import {
  LEAD_STATUS_LABEL,
  WANTED_LEAD_SOURCE,
  WHATSAPP_CLAW_SOURCE,
  isPurchaseFunnelSource,
} from "@/lib/leads";

export const CLOSED_LEAD_STATUSES = ["fechado", "perdido"] as const;

export const SALE_CLOSE_LEAD_NOTE = `${funnelActivity("fechado")} Situação atualizada para ${LEAD_STATUS_LABEL.fechado} (venda registrada no caixa).`;

export type LinkedLeadCandidate = {
  id: string;
  status: string;
  source: string | null;
  phone: string;
  phoneNormalized: string | null;
  interestVehicleId: string | null;
  createdAt?: Date;
};

export type CloseLinkedLeadsParams = {
  vehicleId: string;
  saleId: string;
  adminId: string;
  customerId?: string | null;
  buyerPhone?: string | null;
  /** Em edições de venda, ignora leads abertos depois da criação da venda original. */
  createdBefore?: Date;
};

const PURCHASE_FUNNEL_SOURCE_WHERE = {
  OR: [
    { source: "chatbot-site" },
    { source: WANTED_LEAD_SOURCE },
    { source: WHATSAPP_CLAW_SOURCE },
    { source: { startsWith: "whatsapp:" } },
  ],
};

export function isClosedLeadStatus(status: string): boolean {
  return (CLOSED_LEAD_STATUSES as readonly string[]).includes(status);
}

export function buildLeadPhoneCandidates(
  buyerPhoneNormalized: string,
  rawPhone?: string | null,
): string[] {
  return [
    ...new Set(
      [
        buyerPhoneNormalized,
        `55${buyerPhoneNormalized}`,
        `+55${buyerPhoneNormalized}`,
        formatPhoneBR(buyerPhoneNormalized),
        (rawPhone ?? "").trim(),
      ].filter(Boolean),
    ),
  ];
}

export function matchesBuyerPhone(
  lead: Pick<LinkedLeadCandidate, "phone" | "phoneNormalized">,
  buyerPhoneNormalized: string,
): boolean {
  if (!buyerPhoneNormalized) return false;
  const normalized =
    (lead.phoneNormalized ? normalizeAdminPhone(lead.phoneNormalized) : null) ??
    normalizeAdminPhone(lead.phone);
  return normalized === buyerPhoneNormalized;
}

/**
 * Seleciona apenas leads abertos do funil de compra com vínculo inequívoco à venda:
 * 1. Exclui leads já encerrados (`fechado`/`perdido`), fora do funil de compra (`vender`/null)
 *    e de outro telefone.
 * 2. Se houver lead(s) aberto(s) do comprador vinculados explicitamente ao mesmo veículo
 *    (`interestVehicleId === vehicleId`), retorna esses leads.
 * 3. Se já existir lead `fechado` do comprador para esse mesmo veículo, não recorre ao
 *    fallback genérico (evita fechar outro interesse aberto ao editar a venda).
 * 4. Sem vínculo explícito ao veículo, fecha somente se o comprador tiver um único lead
 *    aberto do funil de compra no total e esse lead não apontar para outro veículo
 *    (`interestVehicleId === null`).
 * 5. Havendo ambiguidade (múltiplos leads abertos sem vínculo ao veículo, ou lead apontando
 *    explicitamente para outro veículo), não fecha nenhum automaticamente.
 */
export function selectLinkedPurchaseLeadsToClose<T extends LinkedLeadCandidate>(
  leads: readonly T[],
  params: {
    vehicleId: string;
    buyerPhoneNormalized: string;
    createdBefore?: Date;
  },
): T[] {
  const vehicleId = params.vehicleId.trim();
  const buyerPhoneNormalized = normalizeAdminPhone(params.buyerPhoneNormalized);
  if (!vehicleId || !buyerPhoneNormalized) return [];

  const purchaseLeads = leads.filter(
    (lead) =>
      isPurchaseFunnelSource(lead.source) &&
      matchesBuyerPhone(lead, buyerPhoneNormalized),
  );
  if (purchaseLeads.length === 0) return [];

  const openLeads = purchaseLeads.filter((lead) => {
    if (isClosedLeadStatus(lead.status)) return false;
    if (
      params.createdBefore &&
      lead.createdAt &&
      lead.createdAt.getTime() > params.createdBefore.getTime()
    ) {
      return false;
    }
    return true;
  });
  if (openLeads.length === 0) return [];

  const exactVehicleMatches = openLeads.filter(
    (lead) => lead.interestVehicleId === vehicleId,
  );
  if (exactVehicleMatches.length > 0) {
    return [...exactVehicleMatches].sort((a, b) => a.id.localeCompare(b.id));
  }

  const alreadyClosedForVehicle = purchaseLeads.some(
    (lead) => lead.status === "fechado" && lead.interestVehicleId === vehicleId,
  );
  if (alreadyClosedForVehicle) return [];

  if (openLeads.length === 1 && openLeads[0].interestVehicleId === null) {
    return [openLeads[0]];
  }

  return [];
}

/**
 * Marca como `fechado`, na mesma transação da venda, o(s) lead(s) de compra com
 * vínculo inequívoco ao comprador/veículo, registrando atividade `[funil:fechado]`
 * e auditoria `lead.status`. Idempotente sob reenvios e concorrência.
 */
export async function closeLinkedLeadsForSale(
  tx: Prisma.TransactionClient,
  params: CloseLinkedLeadsParams,
): Promise<string[]> {
  let rawPhone = (params.buyerPhone ?? "").trim();
  if (!rawPhone && params.customerId) {
    const customer = await tx.customer.findUnique({
      where: { id: params.customerId },
      select: { phone: true },
    });
    rawPhone = customer?.phone ?? "";
  }

  const buyerPhoneNormalized = normalizeAdminPhone(rawPhone);
  if (!buyerPhoneNormalized) return [];

  const phoneCandidates = buildLeadPhoneCandidates(buyerPhoneNormalized, rawPhone);
  const candidates = await tx.leadVenda.findMany({
    where: {
      AND: [
        PURCHASE_FUNNEL_SOURCE_WHERE,
        {
          OR: [
            { phoneNormalized: buyerPhoneNormalized },
            { phone: { in: phoneCandidates } },
          ],
        },
        {
          OR: [
            { status: { notIn: [...CLOSED_LEAD_STATUSES] } },
            { status: "fechado", interestVehicleId: params.vehicleId },
          ],
        },
      ],
    },
    select: {
      id: true,
      status: true,
      source: true,
      phone: true,
      phoneNormalized: true,
      interestVehicleId: true,
      createdAt: true,
    },
  });

  const leadsToClose = selectLinkedPurchaseLeadsToClose(candidates, {
    vehicleId: params.vehicleId,
    buyerPhoneNormalized,
    createdBefore: params.createdBefore,
  });
  if (leadsToClose.length === 0) return [];

  const closedIds: string[] = [];
  for (const lead of leadsToClose) {
    // Atualização condicional evita duplicar atividade/auditoria em concorrência ou reenvio.
    const updated = await tx.leadVenda.updateMany({
      where: {
        id: lead.id,
        status: { notIn: [...CLOSED_LEAD_STATUSES] },
      },
      data: {
        status: "fechado",
        nextAction: null,
        nextActionAt: null,
        lostReason: null,
      },
    });
    if (updated.count === 0) continue;

    await tx.leadActivity.create({
      data: {
        leadId: lead.id,
        actor: "admin",
        adminId: params.adminId,
        note: SALE_CLOSE_LEAD_NOTE,
      },
    });
    await recordAdminAudit(tx, params.adminId, lead.id, "lead.status", {
      status: { before: lead.status, after: "fechado" },
      saleId: params.saleId,
      vehicleId: params.vehicleId,
    });
    closedIds.push(lead.id);
  }

  return closedIds;
}
