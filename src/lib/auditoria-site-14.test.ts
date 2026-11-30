import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

test("VehicleCard não aplica aria-label no link principal e mantém alt vazio na foto", () => {
  const vehicleCardSrc = readSrc("components/site/VehicleCard.tsx");
  const stockLinkBlock = vehicleCardSrc.slice(
    vehicleCardSrc.indexOf("<StockVehicleLink"),
    vehicleCardSrc.indexOf("<div className=\"listing-card-photo"),
  );
  assert.doesNotMatch(stockLinkBlock, /aria-label=/);
  assert.match(vehicleCardSrc, /<VehicleImage[\s\S]*?alt=""/);
});

test("coração de favoritar do card fica fora da foto, na linha da marca do subgrid, com alvo 44×44", () => {
  const vehicleCardSrc = readSrc("components/site/VehicleCard.tsx");
  const favoriteBtnSrc = readSrc("components/site/FavoriteButton.tsx");
  const css = readSrc("app/globals.css");

  const photoBlock = vehicleCardSrc.slice(
    vehicleCardSrc.indexOf("<div className=\"listing-card-photo"),
    vehicleCardSrc.indexOf("<div className=\"listing-card-name"),
  );
  assert.doesNotMatch(photoBlock, /FavoriteButton|vehicle-card-favorite/);
  assert.doesNotMatch(vehicleCardSrc, /vehicle-card-favorite--label|showLabel/);

  // Alvo 44×44 (h-11 w-11), touch-manipulation e foco visível sem círculo pesado sobre foto.
  assert.match(favoriteBtnSrc, /h-11 w-11/);
  assert.match(favoriteBtnSrc, /touch-manipulation/);
  assert.match(favoriteBtnSrc, /focus-visible:ring-2/);
  assert.doesNotMatch(favoriteBtnSrc, /h-10 w-10/);

  // Subgrid explícito mantém o favorito em grid-row: 2 (linha da marca), sem position: absolute.
  assert.match(css, /\.listing-card \.listing-card-main\s*\{[\s\S]*?grid-column:\s*1;[\s\S]*?grid-row:\s*1 \/ span 7;/);
  assert.match(css, /\.listing-card \.listing-card-interest\s*\{[\s\S]*?grid-column:\s*1;[\s\S]*?grid-row:\s*8;/);
  const favCss = css.match(/\.vehicle-card-favorite\s*\{([\s\S]*?)\}/)?.[1] ?? "";
  assert.match(favCss, /grid-column:\s*1/);
  assert.match(favCss, /grid-row:\s*2/);
  assert.doesNotMatch(favCss, /position:\s*absolute/);
});
