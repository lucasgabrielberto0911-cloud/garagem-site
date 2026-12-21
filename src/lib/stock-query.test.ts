import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GALLERY_MAX_EDGE } from "./image-variants";
import {
  CARD_SIZES,
  GALLERY_FILE_WIDTH,
  GALLERY_HERO_SIZES,
  coverSrc,
  coverSrcSet,
  coverMobileSrcSet,
  galleryLcpSrc,
  galleryMasterFromPreviewUrl,
  galleryMobileLcpSrcSet,
  galleryPreviewSrc,
  galleryPreviewSrcSet,
  galleryThumbSrc,
  isActiveStockSort,
  isDailyStockSort,
  modelAfterBrandChange,
  modelFilterOptions,
  modelsForBrand,
  parseStockFilters,
  shouldLoadGallerySlide,
  stockCityFilter,
  stockOrderBy,
  stockSortLabel,
  stockViewNeedsFetch,
  supabaseCardSrc,
  supabaseOriginalSrc,
} from "./stock-query";

const ORIGINAL =
  "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/foto.webp";

test("supabaseCardSrc recorta o original do Storage em WebP", () => {
  const src = supabaseCardSrc(ORIGINAL);
  assert.match(src, /\/storage\/v1\/render\/image\/public\/veiculos\/foto\.webp\?/);
  assert.match(src, /width=480/);
  assert.match(src, /height=360/);
  assert.match(src, /resize=cover/);
  assert.match(src, /format=webp/);
  assert.equal(src.includes("/object/public/"), false);
});

test("supabaseOriginalSrc devolve o arquivo se o recorte falhar", () => {
  const rendered = supabaseCardSrc(ORIGINAL, 720, 450);
  assert.equal(supabaseOriginalSrc(rendered), ORIGINAL);
  assert.equal(supabaseOriginalSrc(ORIGINAL), ORIGINAL);
});

function pickWidth(srcSet: string, slotPx: number) {
  const widths = [...srcSet.matchAll(/ (\d+)w/g)].map((match) => Number(match[1]));
  const sorted = [...widths].sort((a, b) => a - b);
  return sorted.find((width) => width >= slotPx) ?? sorted[sorted.length - 1];
}

test("coverSrc usa thumbnail quando existe e recorte quando não", () => {
  assert.equal(
    coverSrc([{ url: ORIGINAL, thumbnailUrl: "https://cdn.example/card.webp" }]),
    "https://cdn.example/card.webp",
  );
  assert.equal(coverSrc([{ url: ORIGINAL, thumbnailUrl: null }]), supabaseCardSrc(ORIGINAL));
  const withThumb = coverSrcSet([
    { url: ORIGINAL, thumbnailUrl: "https://cdn.example/card.webp" },
  ]);
  assert.match(withThumb ?? "", /cdn\.example\/card\.webp 480w/);
  assert.match(withThumb ?? "", /720w/);
  assert.match(withThumb ?? "", /960w/);
  assert.equal(withThumb?.includes(ORIGINAL), false);
  const bare = coverSrcSet([{ url: ORIGINAL }]) ?? "";
  assert.match(bare, /480w/);
  assert.match(bare, /width=720&height=540/);
  assert.match(bare, /width=960&height=720/);
  assert.match(bare, /quality=75/);
  assert.match(bare, /format=webp/);
  assert.equal(bare.includes(`${ORIGINAL} `), false);
  assert.equal(pickWidth(bare, 346), 480);
  assert.equal(pickWidth(bare, ((390 - 44) / 2) * 3), 720);
  assert.equal(pickWidth(bare, ((430 - 44) / 2) * 3), 720);
  assert.equal(pickWidth(bare, 519), 720);
  assert.equal(pickWidth(bare, 584), 720);
  assert.equal(pickWidth(bare, 936), 960);
});

