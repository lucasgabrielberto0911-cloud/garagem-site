import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { getServiceCity } from "./service-cities";
import { site } from "./site";
import {
  VEHICLE_SELLER_AREA_SERVED,
  hasPublishablePrice,
  itemListJsonLd,
  localBusinessJsonLd,
  normalizeOfferedBrands,
  pageCanonicalPath,
  serviceCityJsonLd,
  vehicleAvailabilityUrl,
  vehicleJsonLd,
  vehicleSchemaBodyType,
  vehicleSchemaTransmission,
  vehicleSchemaWarranty,
} from "./seo";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function readSrc(rel: string) {
  return readFileSync(join(srcRoot, rel), "utf8");
}

const hb20 = {
  id: "cmtseo0000000000000000001",
  brand: "Hyundai",
  model: "HB20",
  version: "evolution 1.0",
  year: 2021,
  yearModel: 2022,
  km: 68450,
  price: 64900,
  fuel: "Flex",
  transmission: "Manual",
  color: "Prata",
  description: "Seminovo com procedência.",
  status: "disponivel",
  category: "carro",
  engine: "1.0 12V",
  doors: 4,
  photos: [{ url: "https://cdn.example/hb20.webp" }],
};

test("canonical de página não duplica barra nem inventa host", () => {
  assert.equal(pageCanonicalPath("/"), "/");
  assert.equal(pageCanonicalPath("/estoque"), "/estoque");
  assert.equal(pageCanonicalPath("faq"), "/faq");
});

test("JSON-LD do anúncio traz preço, km e disponibilidade sem FIPE", () => {
  const data = vehicleJsonLd(hb20) as Record<string, unknown>;
  const offers = data.offers as Record<string, unknown>;
  const mileage = data.mileageFromOdometer as Record<string, unknown>;
  assert.equal(data["@type"], "Car");
  assert.equal(offers.price, 64900);
  assert.equal(offers.priceCurrency, "BRL");
  assert.equal(offers.availability, vehicleAvailabilityUrl("disponivel"));
  assert.equal(mileage.value, 68450);
  assert.equal(mileage.unitCode, "KMT");
  assert.equal(data.sku, hb20.id);
  assert.equal("fipePrice" in data, false);
  assert.doesNotMatch(JSON.stringify(data), /fipe/i);
  assert.equal(hasPublishablePrice(0), false);

  const sold = vehicleJsonLd({ ...hb20, status: "vendido", price: 64900 });
  const soldOffers = (sold as { offers: Record<string, unknown> }).offers;
  assert.equal(soldOffers.availability, vehicleAvailabilityUrl("vendido"));
  assert.equal("price" in soldOffers, false);
});

test("a loja não usa Aracruz como cidade padrão e publica um telefone só", () => {
  const data = localBusinessJsonLd() as {
    address: { addressLocality: string };
    telephone: string[];
  };
  assert.equal(data.address.addressLocality, "Linhares");
  assert.notEqual(data.address.addressLocality, "Aracruz");
  assert.deepEqual(data.telephone, ["+5527996330706"]);
});

test("AutoDealer emite ContactPoint de vendas com WhatsApp, idioma e horário configurado", () => {
  const data = localBusinessJsonLd({
    ...site,
    address: "Combinamos o atendimento pelo WhatsApp",
  }) as {
    address: Record<string, unknown>;
    openingHoursSpecification: unknown[];
    contactPoint: {
      "@type": string;
      telephone: string;
      contactType: string;
      availableLanguage: string;
      hoursAvailable: Array<{
        "@type": string;
        dayOfWeek: string | string[];
        opens: string;
        closes: string;
      }>;
    };
  };

  assert.equal(data.contactPoint["@type"], "ContactPoint");
  assert.equal(data.contactPoint.telephone, "+5527996330706");
  assert.equal(data.contactPoint.contactType, "sales");
  assert.equal(data.contactPoint.availableLanguage, "Portuguese");
  assert.deepEqual(data.contactPoint.hoursAvailable, [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      opens: "08:00",
      closes: "23:00",
    },
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: "Saturday",
      opens: "08:00",
      closes: "23:00",
    },
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: "Sunday",
      opens: "08:00",
      closes: "23:00",
    },
  ]);
  assert.deepEqual(
    data.contactPoint.hoursAvailable,
    data.openingHoursSpecification,
  );
  assert.equal("streetAddress" in data.address, false);
});

