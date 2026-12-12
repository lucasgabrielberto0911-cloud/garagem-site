"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { recordAdminAudit } from "@/lib/admin-audit";
import { getSession } from "@/lib/auth";
import { commercialStoreSnapshot } from "@/lib/commercial-store";
import { prisma } from "@/lib/prisma";
import { PROMISSORY_COMPAT_OMIT } from "@/lib/promissory-notes";
import {
  summarizeContractPayments,
  type ContractPaymentItem,
} from "@/lib/admin-commercial";
import { salePromissorySnapshots } from "@/lib/sale-promissories";
import {
  resolveBuyer,
  validateSaleEditProtections,
} from "@/lib/sale-flow";
import {
  isRepasseVehicle,
  REPASSE_CONTRACT_KIND,
  REPASSE_RECEIPT_KIND,
  REPASSE_STATUS,
} from "@/lib/repasse";
import { parseRepasseFlowInput } from "@/lib/repasse-flow";
import {
  findRepasseSignalProtection,
  getAdminRepasseDetail,
  type AdminRepasseDetail,
} from "@/lib/admin-repasse";

async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  return session;
}

export type RepasseActionResult = {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  saleId?: string;
  contractId?: string;
  contractNumber?: number;
  receiptId?: string;
  receiptNumber?: number;
};

async function attachRepassePromissorySnapshot(
  tx: Prisma.TransactionClient,
  payments: ContractPaymentItem[],
  buyer: { id: string; cpf: string | null },
  saleId?: string,
) {
  const payment = payments.find((item) => item.method === "promissoria");
  if (!payment) return;
  const notes = await tx.promissoryNote.findMany({
    where: { id: { in: payment.noteIds } },
    omit: PROMISSORY_COMPAT_OMIT,
  });
  payment.notes = salePromissorySnapshots(
    payment,
    notes.map((note) => ({
      ...note,
      amount: Number(note.amount),
      dueDate: note.dueDate.toISOString().slice(0, 10),
    })),
    buyer,
    saleId,
  );
}

const REPASSE_ERROR_MESSAGES: Record<string, string> = {
  REPASSE_NOT_FOUND: "Repasse não encontrado.",
  REPASSE_CONFLICT:
    "Este repasse mudou em outro acesso. Recarregue e confira antes de salvar.",
  DUPLICATE_CUSTOMER:
    "Já existe cliente com este telefone ou CPF/CNPJ; selecione o cadastro existente.",
  CUSTOMER_INVALID: "Cliente inválido.",
  PROMISSORY_UNAVAILABLE:
    "Uma nota promissória foi paga, cancelada ou vinculada a outra venda. Atualize a seleção.",
  PROMISSORY_BUYER:
    "As promissórias devem pertencer ao comprador e ter o mesmo CPF. Confira o cliente selecionado.",
  PROMISSORY_TOTAL:
    "A soma das notas difere do valor em promissórias. Selecione as notas novamente.",
  PROMISSORY_PAID_LOCK:
    "Não é possível excluir este repasse porque existe nota promissória já paga vinculada.",
};

