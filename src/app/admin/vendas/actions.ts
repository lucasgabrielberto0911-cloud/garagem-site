"use server";

import { normalizeAdminPhone } from "@/lib/admin-phone";
import { PROMISSORY_COMPAT_OMIT } from "@/lib/promissory-notes";
import { commercialStoreSnapshot } from "@/lib/commercial-store";

import { scheduleAfterSale } from "@/lib/after-sale";
import { recordAdminAudit } from "@/lib/admin-audit";
import { formatAdminMoney, parseMoneyBR } from "@/lib/admin-money";
import { adminDate } from "@/lib/admin-date";
import { getAdminSalesPage } from "@/lib/admin-vehicles";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { isValidCpf, isValidPlate, normalizePlate } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { isRepasseVehicle, REPASSE_ADMIN_BLOCK_MESSAGE } from "@/lib/repasse";
import { privateMasterRefForPublicUrl, privatePreviousRefForPublicUrl } from "@/lib/photo-master";
import { deleteUnusedAdminFiles } from "@/lib/admin-file-references";
import { revalidatePublicStock } from "@/lib/public-stock-revalidate";
import {
  extractPublicSaleNotes,
  formatSaleNotes,
  mergeContractConditions,
} from "@/lib/sales-goals";
import {
  type ContractPaymentItem,
  type EarlyReleaseConditions,
  matchesSaleDocumentSnapshot,
  matchesSaleReceiptSnapshot,
  parseAndValidateEarlyRelease,
  parseVehicleCustomerIds,
  resolveIdField,
  summarizeContractPayments,
} from "@/lib/admin-commercial";
import { salePromissorySnapshots } from "@/lib/sale-promissories";
import {
  digitsOnly,
  isSignalReceiptSnapshot,
  MAX_PUBLIC_SALE_NOTES_LENGTH,
  parseSaleDateInput,
  parseSaleFlowInput,
  resolveBuyer,
  resolveLockedSaleSignal,
  resolveSaleVehiclePlate,
  resolveSignal,
  type ResolvedSaleSignal,
  validateSaleEditProtections,
  validateSalePayments,
} from "@/lib/sale-flow";
import {
  findContractForSale,
  findPreviousContractForReissue,
  mergeCommercialDocumentsWithSaleContract,
  type ReissuePreservedPromissory,
  type SoldCommercialDoc,
} from "@/lib/sold-vehicle-view";

export type SaleContractDocMeta = {
  id: string;
  kind: string;
  number: number;
  date: string;
};

export type SaleContractPreviousSummary = {
  conditions: string;
  signal?: { amount?: number; receiptId?: string; date?: string };
  payments: ContractPaymentItem[];
  earlyRelease?: EarlyReleaseConditions;
};

export type SaleContractContext = {
  vehicle: { id: string; plate: string | null; chassis: string | null; renavam: string | null };
  sale: {
    id: string;
    salePrice: number;
    paymentMethod: string;
    saleDate: string;
    notes: string | null;
    publicNotes: string;
    customerId: string | null;
    customer: {
      id: string;
      name: string;
      phone: string;
      cpf: string | null;
      rg: string | null;
      address: string | null;
    } | null;
  };
  reservation: {
    customerId: string;
    deposit: number;
    status: string;
  } | null;
  existingSignalReceipt: {
    id: string;
    number: number;
    amount: number;
    date: string;
    saleLinked: boolean;
  } | null;
  signalLock: ResolvedSaleSignal;
  hasSaleContract: boolean;
  previousContract: SaleContractPreviousSummary | null;
  preservedPromissory: ReissuePreservedPromissory | null;
  documents: SaleContractDocMeta[];
  documentsTotal: number;
  pinnedOlderContract: boolean;
};

