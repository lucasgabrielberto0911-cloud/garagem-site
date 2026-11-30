import type { Metadata } from "next";
import { isPublicStockVehicle } from "@/lib/public-stock";
import { buildPageMetadata } from "@/lib/seo";
import type { VehicleCardRecord } from "@/lib/stock-query";
import { formatVehicleDisplay } from "@/lib/vehicle-display";
import { vehicleAbsolutePhotoUrl, vehicleOpenGraphImage } from "@/lib/vehicle-seo";

export type StockPageMetadataVehicle = VehicleCardRecord & {
  historical?: boolean | null;
};

type StockPageMetadataInput = {
  title: string;
  description: string;
  path?: string;
  vehicles: readonly StockPageMetadataVehicle[];
};

const PLACEHOLDER_PHOTO_PATH = "/branding/placeholder-car.png";

function resolveValidCoverUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  // Aceita apenas caminho relativo do próprio site (/...) ou URL http(s)://.
  if (!/^\/(?!\/)/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const normalized = vehicleAbsolutePhotoUrl(trimmed);
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return null;
    if (parsed.pathname === PLACEHOLDER_PHOTO_PATH) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Metadata da página `/estoque` com a capa HTTPS do primeiro veículo disponível
 * com foto válida. Sem foto válida disponível, mantém o fallback `/og.png`.
 */
export function buildStockPageMetadata({
  title,
  description,
  path = "/estoque",
  vehicles,
}: StockPageMetadataInput): Metadata {
  const metadata = buildPageMetadata({ title, description, path });

  for (const vehicle of vehicles) {
    if (!isPublicStockVehicle(vehicle)) continue;
    const coverUrl = resolveValidCoverUrl(vehicle.photos[0]?.url);
    if (!coverUrl) continue;

    const image = vehicleOpenGraphImage({
      url: coverUrl,
      alt: formatVehicleDisplay(vehicle).fullLabel,
    });
    return {
      ...metadata,
      openGraph: { ...metadata.openGraph, images: [image] },
      twitter: { ...metadata.twitter, images: [image] },
    };
  }

  return metadata;
}