test("capa móvel usa a miniatura estática e só recorta ao vivo quando ela não existe", () => {
  const mobile = coverMobileSrcSet([{ url: ORIGINAL, thumbnailUrl: "https://cdn.example/old-card.webp" }]) ?? "";
  assert.equal(mobile, "https://cdn.example/old-card.webp 480w");
  assert.equal(pickWidth(mobile, ((430 - 44) / 2) * 3), 480);
  assert.doesNotMatch(mobile, /720w|960w|width=/);
  const generated = coverMobileSrcSet([{ url: ORIGINAL }]) ?? "";
  assert.match(generated, /width=480&height=360&resize=cover&quality=74/);
  assert.equal(pickWidth(generated, ((430 - 44) / 2) * 3), 480);
  assert.doesNotMatch(generated, /720w|960w/);
  assert.equal(coverMobileSrcSet([{ url: "https://cdn.example/foto.jpg" }]), undefined);
  assert.equal(coverMobileSrcSet([{ url: ORIGINAL.replace(".webp", "-card.webp") }]), undefined);
  assert.equal(coverMobileSrcSet([]), undefined);
});

test("galleryThumbSrc recorta o strip; o hero não usa a miniatura do card", () => {
  const photo = { id: "1", url: ORIGINAL, thumbnailUrl: null as string | null };
  assert.match(galleryThumbSrc(photo), /width=240/);
  assert.match(galleryThumbSrc(photo), /format=webp/);
  assert.equal(galleryPreviewSrc(photo), ORIGINAL);
  const lcp = galleryLcpSrc(photo);
  assert.match(lcp, /width=800/);
  assert.match(lcp, /resize=contain/);
  assert.match(lcp, /quality=80/);
  assert.equal(lcp.includes("/object/public/"), false);
  const set = galleryPreviewSrcSet(photo) ?? "";
  assert.match(set, /width=800/);
  assert.match(set, /quality=80/);
  assert.match(set, /format=webp/);
  assert.match(set, /800w/);
  assert.match(set, new RegExp(`${ORIGINAL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} 1280w`));
  assert.doesNotMatch(set, /height=/);
  assert.equal(pickWidth(set, 390 * 0.6 * 3), 800);
  assert.equal(pickWidth(set, 430 * 0.6 * 3), 800);
  assert.equal(pickWidth(set, 780), 800);
  assert.equal(pickWidth(set, 1170), 1280);
  assert.equal(pickWidth(set, 1420), 1280);
  const mobile = galleryMobileLcpSrcSet(photo) ?? "";
  assert.match(mobile, /width=800/);
  assert.match(mobile, /800w/);
  assert.doesNotMatch(mobile, /1280w/);
  assert.equal(pickWidth(mobile, 390 * 3), 800);
  assert.equal(pickWidth(mobile, 430 * 3), 800);
  assert.equal(
    galleryThumbSrc({ id: "1", url: ORIGINAL, thumbnailUrl: "https://cdn.example/card.webp" }),
    "https://cdn.example/card.webp",
  );
  const withThumb = galleryPreviewSrcSet({
    id: "1",
    url: ORIGINAL,
    thumbnailUrl: "https://cdn.example/card.webp",
  }) ?? "";
  assert.equal(withThumb.includes("cdn.example/card.webp"), false);
  assert.doesNotMatch(withThumb, /480w/);
});

test("ficha no R2 usa o preview de 800 px e o celular não pede o 1280", () => {
  const id = "1710000000000-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const url = `https://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/${id}-g800.webp`;
  const preview = `https://pub-92a1bcb633c0472bbd89ca0f450e5935.r2.dev/${id}-g800-preview.webp`;
  const photo = { id: "1", url, thumbnailUrl: null as string | null };
  assert.equal(galleryLcpSrc(photo), preview);
  const set = galleryPreviewSrcSet(photo) ?? "";
  assert.equal(set, `${preview} 800w, ${url} 1280w`);
  assert.equal(galleryMobileLcpSrcSet(photo), `${preview} 800w`);
  assert.equal(pickWidth(galleryMobileLcpSrcSet(photo) ?? "", 430 * 3), 800);
  assert.equal(pickWidth(set, 1400), 1280);
  const legacy = { id: "1", url: url.replace("-g800.webp", ".webp"), thumbnailUrl: null };
  assert.equal(galleryLcpSrc(legacy), legacy.url);
  assert.equal(galleryPreviewSrcSet(legacy), undefined);
  assert.equal(galleryMobileLcpSrcSet(legacy), undefined);
  const relative = { id: "1", url: `/${id}-g800.webp?v=1`, thumbnailUrl: null };
  assert.equal(galleryLcpSrc(relative), `/${id}-g800-preview.webp`);
  assert.equal(galleryMasterFromPreviewUrl(preview), url);
  assert.equal(galleryMasterFromPreviewUrl(`/${id}-g800-preview.webp`), `/${id}-g800.webp`);
  assert.equal(galleryMasterFromPreviewUrl(url), null);
});

