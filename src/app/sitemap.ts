import { unstable_cache } from "next/cache";
import { cache } from "react";
import { getStockLandingHistory } from "@/lib/stock-landing-data";
import { stockLandingLinks } from "@/lib/stock-landings";
import { BUYING_GUIDES } from "@/lib/buying-guides";
import { SEO_GUIDES } from "@/lib/seo-guides";
import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { sitemapVehicleImages } from "@/lib/sitemap-images";
import { isMissingColumnError } from "@/lib/prisma-errors";
import {
  CITIES_DIRECTORY_PATH,
  SERVICE_CITIES,
  absoluteUrl,
} from "@/lib/seo";
import { vehiclePath } from "@/lib/vehicle-slug";
import { VEHICLES_PUBLIC_CACHE_TAG } from "@/lib/vehicles";

// Next.js 16.4 + Vercel adapter emite `/sitemap.xml` prerenderizado como STATIC_FILE
// congelado no build (vercel/next.js#99055), ignorando `revalidatePath` e `updateTag`.
// Com `force-dynamic`, a rota vira Function (0 ISR Writes) e os dados seguem em
// `unstable_cache` (1 h + tag `vehicles-public`), atualizando na hora ao salvar/excluir.
export const dynamic = "force-dynamic";

const STOCK_DRIVEN_STATIC_PATHS = new Set<string>([
  "/",
  "/estoque",
  "/modelos",
  "/seminovos",
  ...SERVICE_CITIES.map((city) => `/seminovos/${city.slug}`),
]);

const STATIC_ROUTES: {
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}[] = [
  { path: "/modelos", changeFrequency: "weekly", priority: 0.7 },
  ...SEO_GUIDES.map(guide => ({ path: `/guia/${guide.slug}`, changeFrequency: "monthly" as const, priority: 0.6 })),
  { path: "/guias", changeFrequency: "monthly", priority: 0.5 },
  ...BUYING_GUIDES.map(guide => ({ path: `/guias/${guide.slug}`, changeFrequency: "monthly" as const, priority: 0.5 })),
  { path: "/", changeFrequency: "daily", priority: 1 },
  { path: "/estoque", changeFrequency: "daily", priority: 0.9 },
  { path: "/pedido", changeFrequency: "monthly", priority: 0.4 },
  { path: "/vender", changeFrequency: "monthly", priority: 0.8 },
  { path: "/troca", changeFrequency: "monthly", priority: 0.75 },
  { path: "/como-funciona", changeFrequency: "monthly", priority: 0.6 },
  { path: "/financiamento", changeFrequency: "monthly", priority: 0.7 },
  { path: "/vendidos", changeFrequency: "weekly", priority: 0.6 },
  { path: "/sobre", changeFrequency: "yearly", priority: 0.5 },
  { path: "/contato", changeFrequency: "yearly", priority: 0.6 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.5 },
  { path: "/links", changeFrequency: "monthly", priority: 0.3 },
  { path: "/privacidade", changeFrequency: "yearly", priority: 0.3 },
  { path: "/seminovos", changeFrequency: "weekly", priority: 0.75 },
  { path: CITIES_DIRECTORY_PATH, changeFrequency: "monthly", priority: 0.65 },
  ...SERVICE_CITIES.map((city) => ({
    path: `/seminovos/${city.slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  })),
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let vehicles: {
    id: string;
    brand: string;
    model: string;
    version: string | null;
    yearModel: number;
    updatedAt: Date | string;
    photos: { url: string }[];
  }[] = [];
  try {
    vehicles = await getCachedPublicSitemapVehicles();
  } catch (error) {
    console.error("[sitemap] falha ao listar veículos:", error);
  }

  let landings: ReturnType<typeof stockLandingLinks> = [];
  try { // Só marca/modelo com veículo disponível: sem estoque a página é noindex e fica fora.
    landings = stockLandingLinks((await getStockLandingHistory()).filter(row => row.status === "disponivel")); }
  catch (error) { console.error("[sitemap] falha ao listar marcas e modelos:", error); }

  const latestStockDate = resolveLatestStockDate(vehicles, landings);

  return [
    ...STATIC_ROUTES.map((route) => ({
      url: absoluteUrl(route.path),
      ...(latestStockDate && STOCK_DRIVEN_STATIC_PATHS.has(route.path)
        ? { lastModified: latestStockDate }
        : {}),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    })),
    ...landings.map((link) => ({
      url: absoluteUrl(link.path),
      ...(link.lastModified ? { lastModified: link.lastModified } : {}),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...vehicles.map((vehicle) => {
      const images = sitemapVehicleImages(vehicle.photos);
      return {
        url: absoluteUrl(vehiclePath(vehicle)),
        lastModified: new Date(vehicle.updatedAt),
        changeFrequency: "weekly" as const,
        priority: 0.7,
        ...(images.length > 0 ? { images } : {}),
      };
    }),
  ];
}

function resolveLatestStockDate(
  vehicles: { updatedAt: Date | string }[],
  landings: { lastModified?: Date }[],
): Date | undefined {
  let latest: Date | undefined;
  for (const vehicle of vehicles) {
    const date = new Date(vehicle.updatedAt);
    if (!Number.isNaN(date.getTime()) && (!latest || date > latest)) {
      latest = date;
    }
  }
  for (const landing of landings) {
    if (landing.lastModified && (!latest || landing.lastModified > latest)) {
      latest = landing.lastModified;
    }
  }
  return latest;
}

const getCachedPublicSitemapVehicles = cache(
  unstable_cache(loadPublicSitemapVehicles, ["public-sitemap-vehicles-v1"], {
    revalidate: 3600,
    tags: [VEHICLES_PUBLIC_CACHE_TAG],
  }),
);

async function loadPublicSitemapVehicles() {
  const select = {
    id: true,
    brand: true,
    model: true,
    version: true,
    yearModel: true,
    updatedAt: true,
    photos: { select: { url: true }, orderBy: { order: "asc" as const } },
  } as const;

  // Fichas indexáveis: disponíveis + reservados (vendidos usam noindex e ficam fora).
  const where = { historical: false, status: { in: ["disponivel", "reservado"] } };

  try {
    return await prisma.vehicle.findMany({
      where,
      select,
      orderBy: { updatedAt: "desc" },
    });
  } catch (error) {
    if (!isMissingColumnError(error, "historical")) throw error;
    return prisma.vehicle.findMany({
      where: { status: { in: ["disponivel", "reservado"] } },
      select,
      orderBy: { updatedAt: "desc" },
    });
  }
}