async function findSaleSignalProtection(
  db: Pick<Prisma.TransactionClient, "vehicleReservation" | "commercialDocument">,
  params: { vehicleId: string; saleId: string; customerId: string | null },
) {
  const reservation = await db.vehicleReservation.findFirst({
    where: {
      vehicleId: params.vehicleId,
      status: { in: ["ativa", "convertida"] },
      ...(params.customerId ? { customerId: params.customerId } : {}),
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, customerId: true, deposit: true, status: true },
  });

  const receiptCandidates = await db.commercialDocument.findMany({
    where: {
      vehicleId: params.vehicleId,
      kind: "recibo",
      OR: [
        { snapshot: { path: ["saleId"], equals: params.saleId } },
        ...(reservation
          ? [{ snapshot: { path: ["reservationId"], equals: reservation.id } }]
          : []),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 25,
    select: { id: true, number: true, createdAt: true, snapshot: true },
  });

  const existingSignalReceipt =
    receiptCandidates.find((doc) => isSignalReceiptSnapshot(doc.snapshot)) ?? null;
  const existingReceiptAmount = existingSignalReceipt
    ? Number((existingSignalReceipt.snapshot as { amount?: number } | null)?.amount ?? 0)
    : 0;

  const signalLock = resolveLockedSaleSignal({
    reservationDeposit: reservation ? Number(reservation.deposit) : 0,
    receipt:
      existingSignalReceipt && existingReceiptAmount > 0
        ? {
            amount: existingReceiptAmount,
            number: existingSignalReceipt.number,
            date: existingSignalReceipt.createdAt.toISOString(),
          }
        : null,
  });

  return {
    reservation,
    existingSignalReceipt,
    existingReceiptAmount,
    signalLock,
  };
}

/** Busca uma venda específica por ID (usado quando o deep-link aponta para uma venda fora da lista carregada). */
export async function getAdminSaleById(saleId: string) {
  await requireAdmin();
  const id = saleId.trim();
  if (!id) return null;
  const result = await getAdminSalesPage({ id });
  return result.sales[0] ?? null;
}

/** Contexto mínimo da venda para emissão ou reemissão de contrato no card único de edição em /admin/vendas. */
export async function getSaleContractContext(
  saleId: string,
): Promise<SaleContractContext | null> {
  await requireAdmin();
  const id = saleId.trim();
  if (!id) return null;
  const sale = await prisma.sale.findUnique({
    where: { id },
    select: {
      id: true,
      vehicleId: true,
      salePrice: true,
      paymentMethod: true,
      saleDate: true,
      notes: true,
      customerId: true,
      customer: {
        select: { id: true, name: true, phone: true, cpf: true, rg: true, address: true },
      },
      vehicle: {
        select: { id: true, status: true, historical: true, plate: true, chassis: true, renavam: true },
      },
    },
  });
  if (!sale || sale.vehicle.historical || isRepasseVehicle(sale.vehicle)) return null;
  const [signalProtection, docs, documentsTotal, saleLatestContract, linkedDbNotes] =
    await Promise.all([
      findSaleSignalProtection(prisma, {
        vehicleId: sale.vehicleId,
        saleId: sale.id,
        customerId: sale.customerId,
      }),
      prisma.commercialDocument.findMany({
        where: { vehicleId: sale.vehicleId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        select: {
          id: true,
          kind: true,
          number: true,
          createdAt: true,
          snapshot: true,
        },
      }),
      prisma.commercialDocument.count({ where: { vehicleId: sale.vehicleId } }),
      prisma.commercialDocument.findFirst({
        where: {
          vehicleId: sale.vehicleId,
          kind: "contrato",
          snapshot: { path: ["saleId"], equals: sale.id },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          kind: true,
          number: true,
          createdAt: true,
          snapshot: true,
        },
      }),
      prisma.promissoryNote.findMany({
        where: { saleId: sale.id, status: { not: "cancelada" } },
        orderBy: [{ dueDate: "asc" }, { number: "asc" }],
        omit: PROMISSORY_COMPAT_OMIT,
      }),
    ]);

  const { documents: rawDocs, pinnedOlderContract } =
    mergeCommercialDocumentsWithSaleContract(docs, saleLatestContract);

  const mappedDocs: SoldCommercialDoc[] = rawDocs.map((d) => {
    const snapshot = d.snapshot as {
      saleId?: string | null;
      customerId?: string | null;
      customer?: string;
      cpf?: string;
      conditions?: string;
      signal?: { amount?: number; receiptId?: string; date?: string };
      payments?: ContractPaymentItem[];
      earlyRelease?: EarlyReleaseConditions;
    } | null;
    return {
      id: d.id,
      kind: d.kind,
      number: d.number,
      date: adminDate(d.createdAt),
      saleId: snapshot?.saleId,
      customerId: snapshot?.customerId,
      customer: snapshot?.customer,
      cpf: snapshot?.cpf,
      conditions: snapshot?.conditions,
      signal: snapshot?.signal,
      payments: snapshot?.payments,
      earlyRelease: snapshot?.earlyRelease,
    };
  });

  const saleContract = findContractForSale(sale, mappedDocs);
  const previous = findPreviousContractForReissue(sale, mappedDocs);
  const previousPayments = previous?.payments ?? [];
  const saleContractPayments = saleContract?.payments ?? [];
  const previousPromissory = saleContractPayments.find(
    (payment) => payment.method === "promissoria",
  );

  let preservedPromissory: ReissuePreservedPromissory | null = null;
  if (previousPromissory) {
    const noteIds = previousPromissory.noteIds ?? [];
    if (!noteIds.length || !sale.customer) {
      preservedPromissory = {
        status: "blocked",
        amount: previousPromissory.amount,
        reason:
          "O contrato anterior possui promissória sem notas vinculadas identificáveis ou sem comprador vinculado. Não é possível reemitir preservando a promissória.",
      };
    } else {
      const dbNotes = await prisma.promissoryNote.findMany({
        where: { id: { in: noteIds } },
        omit: PROMISSORY_COMPAT_OMIT,
      });
      try {
        const verifiedNotes = salePromissorySnapshots(
          previousPromissory,
          dbNotes.map((note) => ({
            ...note,
            amount: Number(note.amount),
            dueDate: note.dueDate.toISOString().slice(0, 10),
          })),
          sale.customer,
          sale.id,
        );
        preservedPromissory = {
          status: "preserved",
          payment: {
            method: "promissoria",
            amount: previousPromissory.amount,
            noteIds: verifiedNotes.map((note) => note.id),
            notes: verifiedNotes,
          },
        };
      } catch {
        preservedPromissory = {
          status: "blocked",
          amount: previousPromissory.amount,
          reason:
            "As promissórias do contrato anterior não conferem mais com as notas vinculadas a esta venda ou ao comprador atual. Regularize antes de reemitir.",
        };
      }
    }
  } else if (linkedDbNotes.length > 0) {
    const linkedAmount =
      Math.round(
        linkedDbNotes.reduce((sum, note) => sum + Number(note.amount), 0) * 100,
      ) / 100;
    if (!sale.customer) {
      preservedPromissory = {
        status: "blocked",
        amount: linkedAmount,
        reason:
          "Existem notas promissórias vinculadas a esta venda, mas sem comprador vinculado. Regularize antes de editar.",
      };
    } else {
      try {
        const candidate: ContractPaymentItem = {
          method: "promissoria",
          amount: linkedAmount,
          noteIds: linkedDbNotes.map((note) => note.id),
        };
        const verifiedNotes = salePromissorySnapshots(
          candidate,
          linkedDbNotes.map((note) => ({
            ...note,
            amount: Number(note.amount),
            dueDate: note.dueDate.toISOString().slice(0, 10),
          })),
          sale.customer,
          sale.id,
        );
        preservedPromissory = {
          status: "preserved",
          payment: {
            method: "promissoria",
            amount: linkedAmount,
            noteIds: verifiedNotes.map((note) => note.id),
            notes: verifiedNotes,
          },
        };
      } catch {
        preservedPromissory = {
          status: "blocked",
          amount: linkedAmount,
          reason:
            "As promissórias vinculadas a esta venda não conferem com o comprador atual. Regularize antes de editar.",
        };
      }
    }
  }

  const {
    reservation,
    existingSignalReceipt: latestSignalReceiptDoc,
    existingReceiptAmount: latestSignalReceiptAmount,
    signalLock,
  } = signalProtection;

  return {
    vehicle: {
      id: sale.vehicle.id,
      plate: sale.vehicle.plate,
      chassis: sale.vehicle.chassis,
      renavam: sale.vehicle.renavam,
    },
    sale: {
      id: sale.id,
      salePrice: sale.salePrice,
      paymentMethod: sale.paymentMethod,
      saleDate: sale.saleDate.toISOString(),
      notes: sale.notes,
      publicNotes: extractPublicSaleNotes(sale.notes),
      customerId: sale.customerId,
      customer: sale.customer
        ? {
            id: sale.customer.id,
            name: sale.customer.name,
            phone: sale.customer.phone,
            cpf: sale.customer.cpf,
            rg: sale.customer.rg,
            address: sale.customer.address,
          }
        : null,
    },
    reservation: reservation
      ? {
          customerId: reservation.customerId,
          deposit: Number(reservation.deposit),
          status: reservation.status,
        }
      : null,
    existingSignalReceipt:
      latestSignalReceiptDoc && latestSignalReceiptAmount > 0
        ? {
            id: latestSignalReceiptDoc.id,
            number: latestSignalReceiptDoc.number,
            amount: latestSignalReceiptAmount,
            date: latestSignalReceiptDoc.createdAt.toISOString(),
            saleLinked:
              (latestSignalReceiptDoc.snapshot as { saleId?: unknown } | null)
                ?.saleId === sale.id,
          }
        : null,
    signalLock,
    hasSaleContract: Boolean(saleContract),
    previousContract: previous
      ? {
          conditions: previous.conditions ?? "",
          signal: previous.signal,
          payments: previousPayments,
          earlyRelease: previous.earlyRelease,
        }
      : null,
    preservedPromissory,
    documents: rawDocs.map((d) => ({
      id: d.id,
      kind: d.kind,
      number: d.number,
      date: adminDate(d.createdAt),
    })),
    documentsTotal,
    pinnedOlderContract,
  };
}

/** Restaura veículo e cliente salvos apenas por ID no rascunho da venda, sem armazenar dados pessoais no rascunho. */
export async function resolveSaleDraftEntities(input: {
  vehicleId?: string | null;
  customerId?: string | null;
}) {
  await requireAdmin();
  const vehicleId = input.vehicleId?.trim() || null;
  const customerId = input.customerId?.trim() || null;
  const [vehicle, customer] = await Promise.all([
    vehicleId
      ? prisma.vehicle.findUnique({
          where: { id: vehicleId },
          select: {
            id: true,
            brand: true,
            model: true,
            yearModel: true,
            price: true,
            status: true,
            historical: true,
            plate: true,
            chassis: true,
            renavam: true,
            sale: { select: { id: true } },
            reservations: {
              where: { status: "ativa", expiresAt: { gt: new Date() } },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                customerId: true,
                deposit: true,
                customer: { select: { name: true } },
              },
            },
          },
        })
      : Promise.resolve(null),
    customerId
      ? prisma.customer.findUnique({
          where: { id: customerId },
          select: {
            id: true,
            name: true,
            phone: true,
            cpf: true,
            rg: true,
            address: true,
          },
        })
      : Promise.resolve(null),
  ]);

  const validVehicle =
    vehicle && !vehicle.historical && !vehicle.sale ? vehicle : null;
  const activeReservation = validVehicle?.reservations[0] ?? null;

  return {
    vehicle: validVehicle
      ? {
          id: validVehicle.id,
          label: `${validVehicle.brand} ${validVehicle.model} ${validVehicle.yearModel} · ${formatAdminMoney(validVehicle.price)}`,
          price: validVehicle.price,
          status: validVehicle.status,
          plate: validVehicle.plate,
          chassis: validVehicle.chassis,
          renavam: validVehicle.renavam,
          reservation: activeReservation
            ? {
                customerId: activeReservation.customerId,
                customerName: activeReservation.customer.name,
                deposit: Number(activeReservation.deposit),
              }
            : null,
        }
      : null,
    customer: customer
      ? {
          id: customer.id,
          label: `${customer.name} · ${customer.phone}`,
          name: customer.name,
          phone: customer.phone,
          cpf: customer.cpf ?? "",
          rg: customer.rg ?? "",
          address: customer.address ?? "",
        }
      : null,
  };
}

export type SaleActionState = {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  contractId?: string;
  receiptId?: string;
};

export async function finalizeSaleFlow(raw: string): Promise<{ ok: boolean; message: string; fieldErrors?: Record<string, string>; saleId?: string; contractId?: string; receiptId?: string; proposalId?: string }> {
  const session = await requireAdmin();
  const parsed = parseSaleFlowInput(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      message: parsed.message,
      ...(parsed.field ? { fieldErrors: { [parsed.field]: parsed.message } } : {}),
    };
  }
  const { input, vehicleId, total, payments, customerId, customerName, customerPhone, sellerName, commission, cpf, plate, saleDate, publicConditions, earlyRelease, identifiers } = parsed.value;
  const notes = formatSaleNotes(publicConditions || null, sellerName || null, commission);
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${vehicleId} FOR UPDATE`;
      const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId }, include: { sale: true } });
      if (isRepasseVehicle(vehicle)) throw new Error("VEHICLE_REPASSE");
      if (!vehicle || vehicle.historical) throw new Error("VEHICLE_UNAVAILABLE");
      if (vehicle.sale) {
        let sameCustomer = Boolean(customerId && customerId !== "novo" && vehicle.sale.customerId === customerId);
        if (customerId === "novo" && vehicle.sale.customerId) {
          const savedCustomer = await tx.customer.findUnique({ where: { id: vehicle.sale.customerId } });
          sameCustomer = Boolean(savedCustomer && savedCustomer.name === customerName && digitsOnly(savedCustomer.phone) === customerPhone);
        }
        if (Math.round(vehicle.sale.salePrice * 100) !== Math.round(total * 100) || !sameCustomer || vehicle.sale.paymentMethod !== summarizeContractPayments(payments)) throw new Error("VEHICLE_UNAVAILABLE");
        const [contract, receipt, proposal] = await Promise.all([
          tx.commercialDocument.findFirst({ where: { vehicleId, kind: "contrato", snapshot: { path: ["saleId"], equals: vehicle.sale.id } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
          tx.commercialDocument.findFirst({ where: { vehicleId, kind: "recibo", snapshot: { path: ["saleId"], equals: vehicle.sale.id } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
          tx.commercialDocument.findFirst({ where: { vehicleId, kind: "proposta", snapshot: { path: ["saleId"], equals: vehicle.sale.id } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
        ]);
        const currentCustomer = vehicle.sale.customerId
          ? await tx.customer.findUnique({ where: { id: vehicle.sale.customerId } })
          : null;
        const currentSale = {
          customerId: vehicle.sale.customerId,
          cpf: currentCustomer ? currentCustomer.cpf ?? "" : cpf,
          name: currentCustomer?.name ?? customerName,
          phone: currentCustomer?.phone ?? customerPhone,
          rg: currentCustomer ? currentCustomer.rg ?? "" : identifiers.rg,
          address: currentCustomer ? currentCustomer.address ?? "" : String(input.address ?? "").trim(),
          total,
          payments,
        };
        if (vehicle.sale.customerId && !currentCustomer) throw new Error("SALE_DOCUMENT_STALE");
        await attachPromissorySnapshot(tx, payments, { id: vehicle.sale.customerId ?? "", cpf: currentSale.cpf }, vehicle.sale.id);
        if (contract && matchesSaleDocumentSnapshot(contract.snapshot, currentSale)) return {
          saleId: vehicle.sale.id,
          contractId: contract.id,
          receiptId: receipt && matchesSaleReceiptSnapshot(receipt.snapshot, currentSale) ? receipt.id : undefined,
          proposalId: proposal && matchesSaleDocumentSnapshot(proposal.snapshot, currentSale) ? proposal.id : undefined,
        };
        throw new Error("SALE_DOCUMENT_STALE");
      }
      if (!["disponivel", "reservado", "vendido"].includes(vehicle.status)) throw new Error("VEHICLE_UNAVAILABLE");
      const resolvedPlate = resolveSaleVehiclePlate(vehicle.plate, plate, { required: true });
      if (!resolvedPlate.ok) throw new Error(resolvedPlate.code);
      const reservation = await tx.vehicleReservation.findFirst({ where: { vehicleId, status: "ativa", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
      if (!reservation && vehicle.status === "reservado") {
        const expired = await tx.vehicleReservation.findFirst({ where: { vehicleId, status: "ativa" }, orderBy: { createdAt: "desc" } });
        if (!expired || expired.expiresAt > new Date()) throw new Error("VEHICLE_UNAVAILABLE");
        await tx.vehicleReservation.update({ where: { id: expired.id }, data: { status: "expirada" } });
        await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "disponivel" } });
      }
      const customer = await resolveBuyer(tx, { customerId, customerName, customerPhone, cpf, rg: identifiers.rg, address: input.address, reservationCustomerId: reservation?.customerId, hasReservation: Boolean(reservation) });
      await attachPromissorySnapshot(tx, payments, customer);
      const signal = resolveSignal({ payments, total, signalEnabled: input.signal === true, signalAmountInput: input.signalAmount, reservation });
      const row = await tx.sale.create({ data: { vehicleId, customerId: customer.id, salePrice: total, paymentMethod: summarizeContractPayments(payments), saleDate, notes: [notes, signal ? `Sinal recebido: R$ ${signal.amount.toFixed(2)} (incluído no total da venda).` : null].filter(Boolean).join("\n") || null } });
      const promissory = payments.find((payment) => payment.method === "promissoria");
      if (promissory) {
        const linked = await tx.promissoryNote.updateMany({ where: { id: { in: promissory.noteIds }, status: "emitida", saleId: null }, data: { saleId: row.id, status: "vinculada" } });
        if (linked.count !== promissory.noteIds!.length) throw new Error("PROMISSORY_UNAVAILABLE");
        await recordAdminAudit(tx, session.adminId, row.id, "promissory.link", { noteIds: promissory.noteIds });
      }
      const snapshot = { store: commercialStoreSnapshot(), address: customer.address ?? "", signal, payments, ...(earlyRelease ? { earlyRelease } : {}), customer: customer.name, customerId: customer.id, cpf: customer.cpf ?? "", rg: customer.rg ?? "", chassis: identifiers.chassis || vehicle.chassis || "", renavam: identifiers.renavam || vehicle.renavam || "", phone: customer.phone, vehicle: [vehicle.brand, vehicle.model, vehicle.version].filter(Boolean).join(" "), year: vehicle.year, yearModel: vehicle.yearModel, color: vehicle.color ?? "", warranty: vehicle.warranty ?? undefined, km: vehicle.km, total, plate: resolvedPlate.plate, amount: total, conditions: publicConditions, payment: summarizeContractPayments(payments), seller: "Garagem", responsibleSeller: sellerName, commission, date: saleDate.toISOString(), reservationId: reservation?.id ?? null, saleId: row.id };
      let receipt = null;
      if (signal) {
        const heldReceipt = reservation ? await tx.commercialDocument.findFirst({ where: { vehicleId, kind: "recibo", snapshot: { path: ["reservationId"], equals: reservation.id } }, orderBy: { createdAt: "desc" } }) : null;
        receipt = heldReceipt
          ? await tx.commercialDocument.update({ where: { id: heldReceipt.id }, data: { snapshot: { ...(heldReceipt.snapshot as Record<string, unknown>), customer: customer.name, customerId: customer.id, phone: customer.phone, cpf: customer.cpf ?? "", rg: customer.rg ?? "", address: customer.address ?? "", amount: signal.amount, total, plate: resolvedPlate.plate, conditions: mergeContractConditions(publicConditions, String((heldReceipt.snapshot as Record<string, unknown>)?.conditions ?? "")), payment: "Sinal", payments: [{ method: "sinal", amount: signal.amount }], date: saleDate.toISOString(), saleId: row.id } } })
          : await tx.commercialDocument.create({ data: { vehicleId, kind: "recibo", snapshot: { ...snapshot, amount: signal.amount, total, payment: "Sinal", payments: [{ method: "sinal", amount: signal.amount }], saleId: row.id } } });
      }
      const contractSnapshot = { ...snapshot, signal: signal && receipt ? { ...signal, receiptId: String(receipt.number), date: saleDate.toISOString() } : undefined };
      const proposal = input.includeProposal === true ? await tx.commercialDocument.create({ data: { vehicleId, kind: "proposta", snapshot: contractSnapshot } }) : null;
      const contract = await tx.commercialDocument.create({ data: { vehicleId, kind: "contrato", snapshot: contractSnapshot } });
      await tx.vehicleReservation.updateMany({ where: { vehicleId, status: "ativa" }, data: { status: "convertida" } });
      await tx.vehicle.update({
        where: { id: vehicleId },
        data: {
          status: "vendido",
          featured: false,
          chassis: snapshot.chassis || null,
          renavam: snapshot.renavam || null,
          ...(resolvedPlate.shouldSaveOnVehicle
            ? { plate: resolvedPlate.plate, plateEnd: resolvedPlate.plateEnd }
            : {}),
        },
      });
      await scheduleAfterSale(tx, row);
      await recordAdminAudit(tx, session.adminId, row.id, "sale.create", { salePrice: total, vehicleId, contractId: contract.id });
      return { saleId: row.id, contractId: contract.id, receiptId: receipt?.id, proposalId: proposal?.id };
    });
    revalidatePath("/admin/promissorias"); revalidatePath("/admin/vendas"); revalidatePath("/admin/agenda"); revalidatePath("/admin"); revalidatePath("/admin/clientes"); revalidatePath(`/admin/veiculos/${vehicleId}`); await revalidatePublicStock(vehicleId);
    return { ok: true, message: "Venda registrada e contrato gerado.", ...result };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const messages: Record<string, string> = { VEHICLE_REPASSE: REPASSE_ADMIN_BLOCK_MESSAGE, PROMISSORY_UNAVAILABLE: "Uma nota foi paga, cancelada ou vinculada a outra venda. Volte ao pagamento e atualize as notas.", PROMISSORY_BUYER: "As promissórias devem pertencer ao comprador e ter o mesmo CPF. Confira o cliente selecionado.", PROMISSORY_TOTAL: "A soma das notas difere do valor em promissórias. Volte ao pagamento e selecione as notas novamente.", VEHICLE_UNAVAILABLE: "Veículo indisponível ou já vendido.", PLATE_REQUIRED: "Informe a placa do veículo vendido (ABC1D23 ou ABC-1234).", PLATE_INVALID: "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).", SALE_DOCUMENT_STALE: "Os dados da venda divergiram do contrato. Reemita o contrato na operação do veículo e tente novamente.", RESERVATION_CUSTOMER: "A reserva pertence a outro comprador. Cancele a reserva antes de continuar.", RESERVATION_SIGNAL_REQUIRED: "A reserva tem sinal. Marque o sinal para continuar.", INVALID_SIGNAL: "O sinal deve ser positivo e não pode superar o total negociado.", DUPLICATE_CUSTOMER: "Já existe cliente com este telefone ou CPF; selecione o cadastro existente.", CUSTOMER_INVALID: "Cliente inválido." };
    return { ok: false, message: messages[message] ?? "Não foi possível registrar a venda." };
  }
}

async function attachPromissorySnapshot(tx: Prisma.TransactionClient, payments: ContractPaymentItem[], buyer: { id: string; cpf: string | null }, saleId?: string) {
  const payment = payments.find((item) => item.method === "promissoria");
  if (!payment) return;
  const notes = await tx.promissoryNote.findMany({ where: { id: { in: payment.noteIds } }, omit: PROMISSORY_COMPAT_OMIT });
  payment.notes = salePromissorySnapshots(payment, notes.map((note) => ({ ...note, amount: Number(note.amount), dueDate: note.dueDate.toISOString().slice(0, 10) })), buyer, saleId);
}

/** Busca privada: somente notas livres do CPF informado, com filtro de número. */
export async function availableSalePromissories(cpfInput: string, query = "", ids?: string[]) {
  await requireAdmin();
  const cpf = digitsOnly(cpfInput);
  if (cpf.length !== 11 || (query.trim() && (!/^\d+$/.test(query.trim()) || Number(query) > 2147483647))) return [];
  const notes = await prisma.promissoryNote.findMany({
    where: { status: "emitida", saleId: null, ...(ids ? { id: { in: ids.slice(0, 60) } } : {}), issuerCpf: `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`, ...(query.trim() ? { number: Number(query) || -1 } : {}) },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }], take: 100,
    select: { id: true, number: true, amount: true, dueDate: true },
  });
  return notes.map((note) => ({ ...note, amount: Number(note.amount), dueDate: note.dueDate.toISOString().slice(0, 10) }));
}

async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect("/admin/login");
  return session;
}

/** Cliente da venda do modal: cadastro escolhido, ou novo por `resolveBuyer` (mesma regra de duplicado do assistente). Sem nome e telefone, fica sem cliente. */
async function resolveCustomerId(
  tx: Prisma.TransactionClient,
  {
    customerId,
    customerName,
    customerPhone,
  }: {
    customerId: string;
    customerName: string;
    customerPhone: string;
  },
) {
  const isNewCustomer = customerId === "" || customerId === "novo";
  if (!isNewCustomer) return customerId;
  if (!customerName && !customerPhone) return null;
  const customer = await resolveBuyer(tx, { customerId: "novo", customerName, customerPhone, cpf: "", rg: "", address: undefined, hasReservation: false });
  return customer.id;
}

class SaleEditError extends Error {
  field?: string;
  constructor(message: string, field?: string) {
    super(message);
    this.field = field;
  }
}

type ParsedSaleForm = {
  isHistorical: boolean;
  vehicleId: string;
  brand: string;
  model: string;
  plate: string;
  plateSent: boolean;
  plateRaw: string;
  yearModel: number | undefined;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerCpfSent: boolean;
  customerCpf: string;
  customerRgSent: boolean;
  customerRg: string;
  customerAddressSent: boolean;
  customerAddress: string;
  chassisSent: boolean;
  chassis: string;
  renavamSent: boolean;
  renavam: string;
  paymentMethod: string;
  structuredPayments: ContractPaymentItem[] | null;
  earlyRelease: EarlyReleaseConditions | undefined;
  sellerName: string | null;
  commission: number | null;
  rawNotes: string | null;
  publicNotes: string;
  notes: string | null;
  salePrice: number;
  saleDate: Date;
  fieldErrors: Record<string, string>;
};

function parseSaleForm(formData: FormData): ParsedSaleForm {
  const source = String(formData.get("source") || "estoque").trim();
  const isHistorical = source === "historica";

  const vehicleId = String(formData.get("vehicleId") || "").trim();
  const brand = String(formData.get("brand") || "").trim();
  const model = String(formData.get("model") || "").trim();
  const plateSent = formData.has("plate");
  const plateRaw = String(formData.get("plate") || "").trim();
  const plate = plateRaw ? normalizePlate(plateRaw) : "";
  const yearRaw = String(formData.get("yearModel") || "").trim();
  const yearModel = yearRaw ? Number(yearRaw) : undefined;

  const customerId = String(formData.get("customerId") || "").trim();
  const customerName = String(formData.get("customerName") || "").trim();
  const customerPhone = normalizeAdminPhone(String(formData.get("customerPhone") ?? "")) ?? "";
  const customerCpfSent = formData.has("customerCpf");
  const customerCpf = digitsOnly(formData.get("customerCpf"));
  const customerRgSent = formData.has("customerRg");
  const customerRg = String(formData.get("customerRg") ?? "").trim();
  const customerAddressSent = formData.has("customerAddress");
  const customerAddress = String(formData.get("customerAddress") ?? "").trim();
  const chassisSent = formData.has("chassis");
  const renavamSent = formData.has("renavam");
  const idCheck = parseVehicleCustomerIds({
    chassis: chassisSent ? String(formData.get("chassis") ?? "") : "",
    renavam: renavamSent ? String(formData.get("renavam") ?? "") : "",
    rg: customerRgSent ? customerRg : "",
  });

  const paymentMethodRaw = String(formData.get("paymentMethod") || "").trim();
  const paymentsRaw = String(formData.get("payments") || "").trim();
  const earlyReleaseRaw = String(formData.get("earlyRelease") || "").trim();
  const sellerName = String(formData.get("sellerName") || "").trim() || null;
  const commissionRaw = String(formData.get("commission") || "").trim();
  const commission = commissionRaw ? parseMoneyBR(commissionRaw) : null;
  const rawNotes = String(formData.get("notes") || "").trim() || null;
  const publicNotes = extractPublicSaleNotes(rawNotes);
  const notes = formatSaleNotes(publicNotes || null, sellerName, commission);
  const salePrice = parseMoneyBR(formData.get("salePrice")) ?? 0;
  const saleDateRaw = String(formData.get("saleDate") || "").trim();

  const fieldErrors: Record<string, string> = {};

  if (!salePrice || salePrice <= 0) {
    fieldErrors.salePrice = "Informe o valor da venda.";
  }

  if (isHistorical) {
    if (!brand) fieldErrors.brand = "Informe a marca.";
    if (!model) fieldErrors.model = "Informe o modelo.";
    if (!plate || !isValidPlate(plateRaw)) {
      fieldErrors.plate = "Informe a placa completa (ABC1D23 ou ABC-1234).";
    }
    if (
      yearModel !== undefined &&
      (!Number.isInteger(yearModel) ||
        yearModel < 1950 ||
        yearModel > new Date().getFullYear() + 1)
    ) {
      fieldErrors.yearModel = "Ano inválido.";
    }
  } else {
    if (!vehicleId) {
      fieldErrors.vehicleId = "Escolha o veículo vendido.";
    }
    if (plateRaw && !isValidPlate(plateRaw)) {
      fieldErrors.plate =
        "Placa do veículo inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).";
    }
    if (idCheck.error) {
      if (idCheck.error.startsWith("Chassi")) fieldErrors.chassis = idCheck.error;
      else if (idCheck.error.startsWith("RENAVAM")) fieldErrors.renavam = idCheck.error;
      else fieldErrors.customerRg = idCheck.error;
    }
  }

  if (customerCpfSent && customerCpf && !isValidCpf(customerCpf)) {
    fieldErrors.customerCpf = "CPF inválido. Confira os 11 dígitos.";
  }

  const isNewCustomer = customerId === "" || customerId === "novo";
  if (isNewCustomer && (customerName || customerPhone || String(formData.get("customerPhone") ?? "").trim())) {
    if (!customerName) fieldErrors.customerName = "Informe o nome do cliente, ou apague o telefone para registrar sem cliente.";
    if (!customerPhone) fieldErrors.customerPhone = "Telefone incompleto: informe com DDD (10 ou 11 dígitos).";
  }

  let structuredPayments: ContractPaymentItem[] | null = null;
  let earlyRelease: EarlyReleaseConditions | undefined;
  let paymentMethod = paymentMethodRaw || (isHistorical ? "Histórico" : "");
  if (!isHistorical && paymentsRaw) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(paymentsRaw);
    } catch {
      decoded = null;
    }
    const paymentCheck = validateSalePayments(salePrice, decoded);
    if (!paymentCheck.ok) {
      fieldErrors.paymentMethod = paymentCheck.message;
    } else {
      structuredPayments = paymentCheck.payments;
      paymentMethod = summarizeContractPayments(paymentCheck.payments);
      if (earlyReleaseRaw) {
        let decodedEarly: unknown;
        try {
          decodedEarly = JSON.parse(earlyReleaseRaw);
        } catch {
          decodedEarly = "invalid";
        }
        const earlyCheck = parseAndValidateEarlyRelease(
          decodedEarly,
          salePrice,
          structuredPayments,
        );
        if (!earlyCheck.ok) {
          fieldErrors.earlyRelease = earlyCheck.message;
        } else {
          earlyRelease = earlyCheck.value;
        }
      }
    }
  } else if (!paymentMethod) {
    fieldErrors.paymentMethod = "Escolha a forma de pagamento.";
  }

  if (publicNotes.length > MAX_PUBLIC_SALE_NOTES_LENGTH) {
    fieldErrors.notes = "As observações da venda devem ter no máximo 3.000 caracteres.";
  }

  const saleDateCheck = parseSaleDateInput(saleDateRaw);
  const saleDate = saleDateCheck.ok ? saleDateCheck.date : new Date(NaN);
  if (!saleDateCheck.ok) {
    fieldErrors.saleDate = saleDateCheck.message;
  }

  return {
    isHistorical,
    vehicleId,
    brand,
    model,
    plate,
    plateSent,
    plateRaw,
    yearModel,
    customerId,
    customerName,
    customerPhone,
    customerCpfSent,
    customerCpf,
    customerRgSent,
    customerRg: idCheck.rg,
    customerAddressSent,
    customerAddress,
    chassisSent,
    chassis: idCheck.chassis,
    renavamSent,
    renavam: idCheck.renavam,
    paymentMethod,
    structuredPayments,
    earlyRelease,
    sellerName,
    commission,
    rawNotes,
    publicNotes,
    notes,
    salePrice,
    saleDate,
    fieldErrors,
  };
}

async function revalidateSales(vehicleId?: string) {
  revalidatePath("/admin/agenda");
  revalidatePath("/admin/vendas");
  revalidatePath("/admin/veiculos");
  revalidatePath("/admin");
  revalidatePath("/admin/clientes");
  await revalidatePublicStock(vehicleId);
}

export async function createSale(formData: FormData): Promise<SaleActionState> {
  const session = await requireAdmin();

  const parsed = parseSaleForm(formData);
  const {
    isHistorical,
    vehicleId,
    brand,
    model,
    plate,
    yearModel,
    customerId,
    customerName,
    customerPhone,
    paymentMethod,
    notes,
    salePrice,
    saleDate,
    fieldErrors,
  } = parsed;

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Corrija os campos destacados.", fieldErrors };
  }

  let createdVehicleId = vehicleId;

  try {
    if (isHistorical) {
      const resolvedYear =
        yearModel && Number.isFinite(yearModel)
          ? Math.round(yearModel)
          : saleDate.getFullYear();

      await prisma.$transaction(async (tx) => {
        const vehicle = await tx.vehicle.create({
          data: {
            brand,
            model,
            year: resolvedYear,
            yearModel: resolvedYear,
            km: 0,
            price: salePrice,
            plate,
            fuel: "Não informado",
            transmission: "Não informado",
            status: "vendido",
            historical: true,
            featured: false,
            description:
              "Registro histórico de venda (veículo fora do estoque do site).",
          },
        });

        createdVehicleId = vehicle.id;

        const finalCustomerId = await resolveCustomerId(tx, {
          customerId,
          customerName,
          customerPhone,
        });

        const registered = await tx.sale.create({
          data: {
            vehicleId: vehicle.id,
            customerId: finalCustomerId,
            salePrice,
            paymentMethod,
            saleDate,
            notes,
          },
        });
        await scheduleAfterSale(tx, registered);
        await tx.vehicleReservation.updateMany({ where: { vehicleId: registered.vehicleId, status: "ativa" }, data: { status: "convertida" } });
        await recordAdminAudit(
          tx,
          session.adminId,
          registered.id,
          "sale.create",
          { salePrice: registered.salePrice, vehicleId: registered.vehicleId },
        );
      });
    } else {
      const existingSale = await prisma.sale.findUnique({
        where: { vehicleId },
      });
      if (existingSale) {
        return {
          ok: false,
          message: "Este veículo já tem uma venda registrada.",
        };
      }

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${vehicleId} FOR UPDATE`;
        const reservation = await tx.vehicleReservation.findFirst({ where: { vehicleId, status: { in: ["ativa", "convertida"] } }, orderBy: { createdAt: "desc" } });
        if (reservation && ((customerId && customerId !== "novo" && customerId !== reservation.customerId) || ((!customerId || customerId === "novo") && (customerName || customerPhone)))) throw new Error("RESERVATION_CUSTOMER");
        const finalCustomerId = await resolveCustomerId(tx, {
          customerId: reservation?.customerId ?? customerId,
          customerName,
          customerPhone,
        });

        const registered = await tx.sale.create({
          data: {
            vehicleId,
            customerId: finalCustomerId,
            salePrice,
            paymentMethod,
            saleDate,
            notes: reservation ? [notes, `Sinal recebido: R$ ${Number(reservation.deposit).toFixed(2)} (incluído no total da venda).`].filter(Boolean).join("\n") : notes,
          },
        });
        await scheduleAfterSale(tx, registered);
        await tx.vehicleReservation.updateMany({ where: { vehicleId: registered.vehicleId, status: "ativa" }, data: { status: "convertida" } });
        await recordAdminAudit(
          tx,
          session.adminId,
          registered.id,
          "sale.create",
          { salePrice: registered.salePrice, vehicleId: registered.vehicleId },
        );

        await tx.vehicle.update({
          where: { id: vehicleId },
          data: { status: "vendido", featured: false },
        });
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message === "RESERVATION_CUSTOMER") return { ok: false, message: "O cliente da venda deve ser o titular da reserva. Cancele a reserva antes de vender a outra pessoa." };
    if (error instanceof Error && error.message === "DUPLICATE_CUSTOMER")
      return {
        ok: false,
        message:
          "Já existe cliente com esse telefone ou CPF. Escolha o cadastro no campo Cliente antes de registrar.",
        fieldErrors: { customerPhone: "Cliente já cadastrado." },
      };
    console.error(error);
    return { ok: false, message: "Não foi possível registrar a venda." };
  }

  await revalidateSales(createdVehicleId);
  return { ok: true, message: "Venda registrada." };
}