test("cobertura do norte do ES inclui São Mateus e Sooretama sem mudar o endereço", () => {
  const data = localBusinessJsonLd() as {
    areaServed: { name: string; "@type": string }[];
    address: { addressLocality: string; addressRegion: string; addressCountry: string };
  };
  for (const slug of ["sao-mateus", "sooretama"]) {
    const city = getServiceCity(slug);
    assert.ok(city);
    assert.ok(data.areaServed.some(area => area["@type"] === "City" && area.name === city.name));
    const page = serviceCityJsonLd(city);
    assert.equal(page.url, `https://www.suagaragem.net/seminovos/${slug}`);
    assert.equal(page.about.name, city.name);
    assert.equal(page.provider.areaServed.name, city.name);
    assert.equal("address" in page.provider, false);
  }
  assert.equal(data.address.addressLocality, "Linhares");
  assert.equal(data.address.addressRegion, "ES");
  assert.equal(data.address.addressCountry, "BR");
});

test("Google recebe fotos públicas no domínio canônico e mantém imagens externas", () => {
  const data = vehicleJsonLd({ ...hb20, photos: [
    { url: "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/car.webp" },
    { url: "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/car.webp" },
    { url: "https://cdn.example/hb20.webp" },
  ] }) as { image: string[]; mainEntityOfPage: { "@type": string; "@id": string }; inLanguage: string; url: string };
  assert.deepEqual(data.image, ["https://www.suagaragem.net/fotos/v1/1280-contain-q78/car.webp", "https://cdn.example/hb20.webp"]);
  assert.deepEqual(data.mainEntityOfPage, { "@type": "WebPage", "@id": data.url });
  assert.equal(data.inLanguage, "pt-BR");
});

test("JSON-LD do veículo traz versão e não inventa prazo de validade da oferta", () => {
  const data = vehicleJsonLd({ ...hb20, version: "Comfort 1.0" }) as {
    vehicleConfiguration?: string;
    offers: Record<string, unknown>;
  };
  assert.equal(data.vehicleConfiguration, "Comfort 1.0");
  assert.equal("priceValidUntil" in data.offers, false);
  const sold = vehicleJsonLd({ ...hb20, status: "vendido" }) as { offers: Record<string, unknown> };
  assert.equal("price" in sold.offers, false);
  assert.equal("priceValidUntil" in sold.offers, false);
});

test("JSON-LD sanitiza quebras de linha brutas na descrição do veículo", () => {
  const data = vehicleJsonLd({
    ...hb20,
    description: "Carro completo.\r\n\r\nÚnico dono.\r\n\r\nRevisões em dia.",
  }) as { description?: string };
  assert.equal(data.description, "Carro completo. Único dono. Revisões em dia.");
  assert.doesNotMatch(data.description ?? "", /\r|\n/);
});


