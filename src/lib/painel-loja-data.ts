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
 * Carrega apenas agregados de loja em consultas somente leitura,
 * sem placa, chassi, RENAVAM, cliente, lead, preço de compra ou chamada de IA.
 */
async function loadPainelLojaData(): Promise<PainelLojaPayload> {
  const now = new Date();
  const monthStart = businessPeriodStart("month", now);

  const [activeVehicles, acquisitionDates, preparations, monthSales] =
    await Promise.all([
      prisma.vehicle.findMany({
        where: {
          historical: false,
          status: { in: ["disponivel", "reservado"] },
        },
        select: {
          id: true,
          status: true,
          price: true,
          consigned: true,
          createdAt: true,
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
        },
      }),
      prisma.sale.aggregate({
        where: { saleDate: { gte: monthStart } },
        _sum: { salePrice: true },
        _count: { _all: true },
      }),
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
    now,
    modo: "ao_vivo",
  });
}

const getPainelLojaDataForDay = unstable_cache(
  async (_day: string) => loadPainelLojaData(),
  ["painel-loja-v1"],
  {
    revalidate: 30,
    tags: [ADMIN_DATA_TAG, VEHICLES_PUBLIC_CACHE_TAG],
  },
);

/** O dia local na chave garante virada correta do mês em America/Sao_Paulo. */
export function getPainelLojaData(): Promise<PainelLojaPayload> {
  return getPainelLojaDataForDay(localDateInput());
}
