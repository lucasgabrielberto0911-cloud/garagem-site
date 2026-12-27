import sharp from "sharp";
import {
  VEHICLE_OG_HEIGHT,
  VEHICLE_OG_MAX_BYTES,
  VEHICLE_OG_WIDTH,
} from "@/lib/photo-archive";
import { ADMIN_JPEG_QUALITY } from "@/lib/photo-master";

/**
 * JPEG da galeria (foto já ≤1280). A página pública continua em WebP.
 * Download de foto fica só no painel admin.
 */
export const DOWNLOAD_JPEG_QUALITY = 90;

export { ADMIN_JPEG_QUALITY };

function isJpeg(bytes: Uint8Array) {
  return (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

/**
 * Converte para JPEG sem reduzir pixels.
 * JPEG que já está guardado passa direto, sem reencode.
 */
export async function toDownloadJpeg(
  bytes: Uint8Array,
  quality = DOWNLOAD_JPEG_QUALITY,
): Promise<Uint8Array> {
  if (isJpeg(bytes)) return bytes;

  const encoded = await sharp(Buffer.from(bytes), { failOn: "none" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();

  return new Uint8Array(encoded);
}

/** Master privado: pixels de entrada inteiros, JPEG 93. Sem URL pública. */
export async function encodeMasterJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  const encoded = await sharp(Buffer.from(bytes), { failOn: "none" })
    .rotate()
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: ADMIN_JPEG_QUALITY, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(encoded);
}

/** Catálogo público: inclusive JPEG legado da câmera fica limitado a 1280 px. */
export async function toCatalogJpeg(bytes: Uint8Array, quality = 80): Promise<Uint8Array> {
  return new Uint8Array(await sharp(Buffer.from(bytes), { limitInputPixels: 40_000_000 })
    .rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true }).toBuffer());
}

/**
 * OG JPEG 1200x630 baseline (<= 150 KB) para preview de links no WhatsApp/Open Graph.
 * Retrato usa fundo desfocado escuro para não cortar teto/rodas do veículo.
 */
export async function toVehicleOgJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  const rotated = await sharp(Buffer.from(bytes), {
    limitInputPixels: 40_000_000,
    failOn: "none",
  })
    .rotate()
    .toBuffer({ resolveWithObject: true });

  const { width = 0, height = 0 } = rotated.info;
  let rawCanvas: { data: Buffer; info: { width: number; height: number; channels: 1 | 2 | 3 | 4 } };

  if (height > width) {
    const bg = await sharp(rotated.data)
      .resize(VEHICLE_OG_WIDTH, VEHICLE_OG_HEIGHT, { fit: "cover", position: "centre" })
      .blur(24)
      .modulate({ brightness: 0.45 })
      .flatten({ background: "#0d0d0f" })
      .toBuffer();
    const fg = await sharp(rotated.data)
      .resize(VEHICLE_OG_WIDTH, VEHICLE_OG_HEIGHT, { fit: "inside" })
      .toBuffer();
    rawCanvas = await sharp(bg)
      .composite([{ input: fg, gravity: "centre" }])
      .flatten({ background: "#0d0d0f" })
      .raw()
      .toBuffer({ resolveWithObject: true });
  } else {
    rawCanvas = await sharp(rotated.data)
      .resize(VEHICLE_OG_WIDTH, VEHICLE_OG_HEIGHT, { fit: "cover", position: "centre" })
      .flatten({ background: "#0d0d0f" })
      .raw()
      .toBuffer({ resolveWithObject: true });
  }

  const qualities = [82, 74, 66, 58, 50, 42, 34, 26, 20];
  let last: Buffer = Buffer.alloc(0);
  for (const quality of qualities) {
    last = await sharp(rawCanvas.data, {
      raw: {
        width: rawCanvas.info.width,
        height: rawCanvas.info.height,
        channels: rawCanvas.info.channels,
      },
    })
      .jpeg({
        quality,
        mozjpeg: false,
        optimiseCoding: true,
        progressive: false,
        chromaSubsampling: "4:2:0",
      })
      .toBuffer();
    if (last.byteLength <= VEHICLE_OG_MAX_BYTES) {
      return new Uint8Array(last);
    }
  }
  return new Uint8Array(last);
}
