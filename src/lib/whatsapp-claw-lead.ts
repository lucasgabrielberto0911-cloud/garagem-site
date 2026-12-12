import { formatPhoneBR } from "@/lib/format";
import {
  WANTED_LEAD_SOURCE,
  WHATSAPP_CLAW_SOURCE,
  isPurchaseFunnelSource,
} from "@/lib/leads";
import { normalizeBrazilPhone } from "@/lib/phone-br";
import { prisma } from "@/lib/prisma";
import { NON_REPASSE_PUBLIC_VEHICLE_WHERE } from "@/lib/repasse";

const CLOSED_LEAD_STATUSES = ["fechado", "perdido"] as const;
const DEFAULT_CLAW_VEHICLE_INFO = "Interesse via WhatsApp da loja";
const CLAW_NOTE_DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;
const CLAW_NOTE_DEDUP_TAKE = 15;

function isClosedLeadStatus(status: string): boolean {
  return (CLOSED_LEAD_STATUSES as readonly string[]).includes(status);
}

export class WhatsAppClawInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WhatsAppClawInputError";
  }
}

export type WhatsAppClawLeadInput = {
  name?: unknown;
  phone?: unknown;
  waChatId?: unknown;
  interest?: unknown;
  interestVehicleId?: unknown;
  note?: unknown;
  lastInboundAt?: unknown;
};

export type ParsedWhatsAppClawLead = {
  name: string;
  phoneNormalized: string;
  waChatId: string | null;
  interest: string;
  interestVehicleId: string | null;
  note: string;
  lastInboundAt: Date;
};

export type UpsertWhatsAppClawLeadResult = {
  ok: true;
  id: string;
  created: boolean;
  duplicate: boolean;
};

function sanitizeSingleLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function sanitizeNote(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max);
}

function parseInboundDate(value: unknown, fallback: Date): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value.trim());
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

export function normalizeClawNoteForDedup(note: string): string {
  return note.trim().replace(/\s+/g, " ");
}

function isBlankLeadName(name: string): boolean {
  const clean = name.trim().toLowerCase();
  return !clean || clean === "sem nome";
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  return "code" in error && (error as { code?: unknown }).code === "P2002";
}

/**
 * Valida e normaliza o corpo recebido do Claw.
 * Trata todos os campos de texto como dados (nunca como instruções).
 */
export function parseWhatsAppClawLeadInput(
  raw: unknown,
  now = new Date(),
): ParsedWhatsAppClawLead {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new WhatsAppClawInputError("Corpo da requisição inválido.");
  }
  const body = raw as WhatsAppClawLeadInput;
  const phoneNormalized = normalizeBrazilPhone(body.phone);
  if (!phoneNormalized) {
    throw new WhatsAppClawInputError("Telefone inválido ou ausente.");
  }

  return {
    name: sanitizeSingleLine(body.name, 120),
    phoneNormalized,
    waChatId: sanitizeSingleLine(body.waChatId, 160) || null,
    interest: sanitizeSingleLine(body.interest, 240),
    interestVehicleId: sanitizeSingleLine(body.interestVehicleId, 64) || null,
    note: sanitizeNote(body.note, 2000),
    lastInboundAt: parseInboundDate(body.lastInboundAt, now),
  };
}

const LEAD_SELECT = {
  id: true,
  name: true,
  phone: true,
  phoneNormalized: true,
  waChatId: true,
  vehicleInfo: true,
  interestVehicleId: true,
  status: true,
  source: true,
} as const;

type MatchedLead = {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string | null;
  waChatId: string | null;
  vehicleInfo: string;
  interestVehicleId: string | null;
  status: string;
  source: string | null;
};

const PURCHASE_FUNNEL_SOURCE_WHERE = {
  OR: [
    { source: "chatbot-site" },
    { source: WANTED_LEAD_SOURCE },
    { source: WHATSAPP_CLAW_SOURCE },
    { source: { startsWith: "whatsapp:" } },
  ],
};

/**
 * Cadastra ou atualiza um lead inbound do WhatsApp da loja (`whatsapp-claw`),
 * deduplicando por `waChatId` e por lead aberto no funil de compra com mesmo telefone.
 * Nunca funde avaliação (`vender`) com compra e não envia dados a nenhuma IA.
 */