test("JSON-LD completo preserva dados reais e usa Car ou Motorcycle como subtipos de Vehicle", () => {
  const data = vehicleJsonLd(hb20);
  assert.equal(data["@context"], "https://schema.org");
  assert.equal(data["@id"], `${data.url}#veiculo`);
  assert.equal(data.name, "Hyundai HB20 Evolution 1.0 2022");
  assert.deepEqual(data.brand, { "@type": "Brand", name: "Hyundai" });
  assert.equal(data.model, "HB20");
  assert.equal(data.vehicleModelDate, "2022");
  assert.equal(data.productionDate, "2021");
  assert.equal(data.color, "Prata");
  assert.equal(data.fuelType, "Flex");
  assert.equal(data.vehicleTransmission, "Manual");
  assert.equal(data.numberOfDoors, 4);
  assert.deepEqual(data.vehicleEngine, { "@type": "EngineSpecification", name: "1.0 12V" });
  assert.deepEqual(data.image, [hb20.photos[0].url]);
  assert.equal(data.offers.url, data.url);
  assert.equal(data.offers["@type"], "Offer");
  assert.equal(data.offers.itemCondition, "https://schema.org/UsedCondition");
  assert.equal((data.offers.seller as { name: string }).name, "Garagem");
  assert.equal(vehicleJsonLd({ ...hb20, category: "moto" })["@type"], "Motorcycle");
  assert.equal("aggregateRating" in data, false);
});

test("vendido remove preço da descrição e da oferta; campos ausentes não são inventados", () => {
  const data = vehicleJsonLd({ ...hb20, status: "vendido", description: "Preço: 64900", photos: [], engine: null, doors: null, color: null });
  const serialized = JSON.stringify(data);
  assert.doesNotMatch(serialized, /64900|price|R\$|locationCity|aggregateRating/);
  assert.equal(data.offers.availability, "https://schema.org/OutOfStock");
  assert.match(data.description!, /vendido/);
  assert.equal("image" in data, false);
  assert.equal("vehicleEngine" in data, false);
  assert.equal("numberOfDoors" in data, false);
  assert.equal("color" in data, false);
  for (const price of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const offers = vehicleJsonLd({ ...hb20, price }).offers;
    assert.equal("price" in offers, false);
    assert.equal("priceCurrency" in offers, false);
  }
});

test("JSON-LD da home não duplica a UF no endereço do depoimento", () => {
  const data = localBusinessJsonLd(undefined, [
    { name: "Ana", city: "Linhares, ES", rating: 5, message: "Ótimo atendimento" },
    { name: "Beto", city: "Colatina", rating: 5, message: "Recomendo" },
  ] as never) as { review: { author: { address: { name: string } } }[] };
  assert.deepEqual(
    data.review.map((item) => item.author.address.name),
    ["Linhares, ES", "Colatina, ES"],
  );
});

test("vehicleSchemaTransmission aceita apenas Manual, Automático, CVT ou Xtronic sem marchas nem cv", () => {
  assert.equal(vehicleSchemaTransmission("Manual 5 marchas 82cv", "1.0 Flex"), "Manual");
  assert.equal(vehicleSchemaTransmission("Mecânico 6 marchas", null), "Manual");
  assert.equal(vehicleSchemaTransmission("Automático 6 marchas 155cv", "LXR 2.0"), "Automático");
  assert.equal(vehicleSchemaTransmission("AT6", null), "Automático");
  assert.equal(vehicleSchemaTransmission("Automatizado Dualogic 5 marchas", null), "Automático");
  assert.equal(vehicleSchemaTransmission("Semi-automático 4 marchas", null), "Automático");
  assert.equal(vehicleSchemaTransmission("CVT 7 marchas simuladas 177cv", null), "CVT");
  assert.equal(vehicleSchemaTransmission("CVT Xtronic 6 marchas 120cv", null), "Xtronic");
  assert.equal(vehicleSchemaTransmission("Automático", "SL 2.0 X-Tronic"), "Xtronic");
  assert.equal(vehicleSchemaTransmission("Manual", "1.6 MSI Automático"), "Automático");
  assert.equal(vehicleSchemaTransmission("6 marchas 120cv", "1.6 Flex"), undefined);
  assert.equal(vehicleSchemaTransmission("", null), undefined);
});

