import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { PHOTO_BLOB_ORIGIN, VEHICLE_PHOTO_VARIANT } from "./public-photo-url";
import { servePublicPhoto } from "./public-photo-http";
import {
  VEHICLE_VARIANT_PASSTHROUGH_MAX_BYTES,
  canPassthroughVehicleWebp,
  prepareVehiclePhotoVariant,
} from "./vehicle-photo-variant";

test("passthrough só com WebP em pé, uma página, até 1280 px e 500 KB", () => {
  const ok = { format: "webp", width: 1280, height: 960, orientation: 1, pages: 1 };
  assert.equal(canPassthroughVehicleWebp(ok, 120_000), true);
  assert.equal(canPassthroughVehicleWebp({ ...ok, orientation: undefined }, 120_000), true);
  assert.equal(canPassthroughVehicleWebp({ ...ok, format: "jpeg" }, 120_000), false);
  assert.equal(canPassthroughVehicleWebp({ ...ok, width: 1281 }, 120_000), false);
  assert.equal(canPassthroughVehicleWebp({ ...ok, height: 0 }, 120_000), false);
  assert.equal(canPassthroughVehicleWebp({ ...ok, orientation: 6 }, 120_000), false);
  assert.equal(canPassthroughVehicleWebp({ ...ok, pages: 2 }, 120_000), false);
  assert.equal(canPassthroughVehicleWebp(ok, VEHICLE_VARIANT_PASSTHROUGH_MAX_BYTES + 1), false);
  assert.equal(canPassthroughVehicleWebp(ok, 0), false);
});

test("WebP já dentro do limite volta byte a byte; JPEG e WebP largo ainda são limitados", async () => {
  const ready = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#224466" } })
    .webp({ quality: 70 })
    .toBuffer();
  assert.ok(ready.byteLength <= VEHICLE_VARIANT_PASSTHROUGH_MAX_BYTES);
  const same = await prepareVehiclePhotoVariant(ready);
  assert.equal(same, ready);

  const wide = await sharp({ create: { width: 2000, height: 1200, channels: 3, background: "#88aa00" } })
    .webp()
    .toBuffer();
  const limited = await prepareVehiclePhotoVariant(wide);
  const meta = await sharp(limited).metadata();
  assert.equal(meta.format, "webp");
  assert.ok(meta.width! <= 1280);
  assert.ok(meta.height! <= 1280);
  assert.equal(limited.equals(wide), false);

  const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#cc0000" } })
    .jpeg()
    .toBuffer();
  const fromJpeg = await prepareVehiclePhotoVariant(jpeg);
  assert.equal((await sharp(fromJpeg).metadata()).format, "webp");
  assert.equal(fromJpeg.equals(jpeg), false);
});

test("a rota 1280 devolve o WebP pronto sem reencodar", async () => {
  const ready = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#102030" } })
    .webp({ quality: 68 })
    .toBuffer();
  const response = await servePublicPhoto(
    new Request(`https://www.suagaragem.net/fotos/v1/${VEHICLE_PHOTO_VARIANT}/blob/pronto.webp`),
    ["v1", VEHICLE_PHOTO_VARIANT, "blob", "pronto.webp"],
    async (url) => {
      assert.equal(url, `${PHOTO_BLOB_ORIGIN}/pronto.webp`);
      return new Response(new Uint8Array(ready), { headers: { "Content-Type": "image/webp" } });
    },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(ready));
});
