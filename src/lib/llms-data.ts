import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { LlmsVehicleInput } from "@/lib/llms-txt";
import { prisma } from "@/lib/prisma";
import { isMissingColumnError } from "@/lib/prisma-errors";
import { PUBLIC_SITEMAP_VEHICLE_WHERE } from "@/lib/public-stock";
import { VEHICLES_PUBLIC_CACHE_TAG } from "@/lib/vehicles";

const LLMS_VEHICLE_SELECT = {
  id: true,
  category: true,
  brand: true,
  model: true,
  version: true,
  year: true,
  yearModel: true,
  km: true,
  price: true,
  fuel: true,
  transmission: true,
  color: true,
  warranty: true,
  status: true,
  updatedAt: true,
} as const;

async function loadLlmsAvailableVehicles(): Promise<LlmsVehicleInput[]> {
  try {
    return await prisma.vehicle.findMany({
      where: PUBLIC_SITEMAP_VEHICLE_WHERE,
      select: LLMS_VEHICLE_SELECT,
      orderBy: { updatedAt: "desc" },
    });
  } catch (error) {
    if (!isMissingColumnError(error, "historical")) throw error;
    return prisma.vehicle.findMany({
      where: { status: "disponivel" },
      select: LLMS_VEHICLE_SELECT,
      orderBy: { updatedAt: "desc" },
    });
  }
}

const getCachedLlmsAvailableVehicles = cache(
  unstable_cache(loadLlmsAvailableVehicles, ["llms-available-vehicles-v1"], {
    revalidate: 3600,
    tags: [VEHICLES_PUBLIC_CACHE_TAG],
  }),
);

/** Veículos públicos disponíveis (sem cidade física, sem vendidos, sem repasse). */
export async function getLlmsAvailableVehicles(): Promise<LlmsVehicleInput[]> {
  try {
    return await getCachedLlmsAvailableVehicles();
  } catch (error) {
    console.error("[llms] falha ao listar veículos:", error);
    return [];
  }
}