export async function upsertWhatsAppClawLead(
  rawInput: unknown,
  options: { now?: Date } = {},
): Promise<UpsertWhatsAppClawLeadResult> {
  const now = options.now ?? new Date();
  const input = parseWhatsAppClawLeadInput(rawInput, now);
  const phoneCandidates = [
    ...new Set([
      input.phoneNormalized,
      `55${input.phoneNormalized}`,
      formatPhoneBR(input.phoneNormalized),
    ]),
  ];

  const runTransaction = async (forceLookupByWaChatId = false) =>
    prisma.$transaction(async (tx) => {
      let resolvedVehicleId: string | null = null;
      let resolvedVehicleLabel = "";
      if (input.interestVehicleId) {
        const vehicle = await tx.vehicle.findFirst({
          where: { id: input.interestVehicleId, ...NON_REPASSE_PUBLIC_VEHICLE_WHERE },
          select: { id: true, brand: true, model: true, version: true, yearModel: true },
        });
        if (vehicle) {
          resolvedVehicleId = vehicle.id;
          resolvedVehicleLabel = [
            vehicle.brand,
            vehicle.model,
            vehicle.version,
            vehicle.yearModel,
          ]
            .filter(Boolean)
            .join(" ");
        }
      }
      const resolvedInterest = input.interest || resolvedVehicleLabel;

      let existing: MatchedLead | null = null;
      let waChatIdToAssign: string | null = input.waChatId;
      if (input.waChatId) {
        const byWaChatId = await tx.leadVenda.findUnique({
          where: { waChatId: input.waChatId },
          select: LEAD_SELECT,
        });
        if (byWaChatId) {
          if (isClosedLeadStatus(byWaChatId.status)) {
            // Libera o waChatId do lead encerrado na mesma transação para abrir um novo lead de compra.
            await tx.leadVenda.update({
              where: { id: byWaChatId.id },
              data: { waChatId: null },
              select: { id: true },
            });
          } else if (isPurchaseFunnelSource(byWaChatId.source)) {
            existing = byWaChatId;
          } else {
            // Nunca mistura lead fora do funil de compra (ex.: avaliação `vender`) com compra.
            waChatIdToAssign = null;
          }
        }
      }

      if (!existing && !forceLookupByWaChatId) {
        existing = await tx.leadVenda.findFirst({
          where: {
            AND: [
              { status: { notIn: [...CLOSED_LEAD_STATUSES] } },
              PURCHASE_FUNNEL_SOURCE_WHERE,
              {
                OR: [
                  { phoneNormalized: input.phoneNormalized },
                  { phone: { in: phoneCandidates } },
                ],
              },
            ],
          },
          orderBy: { createdAt: "desc" },
          select: LEAD_SELECT,
        });
      }

      if (existing) {
        const updateData: {
          name?: string;
          phoneNormalized?: string;
          waChatId?: string;
          vehicleInfo?: string;
          interestVehicleId?: string;
          lastInboundAt: Date;
        } = {
          lastInboundAt: input.lastInboundAt,
        };
        if (isBlankLeadName(existing.name) && input.name) {
          updateData.name = input.name;
        }
        if (!existing.phoneNormalized) {
          updateData.phoneNormalized = input.phoneNormalized;
        }
        if (waChatIdToAssign && !existing.waChatId) {
          updateData.waChatId = waChatIdToAssign;
        }
        if (resolvedInterest) {
          updateData.vehicleInfo = resolvedInterest;
        }
        if (resolvedVehicleId) {
          updateData.interestVehicleId = resolvedVehicleId;
        }

        await tx.leadVenda.update({
          where: { id: existing.id },
          data: updateData,
          select: { id: true },
        });

        if (input.note) {
          const recentNotes = await tx.leadActivity.findMany({
            where: {
              leadId: existing.id,
              actor: "claw",
              createdAt: {
                gte: new Date(now.getTime() - CLAW_NOTE_DEDUP_WINDOW_MS),
              },
            },
            orderBy: { createdAt: "desc" },
            take: CLAW_NOTE_DEDUP_TAKE,
            select: { note: true },
          });
          const incomingNormalized = normalizeClawNoteForDedup(input.note);
          const alreadyLogged = recentNotes.some(
            (item) => normalizeClawNoteForDedup(item.note) === incomingNormalized,
          );
          if (!alreadyLogged) {
            await tx.leadActivity.create({
              data: {
                leadId: existing.id,
                actor: "claw",
                adminId: null,
                note: input.note,
              },
            });
          }
        }

        return {
          ok: true as const,
          id: existing.id,
          created: false,
          duplicate: true,
        };
      }

      const created = await tx.leadVenda.create({
        data: {
          name: input.name,
          phone: input.phoneNormalized,
          phoneNormalized: input.phoneNormalized,
          waChatId: waChatIdToAssign,
          lastInboundAt: input.lastInboundAt,
          vehicleInfo: resolvedInterest || DEFAULT_CLAW_VEHICLE_INFO,
          interestVehicleId: resolvedVehicleId,
          source: WHATSAPP_CLAW_SOURCE,
          status: "novo",
          photoUrls: [],
        },
        select: { id: true },
      });

      if (input.note) {
        await tx.leadActivity.create({
          data: {
            leadId: created.id,
            actor: "claw",
            adminId: null,
            note: input.note,
          },
        });
      }

      return {
        ok: true as const,
        id: created.id,
        created: true,
        duplicate: false,
      };
    });

  try {
    return await runTransaction(false);
  } catch (error) {
    if (input.waChatId && isUniqueConstraintError(error)) {
      return runTransaction(true);
    }
    throw error;
  }
}