test("JPG antigo da ficha vira WebP a 1200 e não o arquivo cru", () => {
  const jpeg = ORIGINAL.replace(".webp", ".jpg");
  const photo = { id: "1", url: jpeg, thumbnailUrl: null as string | null };
  const src = galleryPreviewSrc(photo);
  assert.match(src, /\/render\/image\/public\//);
  assert.match(src, /width=1200/);
  assert.match(src, /quality=80/);
  assert.match(src, /format=webp/);
  assert.equal(src.includes("/object/public/"), false);
  const set = galleryPreviewSrcSet(photo) ?? "";
  assert.match(set, /800w/);
  assert.match(set, /1200w/);
  assert.equal(set.includes(jpeg), false);
});

test("medidas públicas batem com o layout e com o upload", () => {
  assert.equal(GALLERY_FILE_WIDTH, GALLERY_MAX_EDGE);
  assert.equal(
    GALLERY_HERO_SIZES,
    "(min-width: 1440px) 704px, (min-width: 1024px) calc((100vw - 96px) * 0.524), 100vw",
  );
  assert.equal(
    CARD_SIZES,
    "(min-width: 1440px) 335px, (min-width: 1024px) calc((100vw - 100px) / 4), (min-width: 640px) calc((100vw - 58px) / 2), calc((100vw - 42px) / 2)",
  );
  const card = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../components/site/VehicleCard.tsx"),
    "utf8",
  );
  assert.match(card, /CARD_SIZES/);
  assert.doesNotMatch(card, /25vw/);
  const gallery = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../components/site/VehicleGallery.tsx"),
    "utf8",
  );
  assert.match(gallery, /priority=\{index === 0\}/);
  assert.match(gallery, /galleryMobileLcpSrcSet\(photo\)/);
  const image = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../components/NativeRemoteFillImage.tsx"),
    "utf8",
  );
  assert.match(image, /loading=\{priority \|\| eager \? "eager" : "lazy"\}/);
  assert.match(image, /fetchPriority=\{priority \? "high" : eager \? "auto" : "low"\}/);
  const layout = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../app/layout.tsx"),
    "utf8",
  );
  const displayFont = layout.slice(layout.indexOf("const display"), layout.indexOf("const body"));
  assert.match(displayFont, /preload:\s*false/);
});

test("galeria só baixa o slide ativo e os vizinhos", () => {
  assert.equal(shouldLoadGallerySlide(0, 0), true);
  assert.equal(shouldLoadGallerySlide(1, 0), true);
  assert.equal(shouldLoadGallerySlide(2, 0), false);
  assert.equal(shouldLoadGallerySlide(9, 10), true);
  assert.equal(shouldLoadGallerySlide(7, 10), false);
});

test("URLs antigas com cidade não restringem o estoque público", () => {
  for (const city of ["linhares", "Serra", "Vitória", "aracruz", "guarapari", ""]) {
    assert.deepEqual(stockCityFilter(city), {});
    assert.equal(parseStockFilters({ city }).city, undefined);
  }
});

test("rótulo de ordenação do estoque cai em destaques do dia", () => {
  assert.equal(stockSortLabel("menor-preco"), "Menor preço");
  assert.equal(stockSortLabel("maior-preco"), "Maior preço");
  assert.equal(stockSortLabel("nome"), "Nome (A–Z)");
  assert.equal(stockSortLabel("recentes"), "Mais recentes");
  assert.equal(stockSortLabel("destaques"), "Destaques do dia");
  assert.equal(stockSortLabel(""), "Destaques do dia");
  assert.equal(stockSortLabel(undefined), "Destaques do dia");
  assert.equal(stockSortLabel("desconhecido"), "Destaques do dia");
});