function buildRepasseBaseSnapshot(input: {
  vehicle: {
    brand: string;
    model: string;
    version: string | null;
    year: number;
    yearModel: number;
    color: string | null;
    plate: string;
    chassis: string | null;
    renavam: string | null;
    km: number;
    conditionNotes: string;
  };
  buyer: {
    id: string;
    name: string;
    phone: string;
    cpf: string | null;
    rg: string | null;
    address: string | null;
  };
  buyerProfile: "consumidor" | "lojista";
  total: number;
  payments: ContractPaymentItem[];
  earlyRelease?: unknown;
  publicConditions: string;
  saleDate: Date;
  saleId: string;
  sellerLabel: string;
}) {
  return {
    store: commercialStoreSnapshot(),
    isRepasse: true,
    buyerProfile: input.buyerProfile,
    vehicleCondition: input.vehicle.conditionNotes,
    address: input.buyer.address ?? "",
    payments: input.payments,
    ...(input.earlyRelease ? { earlyRelease: input.earlyRelease } : {}),
    customer: input.buyer.name,
    customerId: input.buyer.id,
    cpf: input.buyer.cpf ?? "",
    rg: input.buyer.rg ?? "",
    chassis: input.vehicle.chassis ?? "",
    renavam: input.vehicle.renavam ?? "",
    phone: input.buyer.phone,
    vehicle: [input.vehicle.brand, input.vehicle.model, input.vehicle.version]
      .filter(Boolean)
      .join(" "),
    year: input.vehicle.year,
    yearModel: input.vehicle.yearModel,
    color: input.vehicle.color ?? "",
    km: input.vehicle.km,
    total: input.total,
    plate: input.vehicle.plate,
    amount: input.total,
    conditions: input.publicConditions,
    payment: summarizeContractPayments(input.payments),
    seller: input.sellerLabel,
    date: input.saleDate.toISOString(),
    reservationId: null,
    saleId: input.saleId,
  };
}

function revalidateRepasseAdminPaths() {
  revalidatePath("/admin/repasse");
  revalidatePath("/admin/promissorias");
  revalidatePath("/admin/clientes");
}

export async function getRepasseDetailAction(
  saleId: string,
): Promise<AdminRepasseDetail | null> {
  await requireAdmin();
  return getAdminRepasseDetail(saleId);
}

export async function createRepasse(raw: string): Promise<RepasseActionResult> {
  const session = await requireAdmin();
  const parsed = parseRepasseFlowInput(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      message: parsed.message,
      ...(parsed.field ? { fieldErrors: { [parsed.field]: parsed.message } } : {}),
    };
  }
  const {
    vehicle,
    buyerProfile,
    customerId,
    customerName,
    customerPhone,
    cpf,
    rg,
    address,
    total,
    payments,
    saleDate,
    publicConditions,
    earlyRelease,
  } = parsed.value;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const buyer = await resolveBuyer(tx, {
        customerId,
        customerName,
        customerPhone,
        cpf,
        rg,
        address,
        hasReservation: false,
      });

      await attachRepassePromissorySnapshot(tx, payments, buyer);

      const createdVehicle = await tx.vehicle.create({
        data: {
          category: "carro",
          brand: vehicle.brand,
          model: vehicle.model,
          version: vehicle.version,
          year: vehicle.year,
          yearModel: vehicle.yearModel,
          km: vehicle.km,
          price: total,
          plate: vehicle.plate,
          plateEnd: vehicle.plateEnd,
          chassis: vehicle.chassis,
          renavam: vehicle.renavam,
          fuel: vehicle.fuel,
          transmission: vehicle.transmission,
          color: vehicle.color,
          description: vehicle.conditionNotes || null,
          status: REPASSE_STATUS,
          historical: true,
          featured: false,
          locationCity: "linhares",
        },
      });

      const signalPayment = payments.find((item) => item.method === "sinal");
      const saleNotes =
        [
          publicConditions || null,
          signalPayment
            ? `Sinal recebido: R$ ${signalPayment.amount.toFixed(2)} (incluído no total do repasse).`
            : null,
        ]
          .filter(Boolean)
          .join("\n") || null;

      const createdSale = await tx.sale.create({
        data: {
          vehicleId: createdVehicle.id,
          customerId: buyer.id,
          salePrice: total,
          paymentMethod: summarizeContractPayments(payments),
          saleDate,
          notes: saleNotes,
        },
      });

      const promissory = payments.find((item) => item.method === "promissoria");
      if (promissory?.noteIds?.length) {
        const linked = await tx.promissoryNote.updateMany({
          where: { id: { in: promissory.noteIds }, status: "emitida", saleId: null },
          data: { saleId: createdSale.id, status: "vinculada" },
        });
        if (linked.count !== promissory.noteIds.length) {
          throw new Error("PROMISSORY_UNAVAILABLE");
        }
        await recordAdminAudit(tx, session.adminId, createdSale.id, "promissory.link", {
          noteIds: promissory.noteIds,
          repasse: true,
        });
      }

      const baseSnapshot = buildRepasseBaseSnapshot({
        vehicle,
        buyer,
        buyerProfile,
        total,
        payments,
        earlyRelease,
        publicConditions,
        saleDate,
        saleId: createdSale.id,
        sellerLabel: "Garagem",
      });

      let receipt: { id: string; number: number } | null = null;
      if (signalPayment && signalPayment.amount > 0) {
        const createdReceipt = await tx.commercialDocument.create({
          data: {
            vehicleId: createdVehicle.id,
            kind: REPASSE_RECEIPT_KIND,
            snapshot: {
              ...baseSnapshot,
              amount: signalPayment.amount,
              payment: "Sinal (Repasse)",
              payments: [{ method: "sinal", amount: signalPayment.amount }],
              signal: { amount: signalPayment.amount, date: saleDate.toISOString() },
            },
          },
          select: { id: true, number: true },
        });
        receipt = createdReceipt;
      }

      const contractSnapshot = {
        ...baseSnapshot,
        signal:
          signalPayment && receipt
            ? {
                amount: signalPayment.amount,
                receiptId: String(receipt.number),
                date: saleDate.toISOString(),
              }
            : undefined,
      };

      const contract = await tx.commercialDocument.create({
        data: {
          vehicleId: createdVehicle.id,
          kind: REPASSE_CONTRACT_KIND,
          snapshot: contractSnapshot,
        },
        select: { id: true, number: true },
      });

      await recordAdminAudit(tx, session.adminId, createdSale.id, "repasse.create", {
        salePrice: total,
        vehicleId: createdVehicle.id,
        contractId: contract.id,
        buyerProfile,
      });

      return {
        saleId: createdSale.id,
        contractId: contract.id,
        contractNumber: contract.number,
        receiptId: receipt?.id,
        receiptNumber: receipt?.number,
      };
    });

    revalidateRepasseAdminPaths();
    return {
      ok: true,
      message: "Repasse registrado e contrato gerado.",
      ...result,
    };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    return {
      ok: false,
      message: REPASSE_ERROR_MESSAGES[code] ?? "Não foi possível registrar o repasse.",
    };
  }
}