test("JSON-LD inclui seller AutoDealer com areaServed (Linhares, Aracruz e Grande Vitória) e disponibilidade reservado/vendido", () => {
  const available = vehicleJsonLd(hb20);
  const seller = available.offers.seller as {
    "@type": string;
    name: string;
    areaServed: Array<{ "@type": string; name: string }>;
  };
  assert.equal(seller["@type"], "AutoDealer");
  assert.equal(seller.name, "Garagem");
  assert.deepEqual(
    seller.areaServed.map((item) => item.name),
    ["Linhares", "Aracruz", "Grande Vitória"],
  );
  assert.equal(VEHICLE_SELLER_AREA_SERVED.length, 3);

  const reserved = vehicleJsonLd({ ...hb20, status: "reservado" });
  assert.equal(reserved.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(reserved.offers.price, 64900);
  assert.equal(reserved.offers.priceCurrency, "BRL");

  const sold = vehicleJsonLd({ ...hb20, status: "vendido" });
  assert.equal(sold.offers.availability, "https://schema.org/OutOfStock");
  assert.equal("price" in sold.offers, false);
});

test("JSON-LD nunca expõe parcelas, placa, chassi, RENAVAM, marchas, cv nem termos antigos", () => {
  const dirtyInput = {
    ...hb20,
    version: "Comfort 1.0",
    engine: "1.0 12V 80cv 5 marchas",
    transmission: "Manual 5 marchas 80cv",
    plate: "XYZ-0000",
    plateEnd: "0",
    chassis: "9BWZZZ000VT000000",
    renavam: "12345678900",
    fipePrice: 67000,
    locationCity: "serra",
    photos: [{ url: "http://cdn.example/hb20-frente.jpg" }],
    description: [
      "Seminovo revisado e periciado.",
      "Entrada de R$ 10.000 + 48x de R$ 1.290.",
      "Parcelas a partir de R$ 990.",
      "Placa XYZ0A00 e XYZ-0000.",
      "Chassi 9BWZZZ000VT000000.",
      "RENAVAM 12345678900.",
      "Loja digital com atendimento com hora marcada.",
    ].join("\n"),
  };

  const data = vehicleJsonLd(dirtyInput);
  const serialized = JSON.stringify(data);

  assert.equal(data.vehicleTransmission, "Manual");
  assert.deepEqual(data.vehicleEngine, { "@type": "EngineSpecification", name: "1.0 12V" });
  assert.deepEqual(data.image, ["https://cdn.example/hb20-frente.jpg"]);
  assert.equal(data.description, "Seminovo revisado e periciado.");
  assert.doesNotMatch(
    serialized,
    /XYZ-?0000|XYZ0A00|9BWZZZ000VT000000|12345678900|48x|1\.290|\b990\b|parcela|placa|chassi|renavam|80\s*cv|marchas|fipe|67000|serra|loja digital|hora marcada/i,
  );
});

test("AutoDealer emite makesOffered normalizado e deduplicado só quando há marcas reais", () => {
  const fixtureBrands = [
    "honda",
    "HONDA",
    "vw",
    "Volkswagen",
    "citroen",
    "Fiat",
    "  ",
    null,
    undefined,
    "[MARCA]",
    "PREENCHER",
  ];

  assert.deepEqual(normalizeOfferedBrands(fixtureBrands), [
    "Citroën",
    "Fiat",
    "Honda",
    "Volkswagen",
  ]);

  const withBrands = localBusinessJsonLd(
    site,
    undefined,
    undefined,
    fixtureBrands,
  ) as {
    "@type": string;
    name: string;
    telephone: string[];
    address: Record<string, unknown>;
    makesOffered?: Array<{ "@type": string; name: string }>;
    aggregateRating?: unknown;
    review?: unknown;
  };

  assert.equal(withBrands["@type"], "AutoDealer");
  assert.equal(withBrands.name, site.name);
  assert.deepEqual(withBrands.telephone, ["+5527996330706"]);
  assert.deepEqual(withBrands.address, {
    "@type": "PostalAddress",
    addressLocality: "Linhares",
    addressRegion: "ES",
    addressCountry: "BR",
  });
  assert.deepEqual(withBrands.makesOffered, [
    { "@type": "Brand", name: "Citroën" },
    { "@type": "Brand", name: "Fiat" },
    { "@type": "Brand", name: "Honda" },
    { "@type": "Brand", name: "Volkswagen" },
  ]);
  assert.equal("aggregateRating" in withBrands, false);
  assert.equal("review" in withBrands, false);

  for (const empty of [undefined, [], ["", "   ", "[PREENCHER]", null]]) {
    const data = localBusinessJsonLd(site, undefined, undefined, empty);
    assert.equal("makesOffered" in data, false);
  }
});

test("AutoDealer só inclui hasMap com URL real e nunca inventa geo, CEP ou rua", () => {
  const prevEnv = process.env.NEXT_PUBLIC_GOOGLE_MAPS_URL;
  delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_URL;

  try {
    const withoutUrl = localBusinessJsonLd(
      { ...site, googleMapsUrl: "" },
      undefined,
      { rating: 0, reviewCount: 0, profileUrl: "" },
    ) as {
      hasMap?: string;
      geo?: unknown;
      sameAs: string[];
      address: Record<string, unknown>;
      openingHoursSpecification: unknown[];
    };

    assert.equal("hasMap" in withoutUrl, false);
    assert.equal("geo" in withoutUrl, false);
    assert.equal("streetAddress" in withoutUrl.address, false);
    assert.equal("postalCode" in withoutUrl.address, false);
    assert.deepEqual(withoutUrl.sameAs, [site.instagramUrl]);
    assert.equal(withoutUrl.openingHoursSpecification.length, 3);

    for (const invalidUrl of ["PREENCHER", "[LINK_MAPS]", "maps.google.com/sem-protocolo"]) {
      const invalid = localBusinessJsonLd(
        { ...site, googleMapsUrl: invalidUrl },
        undefined,
        { rating: 0, reviewCount: 0, profileUrl: invalidUrl },
      );
      assert.equal("hasMap" in invalid, false);
      assert.equal("geo" in invalid, false);
    }

    const fromConfigUrl = "https://maps.google.com/?cid=1234567890";
    const withConfigMap = localBusinessJsonLd(
      { ...site, googleMapsUrl: fromConfigUrl },
      undefined,
      { rating: 0, reviewCount: 0, profileUrl: "" },
      ["Hyundai", "Toyota"],
    ) as {
      hasMap?: string;
      geo?: unknown;
      sameAs: string[];
      address: Record<string, unknown>;
      makesOffered?: Array<{ "@type": string; name: string }>;
    };

    assert.equal(withConfigMap.hasMap, fromConfigUrl);
    assert.deepEqual(withConfigMap.sameAs, [site.instagramUrl, fromConfigUrl]);
    assert.equal("geo" in withConfigMap, false);
    assert.equal("streetAddress" in withConfigMap.address, false);
    assert.equal("postalCode" in withConfigMap.address, false);
    assert.deepEqual(withConfigMap.makesOffered, [
      { "@type": "Brand", name: "Hyundai" },
      { "@type": "Brand", name: "Toyota" },
    ]);

    const fromGoogleProfile = "https://g.page/r/garagem-linhares";
    const withGoogleProfile = localBusinessJsonLd(
      { ...site, googleMapsUrl: "" },
      undefined,
      { rating: 4.9, reviewCount: 42, profileUrl: fromGoogleProfile },
    ) as { hasMap?: string; geo?: unknown; sameAs: string[] };

    assert.equal(withGoogleProfile.hasMap, fromGoogleProfile);
    assert.deepEqual(withGoogleProfile.sameAs, [site.instagramUrl, fromGoogleProfile]);
    assert.equal("geo" in withGoogleProfile, false);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_URL;
    } else {
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_URL = prevEnv;
    }
  }
});

