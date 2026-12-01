import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ESTOQUE_SEO_TITLE, SEO_LOCAL_LOCATION } from "./seo-local";
import { site } from "./site";
import {
  buildStockPageMetadata,
  type StockPageMetadataVehicle,
} from "./stock-page-metadata";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

const DEFAULT_INPUT = {
  title: ESTOQUE_SEO_TITLE,
  description: `Carros e motos seminovos da ${site.name} para quem compra em ${SEO_LOCAL_LOCATION} e região. Revisados, com garantia e documentação preparada.`,
  path: "/estoque",
};

function vehicle(
  photos: StockPageMetadataVehicle["photos"],
  overrides: Partial<StockPageMetadataVehicle> = {},
): StockPageMetadataVehicle {
  return {
    id: "veiculo-1",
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

test("metadata de /estoque usa capa real HTTPS do primeiro disponível em OG e Twitter", () => {
  const metadata = buildStockPageMetadata({
    ...DEFAULT_INPUT,
    vehicles: [
      vehicle([], { id: "sem-foto" }),
      vehicle([{ url: "http://cdn.example/civic-capa.jpg" }], { id: "civic-disponivel" }),
      vehicle([{ url: "https://cdn.example/segundo.webp" }], {
        id: "segundo-disponivel",
        brand: "Toyota",
        model: "Corolla",
      }),
    ],
  });

  assert.equal(metadata.title, ESTOQUE_SEO_TITLE);
  assert.equal(metadata.alternates?.canonical, "/estoque");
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
    type: string;
    alt: string;
  }>;
  assert.equal(twitterImages.length, 1);
  assert.equal(twitterImages[0].url, "https://cdn.example/civic-capa.jpg");
  assert.equal(twitterImages[0].width, 1200);
  assert.equal(twitterImages[0].height, 800);
  assert.equal(twitterImages[0].type, "image/jpeg");
  assert.match(twitterImages[0].alt, /Honda Civic/);
});

test("metadata de /estoque normaliza foto do Storage para rota pública HTTPS /fotos/v1/1280-contain-q78", () => {
  const metadata = buildStockPageMetadata({
    ...DEFAULT_INPUT,
    vehicles: [
      vehicle([
        {
          url: "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/carros/onix-capa.webp",
        },
      ], {
        id: "onix-1",
        brand: "Chevrolet",
        model: "Onix",
        version: "LT 1.0",
        yearModel: 2022,
      }),
    ],
  });

  const expectedUrl =
    "https://www.suagaragem.net/fotos/v1/1280-contain-q78/carros/onix-capa.webp";
  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    type: string;
    alt: string;
  }>;
  const twitterImages = metadata.twitter?.images as Array<{ url: string }>;

  assert.equal(ogImages[0].url, expectedUrl);
  assert.equal(ogImages[0].type, "image/webp");
  assert.match(ogImages[0].alt, /Chevrolet Onix/);
  assert.equal(twitterImages[0].url, expectedUrl);
});

test("metadata de /estoque mantém fallback /og.png quando não há disponível com foto válida", () => {
  const metadata = buildStockPageMetadata({
    ...DEFAULT_INPUT,
    vehicles: [
      vehicle([], { id: "sem-foto" }),
      vehicle([{ url: "   " }], { id: "foto-vazia" }),
      vehicle([{ url: "/branding/placeholder-car.png" }], { id: "placeholder" }),
      vehicle([{ url: "javascript:alert(1)" }], { id: "url-invalida" }),
      vehicle([{ url: "https://outro.supabase.co/storage/v1/object/public/veiculos/x.jpg" }], {
        id: "storage-externo",
      }),
    ],
  });

  assert.deepEqual(metadata.robots, { index: true, follow: true });
  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    width: number;
    height: number;
  }>;
  assert.equal(ogImages.length, 1);
  assert.equal(ogImages[0].url, "/og.png");
  assert.equal(ogImages[0].width, 1200);
  assert.equal(ogImages[0].height, 630);
  assert.deepEqual(metadata.twitter?.images, ["/og.png"]);
});

test("metadata de /estoque não usa foto de vendido, reservado, aguardando entrega ou histórico", () => {
  const unavailableOnly = buildStockPageMetadata({
    ...DEFAULT_INPUT,
    vehicles: [
      vehicle([{ url: "https://cdn.example/vendido.jpg" }], {
        id: "v1",
        status: "vendido",
      }),
      vehicle([{ url: "https://cdn.example/reservado.jpg" }], {
        id: "v2",
        status: "reservado",
      }),
      vehicle([{ url: "https://cdn.example/aguardando.jpg" }], {
        id: "v3",
        status: "aguardando_entrega",
      }),
      vehicle([{ url: "https://cdn.example/historico.jpg" }], {
        id: "v4",
        status: "disponivel",
        historical: true,
      }),
    ],
  });

  const fallbackOg = unavailableOnly.openGraph?.images as Array<{ url: string }>;
  assert.equal(fallbackOg[0].url, "/og.png");
  assert.deepEqual(unavailableOnly.twitter?.images, ["/og.png"]);

  const mixed = buildStockPageMetadata({
    ...DEFAULT_INPUT,
    vehicles: [
      vehicle([{ url: "https://cdn.example/vendido.jpg" }], {
        id: "v1",
        status: "vendido",
      }),
      vehicle([{ url: "https://cdn.example/reservado.jpg" }], {
        id: "v2",
        status: "reservado",
      }),
      vehicle([{ url: "https://cdn.example/disponivel-real.webp" }], {
        id: "v3",
        brand: "Fiat",
        model: "Argo",
        yearModel: 2023,
        status: "disponivel",
      }),
    ],
  });

  const mixedOg = mixed.openGraph?.images as Array<{ url: string; alt: string }>;
  const mixedTwitter = mixed.twitter?.images as Array<{ url: string }>;
  assert.equal(mixedOg[0].url, "https://cdn.example/disponivel-real.webp");
  assert.match(mixedOg[0].alt, /Fiat Argo/);
  assert.equal(mixedTwitter[0].url, "https://cdn.example/disponivel-real.webp");
});

