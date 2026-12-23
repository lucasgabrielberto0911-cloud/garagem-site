import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PHONES,
  WHATSAPP_BRAND,
  WHATSAPP_MESSAGES,
  applyWhatsAppUtm,
  favoritesListWhatsApp,
  fichaWhatsAppTracking,
  formatCustomerVehicleWhatsAppText,
  headerWordmarkPriority,
  isVehicleFichaPath,
  pageWhatsAppTracking,
  site,
  telUrl,
  whatsappCampaignFromLabel,
  whatsappCampaignFromPath,
  whatsappCampaignValue,
  whatsappCarSlug,
  whatsappContentFromVehicle,
  pwaShortcutWhatsAppUrl,
  whatsappUrl,
} from "./site";

test("WhatsApp oficial continua no número da loja", () => {
  assert.equal(site.whatsappNumber, "5527996330706");
  assert.equal(PHONES.length, 1);
  assert.equal(PHONES[0].digits, "5527996330706");
  assert.equal(PHONES[0].label, "(27) 99633-0706");
  assert.match(whatsappUrl(), /^https:\/\/wa\.me\/5527996330706\?text=/);
  assert.match(whatsappUrl("Oi", 1), /^https:\/\/wa\.me\/5527996330706\?text=/);
  assert.equal(telUrl(0), "tel:+5527996330706");
  assert.equal(telUrl(1), "tel:+5527996330706");
});

test("CTA genérico do topo e da home no tom natural", () => {
  assert.equal(
    WHATSAPP_MESSAGES.general,
    "Oi! Vi o site da Garagem e gostaria de mais informações.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.help,
    "Oi! Vi o site da Garagem e quero ajuda pra escolher um seminovo.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.finance,
    "Oi! Vi o site da Garagem e quero saber sobre o financiamento.",
  );
  assert.equal(WHATSAPP_BRAND, "Garagem");
  assert.doesNotMatch(WHATSAPP_MESSAGES.general, /Sua Garagem/);
  assert.doesNotMatch(WHATSAPP_MESSAGES.help, /Sua Garagem/);
});

test("helpers de veículo sem preço caem no fallback sem “por R$”", () => {
  assert.equal(
    WHATSAPP_MESSAGES.vehicle("Hyundai HB20 2022"),
    "Oi! Vi o Hyundai HB20 2022 no site da Garagem e quero saber mais.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.vehicleFinance("Hyundai HB20 2022"),
    "Oi! Vi o Hyundai HB20 2022 no site da Garagem e quero saber sobre o financiamento.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.vehicleTrade("Honda BIZ 125 EX 2023", true),
    "Oi! Vi a Honda BIZ 125 EX 2023 no site da Garagem e quero avaliar uma troca.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.vehicleVideo("Honda BIZ 125 EX 2023", true),
    "Oi! Vi a Honda BIZ 125 EX 2023 no site da Garagem e queria um vídeo dela.",
  );
  assert.equal(
    WHATSAPP_MESSAGES.sameBand("Fiat Pulse 2022"),
    "Oi! Vi o Fiat Pulse 2022 no site da Garagem e queria ver outros na mesma faixa.",
  );
  assert.equal(
    formatCustomerVehicleWhatsAppText({
      intent: "interest",
      label: "",
      priceLabel: "R$ 64.900",
    }),
    "Oi! Vi o site da Garagem e gostaria de mais informações.",
  );
  assert.doesNotMatch(
    formatCustomerVehicleWhatsAppText({
      intent: "interest",
      label: "Hyundai HB20 2022",
      priceLabel: "   ",
    }),
    /por R\$/,
  );
});

