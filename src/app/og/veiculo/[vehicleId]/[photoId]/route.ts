import { NextResponse } from "next/server";
import { e2ePhotoFixture } from "@/lib/e2e-photo-fixture";
import { parseOgPhotoId } from "@/lib/photo-archive";
import { loadVehicleOgJpeg } from "@/lib/photo-archive-download";
import { prisma } from "@/lib/prisma";
import { isPublicPhotoSource } from "@/lib/public-photo-source";
import { NON_REPASSE_PUBLIC_VEHICLE_WHERE } from "@/lib/public-stock";
import { extractVehicleIdFromParam } from "@/lib/vehicle-slug";

export const runtime = "nodejs";
// Conversão sob demanda para JPEG cacheada na CDN da Vercel (s-maxage), sem consumir ISR Writes.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const noCache = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/**
 * Preview Open Graph / WhatsApp em JPEG baseline 1200x630 (<= 150 KB).
 * Fica fora de `/api` para que crawlers gerais não esbarrem em `Disallow: /api`.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ vehicleId: string; photoId: string }> },
) {
  const { vehicleId: vehicleParam, photoId: rawPhotoId } = await context.params;
  const vehicleId = extractVehicleIdFromParam(vehicleParam);
  const photoId = parseOgPhotoId(rawPhotoId);
  if (!vehicleId || !photoId) {
    return NextResponse.json({ error: "Foto não encontrada." }, { status: 404, headers: noCache });
  }

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, ...NON_REPASSE_PUBLIC_VEHICLE_WHERE },
    select: {
      photos: {
        where: { id: photoId },
        select: { url: true },
        take: 1,
      },
    },
  });
  const photo = vehicle?.photos[0];
  if (!photo) {
    return NextResponse.json({ error: "Foto não encontrada." }, { status: 404, headers: noCache });
  }

  const fixture = await e2ePhotoFixture();
  if (!fixture && !isPublicPhotoSource(photo.url)) {
    return NextResponse.json({ error: "Foto não encontrada." }, { status: 404, headers: noCache });
  }

  const bytes = await loadVehicleOgJpeg(photo.url);
  if (!bytes) {
    return NextResponse.json(
      { error: "Não foi possível preparar o preview." },
      { status: 502, headers: noCache },
    );
  }

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800",
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
    },
  });
}