test("landing de cidade usa a capa HTTPS do disponível sem atribuir o veículo à cidade", () => {
  const metadata = buildStockPageMetadata({
    title: "Seminovos em Colatina | Garagem",
    description: "Seleção do estoque da Garagem para clientes de Colatina e região.",
    path: "/seminovos/colatina",
    vehicles: [
      vehicle([{ url: "https://cdn.example/vendido-cidade.jpg" }], {
        id: "vendido-cidade",
        status: "vendido",
      }),
      vehicle([{ url: "https://cdn.example/reservado-cidade.jpg" }], {
        id: "reservado-cidade",
        status: "reservado",
      }),
      vehicle([{ url: "https://cdn.example/argo-cidade.webp" }], {
        id: "disponivel-cidade",
        brand: "Fiat",
        model: "Argo",
        version: "Drive 1.0",
        yearModel: 2023,
      }),
    ],
  });

  assert.equal(metadata.alternates?.canonical, "/seminovos/colatina");
  assert.equal(
    metadata.openGraph?.url,
    "https://www.suagaragem.net/seminovos/colatina",
  );
  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    alt: string;
  }>;
  const twitterImages = metadata.twitter?.images as Array<{
    url: string;
    alt: string;
  }>;
  assert.equal(ogImages[0].url, "https://cdn.example/argo-cidade.webp");
  assert.equal(twitterImages[0].url, "https://cdn.example/argo-cidade.webp");
  assert.match(ogImages[0].alt, /Fiat Argo/);
  assert.match(twitterImages[0].alt, /Fiat Argo/);
  assert.doesNotMatch(ogImages[0].alt, /Colatina|em Colatina/i);
  assert.doesNotMatch(twitterImages[0].alt, /Colatina|em Colatina/i);
  assert.doesNotMatch(
    JSON.stringify([metadata.openGraph?.images, metadata.twitter?.images]),
    /vendido-cidade|reservado-cidade/,
  );
});

test("landing de cidade sem foto válida mantém o fallback genérico /og.png", () => {
  const metadata = buildStockPageMetadata({
    title: "Seminovos em Serra | Garagem",
    description: "Seleção do estoque da Garagem para clientes de Serra e região.",
    path: "/seminovos/serra",
    vehicles: [
      vehicle([], { id: "cidade-sem-foto" }),
      vehicle([{ url: "/branding/placeholder-car.png" }], {
        id: "cidade-placeholder",
      }),
      vehicle([{ url: "javascript:alert(1)" }], {
        id: "cidade-url-invalida",
      }),
    ],
  });

  assert.equal(metadata.alternates?.canonical, "/seminovos/serra");
  const ogImages = metadata.openGraph?.images as Array<{
    url: string;
    alt: string;
  }>;
  assert.equal(ogImages[0].url, "/og.png");
  assert.equal(ogImages[0].alt, `${site.name} — seminovos no ${site.state}`);
  assert.doesNotMatch(ogImages[0].alt, /Serra|em Serra/i);
  assert.deepEqual(metadata.twitter?.images, ["/og.png"]);
});

test("landing de cidade reutiliza a vitrine cacheada na metadata e mantém ISR", () => {
  const cityPage = readSrc("app/(site)/seminovos/[cidade]/page.tsx");

  assert.match(cityPage, /export const revalidate = 3600;/);
  assert.match(cityPage, /export async function generateMetadata\(/);
  assert.match(cityPage, /const vehicles = await getCityShowcaseVehicles\(\);/);
  assert.match(cityPage, /buildStockPageMetadata\(\{/);
  assert.match(cityPage, /path: `\/seminovos\/\$\{city\.slug\}`/);
  assert.doesNotMatch(cityPage, /buildPageMetadata/);
});

test("página /estoque mantém ISR, reaproveita getStockPage via cache e preserva /og.png na home", () => {
  const estoquePage = readSrc("app/(catalog)/estoque/page.tsx");
  const homePage = readSrc("app/(catalog)/page.tsx");

  assert.match(estoquePage, /export const revalidate = 3600;/);
  assert.match(estoquePage, /export async function generateMetadata\(/);
  assert.match(estoquePage, /buildStockPageMetadata\(/);
  assert.match(estoquePage, /cache\(\(\) => getStockPage\(\{ page: 1 \}\)\)/);
  assert.doesNotMatch(estoquePage, /\bsearchParams\b|\bheaders\b|\bcookies\b|force-dynamic/);

  assert.match(homePage, /export const metadata(?::\s*Metadata)? = buildPageMetadata\(/);
  assert.doesNotMatch(homePage, /buildStockPageMetadata|generateMetadata/);
});
