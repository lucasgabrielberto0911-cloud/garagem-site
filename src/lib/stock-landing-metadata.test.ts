import assert from "node:assert/strict";
import { test } from "node:test";
import { buildStockLandingMetadata } from "./stock-landing-metadata";
import type { VehicleCardRecord } from "./stock-query";

function vehicle(
  photos: VehicleCardRecord["photos"],
  overrides: Partial<VehicleCardRecord> = {},
): VehicleCardRecord {
  return {
    id: "carro-1",
    brand: "Honda",
    model: "Civic",
    version: "LXR 2.0",
    yearModel: 2020,
    km: 50000,
    price: 80000,
    transmission: "Automático",
    fuel: "Flex",
    status: "disponivel",
    featured: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    photos,
    ...overrides,
  };
}

const availableRow = { model: "Civic", yearModel: 2020, status: "disponivel" };

test("metadata da landing usa capa real HTTPS com dimensões no Open Graph e Twitter", () => {
  const metadata = buildStockLandingMetadata({
    kind: "marca",
    label: "Honda",
    path: "/marca/honda",
    rows: [availableRow],
    vehicles: [
      vehicle([], { id: "sem-foto" }),
      vehicle([{ url: "http://cdn.example/civic-capa.jpg" }]),
    ],
  });

  assert.deepEqual(metadata.robots, { index: true, follow: true });
  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    width: number;
    height: number;
    type: string;
    alt: string;
  }>;
  assert.equal(ogImages.length, 1);
  assert.equal(ogImages[0].url, "https://cdn.example/civic-capa.jpg");
  assert.equal(ogImages[0].width, 1200);
  assert.equal(ogImages[0].height, 800);
  assert.equal(ogImages[0].type, "image/jpeg");
  assert.match(ogImages[0].alt, /Honda Civic/);

  const twitterImages = metadata.twitter?.images as Array<{
    url: string;
    width: number;
    height: number;
    alt: string;
  }>;
  assert.equal(twitterImages.length, 1);
  assert.equal(twitterImages[0].url, "https://cdn.example/civic-capa.jpg");
  assert.equal(twitterImages[0].width, 1200);
  assert.equal(twitterImages[0].height, 800);
  assert.match(twitterImages[0].alt, /Honda Civic/);
});

test("metadata da landing sem foto mantém /og.png no Open Graph e Twitter", () => {
  const metadata = buildStockLandingMetadata({
    kind: "modelo",
    label: "Honda Civic",
    path: "/modelo/honda-civic",
    rows: [availableRow],
    vehicles: [vehicle([]), vehicle([{ url: "   " }], { id: "foto-vazia" })],
  });

  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    width: number;
    height: number;
  }>;
  assert.equal(ogImages[0].url, "/og.png");
  assert.equal(ogImages[0].width, 1200);
  assert.equal(ogImages[0].height, 630);
  assert.deepEqual(metadata.twitter?.images, ["/og.png"]);
});

test("landing só com histórico continua noIndex e não usa foto de vendido", () => {
  const metadata = buildStockLandingMetadata({
    kind: "marca",
    label: "Honda",
    path: "/marca/honda",
    rows: [{ ...availableRow, status: "vendido" }],
    vehicles: [vehicle([{ url: "https://cdn.example/vendido.jpg" }], { status: "vendido" })],
  });

  assert.deepEqual(metadata.robots, { index: false, follow: true });
  const ogImages = metadata.openGraph?.images as Array<{ url: string }>;
  assert.equal(ogImages[0].url, "/og.png");
  assert.deepEqual(metadata.twitter?.images, ["/og.png"]);
});
