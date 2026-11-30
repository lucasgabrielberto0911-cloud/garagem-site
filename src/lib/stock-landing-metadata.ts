import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { stockLandingCopy } from "@/lib/stock-landings";
import type { VehicleCardRecord } from "@/lib/stock-query";
import { formatVehicleDisplay } from "@/lib/vehicle-display";
import { vehicleAbsolutePhotoUrl, vehicleOpenGraphImage } from "@/lib/vehicle-seo";

type StockLandingMetadataInput = {
  kind: "marca" | "modelo";
  label: string;
  path: string;
  rows: { model: string; yearModel: number; status: string }[];
  vehicles: VehicleCardRecord[];
};

/** Metadata da landing com a primeira capa real disponível, sem usar alternativas ou vendidos. */
export function buildStockLandingMetadata({
  kind,
  label,
  path,
  rows,
  vehicles,
}: StockLandingMetadataInput): Metadata {
  const copy = stockLandingCopy(kind, label, rows);
  const hasAvailable = rows.some(row => row.status === "disponivel");
  const metadata = buildPageMetadata({
    title: `${label} seminovo em Linhares/ES | Garagem`,
    description: `${copy.description} Confira ano, km e preço nas fichas.`,
    path,
    // Sem veículo disponível a página é fraca (só histórico): fora do índice.
    noIndex: !hasAvailable,
  });
  if (!hasAvailable) return metadata;

  const coverVehicle = vehicles.find(vehicle =>
    vehicle.status === "disponivel" && vehicle.photos[0]?.url?.trim(),
  );
  const rawCover = coverVehicle?.photos[0]?.url?.trim();
  if (!coverVehicle || !rawCover) return metadata;

  const image = vehicleOpenGraphImage({
    url: vehicleAbsolutePhotoUrl(rawCover),
    alt: formatVehicleDisplay(coverVehicle).fullLabel,
  });
  return {
    ...metadata,
    openGraph: { ...metadata.openGraph, images: [image] },
    twitter: { ...metadata.twitter, images: [image] },
  };
}
