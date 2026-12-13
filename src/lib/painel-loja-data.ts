import { unstable_cache } from "next/cache";
import { ADMIN_DATA_TAG } from "@/lib/admin-cache";
import { businessPeriodStart, localDateInput } from "@/lib/admin-date";
import {
  buildPainelLojaPayload,
  type PainelLojaPayload,
} from "@/lib/painel-loja";
import { prisma } from "@/lib/prisma";
import { VEHICLES_PUBLIC_CACHE_TAG } from "@/lib/vehicles";

/**
 * Carrega apenas agregados de loja e capa pública da vitrine em consultas somente leitura,
 * sem placa, chassi, RENAVAM, cliente, lead, telefone, preço de compra ou chamada de IA.
 */
async function loadPainelLojaData(): Promise<PainelLojaPayload> {
  const now = new Date();
  const monthStart = businessPeriodStart("month", now);
  const sixMonthsStart = businessPeriodStart("month", now);
  sixMonthsStart.setUTCMonth(sixMonthsStart.getUTCMonth() - 5);

  const [
    activeVehicles,
    acquisitionDates,
    preparations,
    monthSales,
    monthlySalesRows,
  ] = await Promise.all([
    prisma.vehicle.findMany({
      where: {
        historical: false,
        status: { in: ["disponivel", "reservado"] },
      },
      select: {
        id: true,
        brand: true,
        model: true,
        version: true,
        yearModel: true,
        status: true,
        price: true,
        consigned: true,
        createdAt: true,
        photos: {
          orderBy: { order: "asc" },
          take: 1,
          select: {
            id: true,
          },
        },
      },
    }),
    prisma.vehicleAcquisitionMetadata.findMany({
      where: {
        stockEnteredAt: { not: null },
        vehicle: { historical: false, status: "disponivel" },
      },
      select: {
        vehicleId: true,
        stockEnteredAt: true,
      },
    }),
    prisma.preparationVehicle.findMany({
      select: {
        ready: true,
        posted: true,
      },
    }),
    prisma.sale.aggregate({
      where: { saleDate: { gte: monthStart } },
      _sum: { salePrice: true },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ key: string; count: number }>>`
      SELECT to_char("saleDate" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS key,
        COUNT(*)::int AS count
      FROM "Sale"
      WHERE "saleDate" >= ${sixMonthsStart}
      GROUP BY 1
    `,
  ]);

  const enteredAtMap = new Map<string, Date>();
  for (const row of acquisitionDates) {
    if (row.stockEnteredAt) {
      enteredAtMap.set(row.vehicleId, row.stockEnteredAt);
    }
  }

  return buildPainelLojaPayload({
    vehicles: activeVehicles.map((vehicle) => ({
      id: vehicle.id,
      brand: vehicle.brand,
      model: vehicle.model,
      version: vehicle.version,
      yearModel: vehicle.yearModel,
      coverPhotoId: vehicle.photos[0]?.id ?? null,
      status: vehicle.status,
      price: vehicle.price,
      consigned: vehicle.consigned,
      historical: false,
      createdAt: vehicle.createdAt,
      stockEnteredAt: enteredAtMap.get(vehicle.id) ?? null,
    })),
    preparations,
    monthSales: {
      count: monthSales._count._all,
      revenue: monthSales._sum.salePrice,
    },
    monthlySales: monthlySalesRows.map((row) => ({
      mes: row.key,
      quantidade: row.count,
    })),
    now,
    modo: "ao_vivo",
  });
}

const getPainelLojaDataForDay = unstable_cache(
  async (_day: string) => loadPainelLojaData(),
  ["painel-loja-v2"],
  {
    revalidate: 30,
    tags: [ADMIN_DATA_TAG, VEHICLES_PUBLIC_CACHE_TAG],
  },
);

/** O dia local na chave garante virada correta do mês em America/Sao_Paulo. */
export function getPainelLojaData(): Promise<PainelLojaPayload> {
  return getPainelLojaDataForDay(localDateInput());
}
