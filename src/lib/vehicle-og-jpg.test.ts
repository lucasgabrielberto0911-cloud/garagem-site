import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { GET } from "../app/og/veiculo/[vehicleId]/[photoId]/route";
import {
  VEHICLE_OG_HEIGHT,
  VEHICLE_OG_MAX_BYTES,
  VEHICLE_OG_WIDTH,
  parseOgPhotoId,
  vehicleOgPhotoPath,
} from "./photo-archive";
import { toVehicleOgJpeg } from "./photo-jpeg";
import { prisma } from "./prisma";
import { NON_REPASSE_PUBLIC_VEHICLE_WHERE } from "./public-stock";

const vehicleId = "cmtvehog00000000000000001";
const photoId = "cmtphotoog000000000000001";
const r2Url = "https://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/civic-2016-g800.webp";
const storageUrl =
  "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/civic.webp";

function makeContext(vId: string, pId: string) {
  return { params: Promise.resolve({ vehicleId: vId, photoId: pId }) };
}

test("helpers puros validam photoId e montam path /og/veiculo fora de /api", () => {
  assert.equal(parseOgPhotoId(photoId), photoId);
  assert.equal(parseOgPhotoId(`${photoId}.jpg`), photoId);
  assert.equal(parseOgPhotoId(`${photoId}.jpeg`), photoId);
  assert.equal(parseOgPhotoId("curto.jpg"), null);
  assert.equal(parseOgPhotoId(`${photoId}.png`), null);
  assert.equal(parseOgPhotoId("../etc/passwd"), null);
  assert.equal(
    vehicleOgPhotoPath(vehicleId, photoId),
    `/og/veiculo/${vehicleId}/${photoId}.jpg`,
  );
});

test("toVehicleOgJpeg gera JPEG baseline 1200x630 <= 150 KB para paisagem, -g800, retrato, PNG alpha e ruído", async () => {
  const cases = [
    {
      name: "paisagem 4:3",
      buffer: await sharp({
        create: { width: 1600, height: 1200, channels: 3, background: "#c91418" },
      })
        .webp()
        .toBuffer(),
    },
    {
      name: "webp g800",
      buffer: await sharp({
        create: { width: 800, height: 600, channels: 3, background: "#1f2937" },
      })
        .webp()
        .toBuffer(),
    },
    {
      name: "retrato",
      buffer: await sharp({
        create: { width: 900, height: 1600, channels: 3, background: "#2563eb" },
      })
        .webp()
        .toBuffer(),
    },
    {
      name: "png com alpha",
      buffer: await sharp({
        create: {
          width: 640,
          height: 480,
          channels: 4,
          background: { r: 232, g: 24, b: 28, alpha: 0.4 },
        },
      })
        .png()
        .toBuffer(),
    },
    {
      name: "ruído pesado",
      buffer: await sharp(randomBytes(1600 * 1000 * 3), {
        raw: { width: 1600, height: 1000, channels: 3 },
      })
        .webp({ quality: 80 })
        .toBuffer(),
    },
  ];

  for (const item of cases) {
    const out = await toVehicleOgJpeg(new Uint8Array(item.buffer));
    assert.equal(out[0], 0xff, item.name);
    assert.equal(out[1], 0xd8, item.name);
    assert.equal(out[2], 0xff, item.name);
    assert.ok(
      out.byteLength <= VEHICLE_OG_MAX_BYTES,
      `${item.name}: ${out.byteLength} > ${VEHICLE_OG_MAX_BYTES}`,
    );
    const meta = await sharp(Buffer.from(out)).metadata();
    assert.equal(meta.format, "jpeg", item.name);
    assert.equal(meta.width, VEHICLE_OG_WIDTH, item.name);
    assert.equal(meta.height, VEHICLE_OG_HEIGHT, item.name);
    assert.equal(meta.hasAlpha, false, item.name);
    assert.equal(meta.isProgressive, false, item.name);
  }
});

test("rota /og/veiculo aceita .jpg e sem extensão, usa lista não-repasse e cacheia na CDN", async () => {
  const originalFind = prisma.vehicle.findFirst;
  const originalFetch = globalThis.fetch;
  const prevFlag = process.env.E2E_TEST;
  delete process.env.E2E_TEST;

  try {
    const webp = await sharp({
      create: { width: 800, height: 600, channels: 3, background: "#0d0d0f" },
    })
      .webp()
      .toBuffer();

    prisma.vehicle.findFirst = (async (args?: Prisma.VehicleFindFirstArgs) => {
      assert.deepEqual(args?.where, {
        id: vehicleId,
        ...NON_REPASSE_PUBLIC_VEHICLE_WHERE,
      });
      assert.deepEqual(args?.select?.photos, {
        where: { id: photoId },
        select: { url: true },
        take: 1,
      });
      return { photos: [{ url: r2Url }] };
    }) as unknown as typeof originalFind;

    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), r2Url);
      assert.equal(options?.redirect, "error");
      return new Response(new Uint8Array(webp), {
        headers: { "Content-Type": "image/webp" },
      });
    };

    for (const rawPhotoId of [`${photoId}.jpg`, photoId]) {
      const response = await GET(
        new Request(`https://site.test/og/veiculo/${vehicleId}/${rawPhotoId}`),
        makeContext(vehicleId, rawPhotoId),
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "image/jpeg");
      assert.equal(response.headers.get("content-disposition"), "inline");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.match(response.headers.get("cache-control") ?? "", /s-maxage=2592000/);
      const output = Buffer.from(await response.arrayBuffer());
      assert.equal(response.headers.get("content-length"), String(output.byteLength));
      assert.ok(output.byteLength <= VEHICLE_OG_MAX_BYTES);
      const meta = await sharp(output).metadata();
      assert.equal(meta.format, "jpeg");
      assert.equal(meta.width, VEHICLE_OG_WIDTH);
      assert.equal(meta.height, VEHICLE_OG_HEIGHT);
      assert.equal(meta.isProgressive, false);
    }
  } finally {
    prisma.vehicle.findFirst = originalFind;
    globalThis.fetch = originalFetch;
    if (prevFlag === undefined) delete process.env.E2E_TEST;
    else process.env.E2E_TEST = prevFlag;
  }
});