test("layout público, home e estoque emitem um único JSON-LD AutoDealer com marcas cacheadas", () => {
  const business = readSrc("components/site/SiteBusinessJsonLd.tsx");
  const shell = readSrc("components/site/SiteShell.tsx");
  const catalogLayout = readSrc("app/(catalog)/layout.tsx");
  const home = readSrc("app/(catalog)/page.tsx");
  const estoque = readSrc("app/(catalog)/estoque/page.tsx");
  const vehicles = readSrc("lib/vehicles.ts");

  assert.match(business, /getPublicStockBrands\(\)/);
  assert.match(business, /localBusinessJsonLd\(/);
  assert.match(business, /includeReviews \? getTestimonials\(6\)/);
  assert.match(business, /reviews && reviews\.length > 0 \? reviews : undefined/);

  assert.match(shell, /\{includeBusinessJsonLd \? <SiteBusinessJsonLd \/> : null\}/);
  assert.doesNotMatch(shell, /<Suspense/);

  assert.match(catalogLayout, /<SiteShell includeBusinessJsonLd=\{false\}>/);

  assert.match(home, /<SiteBusinessJsonLd includeReviews \/>/);
  assert.doesNotMatch(home, /localBusinessJsonLd/);

  assert.match(estoque, /<SiteBusinessJsonLd \/>/);
  assert.doesNotMatch(estoque, /localBusinessJsonLd/);

  // getPublicStockBrands reaproveita o cache de getStockCatalogLinks (PUBLIC_SITEMAP_VEHICLE_WHERE + PUBLIC_CACHE)
  const helperBlock = vehicles.slice(
    vehicles.indexOf("export const getPublicStockBrands"),
    vehicles.indexOf("export const getPublicStockBrands") + 320,
  );
  assert.match(helperBlock, /getStockCatalogLinks\(\)/);
  assert.match(helperBlock, /normalizeOfferedBrands/);
});

test("itemListJsonLd enriquece veículos disponíveis com capa HTTPS e Offer válida", () => {
  const moto = {
    ...hb20,
    id: "cmtseo0000000000000000002",
    brand: "Honda",
    model: "CB 300F",
    version: "Twister ABS",
    yearModel: 2024,
    price: 23900,
    category: "moto",
    photos: [{ url: "http://cdn.example/cb300f.jpg" }],
  };
  const supabaseCar = {
    ...hb20,
    photos: [
      {
        url: "https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/hb20-capa.webp",
      },
    ],
  };

  const data = itemListJsonLd([supabaseCar, moto], {
    name: "Estoque — Garagem",
    path: "/estoque",
  });

  assert.equal(data["@context"], "https://schema.org");
  assert.equal(data["@type"], "ItemList");
  assert.equal(data.name, "Estoque — Garagem");
  assert.equal(data.url, "https://www.suagaragem.net/estoque");
  assert.equal(data.numberOfItems, 2);
  assert.equal(data.itemListElement.length, 2);

  const [first, second] = data.itemListElement;
  assert.equal(first["@type"], "ListItem");
  assert.equal(first.position, 1);
  assert.match(first.url, /^https:\/\/www\.suagaragem\.net\/estoque\//);
  assert.equal(first.name, "Hyundai HB20 Evolution 1.0 2022");
  assert.equal(
    first.image,
    "https://www.suagaragem.net/fotos/v1/1280-contain-q78/hb20-capa.webp",
  );
  assert.deepEqual(first.item, {
    "@type": "Car",
    "@id": `${first.url}#veiculo`,
    name: first.name,
    url: first.url,
    image: first.image,
    offers: {
      "@type": "Offer",
      price: 64900,
      priceCurrency: "BRL",
      availability: "https://schema.org/InStock",
      itemCondition: "https://schema.org/UsedCondition",
      url: first.url,
    },
  });

  assert.equal(second.position, 2);
  assert.equal(second.image, "https://cdn.example/cb300f.jpg");
  assert.equal(second.item?.["@type"], "Motorcycle");
  assert.equal(second.item?.offers.price, 23900);
  assert.equal(second.item?.offers.priceCurrency, "BRL");
  assert.equal(second.item?.offers.availability, "https://schema.org/InStock");
  assert.equal(
    second.item?.offers.itemCondition,
    "https://schema.org/UsedCondition",
  );
});

test("itemListJsonLd nunca expõe preço ou foto de vendido, aguardando entrega, histórico ou sem preço publicável", () => {
  const soldPhoto = "https://cdn.example/foto-vendido-sigilosa.webp";
  const cases = [
    { ...hb20, id: "cmtseo0000000000000000010", status: "vendido", price: 64900, photos: [{ url: soldPhoto }] },
    { ...hb20, id: "cmtseo0000000000000000011", status: "aguardando_entrega", price: 64900, photos: [{ url: soldPhoto }] },
    { ...hb20, id: "cmtseo0000000000000000012", status: "disponivel", historical: true, price: 64900, photos: [{ url: soldPhoto }] },
    { ...hb20, id: "cmtseo0000000000000000013", status: "reservado", price: 64900, photos: [{ url: soldPhoto }] },
  ];

  const data = itemListJsonLd(cases);
  const serialized = JSON.stringify(data);

  assert.equal(data.numberOfItems, cases.length);
  for (const [index, entry] of data.itemListElement.entries()) {
    assert.equal(entry["@type"], "ListItem");
    assert.equal(entry.position, index + 1);
    assert.match(entry.url, /^https:\/\//);
    assert.equal("image" in entry, false);
    assert.equal("item" in entry, false);
  }
  assert.doesNotMatch(serialized, /64900|price|priceCurrency|Offer|foto-vendido-sigilosa/);

  for (const invalidPrice of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
    const noPrice = itemListJsonLd([
      { ...hb20, status: "disponivel", price: invalidPrice, photos: [{ url: "/fotos/v1/1280-contain-q78/hb20.webp" }] },
    ]);
    const entry = noPrice.itemListElement[0];
    assert.equal(entry.image, "https://www.suagaragem.net/fotos/v1/1280-contain-q78/hb20.webp");
    assert.equal("item" in entry, false);
    assert.doesNotMatch(JSON.stringify(noPrice), /price|priceCurrency|Offer/);
  }
});

test("itemListJsonLd trata lista vazia, ausência de foto e bloqueia dados sensíveis ou cidade do veículo", () => {
  const empty = itemListJsonLd([]);
  assert.equal(empty["@type"], "ItemList");
  assert.equal(empty.numberOfItems, 0);
  assert.deepEqual(empty.itemListElement, []);

  const withoutPhoto = itemListJsonLd([
    { ...hb20, photos: [] },
    { ...hb20, id: "cmtseo0000000000000000021", photos: [{ url: "   " }] },
    { ...hb20, id: "cmtseo0000000000000000022", photos: [{ url: "data:image/webp;base64,AAAA" }] },
    {
      ...hb20,
      id: "cmtseo0000000000000000023",
      version: "Evolution 1.0",
      locationCity: "serra",
      plate: "XYZ-0000",
      chassis: "9BWZZZ000VT000000",
      renavam: "12345678900",
      cpf: "111.222.333-44",
      phone: "(27) 99999-0000",
      photos: undefined,
    } as typeof hb20 & {
      locationCity: string;
      plate: string;
      chassis: string;
      renavam: string;
      cpf: string;
      phone: string;
      photos: undefined;
    },
  ]);

  for (const entry of withoutPhoto.itemListElement) {
    assert.equal("image" in entry, false);
    assert.equal(entry.item?.offers.price, 64900);
    assert.equal("image" in (entry.item ?? {}), false);
  }

  const extraFieldsEntry = withoutPhoto.itemListElement[3];
  assert.equal(extraFieldsEntry.name, "Hyundai HB20 Evolution 1.0 2022");
  assert.doesNotMatch(
    JSON.stringify(extraFieldsEntry),
    /XYZ-?0000|9BWZZZ000VT000000|12345678900|111\.222\.333-44|99999-0000|serra|locationCity|data:image/i,
  );

  const dirtyNameList = itemListJsonLd([
    {
      ...hb20,
      version: "Evolution 1.0 XYZ-0000 9BWZZZ000VT000000 12345678900 111.222.333-44 (27) 99999-0000",
    },
  ]);
  assert.equal(dirtyNameList.itemListElement[0].name, "Hyundai HB20 Evolution 1.0 2022");
  assert.equal(dirtyNameList.itemListElement[0].item?.name, "Hyundai HB20 Evolution 1.0 2022");
});

test("vehicleSchemaBodyType classifica carros e omite motos ou modelos sem regra", () => {
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "HB20" }), "Hatch");
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "Civic" }), "Sedã");
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "HR-V" }), "SUV");
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "Strada" }), "Picape");
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "SpaceFox" }), "Perua");
  assert.equal(vehicleSchemaBodyType({ category: "moto", model: "CG 160" }), undefined);
  assert.equal(vehicleSchemaBodyType({ category: "carro", model: "Modelo Desconhecido" }), undefined);
});