test("wa.me dos CTAs leva UTM de origem sem alterar o pré-preenchido", () => {
  const href = whatsappUrl(WHATSAPP_MESSAGES.help, {
    campaign: "ficha",
    content: "fiat-pulse-2022-abc",
  });
  assert.match(href, /utm_source=site/);
  assert.match(href, /utm_medium=whatsapp/);
  assert.match(href, /utm_campaign=ficha-pulse\b/);
  assert.match(href, /utm_content=fiat-pulse-2022-abc/);
  assert.match(
    decodeURIComponent(href),
    /Oi! Vi o site da Garagem e quero ajuda pra escolher um seminovo\./,
  );
  const versaFicha = whatsappUrl(WHATSAPP_MESSAGES.vehicle("Nissan Versa 2021"), {
    campaign: "ficha",
    content: "nissan-versa-sense-1-6-2021-cmshv22g9000fl204fk6qz9l2",
  });
  assert.match(versaFicha, /utm_campaign=ficha-versa\b/);
  const generic = whatsappUrl();
  assert.match(generic, /utm_campaign=home\b/);
  const vendidosHref = whatsappUrl(undefined, {
    campaign: whatsappCampaignFromPath("/vendidos"),
  });
  assert.match(vendidosHref, /utm_campaign=vendidos\b/);
  const estoqueHref = whatsappUrl(undefined, {
    campaign: whatsappCampaignFromPath("/estoque"),
  });
  assert.match(estoqueHref, /utm_campaign=estoque\b/);
  assert.equal(whatsappCampaignFromPath("/estoque/fiat-pulse-2022-x"), "ficha");
  assert.equal(whatsappCampaignFromPath("/estoque"), "estoque");
  assert.equal(whatsappCampaignFromPath("/vendidos"), "vendidos");
  assert.equal(whatsappCampaignFromPath("/vender"), "vender");
  assert.equal(whatsappCampaignFromPath("/financiamento"), "financiamento");
  assert.equal(whatsappCampaignFromPath("/sobre"), "sobre");
  assert.equal(whatsappCampaignFromPath("/contato"), "contato");
  assert.equal(whatsappCampaignFromPath("/"), "home");
  assert.equal(whatsappCampaignFromLabel("ficha-mobile"), "ficha");
  assert.equal(whatsappCampaignFromLabel("chat-card"), "chat");
  assert.equal(whatsappCampaignFromLabel("estoque-bar-whatsapp"), "estoque");
  assert.equal(whatsappCampaignFromLabel("estoque-filtro-vazio"), "filtro");
  assert.equal(whatsappCampaignFromLabel("filtro-vazio"), "filtro");
  assert.equal(whatsappCampaignFromLabel("atalho-pwa"), "pwa");
  assert.equal(whatsappCampaignFromLabel("favoritos-lista"), "favoritos");
  assert.equal(whatsappCampaignFromLabel("favoritos-vazio"), "favoritos");
  assert.equal(whatsappCampaignFromLabel("vendidos"), "vendidos");
  assert.equal(whatsappCampaignFromLabel("vender"), "vender");
  assert.equal(whatsappCampaignFromLabel("financiamento"), "financiamento");
  assert.equal(whatsappCampaignFromPath("/favoritos"), "favoritos");
  assert.equal(whatsappCampaignFromPath("/seminovos/linhares"), "cidade");
  assert.equal(whatsappCampaignFromLabel("cidade-hero"), "cidade");
  assert.equal(whatsappCarSlug("nissan-versa-1-6-2021-cmshv22g9000fl204fk6qz9l2"), "versa");
  assert.equal(whatsappCarSlug({ brand: "Honda", model: "HR-V EXL" }), "hr-v");
  assert.equal(whatsappCarSlug({ brand: "Toyota", model: "Corolla Cross XRE" }), "corolla-cross");
  assert.equal(whatsappCarSlug("ABC1D23"), "");
  assert.equal(whatsappCarSlug("ABC1234"), "");
  assert.equal(whatsappCarSlug("12345678901"), "");
  assert.equal(whatsappCarSlug("27996330706"), "");
  assert.equal(whatsappCarSlug("9BWZZZ377VT004251"), "");
  assert.equal(whatsappCampaignValue({ campaign: "ficha", car: "ABC1D23" }), "ficha");
  const shortcut = pwaShortcutWhatsAppUrl();
  assert.match(shortcut, /^https:\/\/wa\.me\/5527996330706\?/);
  assert.match(shortcut, /utm_source=site/);
  assert.match(shortcut, /utm_medium=whatsapp/);
  assert.match(shortcut, /utm_campaign=pwa/);
  assert.match(shortcut, /utm_content=atalho/);
  assert.equal(
    whatsappContentFromVehicle({
      id: "cuid123",
      path: "/estoque/fiat-pulse-2022-abc",
    }),
    "fiat-pulse-2022-abc",
  );
  const already = applyWhatsAppUtm(href, { campaign: "chat" });
  assert.equal(already, href);
});

test("ficha path e tracking centralizam campanha ficha + utm_content", () => {
  assert.equal(isVehicleFichaPath("/estoque/honda-civic-exl-2020-abc"), true);
  assert.equal(isVehicleFichaPath("/estoque/honda-civic-exl-2020-abc/"), true);
  assert.equal(isVehicleFichaPath("/estoque"), false);
  assert.equal(isVehicleFichaPath("/estoque/"), false);
  assert.equal(isVehicleFichaPath("/"), false);
  assert.equal(headerWordmarkPriority("/"), false);
  assert.equal(headerWordmarkPriority("/estoque/honda-hr-v"), false);
  assert.equal(headerWordmarkPriority("/estoque/honda-hr-v/"), false);
  assert.equal(headerWordmarkPriority("/estoque"), true);
  assert.equal(headerWordmarkPriority("/contato"), true);

  const fromVehicle = fichaWhatsAppTracking({
    id: "cuid123",
    path: "/estoque/honda-civic-exl-2020-abc",
  });
  assert.equal(fromVehicle.campaign, "ficha");
  assert.equal(fromVehicle.content, "honda-civic-exl-2020-abc");

  const href = whatsappUrl(WHATSAPP_MESSAGES.vehicle("Honda Civic EXL 2020"), fromVehicle);
  assert.match(href, /utm_campaign=ficha/);
  assert.match(href, /utm_content=honda-civic-exl-2020-abc/);
  assert.match(decodeURIComponent(href), /Honda Civic EXL 2020/);

  const finance = whatsappUrl(WHATSAPP_MESSAGES.vehicleFinance("Honda Civic EXL 2020"), fromVehicle);
  assert.match(finance, /utm_campaign=ficha/);
  assert.match(finance, /utm_content=honda-civic-exl-2020-abc/);
  assert.match(decodeURIComponent(finance), /saber sobre o financiamento/);
});

