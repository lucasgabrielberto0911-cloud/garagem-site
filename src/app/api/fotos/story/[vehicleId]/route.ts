import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  loadArchiveOriginal,
  vehiclePhotoStoragePath,
} from "@/lib/photo-archive-download";
import { prisma } from "@/lib/prisma";
import { NON_REPASSE_PUBLIC_VEHICLE_WHERE } from "@/lib/public-stock";
import { isPublicPhotoSource } from "@/lib/public-photo-source";
import { extractVehicleIdFromParam } from "@/lib/vehicle-slug";

export const runtime = "nodejs";
export const maxDuration = 30;

const noStoreHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

/**
 * Entrega same-origin da foto do veículo para o Kit de Divulgação no painel
 * admin (próprios e consignados), evitando erro de CORS / canvas contaminado.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ vehicleId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      { error: "Não autorizado." },
      { status: 401, headers: noStoreHeaders },
    );
  }

  const { vehicleId: rawParam } = await context.params;
  const vehicleId = extractVehicleIdFromParam(rawParam);
  if (!vehicleId) {
    return NextResponse.json(
      { error: "Veículo não encontrado." },
      { status: 404, headers: noStoreHeaders },
    );
  }

  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, ...NON_REPASSE_PUBLIC_VEHICLE_WHERE },
    select: {
      photos: {
        orderBy: { order: "asc" },
        select: { id: true, url: true, thumbnailUrl: true },
      },
    },
  });

  if (!vehicle) {
    return NextResponse.json(
      { error: "Veículo não encontrado." },
      { status: 404, headers: noStoreHeaders },
    );
  }

  const searchParams = new URL(request.url).searchParams;
  if (searchParams.get("list") === "1") {
    return NextResponse.json(
      { photos: vehicle.photos },
      { status: 200, headers: noStoreHeaders },
    );
  }

  const requestedUrl = searchParams.get("url")?.trim() ?? "";
  const isProbe = searchParams.get("probe") === "1";
  let targetUrl = "";
  let matchedPhoto: (typeof vehicle.photos)[number] | undefined;

  if (requestedUrl) {
    matchedPhoto = vehicle.photos.find((photo) => photo.url === requestedUrl);
    const allowedFromAcervo =
      isPublicPhotoSource(requestedUrl) ||
      Boolean(vehiclePhotoStoragePath(requestedUrl));
    if (!matchedPhoto && !allowedFromAcervo) {
      return NextResponse.json(
        { error: "Foto inválida para este anúncio." },
        { status: 400, headers: noStoreHeaders },
      );
    }
    targetUrl = requestedUrl;
  } else {
    matchedPhoto = vehicle.photos[0];
    targetUrl = matchedPhoto?.url ?? "";
  }

  if (!targetUrl) {
    return NextResponse.json(
      { error: "Anúncio sem foto cadastrada." },
      { status: 404, headers: noStoreHeaders },
    );
  }

  // Em ?probe=1 (triagem automática de interior / miniaturas), prefere a
  // thumbnail armazenada no R2/Storage para evitar baixar o arquivo completo.
  let loadUrl = targetUrl;
  if (isProbe && matchedPhoto?.thumbnailUrl) {
    const thumb = matchedPhoto.thumbnailUrl.trim();
    const isInternalApi = thumb.startsWith("/api/");
    if (
      thumb &&
      !isInternalApi &&
      (isPublicPhotoSource(thumb) || Boolean(vehiclePhotoStoragePath(thumb)))
    ) {
      loadUrl = thumb;
    }
  }

  const file = await loadArchiveOriginal(loadUrl, "admin");
  if (!file) {
    return NextResponse.json(
      { error: "Não foi possível carregar a foto." },
      { status: 502, headers: noStoreHeaders },
    );
  }

  let outputBytes: Uint8Array = file.bytes;
  let outputContentType = file.contentType;

  // Se ?probe=1 ainda vier pesado (ex.: anúncio sem thumbnail dedicada no bucket),
  // reduz em memória para WebP <= 480px sem alterar o render final full-res.
  if (isProbe && outputBytes.byteLength > 80_000) {
    try {
      const { default: sharp } = await import("sharp");
      const resized = await sharp(Buffer.from(outputBytes), {
        failOn: "none",
        limitInputPixels: 40_000_000,
      })
        .rotate()
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 72 })
        .toBuffer();
      if (resized.byteLength > 0 && resized.byteLength < outputBytes.byteLength) {
        outputBytes = new Uint8Array(resized);
        outputContentType = "image/webp";
      }
    } catch {
      // Fallback seguro: entrega os bytes originais caso não seja possível redimensionar
    }
  }

  return new NextResponse(Buffer.from(outputBytes), {
    status: 200,
    headers: {
      "Content-Type": outputContentType,
      "Content-Disposition": "inline",
      "Cache-Control": isProbe
        ? "private, max-age=1800"
        : "private, max-age=300",
      "Content-Length": String(outputBytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      ...(isProbe ? { "X-Promo-Probe": "1" } : {}),
    },
  });
}
