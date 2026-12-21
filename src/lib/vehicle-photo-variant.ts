import sharp from "sharp";

/** Mesmo teto da rota pública `/fotos/v1/1280-contain-q78`. */
export const VEHICLE_VARIANT_MAX_EDGE = 1280;
export const VEHICLE_VARIANT_QUALITY = 78;
/**
 * WebP já gravado no upload cabe nesse teto. Reencodar de novo só gasta
 * CPU no primeiro acesso (LCP) e perde geração. Acima do teto de bytes,
 * a segunda passagem ainda encolhe o arquivo.
 */
export const VEHICLE_VARIANT_PASSTHROUGH_MAX_BYTES = 500 * 1024;

export function canPassthroughVehicleWebp(
  meta: {
    format?: string;
    width?: number;
    height?: number;
    orientation?: number;
    pages?: number;
  },
  byteLength: number,
) {
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  const pages = meta.pages ?? 1;
  const upright = meta.orientation == null || meta.orientation === 1;
  return (
    meta.format === "webp" &&
    upright &&
    pages <= 1 &&
    width > 0 &&
    height > 0 &&
    width <= VEHICLE_VARIANT_MAX_EDGE &&
    height <= VEHICLE_VARIANT_MAX_EDGE &&
    byteLength > 0 &&
    byteLength <= VEHICLE_VARIANT_PASSTHROUGH_MAX_BYTES
  );
}

/** Entrega o arquivo original quando ele já é a variante; senão, limita a 1280 WebP. */
export async function prepareVehiclePhotoVariant(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input, { limitInputPixels: 40_000_000, failOn: "none" }).metadata();
  if (canPassthroughVehicleWebp(meta, input.byteLength)) return input;
  return sharp(input, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({
      width: VEHICLE_VARIANT_MAX_EDGE,
      height: VEHICLE_VARIANT_MAX_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: VEHICLE_VARIANT_QUALITY })
    .toBuffer();
}