async function saveRepasseVersion(
  saleId: string,
  raw: string,
  mode: "update" | "reissue",
): Promise<RepasseActionResult> {
  const session = await requireAdmin();
  const id = saleId.trim();
  if (!id) return { ok: false, message: "Repasse inválido." };

  const parsed = parseRepasseFlowInput(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      message: parsed.message,
      ...(parsed.field ? { fieldErrors: { [parsed.field]: parsed.message } } : {}),
    };
  }

  const {
    vehicle,
    buyerProfile,
    customerId,
    customerName,
    customerPhone,
    cpf,
    rg,
    address,
    total,
    payments,
    saleDate,
    publicConditions,
    earlyRelease,
    expectedUpdatedAt,
  } = parsed.value;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.sale.findUnique({
        where: { id },
        include: {
          vehicle: {
            select: { id: true, status: true, historical: true },
          },
        },
      });
      if (!existing || !isRepasseVehicle(existing.vehicle)) {
        throw new Error("REPASSE_NOT_FOUND");
      }
      if (
        expectedUpdatedAt &&
        expectedUpdatedAt !== existing.updatedAt.toISOString()
      ) {
        throw new Error("REPASSE_CONFLICT");
      }

      const [signalProtection, linkedNotes] = await Promise.all([
        findRepasseSignalProtection(tx, {
          vehicleId: existing.vehicleId,
          saleId: existing.id,
          customerId: existing.customerId,
        }),
        tx.promissoryNote.findMany({
          where: { saleId: existing.id, status: { not: "cancelada" } },
          orderBy: [{ dueDate: "asc" }, { number: "asc" }],
          omit: PROMISSORY_COMPAT_OMIT,
        }),
      ]);

      if (signalProtection.status === "conflict") {
        throw new Error(`PROTECTION:${signalProtection.message}`);
      }

      const linkedPromissoryTotal =
        Math.round(
          linkedNotes.reduce((sum, note) => sum + Number(note.amount), 0) * 100,
        ) / 100;

      const protectionCheck = validateSaleEditProtections({
        total,
        payments,
        lockedSignalAmount:
          signalProtection.status === "locked" ? signalProtection.amount : null,
        linkedPromissoryNoteIds: linkedNotes.map((note) => note.id),
        linkedPromissoryTotal,
      });
      if (!protectionCheck.ok) {
        throw new Error(`PROTECTION:${protectionCheck.message}`);
      }

      if (
        linkedNotes.length > 0 &&
        existing.customerId &&
        ((customerId && customerId !== "novo" && customerId !== existing.customerId) ||
          customerId === "novo")
      ) {
        throw new Error(
          "PROTECTION:Não é possível trocar o comprador porque existem promissórias vinculadas a este repasse.",
        );
      }

      const buyer = await resolveBuyer(tx, {
        customerId,
        customerName,
        customerPhone,
        cpf,
        rg,
        address,
        hasReservation: false,
      });

      await attachRepassePromissorySnapshot(tx, payments, buyer, existing.id);

      await tx.vehicle.update({
        where: { id: existing.vehicleId },
        data: {
          brand: vehicle.brand,
          model: vehicle.model,
          version: vehicle.version,
          year: vehicle.year,
          yearModel: vehicle.yearModel,
          km: vehicle.km,
          price: total,
          plate: vehicle.plate,
          plateEnd: vehicle.plateEnd,
          chassis: vehicle.chassis,
          renavam: vehicle.renavam,
          fuel: vehicle.fuel,
          transmission: vehicle.transmission,
          color: vehicle.color,
          description: vehicle.conditionNotes || null,
          // Nunca sair do regime de repasse nem virar visível no site público.
          status: REPASSE_STATUS,
          historical: true,
          featured: false,
        },
      });

      const signalPayment = payments.find((item) => item.method === "sinal");
      const saleNotes =
        [
          publicConditions || null,
          signalPayment
            ? `Sinal recebido: R$ ${signalPayment.amount.toFixed(2)} (incluído no total do repasse).`
            : null,
        ]
          .filter(Boolean)
          .join("\n") || null;

      await tx.sale.update({
        where: { id: existing.id },
        data: {
          customerId: buyer.id,
          salePrice: total,
          paymentMethod: summarizeContractPayments(payments),
          saleDate,
          notes: saleNotes,
        },
      });

      const promissory = payments.find((item) => item.method === "promissoria");
      if (promissory?.noteIds?.length && linkedNotes.length === 0) {
        const linked = await tx.promissoryNote.updateMany({
          where: { id: { in: promissory.noteIds }, status: "emitida", saleId: null },
          data: { saleId: existing.id, status: "vinculada" },
        });
        if (linked.count !== promissory.noteIds.length) {
          throw new Error("PROMISSORY_UNAVAILABLE");
        }
        await recordAdminAudit(tx, session.adminId, existing.id, "promissory.link", {
          noteIds: promissory.noteIds,
          repasse: true,
        });
      }

      const baseSnapshot = buildRepasseBaseSnapshot({
        vehicle,
        buyer,
        buyerProfile,
        total,
        payments,
        earlyRelease,
        publicConditions,
        saleDate,
        saleId: existing.id,
        sellerLabel: "Garagem",
      });

      let receipt: { id: string; number: number } | null = null;
      if (signalPayment && signalPayment.amount > 0) {
        const createdReceipt = await tx.commercialDocument.create({
          data: {
            vehicleId: existing.vehicleId,
            kind: REPASSE_RECEIPT_KIND,
            snapshot: {
              ...baseSnapshot,
              amount: signalPayment.amount,
              payment: "Sinal (Repasse)",
              payments: [{ method: "sinal", amount: signalPayment.amount }],
              signal: { amount: signalPayment.amount, date: saleDate.toISOString() },
            },
          },
          select: { id: true, number: true },
        });
        receipt = createdReceipt;
      }

      const contractSnapshot = {
        ...baseSnapshot,
        signal:
          signalPayment && receipt
            ? {
                amount: signalPayment.amount,
                receiptId: String(receipt.number),
                date: saleDate.toISOString(),
              }
            : undefined,
      };

      const contract = await tx.commercialDocument.create({
        data: {
          vehicleId: existing.vehicleId,
          kind: REPASSE_CONTRACT_KIND,
          snapshot: contractSnapshot,
        },
        select: { id: true, number: true },
      });

      await recordAdminAudit(
        tx,
        session.adminId,
        existing.id,
        mode === "reissue" ? "repasse.reissue" : "repasse.update",
        {
          salePrice: total,
          vehicleId: existing.vehicleId,
          contractId: contract.id,
          receiptId: receipt?.id ?? null,
          buyerProfile,
        },
      );

      return {
        saleId: existing.id,
        contractId: contract.id,
        contractNumber: contract.number,
        receiptId: receipt?.id,
        receiptNumber: receipt?.number,
      };
    });

    revalidateRepasseAdminPaths();
    return {
      ok: true,
      message:
        mode === "reissue"
          ? `Nova versão do contrato de repasse emitida (nº ${result.contractNumber}).`
          : `Repasse atualizado e nova versão do contrato gerada (nº ${result.contractNumber}).`,
      ...result,
    };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code.startsWith("PROTECTION:")) {
      return { ok: false, message: code.slice("PROTECTION:".length) };
    }
    return {
      ok: false,
      message:
        REPASSE_ERROR_MESSAGES[code] ??
        (mode === "reissue"
          ? "Não foi possível reemitir o contrato de repasse."
          : "Não foi possível atualizar o repasse."),
    };
  }
}