export async function updateSale(formData: FormData): Promise<SaleActionState> {
  const session = await requireAdmin();

  const saleId = String(formData.get("saleId") || "").trim();
  if (!saleId) return { ok: false, message: "Venda não encontrada." };

  const parsed = parseSaleForm(formData);
  const {
    isHistorical,
    vehicleId,
    brand,
    model,
    plate,
    plateSent,
    plateRaw,
    yearModel,
    customerId,
    customerName,
    customerPhone,
    customerCpfSent,
    customerCpf,
    customerRgSent,
    customerRg,
    customerAddressSent,
    customerAddress,
    chassisSent,
    chassis,
    renavamSent,
    renavam,
    paymentMethod,
    structuredPayments,
    earlyRelease,
    sellerName,
    commission,
    publicNotes,
    notes,
    salePrice,
    saleDate,
    fieldErrors,
  } = parsed;

  if (Object.keys(fieldErrors).length > 0) {
    const firstMsg = Object.values(fieldErrors)[0];
    return {
      ok: false,
      message: fieldErrors.paymentMethod || firstMsg || "Corrija os campos destacados.",
      fieldErrors,
    };
  }

  const existing = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { vehicle: { select: { id: true, status: true, historical: true } } },
  });
  if (!existing) return { ok: false, message: "Venda não encontrada." };
  if (isRepasseVehicle(existing.vehicle)) {
    return { ok: false, message: "Este registro é um repasse. Edite-o na aba Repasse." };
  }

  if (existing.vehicle.historical !== isHistorical) {
    return {
      ok: false,
      message: "Não é possível mudar o tipo da venda (estoque / histórica).",
    };
  }

  const expectedUpdatedAt = String(formData.get("expectedUpdatedAt") || "");
  if (
    !expectedUpdatedAt ||
    expectedUpdatedAt !== existing.updatedAt.toISOString()
  )
    return {
      ok: false,
      message:
        "Esta venda mudou em outro acesso. Seus campos foram mantidos; recarregue e confira antes de salvar.",
    };

  let createdContractId: string | undefined;
  let createdReceiptId: string | undefined;
  let skippedContractNoBuyer = false;

  try {
    await prisma.$transaction(async (tx) => {
      for (const id of [...new Set([existing.vehicleId, vehicleId || existing.vehicleId])].sort()) await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${id} FOR UPDATE`;

      if (isHistorical) {
        const finalCustomerId = await resolveCustomerId(tx, {
          customerId,
          customerName,
          customerPhone,
        });
        const resolvedYear =
          yearModel && Number.isFinite(yearModel)
            ? Math.round(yearModel)
            : existing.saleDate.getFullYear();

        await tx.vehicle.update({
          where: { id: existing.vehicleId },
          data: {
            brand,
            model,
            plate,
            year: resolvedYear,
            yearModel: resolvedYear,
            price: salePrice,
          },
        });

        await tx.sale.update({
          where: { id: saleId, updatedAt: existing.updatedAt },
          data: {
            customerId: finalCustomerId,
            salePrice,
            paymentMethod,
            saleDate,
            notes,
          },
        });
        await scheduleAfterSale(tx, { id: saleId, saleDate, customerId: finalCustomerId });
        await recordAdminAudit(tx, session.adminId, saleId, "sale.update", {
          salePrice: { before: existing.salePrice, after: salePrice },
          vehicleId: existing.vehicleId,
        });
        return;
      }

      const nextVehicleId = vehicleId || existing.vehicleId;
      const nextVehicle = await tx.vehicle.findUnique({ where: { id: nextVehicleId } });
      if (isRepasseVehicle(nextVehicle)) {
        throw new SaleEditError(REPASSE_ADMIN_BLOCK_MESSAGE, "vehicleId");
      }
      if (!nextVehicle || nextVehicle.historical) {
        throw new SaleEditError("Veículo indisponível.", "vehicleId");
      }

      const activeReservation = await tx.vehicleReservation.findFirst({
        where: { vehicleId: nextVehicleId, status: "ativa" },
        orderBy: { createdAt: "desc" },
      });

      let finalCustomerId: string | null = null;
      const isNewCustomer = customerId === "" || customerId === "novo";
      const hasRichCustomerFields = customerCpfSent || customerRgSent || customerAddressSent;
      if (isNewCustomer) {
        if (customerName || customerPhone) {
          const created = await resolveBuyer(tx, {
            customerId: "novo",
            customerName,
            customerPhone,
            cpf: customerCpf,
            rg: customerRg,
            address: customerAddressSent ? customerAddress : undefined,
            reservationCustomerId: activeReservation?.customerId,
            hasReservation: Boolean(activeReservation),
          });
          finalCustomerId = created.id;
        }
      } else {
        if (activeReservation && customerId !== activeReservation.customerId) {
          throw new Error("RESERVATION_CUSTOMER");
        }
        if (hasRichCustomerFields || (customerName && customerPhone)) {
          const currentCustomer = await tx.customer.findUnique({ where: { id: customerId } });
          if (!currentCustomer) throw new SaleEditError("Cliente não encontrado.", "customerId");
          const updated = await resolveBuyer(tx, {
            customerId,
            customerName: customerName || currentCustomer.name,
            customerPhone: customerPhone || currentCustomer.phone,
            cpf: customerCpfSent ? customerCpf : currentCustomer.cpf ?? "",
            rg: customerRgSent ? customerRg : currentCustomer.rg ?? "",
            address: customerAddressSent ? customerAddress : currentCustomer.address ?? "",
            reservationCustomerId: activeReservation?.customerId,
            hasReservation: Boolean(activeReservation),
          });
          finalCustomerId = updated.id;
        } else {
          finalCustomerId = customerId;
        }
      }
      if (activeReservation && !finalCustomerId) {
        finalCustomerId = activeReservation.customerId;
      }

      if (nextVehicleId !== existing.vehicleId) {
        const otherSale = await tx.sale.findUnique({
          where: { vehicleId: nextVehicleId },
        });
        if (otherSale && otherSale.id !== saleId) {
          throw new Error("VEHICLE_ALREADY_SOLD");
        }

        await tx.vehicle.update({
          where: { id: existing.vehicleId },
          data: { status: "disponivel" },
        });
      }

      const resolvedPlate =
        structuredPayments || plateSent
          ? resolveSaleVehiclePlate(nextVehicle.plate, plateRaw, { required: true })
          : { ok: true as const, plate: nextVehicle.plate ?? "", shouldSaveOnVehicle: false, plateEnd: null };
      if (!resolvedPlate.ok) {
        throw new SaleEditError(resolvedPlate.message, "plate");
      }

      const finalChassis = resolveIdField(chassisSent, chassis, nextVehicle.chassis);
      const finalRenavam = resolveIdField(renavamSent, renavam, nextVehicle.renavam);

      // Proteções de promissórias vinculadas e sinal de reserva/recibo na edição estruturada.
      const {
        reservation: heldOrConvertedReservation,
        signalLock,
      } = await findSaleSignalProtection(tx, {
        vehicleId: nextVehicleId,
        saleId,
        customerId: finalCustomerId,
      });

      let resolvedBuyer: Awaited<ReturnType<typeof tx.customer.findUnique>> = null;
      if (structuredPayments) {
        if (signalLock.status === "conflict") {
          throw new SaleEditError(signalLock.message, "paymentMethod");
        }

        const linkedDbNotes = await tx.promissoryNote.findMany({
          where: { saleId, status: { not: "cancelada" } },
          omit: PROMISSORY_COMPAT_OMIT,
        });
        const linkedPromissoryTotal =
          Math.round(
            linkedDbNotes.reduce((sum, note) => sum + Number(note.amount), 0) * 100,
          ) / 100;
        const lockedSignalAmount =
          signalLock.status === "locked" ? signalLock.amount : 0;

        const protection = validateSaleEditProtections({
          total: salePrice,
          payments: structuredPayments,
          lockedSignalAmount,
          linkedPromissoryNoteIds: linkedDbNotes.map((n) => n.id),
          linkedPromissoryTotal,
        });
        if (!protection.ok) {
          throw new SaleEditError(protection.message, "paymentMethod");
        }

        if (finalCustomerId) {
          resolvedBuyer = await tx.customer.findUnique({ where: { id: finalCustomerId } });
          if (!resolvedBuyer) {
            throw new SaleEditError(
              "Comprador não encontrado. Selecione um cliente válido para salvar a venda e gerar a nova versão do contrato.",
              "customerId",
            );
          }
        } else {
          const existingSaleContract = await tx.commercialDocument.findFirst({
            where: {
              vehicleId: { in: [...new Set([existing.vehicleId, nextVehicleId])] },
              kind: "contrato",
              snapshot: { path: ["saleId"], equals: saleId },
            },
            select: { id: true },
          });
          if (existingSaleContract || existing.customerId) {
            throw new SaleEditError(
              "Esta venda já possui comprador ou contrato emitido. Informe o comprador para salvar a edição e gerar a nova versão do contrato.",
              "customerId",
            );
          }
          skippedContractNoBuyer = true;
        }

        if (structuredPayments.some((p) => p.method === "promissoria")) {
          if (!resolvedBuyer) {
            throw new SaleEditError(
              "Esta venda possui promissórias vinculadas e exige o comprador original vinculado.",
              "customerId",
            );
          }
          try {
            await attachPromissorySnapshot(tx, structuredPayments, resolvedBuyer, saleId);
          } catch {
            throw new SaleEditError(
              "As promissórias vinculadas não conferem com o comprador atual da venda.",
              "paymentMethod",
            );
          }
        }
      }

      const signalPayment = structuredPayments?.find((p) => p.method === "sinal");
      const signalAmount = signalPayment?.amount ?? 0;
      const baseFormattedNotes = formatSaleNotes(publicNotes || null, sellerName, commission);
      const effectiveNotes =
        signalAmount > 0
          ? [baseFormattedNotes, `Sinal recebido: R$ ${signalAmount.toFixed(2)} (incluído no total da venda).`]
              .filter(Boolean)
              .join("\n") || null
          : baseFormattedNotes;

      await tx.sale.update({
        where: { id: saleId, updatedAt: existing.updatedAt },
        data: {
          vehicleId: nextVehicleId,
          customerId: finalCustomerId,
          salePrice,
          paymentMethod,
          saleDate,
          notes: effectiveNotes,
        },
      });
      await tx.vehicle.update({
        where: { id: nextVehicleId },
        data: {
          status: "vendido",
          featured: false,
          ...(chassisSent ? { chassis: finalChassis || null } : {}),
          ...(renavamSent ? { renavam: finalRenavam || null } : {}),
          ...(resolvedPlate.shouldSaveOnVehicle
            ? { plate: resolvedPlate.plate, plateEnd: resolvedPlate.plateEnd }
            : {}),
        },
      });
      await tx.vehicleReservation.updateMany({ where: { vehicleId: nextVehicleId, status: "ativa" }, data: { status: "convertida" } });

      // Gera nova versão do contrato (e do recibo de sinal, quando houver) no histórico,
      // preservando os documentos antigos intactos e refletindo a edição e a data escolhida nos PDFs.
      if (structuredPayments && resolvedBuyer) {
        const buyer = resolvedBuyer;
        const conditionsText = publicNotes;

        let signalSnapshot: { amount: number; receiptId?: string; date?: string } | undefined;
        if (signalPayment && signalPayment.amount > 0) {
          const receiptForSignal = await tx.commercialDocument.create({
            data: {
              vehicleId: nextVehicleId,
              kind: "recibo",
              snapshot: {
                store: commercialStoreSnapshot(),
                address: buyer.address ?? "",
                signal: { amount: signalPayment.amount },
                payments: [{ method: "sinal", amount: signalPayment.amount }],
                customer: buyer.name,
                customerId: buyer.id,
                cpf: buyer.cpf ?? "",
                rg: buyer.rg ?? "",
                chassis: finalChassis,
                renavam: finalRenavam,
                phone: buyer.phone,
                vehicle: [nextVehicle.brand, nextVehicle.model, nextVehicle.version].filter(Boolean).join(" "),
                year: nextVehicle.year,
                yearModel: nextVehicle.yearModel,
                color: nextVehicle.color ?? "",
                warranty: nextVehicle.warranty ?? undefined,
                km: nextVehicle.km,
                total: salePrice,
                plate: resolvedPlate.plate,
                amount: signalPayment.amount,
                conditions: conditionsText,
                payment: "Sinal",
                seller: "Garagem",
                responsibleSeller: sellerName ?? "",
                commission,
                date: saleDate.toISOString(),
                reservationId: heldOrConvertedReservation?.id ?? null,
                saleId,
              },
            },
          });
          createdReceiptId = receiptForSignal.id;
          signalSnapshot = {
            amount: signalPayment.amount,
            receiptId: String(receiptForSignal.number),
            date: saleDate.toISOString(),
          };
        }

        const contractDoc = await tx.commercialDocument.create({
          data: {
            vehicleId: nextVehicleId,
            kind: "contrato",
            snapshot: {
              store: commercialStoreSnapshot(),
              address: buyer.address ?? "",
              signal: signalSnapshot,
              payments: structuredPayments,
              ...(earlyRelease ? { earlyRelease } : {}),
              customer: buyer.name,
              customerId: buyer.id,
              cpf: buyer.cpf ?? "",
              rg: buyer.rg ?? "",
              chassis: finalChassis,
              renavam: finalRenavam,
              phone: buyer.phone,
              vehicle: [nextVehicle.brand, nextVehicle.model, nextVehicle.version].filter(Boolean).join(" "),
              year: nextVehicle.year,
              yearModel: nextVehicle.yearModel,
              color: nextVehicle.color ?? "",
              warranty: nextVehicle.warranty ?? undefined,
              km: nextVehicle.km,
              total: salePrice,
              plate: resolvedPlate.plate,
              amount: salePrice,
              conditions: conditionsText,
              payment: paymentMethod,
              seller: "Garagem",
              responsibleSeller: sellerName ?? "",
              commission,
              date: saleDate.toISOString(),
              reservationId: heldOrConvertedReservation?.id ?? null,
              saleId,
            },
          },
        });
        createdContractId = contractDoc.id;
      }

      await scheduleAfterSale(tx, { id: saleId, saleDate, customerId: finalCustomerId });
      await recordAdminAudit(tx, session.adminId, saleId, "sale.update", {
        salePrice: { before: existing.salePrice, after: salePrice },
        vehicleId: nextVehicleId,
        ...(createdContractId ? { contractId: createdContractId } : {}),
      });
    });
  } catch (error) {
    if (error instanceof SaleEditError) {
      return {
        ok: false,
        message: error.message,
        ...(error.field ? { fieldErrors: { [error.field]: error.message } } : {}),
      };
    }
    if (error instanceof Error && error.message === "RESERVATION_CUSTOMER") return { ok: false, message: "O veículo está reservado para outro cliente. Confira a reserva na aba Operação." };
    if (error instanceof Error && error.message === "DUPLICATE_CUSTOMER")
      return {
        ok: false,
        message:
          "Já existe cliente com esse telefone ou CPF. Escolha o cadastro no campo Cliente.",
        fieldErrors: { customerPhone: "Cliente já cadastrado." },
      };
    if (error instanceof Error && error.message === "VEHICLE_ALREADY_SOLD") {
      return {
        ok: false,
        message: "Este veículo já tem uma venda registrada.",
        fieldErrors: { vehicleId: "Este veículo já tem uma venda registrada." },
      };
    }
    console.error(error);
    return { ok: false, message: "Não foi possível atualizar a venda." };
  }

  revalidatePath("/admin/promissorias");
  revalidatePath(`/admin/veiculos/${existing.vehicleId}`);
  await revalidateSales(existing.vehicleId);
  if (!isHistorical && vehicleId && vehicleId !== existing.vehicleId) {
    revalidatePath(`/admin/veiculos/${vehicleId}`);
    await revalidatePublicStock(vehicleId);
  }
  return {
    ok: true,
    message: createdContractId && createdReceiptId
      ? "Venda atualizada e nova versão do contrato e do recibo gerada."
      : createdContractId
        ? "Venda atualizada e nova versão do contrato gerada."
        : skippedContractNoBuyer
          ? "Venda atualizada. Nenhum contrato foi gerado porque não há comprador vinculado; informe um cliente para emitir o contrato."
          : "Venda atualizada.",
    contractId: createdContractId,
    receiptId: createdReceiptId,
  };
}

/**
 * Cancelar a venda: veículo do estoque volta a disponível; registro histórico
 * é removido junto com o veículo stub (não entra na vitrine).
 */
export async function deleteSale(
  id: string,
  expectedUpdatedAt: string,
): Promise<SaleActionState> {
  const session = await requireAdmin();

  const sale = await prisma.sale.findUnique({
    where: { id },
    include: { vehicle: { select: { id: true, status: true, historical: true } } },
  });
  if (!sale) return { ok: false, message: "Venda não encontrada." };
  if (isRepasseVehicle(sale.vehicle)) {
    return { ok: false, message: "Este registro é um repasse. Gerencie-o na aba Repasse." };
  }
  if (expectedUpdatedAt !== sale.updatedAt.toISOString())
    return {
      ok: false,
      message:
        "Esta venda foi alterada em outra tela. Recarregue e confira antes de cancelar.",
    };

  try {
    if (sale.vehicle.historical) {
      const files = await prisma.vehicle.findUnique({
        where: { id: sale.vehicleId },
        include: {
          photos: { select: { url: true } },
          costs: { select: { receiptUrl: true } },
          documents: { select: { fileUrl: true } },
        },
      });
      await prisma.$transaction(async (tx) => {
        await tx.sale.delete({ where: { id, updatedAt: sale.updatedAt } });
        await tx.vehicle.delete({ where: { id: sale.vehicleId } });
        await recordAdminAudit(tx, session.adminId, id, "sale.cancel", {
          vehicleId: sale.vehicleId,
          salePrice: sale.salePrice,
          historical: true,
        });
      });
      await deleteUnusedAdminFiles([
        ...(files?.photos.flatMap((photo) => [
          photo.url,
          privateMasterRefForPublicUrl(photo.url),
          privatePreviousRefForPublicUrl(photo.url),
        ]) ?? []),
        ...(files?.costs.map((cost) => cost.receiptUrl) ?? []),
        ...(files?.documents.map((doc) => doc.fileUrl) ?? []),
      ]);
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.sale.delete({ where: { id, updatedAt: sale.updatedAt } });
        await tx.vehicle.update({
          where: { id: sale.vehicleId },
          data: { status: "disponivel" },
        });
        // A reserva convertida pela venda não pode ficar ligada ao cliente anterior.
        await tx.vehicleReservation.updateMany({
          where: { vehicleId: sale.vehicleId, status: "convertida" },
          data: { status: "cancelada" },
        });
        await recordAdminAudit(tx, session.adminId, id, "sale.cancel", {
          vehicleId: sale.vehicleId,
          salePrice: sale.salePrice,
          historical: false,
        });
      });
    }
  } catch (error) {
    console.error(error);
    return { ok: false, message: "Não foi possível cancelar a venda." };
  }

  await revalidateSales(sale.vehicleId);
  return {
    ok: true,
    message: sale.vehicle.historical
      ? "Venda histórica removida."
      : "Venda cancelada e veículo devolvido ao estoque.",
  };
}
