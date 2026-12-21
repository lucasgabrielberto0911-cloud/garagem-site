import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PHOTO_STORAGE_ORIGIN } from "./public-photo-url";
import { sitemapVehicleImages } from "./sitemap-images";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("sitemap anuncia só a primeira foto com URL, na cópia limitada e absoluta", () => {
  const storage = `${PHOTO_STORAGE_ORIGIN}/storage/v1/object/public/veiculos/civic.webp`;
  assert.deepEqual(
    sitemapVehicleImages([
      { url: "  " },
      { url: storage },
      { url: "https://cdn.example/outra.webp" },
    ]),
    ["https://www.suagaragem.net/fotos/v1/1280-contain-q78/civic.webp"],
  );
  assert.deepEqual(sitemapVehicleImages([]), []);
  assert.deepEqual(sitemapVehicleImages([{ url: null }, { url: "" }]), []);
});

test("miniatura de card não vira a variante 1280 e URL externa permanece", () => {
  const card = `${PHOTO_STORAGE_ORIGIN}/storage/v1/object/public/veiculos/civic-card.webp`;
  assert.deepEqual(sitemapVehicleImages([{ url: card }]), [
    "https://www.suagaragem.net/fotos/v1/original/civic-card.webp",
  ]);
  assert.deepEqual(sitemapVehicleImages([{ url: "https://cdn.example/capa.webp" }]), [
    "https://cdn.example/capa.webp",
  ]);
});

test("o sitemap usa a capa e não lista a galeria inteira", () => {
  const src = readFileSync(join(srcRoot, "app/sitemap.ts"), "utf8");
  assert.match(src, /sitemapVehicleImages\(vehicle\.photos\)/);
  assert.doesNotMatch(src, /vehicle\.photos\s*\n\s*\.map/);
});