test("ordenação do estoque usa preço, km, ano e nome", () => {
  assert.deepEqual(stockOrderBy("menor-preco"), { price: "asc" });
  assert.deepEqual(stockOrderBy("maior-preco"), { price: "desc" });
  assert.deepEqual(stockOrderBy("menor-km"), { km: "asc" });
  assert.deepEqual(stockOrderBy("mais-novo"), { yearModel: "desc" });
  assert.deepEqual(stockOrderBy("nome"), [{ brand: "asc" }, { model: "asc" }]);
  assert.deepEqual(stockOrderBy("luxo"), { createdAt: "desc" });
  assert.deepEqual(stockOrderBy(undefined), { createdAt: "desc" });
  assert.equal(isActiveStockSort("nome"), true);
  assert.equal(isActiveStockSort("recentes"), true);
  assert.equal(isActiveStockSort("destaques"), false);
  assert.equal(isActiveStockSort("luxo"), false);
  assert.equal(isDailyStockSort(""), true);
  assert.equal(isDailyStockSort(undefined), true);
  assert.equal(isDailyStockSort("destaques"), true);
  assert.equal(isDailyStockSort("recentes"), false);
  assert.equal(isDailyStockSort("nome"), false);
});

test("modelo entra na URL e a ordenação sozinha também busca a lista", () => {
  assert.equal(parseStockFilters({ model: "Civic", brand: "Honda" }).model, "Civic");
  assert.equal(parseStockFilters({}).model, undefined);
  assert.equal(
    stockViewNeedsFetch({ model: "Civic" }),
    true,
  );
  assert.equal(stockViewNeedsFetch({ sort: "nome" }), true);
  assert.equal(stockViewNeedsFetch({ sort: "menor-preco" }), true);
  assert.equal(stockViewNeedsFetch({ sort: "recentes" }), true);
  assert.equal(stockViewNeedsFetch({ sort: "destaques" }), false);
  assert.equal(stockViewNeedsFetch({}), false);

  const vehicles = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../lib/vehicles.ts"),
    "utf8",
  );
  assert.match(vehicles, /stockOrderBy\(filters\.sort\)/);
  assert.match(vehicles, /modelWhere\(filters\.model\)/);
  const where = vehicles.slice(
    vehicles.indexOf("function buildStockWhere"),
    vehicles.indexOf("function stockQueryKey"),
  );
  assert.match(where, /transmissionWhere\(filters\.transmission\)/);
  assert.match(where, /and\.push\(gear\)/);
  assert.doesNotMatch(where, /transmission: filters\.transmission/);
  assert.match(vehicles, /stock-page-v17/);
  assert.equal(parseStockFilters({ transmission: "automatico" }).transmission, "automatico");
  assert.equal(stockViewNeedsFetch({ transmission: "automatico" }), true);
  assert.equal(stockViewNeedsFetch({ transmission: "manual" }), true);
});

test("modelo acompanha a marca escolhida", () => {
  const models = [
    { brand: "Honda", model: "Civic" },
    { brand: "Honda", model: "HR-V" },
    { brand: "Fiat", model: "Mobi" },
  ];
  assert.deepEqual(modelsForBrand(models, "Honda"), ["Civic", "HR-V"]);
  assert.deepEqual(modelsForBrand(models, ""), ["Civic", "HR-V", "Mobi"]);
  assert.deepEqual(modelAfterBrandChange(models, "Fiat", "Civic"), "");
  assert.equal(modelAfterBrandChange(models, "honda", "civic"), "Civic");
  assert.deepEqual(modelFilterOptions(models, "Fiat", "Civic"), ["Civic", "Mobi"]);
});

test("body na URL só aceita carrocerias conhecidas", () => {
  assert.equal(parseStockFilters({ body: "SUV" }).body, "suv");
  assert.equal(parseStockFilters({ body: "picape" }).body, undefined);
  assert.equal(parseStockFilters({}).body, undefined);
});

test("modelFilterOptions e modelAfterBrandChange reconhecem sinônimo Fazer FZ25 como Fazer 250", () => {
  const models = [{ brand: "Yamaha", model: "Fazer 250" }];
  assert.deepEqual(modelFilterOptions(models, "Yamaha", "Fazer FZ25"), ["Fazer 250"]);
  assert.equal(modelAfterBrandChange(models, "Yamaha", "Fazer FZ25"), "Fazer 250");
});
