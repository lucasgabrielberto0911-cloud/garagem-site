import { normalizeAdminPhone } from "@/lib/admin-phone";
import {
  type ContractPaymentItem,
  type EarlyReleaseConditions,
  parseAndValidateEarlyRelease,
  parseVehicleCustomerIds,
} from "@/lib/admin-commercial";
import { isValidCpf } from "@/lib/format";
import {
  parseRepasseBuyerProfile,
  validateRepasseVehicleInput,
  type RepasseBuyerProfile,
  type RepasseVehicleInput,
  type ValidatedRepasseVehicle,
} from "@/lib/repasse";
import {
  digitsOnly,
  MAX_PUBLIC_SALE_NOTES_LENGTH,
  parseSaleDateInput,
  validateSalePayments,
} from "@/lib/sale-flow";
import { extractPublicSaleNotes } from "@/lib/sales-goals";

export function isValidCnpj(value: string): boolean {
  const d = value.replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (base: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i += 1) {
      sum += Number(base[i]) * weights[i];
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  const d1 = calc(d.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(d.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(d[12]) && d2 === Number(d[13]);
}

export function formatCpfOrCnpjBR(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) {
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
    if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export type RepasseFlowPayload = {
  vehicle: RepasseVehicleInput;
  buyerProfile?: RepasseBuyerProfile | string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  cpf?: string;
  rg?: string;
  address?: string;
  total?: number;
  payments?: unknown;
  saleDate?: string;
  conditions?: string;
  earlyRelease?: unknown;
  expectedUpdatedAt?: string;
};

export type ParsedRepasseFlow = {
  vehicle: ValidatedRepasseVehicle;
  buyerProfile: RepasseBuyerProfile;
  customerId: string;
  customerName: string;
  customerPhone: string;
  cpf: string;
  rg: string;
  address: string;
  total: number;
  payments: ContractPaymentItem[];
  saleDate: Date;
  publicConditions: string;
  earlyRelease?: EarlyReleaseConditions;
  expectedUpdatedAt: string;
};

export type RepasseFlowParseResult =
  | { ok: true; value: ParsedRepasseFlow }
  | { ok: false; field?: string; message: string };

/** Valida e normaliza payload de criação/edição/reemissão de repasse (cliente e servidor). */
export function parseRepasseFlowInput(
  raw: string,
  now = new Date(),
): RepasseFlowParseResult {
  let input: RepasseFlowPayload;
  try {
    input = JSON.parse(raw) as RepasseFlowPayload;
  } catch {
    return { ok: false, message: "Dados do repasse inválidos." };
  }

  if (!input || typeof input !== "object" || !input.vehicle || typeof input.vehicle !== "object") {
    return { ok: false, field: "brand", message: "Informe os dados do veículo de repasse." };
  }

  const vehicleResult = validateRepasseVehicleInput(input.vehicle, now);
  if (!vehicleResult.ok) {
    return { ok: false, field: vehicleResult.field, message: vehicleResult.message };
  }

  const buyerProfile = parseRepasseBuyerProfile(input.buyerProfile);

  const customerId = String(input.customerId ?? "").trim();
  const customerName = String(input.customerName ?? "").trim().slice(0, 120);
  const customerPhone = normalizeAdminPhone(String(input.customerPhone ?? ""));
  if (!customerName) {
    return { ok: false, field: "customerName", message: "Informe o nome do comprador." };
  }
  if (!customerPhone) {
    return { ok: false, field: "customerPhone", message: "Informe um telefone válido com DDD." };
  }

  const cpfDigits = digitsOnly(input.cpf);
  if (buyerProfile === "lojista") {
    if (!cpfDigits) {
      return {
        ok: false,
        field: "cpf",
        message:
          "Informe um CNPJ válido (14 dígitos) para finalizar no perfil lojista/revendedor. Sem CNPJ, use o perfil Consumidor final.",
      };
    }
    if (!isValidCnpj(cpfDigits)) {
      return {
        ok: false,
        field: "cpf",
        message:
          "CNPJ inválido. Para o perfil lojista/revendedor é obrigatório informar um CNPJ válido (14 dígitos); se for pessoa física, use o perfil Consumidor final.",
      };
    }
  } else {
    if (!cpfDigits) {
      return {
        ok: false,
        field: "cpf",
        message:
          "Informe um CPF válido (11 dígitos) do comprador para emitir o contrato de repasse.",
      };
    }
    if (!isValidCpf(cpfDigits)) {
      return {
        ok: false,
        field: "cpf",
        message: "CPF inválido. Confira os 11 dígitos do comprador.",
      };
    }
  }

  const idCheck = parseVehicleCustomerIds({ rg: String(input.rg ?? "") });
  if (idCheck.error) {
    return { ok: false, field: "rg", message: idCheck.error };
  }

  const total = Number(input.total);
  if (!Number.isFinite(total) || total <= 0) {
    return { ok: false, field: "total", message: "Informe um preço de venda válido." };
  }

  const payResult = validateSalePayments(total, input.payments);
  if (!payResult.ok) {
    return { ok: false, field: "payments", message: payResult.message };
  }

  const dateCheck = parseSaleDateInput(input.saleDate, now);
  if (!dateCheck.ok) {
    return { ok: false, field: "saleDate", message: dateCheck.message };
  }

  const rawConditions = String(input.conditions ?? "").trim();
  const publicConditions = extractPublicSaleNotes(rawConditions);
  if (publicConditions.length > MAX_PUBLIC_SALE_NOTES_LENGTH) {
    return {
      ok: false,
      field: "conditions",
      message: `As observações da negociação podem ter no máximo ${MAX_PUBLIC_SALE_NOTES_LENGTH.toLocaleString("pt-BR")} caracteres.`,
    };
  }

  const earlyCheck = parseAndValidateEarlyRelease(input.earlyRelease, total, payResult.payments);
  if (!earlyCheck.ok) {
    return { ok: false, field: "earlyRelease", message: earlyCheck.message };
  }

  return {
    ok: true,
    value: {
      vehicle: vehicleResult.value,
      buyerProfile,
      customerId,
      customerName,
      customerPhone,
      cpf: cpfDigits,
      rg: idCheck.rg,
      address: String(input.address ?? "").trim().slice(0, 240),
      total,
      payments: payResult.payments,
      saleDate: dateCheck.date,
      publicConditions,
      earlyRelease: earlyCheck.value,
      expectedUpdatedAt: String(input.expectedUpdatedAt ?? "").trim(),
    },
  };
}

/**
 * Exige token otimista `expectedUpdatedAt` não vazio e igual ao `updatedAt` atual da venda
 * para operações mutantes de repasse (update, reissue e delete).
 */
export function hasMatchingRepasseUpdatedAt(
  expectedUpdatedAt: string | null | undefined,
  currentUpdatedAt: Date,
): boolean {
  const expected = String(expectedUpdatedAt ?? "").trim();
  if (!expected) return false;
  return expected === currentUpdatedAt.toISOString();
}

export type RepassePromissoryCleanupClient = {
  promissoryNote: {
    findFirst: (args: {
      where: { saleId: string; status: string };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
    updateMany: (args: {
      where: { saleId: string; status: string | { not: string } };
      data: { saleId: null; status?: string };
    }) => Promise<{ count: number }>;
  };
};

/**
 * Prepara as notas promissórias ligadas a um repasse antes da exclusão da venda:
 * 1. Bloqueia a exclusão se houver nota já paga (`PROMISSORY_PAID_LOCK`).
 * 2. Volta notas `vinculada` para `emitida` com `saleId = null`.
 * 3. Desvincula explicitamente quaisquer outras notas ligadas à venda (ex.: `cancelada`),
 *    zerando `saleId` sem alterar o status histórico nem depender só do `ON DELETE SET NULL`.
 */
export async function detachRepassePromissoriesForDelete(
  tx: RepassePromissoryCleanupClient,
  saleId: string,
): Promise<{ releasedLinked: number; detachedOthers: number }> {
  const paidPromissory = await tx.promissoryNote.findFirst({
    where: { saleId, status: "paga" },
    select: { id: true },
  });
  if (paidPromissory) {
    throw new Error("PROMISSORY_PAID_LOCK");
  }

  const released = await tx.promissoryNote.updateMany({
    where: { saleId, status: "vinculada" },
    data: { saleId: null, status: "emitida" },
  });

  const detached = await tx.promissoryNote.updateMany({
    where: { saleId, status: { not: "paga" } },
    data: { saleId: null },
  });

  return {
    releasedLinked: released.count,
    detachedOthers: detached.count,
  };
}