test("vehicleSchemaWarranty usa garantia oficial ou própria, extrai duração explícita e omite em vendido/aguardando", () => {
  const defaultWarranty = vehicleSchemaWarranty({ status: "disponivel" });
  assert.deepEqual(defaultWarranty, {
    "@type": "WarrantyPromise",
    name: "Garantia de 3 meses (motor e câmbio)",
    description: "Garantia comercial de 3 meses para motor e câmbio em todos os seminovos.",
    durationOfWarranty: {
      "@type": "QuantitativeValue",
      value: 3,
      unitCode: "MON",
    },
  });
  assert.equal("warrantyScope" in defaultWarranty, false);

  const yearWarranty = vehicleSchemaWarranty({
    status: "disponivel",
    warranty: "Garantia de 1 ano de fábrica",
  });
  assert.deepEqual(yearWarranty, {
    "@type": "WarrantyPromise",
    name: "Garantia de 1 ano de fábrica",
    durationOfWarranty: {
      "@type": "QuantitativeValue",
      value: 1,
      unitCode: "ANN",
    },
  });

  const noDurationWarranty = vehicleSchemaWarranty({
    status: "disponivel",
    warranty: "Garantia de fábrica vigente",
  });
  assert.deepEqual(noDurationWarranty, {
    "@type": "WarrantyPromise",
    name: "Garantia de fábrica vigente",
  });

  const blockedWarranty = vehicleSchemaWarranty({
    status: "disponivel",
    warranty: "Parcela fixa com FIPE e placa ABC-1234",
  });
  assert.equal(blockedWarranty?.name, "Garantia de 3 meses (motor e câmbio)");

  assert.equal(vehicleSchemaWarranty({ status: "vendido", warranty: "3 meses" }), undefined);
  assert.equal(
    vehicleSchemaWarranty({ status: "aguardando_entrega", warranty: "3 meses" }),
    undefined,
  );

  const availableLd = vehicleJsonLd({ ...hb20, status: "disponivel", warranty: "6 meses motor e câmbio" }) as {
    bodyType?: string;
    offers: { warranty?: Record<string, unknown> };
  };
  assert.equal(availableLd.bodyType, "Hatch");
  assert.equal(availableLd.offers.warranty?.["@type"], "WarrantyPromise");
  assert.equal(availableLd.offers.warranty?.name, "6 meses motor e câmbio");
  assert.equal("warrantyScope" in (availableLd.offers.warranty ?? {}), false);

  const soldLd = vehicleJsonLd({ ...hb20, status: "vendido", warranty: "6 meses motor e câmbio" }) as {
    offers: { warranty?: unknown };
  };
  assert.equal("warranty" in soldLd.offers, false);
});