test("rota /og/veiculo rejeita ids inválidos, foto ausente e URLs externas com 404 no-store", async () => {
  const originalFind = prisma.vehicle.findFirst;
  const originalFetch = globalThis.fetch;
  const prevFlag = process.env.E2E_TEST;
  delete process.env.E2E_TEST;

  try {
    globalThis.fetch = async () =>
      assert.fail("Origem inválida não pode gerar download");

    const invalidIdRes = await GET(
      new Request("https://site.test/og/veiculo/invalido/curto.jpg"),
      makeContext("invalido", "curto.jpg"),
    );
    assert.equal(invalidIdRes.status, 404);
    assert.equal(invalidIdRes.headers.get("cache-control"), "no-store");

    prisma.vehicle.findFirst = (async () => null) as unknown as typeof originalFind;
    const missingRes = await GET(
      new Request(`https://site.test/og/veiculo/${vehicleId}/${photoId}.jpg`),
      makeContext(vehicleId, `${photoId}.jpg`),
    );
    assert.equal(missingRes.status, 404);
    assert.equal(missingRes.headers.get("cache-control"), "no-store");

    for (const badUrl of [
      `${r2Url}?token=1`,
      "https://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev.evil.com/foto.webp",
      "http://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/foto.webp",
      "https://user:pass@pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/foto.webp",
      storageUrl,
    ]) {
      prisma.vehicle.findFirst = (async () => ({
        photos: [{ url: badUrl }],
      })) as unknown as typeof originalFind;
      const res = await GET(
        new Request(`https://site.test/og/veiculo/${vehicleId}/${photoId}.jpg`),
        makeContext(vehicleId, `${photoId}.jpg`),
      );
      assert.equal(res.status, 404, badUrl);
      assert.equal(res.headers.get("cache-control"), "no-store", badUrl);
    }
  } finally {
    prisma.vehicle.findFirst = originalFind;
    globalThis.fetch = originalFetch;
    if (prevFlag === undefined) delete process.env.E2E_TEST;
    else process.env.E2E_TEST = prevFlag;
  }
});

test("rota /og/veiculo usa fixture local em E2E sem fetch e responde 502 sem segunda busca quando R2 falha", async () => {
  const originalFind = prisma.vehicle.findFirst;
  const originalFetch = globalThis.fetch;
  const prev = {
    flag: process.env.E2E_TEST,
    db: process.env.DATABASE_URL,
    r2: process.env.R2_ACCOUNT_ID,
  };

  try {
    process.env.E2E_TEST = "1";
    process.env.DATABASE_URL = "postgresql://local:local@127.0.0.1:5432/garagem_e2e";
    prisma.vehicle.findFirst = (async () => ({
      photos: [{ url: storageUrl }],
    })) as unknown as typeof originalFind;
    globalThis.fetch = async () =>
      assert.fail("E2E não pode baixar fotos reais");

    const e2eRes = await GET(
      new Request(`https://site.test/og/veiculo/${vehicleId}/${photoId}.jpg`),
      makeContext(vehicleId, `${photoId}.jpg`),
    );
    assert.equal(e2eRes.status, 200);
    assert.equal(e2eRes.headers.get("content-type"), "image/jpeg");
    const e2eMeta = await sharp(Buffer.from(await e2eRes.arrayBuffer())).metadata();
    assert.equal(e2eMeta.width, VEHICLE_OG_WIDTH);
    assert.equal(e2eMeta.height, VEHICLE_OG_HEIGHT);

    delete process.env.E2E_TEST;
    delete process.env.R2_ACCOUNT_ID;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(null, { status: 503 });
    };
    prisma.vehicle.findFirst = (async () => ({
      photos: [{ url: r2Url }],
    })) as unknown as typeof originalFind;
    const failRes = await GET(
      new Request(`https://site.test/og/veiculo/${vehicleId}/${photoId}.jpg`),
      makeContext(vehicleId, `${photoId}.jpg`),
    );
    assert.equal(failRes.status, 502);
    assert.equal(failRes.headers.get("cache-control"), "no-store");
    assert.equal(calls, 1);
  } finally {
    prisma.vehicle.findFirst = originalFind;
    globalThis.fetch = originalFetch;
    if (prev.flag === undefined) delete process.env.E2E_TEST;
    else process.env.E2E_TEST = prev.flag;
    if (prev.db === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prev.db;
    if (prev.r2 === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = prev.r2;
  }
});

test("apple-touch-icon.png e favicon.png são PNGs 512x512 nítidos com fundo #0D0D0F", async () => {
  for (const file of ["public/apple-touch-icon.png", "public/favicon.png"]) {
    const meta = await sharp(file).metadata();
    assert.equal(meta.format, "png", file);
    assert.equal(meta.width, 512, file);
    assert.equal(meta.height, 512, file);
    const { data } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([data[0], data[1], data[2], data[3]], [13, 13, 15, 255], file);
  }
  const manifest = readFileSync("src/app/manifest.ts", "utf8");
  assert.match(manifest, /src:\s*"\/apple-touch-icon\.png"[\s\S]*?sizes:\s*"512x512"/);
});
