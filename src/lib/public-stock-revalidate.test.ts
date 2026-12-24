import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";

const readSrc = (path: string) => readFileSync(join(process.cwd(), "src", path), "utf8");

test("páginas públicas de estoque usam TTL de 1 h (a invalidação vem do painel)", () => {
  for (const file of [
    "app/(catalog)/page.tsx",
    "app/(catalog)/estoque/page.tsx",
    "app/(vehicle)/estoque/[id]/page.tsx",
    "app/(catalog)/marca/[slug]/page.tsx",
    "app/(catalog)/modelo/[slug]/page.tsx",
    "app/(site)/modelos/page.tsx",
    "app/(site)/seminovos/page.tsx",
    "app/(site)/seminovos/[cidade]/page.tsx",
    "app/(site)/guias/page.tsx",
    "app/(site)/guias/[slug]/page.tsx",
    "app/(site)/faq/page.tsx",
    "app/(site)/sobre/page.tsx",
    "app/(site)/contato/page.tsx",
    "app/(site)/vender/page.tsx",
  ]) {
    assert.match(readSrc(file), /export const revalidate = 3600;/, file);
  }
  assert.match(readSrc("lib/vehicles.ts"), /PUBLIC_CACHE[^]*?revalidate: 3600/);
  assert.match(readSrc("lib/vehicles.ts"), /TESTIMONIALS_CACHE[^]*?revalidate: 3600/);
  assert.match(readSrc("lib/stock-landing-data.ts"), /revalidate: 3600,\s*tags:\s*\[VEHICLES_PUBLIC_CACHE_TAG\]/);
  assert.doesNotMatch(readSrc("lib/stock-landing-data.ts"), /catch\s*\(/);
  assert.match(readSrc("app/sitemap.ts"), /export const dynamic = "force-dynamic";/);
  assert.doesNotMatch(readSrc("app/sitemap.ts"), /export const revalidate =/);
  assert.match(readSrc("app/sitemap.ts"), /unstable_cache\(loadPublicSitemapVehicles[^]*?revalidate: 3600,\s*tags:\s*\[VEHICLES_PUBLIC_CACHE_TAG\]/);
  assert.match(readSrc("app/llms.txt/route.ts"), /export const revalidate = 3600;/);
  assert.match(readSrc("app/llms-full.txt/route.ts"), /export const revalidate = 3600;/);
  assert.match(readSrc("lib/llms-data.ts"), /unstable_cache\(loadLlmsAvailableVehicles[^]*?revalidate: 3600,\s*tags:\s*\[VEHICLES_PUBLIC_CACHE_TAG\]/);
});

test("revalidatePublicStock expira a tag na hora e só a ficha daquele veículo", () => {
  const source = readSrc("lib/public-stock-revalidate.ts");
  assert.match(source, /updateTag\(VEHICLES_PUBLIC_CACHE_TAG\)/);
  assert.match(source, /revalidateTag\(VEHICLES_PUBLIC_CACHE_TAG, \{ expire: 0 \}\)/);
  assert.match(source, /revalidatePath\("\/sitemap\.xml"\)/);
  assert.match(source, /revalidatePath\("\/llms\.txt"\)/);
  assert.match(source, /revalidatePath\("\/llms-full\.txt"\)/);
  // O único revalidatePath de ficha em lote fica em revalidateAllPublicFichas.
  assert.equal(source.match(/^\s+revalidatePath\("\/estoque\/\[id\]"/gm)?.length, 1);
  assert.match(source, /function revalidateAllPublicFichas[^]*revalidatePath\("\/estoque\/\[id\]", "page"\)/);
});

test("revalidatePublicStock usa a API de cache adequada ao contexto", () => {
  for (const file of [
    "app/admin/veiculos/actions.ts",
    "app/admin/veiculos/ops-actions.ts",
    "app/admin/veiculos/verified-actions.ts",
    "app/admin/vendas/actions.ts",
    "app/admin/site/cleanup-actions.ts",
  ]) {
    assert.match(readSrc(file), /^"use server";/, file);
  }
  assert.match(
    readSrc("app/api/admin/vehicles/[id]/sell/route.ts"),
    /revalidatePublicStock\(id, undefined, "route-handler"\)/,
  );
});

test("ações de cadastro, edição, exclusão, status e venda revalidam estoque público e sitemap", () => {
  const veiculos = readSrc("app/admin/veiculos/actions.ts");
  const sliceAction = (source: string, name: string) => {
    const start = source.indexOf(`export async function ${name}`);
    assert.ok(start >= 0, `ação não encontrada: ${name}`);
    const next = source.indexOf("\nexport async function ", start + 1);
    return next >= 0 ? source.slice(start, next) : source.slice(start);
  };
  for (const name of [
    "createVehicle",
    "updateVehicle",
    "deleteVehicle",
    "markVehicleAsSold",
    "setVehicleStatus",
    "setVehiclesStatus",
    "setVehicleFeatured",
    "setVehiclePrice",
  ]) {
    assert.match(sliceAction(veiculos, name), /revalidatePublicStock(Many)?\(/, name);
  }

  const vendas = readSrc("app/admin/vendas/actions.ts");
  assert.match(sliceAction(vendas, "finalizeSaleFlow"), /revalidatePublicStock\(/);
  for (const name of ["createSale", "updateSale", "deleteSale"]) {
    assert.match(sliceAction(vendas, name), /revalidateSales\(/, name);
  }
});

test("operação do veículo (chave reserva, manual, na loja) revalida a ficha pública", () => {
  const source = readSrc("app/admin/veiculos/ops-actions.ts");
  const update = source.slice(source.indexOf("export async function updateVehicleOps"), source.indexOf("export async function addVehicleCost"));
  assert.match(update, /await revalidatePublicStock\(vehicleId\)/);
  // Custos e documentos são internos: não derrubam o cache público.
  const internal = source.slice(source.indexOf("export async function addVehicleCost"));
  assert.doesNotMatch(internal, /revalidatePublicStock/);
});

test("depoimentos atualizam a home na hora", () => {
  const source = readSrc("app/admin/depoimentos/actions.ts");
  assert.doesNotMatch(source, /revalidateTag\(/);
  assert.equal(source.match(/updateTag\(TESTIMONIALS_CACHE_TAG\)/g)?.length, 3);
});
