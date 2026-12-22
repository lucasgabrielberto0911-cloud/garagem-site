import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { expireAdminData } from "@/lib/admin-revalidate";
import { submitIndexNowUrls } from "@/lib/indexnow";
import { prisma } from "@/lib/prisma";
import { isRepasseVehicle } from "@/lib/repasse";
import { vehiclePath, type VehiclePathInput } from "@/lib/vehicle-slug";
import { VEHICLES_PUBLIC_CACHE_TAG } from "@/lib/vehicles";

const SLUG_SELECT = {
  id: true,
  brand: true,
  model: true,
  version: true,
  yearModel: true,
  status: true,
  historical: true,
} as const;

const INDEXNOW_SHARED_PATHS = [
  "/",
  "/estoque",
  "/llms.txt",
  "/llms-full.txt",
  "/sitemap.xml",
] as const;

/**
 * Com TTL de 1 h, a alteração do painel precisa aparecer na hora. Server Actions
 * usam `updateTag`; Route Handlers expiram a mesma tag com `revalidateTag`.
 */
type RevalidationContext = "server-action" | "route-handler";

function revalidateSharedPublicStock(
  context: RevalidationContext = "server-action",
  expireAdmin = true,
) {
  if (expireAdmin) expireAdminData();
  if (context === "route-handler") {
    revalidateTag(VEHICLES_PUBLIC_CACHE_TAG, { expire: 0 });
  } else {
    updateTag(VEHICLES_PUBLIC_CACHE_TAG);
  }
  revalidatePath("/api/estoque");
  revalidatePath("/");
  revalidatePath("/estoque");
  revalidatePath("/vendidos");
  revalidatePath("/sitemap.xml");
  revalidatePath("/llms.txt");
  revalidatePath("/llms-full.txt");
}

function revalidateSlug(vehicle: VehiclePathInput, seen: Set<string>) {
  const path = vehiclePath(vehicle);
  if (seen.has(path)) return null;
  seen.add(path);
  revalidatePath(path);
  return path;
}

type PublicStockRevalidateInput = VehiclePathInput & {
  status?: string | null;
  historical?: boolean | null;
};

/**
 * Uma unidade (criar, editar, status, venda): tag pública, home, listagem,
 * sitemap, llms e só o slug canônico daquela ficha.
 * O CSV da Meta fica no cache da CDN (s-maxage), sem revalidatePath.
 * Não chama `revalidatePath("/estoque/[id]", "page")` — isso regrava todas as fichas.
 * `previous` cobre a URL antiga quando marca/modelo/ano mudam o slug.
 */
export async function revalidatePublicStock(
  vehicle?: PublicStockRevalidateInput | string | null,
  previous?: PublicStockRevalidateInput | null,
  context: RevalidationContext = "server-action",
) {
  revalidateSharedPublicStock(context);
  const seen = new Set<string>();
  const indexNowPaths: string[] = [];
  if (previous?.id && !previous.historical && !isRepasseVehicle(previous)) {
    const prevPath = revalidateSlug(previous, seen);
    if (prevPath) indexNowPaths.push(prevPath);
  }

  if (!vehicle) return;
  if (typeof vehicle !== "string") {
    const path = revalidateSlug(vehicle, seen);
    if (path && !vehicle.historical && !isRepasseVehicle(vehicle)) {
      indexNowPaths.push(path);
    }
    if (indexNowPaths.length > 0) {
      void submitIndexNowUrls([...indexNowPaths, ...INDEXNOW_SHARED_PATHS]);
    }
    return;
  }

  const row = await prisma.vehicle.findUnique({
    where: { id: vehicle },
    select: SLUG_SELECT,
  });
  if (row && !row.historical && !isRepasseVehicle(row)) {
    const path = revalidateSlug(row, seen);
    if (path) indexNowPaths.push(path);
  }
  if (indexNowPaths.length > 0) {
    void submitIndexNowUrls([...indexNowPaths, ...INDEXNOW_SHARED_PATHS]);
  }
}

/** Vários ids conhecidos (status em lote): cada slug, sem derrubar as outras fichas. */
export async function revalidatePublicStockMany(ids: string[]) {
  revalidateSharedPublicStock();
  if (ids.length === 0) return;
  const rows = await prisma.vehicle.findMany({
    where: { id: { in: ids } },
    select: SLUG_SELECT,
  });
  const seen = new Set<string>();
  const indexNowPaths: string[] = [];
  for (const row of rows) {
    if (!row.historical && !isRepasseVehicle(row)) {
      const path = revalidateSlug(row, seen);
      if (path) indexNowPaths.push(path);
    }
  }
  if (indexNowPaths.length > 0) {
    void submitIndexNowUrls([...indexNowPaths, ...INDEXNOW_SHARED_PATHS]);
  }
}

/**
 * Limpeza que altera o HTML de muitas fichas sem uma lista fechada de slugs
 * (miniaturas em lote). Aí a invalidação de página é necessária: slug a slug
 * não alcança fichas que o lote não enumerou.
 *
 * Único ponto do repo que pode chamar `revalidatePath("/estoque/[id]", "page")`
 * (ver scripts/check-footguns.sh e ADR 0001).
 */
export function revalidateAllPublicFichas() {
  revalidateSharedPublicStock("server-action", false);
  revalidatePath("/estoque/[id]", "page");
}