export async function updateRepasse(
  saleId: string,
  raw: string,
): Promise<RepasseActionResult> {
  return saveRepasseVersion(saleId, raw, "update");
}

export async function reissueRepasseContract(
  saleId: string,
  raw: string,
): Promise<RepasseActionResult> {
  return saveRepasseVersion(saleId, raw, "reissue");
}

export async function deleteRepasse(
  saleId: string,
  expectedUpdatedAt: string,
): Promise<{ ok: boolean; message: string }> {
  const session = await requireAdmin();
  const id = saleId.trim();
  if (!id) return { ok: false, message: "Repasse inválido." };

  try {
    await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({
        where: { id },
        include: { vehicle: { select: { id: true, status: true, historical: true } } },
      });
      if (!sale || !isRepasseVehicle(sale.vehicle)) {
        throw new Error("REPASSE_NOT_FOUND");
      }
      if (expectedUpdatedAt && expectedUpdatedAt !== sale.updatedAt.toISOString()) {
        throw new Error("REPASSE_CONFLICT");
      }

      const paidPromissory = await tx.promissoryNote.findFirst({
        where: { saleId: sale.id, status: "paga" },
        select: { id: true },
      });
      if (paidPromissory) {
        throw new Error("PROMISSORY_PAID_LOCK");
      }

      await tx.promissoryNote.updateMany({
        where: { saleId: sale.id, status: "vinculada" },
        data: { saleId: null, status: "emitida" },
      });

      await tx.commercialDocument.deleteMany({ where: { vehicleId: sale.vehicleId } });
      await tx.sale.delete({ where: { id: sale.id } });
      await tx.vehicle.delete({ where: { id: sale.vehicleId } });

      await recordAdminAudit(tx, session.adminId, sale.id, "repasse.delete", {
        vehicleId: sale.vehicleId,
      });
    });

    revalidateRepasseAdminPaths();
    return { ok: true, message: "Repasse excluído." };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    return {
      ok: false,
      message: REPASSE_ERROR_MESSAGES[code] ?? "Não foi possível excluir o repasse.",
    };
  }
}