test("header/float na ficha herdam ficha+slug mesmo sem contexto hidratado", () => {
  const fromPath = pageWhatsAppTracking({
    pathname: "/estoque/honda-civic-exl-2020-abc?ref=ad",
  });
  assert.equal(fromPath.campaign, "ficha");
  assert.equal(fromPath.content, "honda-civic-exl-2020-abc");

  const fromVehicle = pageWhatsAppTracking({
    pathname: "/estoque/honda-civic-exl-2020-abc",
    vehicle: { id: "cuidCivic", path: "/estoque/honda-civic-exl-2020-abc" },
  });
  assert.equal(fromVehicle.campaign, "ficha");
  assert.equal(fromVehicle.content, "honda-civic-exl-2020-abc");

  const home = pageWhatsAppTracking({ pathname: "/" });
  assert.equal(home.campaign, "home");
  assert.equal(home.content, undefined);

  const estoque = pageWhatsAppTracking({ pathname: "/estoque" });
  assert.equal(estoque.campaign, "estoque");

  const leakedOnHome = pageWhatsAppTracking({
    pathname: "/",
    vehicle: { id: "cuidCivic", path: "/estoque/honda-civic-exl-2020-abc" },
  });
  assert.equal(leakedOnHome.campaign, "home");
  assert.equal(leakedOnHome.content, undefined);

  const footerGeneric = whatsappUrl();
  assert.match(footerGeneric, /utm_campaign=home/);
  assert.doesNotMatch(footerGeneric, /utm_content=/);
});

test("lista de favoritos leva modelo, ano, slug e o id do salvo por último", () => {
  const pack = favoritesListWhatsApp([
    {
      id: "cuidNovo",
      path: "/estoque/fiat-pulse-2022-abc",
      label: "Fiat Pulse 2022",
    },
    {
      id: "cuidVelho",
      path: "/estoque/honda-civic-2020-xyz",
      label: "Honda Civic 2020",
    },
  ]);
  assert.equal(pack.campaign, "favoritos");
  assert.equal(pack.vehicleId, "cuidNovo");
  assert.equal(pack.slug, "fiat-pulse-2022-abc");
  assert.equal(pack.content, "fiat-pulse-2022-abc,honda-civic-2020-xyz");
  assert.match(pack.message, /Fiat Pulse 2022, Honda Civic 2020/);
  assert.doesNotMatch(pack.message, /e mais/);
  assert.match(pack.message, /\nhttps:\/\/[^\n]+\/estoque\/fiat-pulse-2022-abc\nhttps:\/\/[^\n]+\/estoque\/honda-civic-2020-xyz$/);

  const href = whatsappUrl(pack.message, {
    campaign: pack.campaign,
    content: pack.content,
  });
  assert.match(href, /utm_campaign=favoritos/);
  assert.match(href, /utm_content=fiat-pulse-2022-abc%2Chonda-civic-2020-xyz/);
  assert.match(decodeURIComponent(href), /Pode me passar as condições\?/);

  const many = favoritesListWhatsApp(
    [1, 2, 3, 4, 5].map((n) => ({
      id: `id${n}`,
      path: `/estoque/carro-${n}`,
      label: `Carro ${n}`,
    })),
  );
  assert.match(many.message, /Carro 1, Carro 2, Carro 3, Carro 4 e mais 1/);
  assert.doesNotMatch(many.message, /Carro 5/);
  assert.ok((many.content ?? "").length <= 80);

  const empty = favoritesListWhatsApp([]);
  assert.equal(empty.message, WHATSAPP_MESSAGES.similarFavorites);
  assert.equal(empty.vehicleId, undefined);
  assert.equal(empty.content, undefined);
});

function listSourceFiles(dir: string, out: string[] = []) {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listSourceFiles(path, out);
    else if (/\.(ts|tsx|js|txt|md|json|html)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

test("contato público não publica o número que ficou só no Instagram", () => {
  const strayDigits = ["5527999", "566161"].join("");
  const strayLabel = ["99956", "6161"].join("-");
  const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const hits: string[] = [];
  for (const dir of ["src", "public", "docs"]) {
    for (const file of listSourceFiles(join(root, dir))) {
      const text = readFileSync(file, "utf8");
      if (text.includes(strayDigits) || text.includes(strayLabel)) hits.push(file);
    }
  }
  assert.deepEqual(hits, []);
});

test("contato público e textos não publicam telefones trocados ou de outra loja", () => {
  const blocked = [
    ["99623", "6706"].join("-"),
    ["99623", "6706"].join(""),
    ["99263", "8706"].join("-"),
    ["99263", "8706"].join(""),
  ];
  const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const hits: string[] = [];
  for (const dir of ["src", "public", "docs"]) {
    for (const file of listSourceFiles(join(root, dir))) {
      const text = readFileSync(file, "utf8");
      if (blocked.some((value) => text.includes(value))) hits.push(file);
    }
  }
  assert.deepEqual(hits, []);
});

