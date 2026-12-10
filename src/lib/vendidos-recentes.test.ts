import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HomeRecentDeliveriesStrip,
  RecentDeliveriesPageSection,
  VehicleModelDeliveries,
} from "@/components/site/RecentDeliveries";
import {
  RECENT_DELIVERIES_EAGER_COUNT,
  RECENT_DELIVERIES_FICHA_LIMIT,
  RECENT_DELIVERIES_HOME_LIMIT,
  RECENT_DELIVERIES_PAGE_SIZE,
  buildRecentDeliveryVideoUrl,
  buildSrcSet,
  formatRecentDeliveriesLoadedAnnouncement,
  formatRecentDeliveryAlt,
  formatRecentDeliveryCaption,
  formatRecentDeliveryLabel,
  formatRecentDeliveryMonth,
  formatRecentDeliveryPlayLabel,
  formatRecentDeliveryShortLabel,
  formatVideoDuration,
  getRecentDeliveries,
  getRecentDeliveriesForVehicle,
  getRecentDeliveriesManifest,
  isValidRecentDeliveryLqip,
  matchesRecentDeliveryModel,
  normalizeDeliveryBrand,
  normalizeDeliveryModel,
  pickFallbackWidth,
  type RecentDeliveriesManifest,
} from "./vendidos-recentes";
import { PHOTO_R2_ORIGIN } from "./public-photo-url";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const readRepoFile = (rel: string) => readFileSync(join(repoRoot, rel), "utf8");

test("buildSrcSet e pickFallbackWidth montam srcset ordenado e escolhem fallback seguro", () => {
  assert.equal(
    buildSrcSet("/vendidos-recentes/2026-11-ecosport-branca", [1200, 400, 800, 800]),
    "/vendidos-recentes/2026-11-ecosport-branca-400.webp 400w, /vendidos-recentes/2026-11-ecosport-branca-800.webp 800w, /vendidos-recentes/2026-11-ecosport-branca-1200.webp 1200w",
  );
  assert.equal(
    buildSrcSet("/vendidos-recentes/posters/2026-12-voyage-branco", [400, 720]),
    "/vendidos-recentes/posters/2026-12-voyage-branco-400.webp 400w, /vendidos-recentes/posters/2026-12-voyage-branco-720.webp 720w",
  );
  assert.equal(pickFallbackWidth([400, 800, 1200]), 800);
  assert.equal(pickFallbackWidth([400, 720]), 720);
  assert.equal(pickFallbackWidth([900, 1200]), 900);
});

test("rótulos, mês por extenso, legenda curta, alt, playLabel e duração", () => {
  assert.equal(
    formatRecentDeliveryLabel({ brand: "Ford", model: "EcoSport", year: "2018" }),
    "Ford EcoSport 2018",
  );
  assert.equal(
    formatRecentDeliveryLabel({ brand: "Ford", model: "EcoSport", year: null }),
    "Ford EcoSport",
  );
  assert.equal(
    formatRecentDeliveryLabel({ brand: "Volkswagen", model: null, year: null }),
    "Volkswagen",
  );
  assert.equal(
    formatRecentDeliveryLabel({ brand: null, model: null, year: "2020" }),
    "Veículo entregue",
  );

  assert.equal(
    formatRecentDeliveryShortLabel({ brand: "Ford", model: "EcoSport" }),
    "Ford EcoSport",
  );
  assert.equal(formatRecentDeliveryMonth("2026-10"), "Outubro de 2026");
  assert.equal(formatRecentDeliveryMonth("2026-11"), "Novembro de 2026");
  assert.equal(formatRecentDeliveryMonth("2026-12"), "Dezembro de 2026");
  assert.equal(formatRecentDeliveryMonth("invalido"), "");

  assert.equal(
    formatRecentDeliveryCaption({
      brand: "Ford",
      model: "EcoSport",
      month: "2026-11",
      city: null,
    }),
    "Ford EcoSport · Novembro de 2026",
  );
  assert.equal(
    formatRecentDeliveryCaption({
      brand: "Hyundai",
      model: "HB20",
      month: "2026-11",
      city: "João Neiva",
    }),
    "Hyundai HB20 · Novembro de 2026 · João Neiva",
  );

  assert.equal(
    formatRecentDeliveryAlt({ brand: "Ford", model: "EcoSport", year: "2018" }),
    "Ford EcoSport 2018 entregue a cliente da Garagem",
  );
  assert.equal(
    formatRecentDeliveryPlayLabel({ brand: "Ford", model: "EcoSport" }),
    "Assistir vídeo da entrega do Ford EcoSport",
  );
  assert.equal(
    formatRecentDeliveryPlayLabel({ brand: null, model: null }),
    "Assistir vídeo da entrega",
  );

  assert.equal(formatVideoDuration(38.8), "0:39");
  assert.equal(formatVideoDuration(64.5), "1:05");
  assert.equal(formatVideoDuration(0), "");

  assert.equal(formatRecentDeliveriesLoadedAnnouncement(0), "");
  assert.equal(
    formatRecentDeliveriesLoadedAnnouncement(1),
    "Mais 1 entrega recente carregada",
  );
  assert.equal(
    formatRecentDeliveriesLoadedAnnouncement(12),
    "Mais 12 entregas recentes carregadas",
  );
});

test("buildRecentDeliveryVideoUrl usa publicPhotoR2Origin e respeita R2_PUBLIC_URL", () => {
  const prev = process.env.R2_PUBLIC_URL;
  try {
    delete process.env.R2_PUBLIC_URL;
    assert.equal(
      buildRecentDeliveryVideoUrl("vendidos-recentes/videos/", "2026-12-voyage-branco.mp4"),
      `${PHOTO_R2_ORIGIN}/vendidos-recentes/videos/2026-12-voyage-branco.mp4`,
    );

    process.env.R2_PUBLIC_URL = "https://midia.suagaragem.net/";
    assert.equal(
      buildRecentDeliveryVideoUrl("/vendidos-recentes/videos", "/2026-12-voyage-branco.mp4"),
      "https://midia.suagaragem.net/vendidos-recentes/videos/2026-12-voyage-branco.mp4",
    );
  } finally {
    if (prev === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = prev;
  }
});

test("casamento por modelo distingue HB20/HB20S/HB20X, Onix/Onix Plus, Gol/Golf, Palio/Weekend e unifica HR-V, EcoSport, Corolla e Fox", () => {
  // HB20 ≠ HB20S ≠ HB20X
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20" }, { brand: "Hyundai", model: "HB20" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20" }, { brand: "HYUNDAI", model: "HB20 Comfort 1.0" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20" }, { brand: "Hyundai", model: "HB20S" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20" }, { brand: "Hyundai", model: "HB20X" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20S" }, { brand: "Hyundai", model: "HB20X" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Hyundai", model: "HB20S" }, { brand: "Hyundai", model: "HB20 S 1.6" }),
    true,
  );

  // Onix ≠ Onix Plus
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Chevrolet", model: "Onix Plus" }, { brand: "Chevrolet", model: "Onix Plus" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Chevrolet", model: "Onix Plus" }, { brand: "GM", model: "Onix Plus LTZ Turbo" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Chevrolet", model: "Onix Plus" }, { brand: "Chevrolet", model: "Onix" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Chevrolet", model: "Onix Plus" }, { brand: "Chevrolet", model: "Onix LT 1.0" }),
    false,
  );

  // Corolla casa com Corolla (versão não importa), mas não com Corolla Cross
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Toyota", model: "Corolla" }, { brand: "Toyota", model: "Corolla" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Toyota", model: "Corolla" }, { brand: "TOYOTA", model: "Corolla XEi 2.0" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Toyota", model: "Corolla" }, { brand: "Toyota", model: "Corolla Cross" }),
    false,
  );

  // HR-V = HRV; EcoSport = Ecosport
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Honda", model: "HR-V" }, { brand: "Honda", model: "HRV" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Honda", model: "HR-V" }, { brand: "Honda", model: "HR-V EXL" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Ford", model: "EcoSport" }, { brand: "Ford", model: "Ecosport" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Ford", model: "EcoSport" }, { brand: "Ford", model: "Eco Sport Freestyle" }),
    true,
  );

  // Volkswagen / VW, Fox / Fox MSI, Gol ≠ Golf, Palio ≠ Palio Weekend
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Volkswagen", model: "Fox MSI" }, { brand: "VW", model: "Fox 1.6" }),
    true,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Volkswagen", model: "Gol" }, { brand: "Volkswagen", model: "Golf" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Fiat", model: "Palio" }, { brand: "Fiat", model: "Palio Weekend" }),
    false,
  );

  // Item sem modelo nunca casa com ficha
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Volkswagen", model: null }, { brand: "Volkswagen", model: "Gol" }),
    false,
  );
  assert.equal(
    matchesRecentDeliveryModel({ brand: "Volkswagen", model: null }, { brand: "Volkswagen", model: "" }),
    false,
  );

  // Normalização de acentos e marcas
  assert.equal(normalizeDeliveryBrand("Citroën"), "citroen");
  assert.equal(normalizeDeliveryBrand("VW"), "volkswagen");
  assert.equal(normalizeDeliveryModel("Ford EcoSport", "Ford"), "ecosport");
});

test("manifesto vendidos-recentes.json é íntegro e todos os arquivos citados existem em public/", () => {
  const manifest = getRecentDeliveriesManifest();
  assert.equal(manifest.videoKeyPrefix, "vendidos-recentes/videos/");
  assert.equal(manifest.videosLive, false);
  assert.ok(manifest.items.length >= 20, "manifesto deve conter as entregas recentes");

  const seenIds = new Set<string>();
  let checkedFiles = 0;

  for (let i = 0; i < manifest.items.length; i++) {
    const item = manifest.items[i];
    assert.ok(item.id, `id ausente no índice ${i}`);
    assert.ok(!seenIds.has(item.id), `id duplicado: ${item.id}`);
    seenIds.add(item.id);
    assert.match(item.month, /^\d{4}-\d{2}$/, `mês inválido em ${item.id}`);
    assert.ok(item.photo || item.video?.poster, `item sem imagem/pôster: ${item.id}`);

    if (i > 0) {
      assert.ok(
        manifest.items[i - 1].month >= item.month,
        `ordem incorreta entre ${manifest.items[i - 1].id} (${manifest.items[i - 1].month}) e ${item.id} (${item.month})`,
      );
    }

    if (item.photo) {
      assert.ok(item.photo.widths.length > 0, `photo.widths vazio em ${item.id}`);
      assert.equal(
        isValidRecentDeliveryLqip(item.photo.lqip),
        true,
        `photo.lqip inválido em ${item.id}`,
      );
      for (const w of item.photo.widths) {
        const rel = `${item.photo.base}-${w}.webp`.replace(/^\/+/, "");
        const fullPath = join(repoRoot, "public", rel);
        assert.ok(existsSync(fullPath), `arquivo ausente: public/${rel}`);
        checkedFiles += 1;
      }
    }

    if (item.video) {
      assert.match(item.video.file, /\.mp4$/, `video.file inválido em ${item.id}`);
      assert.ok(item.video.poster.widths.length > 0, `poster.widths vazio em ${item.id}`);
      assert.equal(
        isValidRecentDeliveryLqip(item.video.poster.lqip),
        true,
        `poster.lqip inválido em ${item.id}`,
      );
      for (const w of item.video.poster.widths) {
        const rel = `${item.video.poster.base}-${w}.webp`.replace(/^\/+/, "");
        const fullPath = join(repoRoot, "public", rel);
        assert.ok(existsSync(fullPath), `arquivo ausente: public/${rel}`);
        checkedFiles += 1;
      }
    }

    const caption = formatRecentDeliveryCaption(item);
    assert.doesNotMatch(caption, /Sua Garagem|R\$\s*\d|parcela/i);
  }

  assert.ok(checkedFiles >= 100, `esperado >= 100 arquivos checados, achou ${checkedFiles}`);

  // Confere que o item sem modelo do manifesto nunca entra no casamento de ficha.
  const noModelItem = manifest.items.find((it) => it.model === null);
  assert.ok(noModelItem, "manifesto deve conter o item sem modelo confirmado");
  const vwMatches = getRecentDeliveriesForVehicle({ brand: "Volkswagen", model: "Gol" });
  assert.ok(vwMatches.every((it) => it.id !== noModelItem.id));
});

test("videosLive=false esconde vídeo e usa pôster quando não há foto; videosLive=true expõe botão de play sem montar <video>", () => {
  const baseManifest = getRecentDeliveriesManifest();

  // 1. videosLive=false (estado atual do manifesto)
  const offlineItems = getRecentDeliveries({ eagerCount: RECENT_DELIVERIES_EAGER_COUNT });
  assert.equal(offlineItems.length, baseManifest.items.length);
  assert.ok(offlineItems.every((it) => it.video === null));

  // Item sem foto (ex.: Fox MSI) usa o pôster como imagem do card.
  const posterOnly = offlineItems.find((it) => it.id === "2026-12-fox-msi-branco");
  assert.ok(posterOnly);
  assert.match(posterOnly.image.src, /^\/vendidos-recentes\/posters\/2026-12-fox-msi-branco-\d+\.webp$/);

  const pageHtmlOffline = renderToStaticMarkup(
    createElement(RecentDeliveriesPageSection, { items: offlineItems }),
  );
  assert.equal(
    (pageHtmlOffline.match(/data-recent-delivery-item=""/g) ?? []).length,
    RECENT_DELIVERIES_PAGE_SIZE,
  );
  assert.equal(
    (pageHtmlOffline.match(/loading="eager"/g) ?? []).length,
    RECENT_DELIVERIES_EAGER_COUNT,
  );
  assert.equal(
    (pageHtmlOffline.match(/<img\b[^>]*fetchpriority="high"/gi) ?? []).length,
    1,
  );
  assert.match(pageHtmlOffline, />Ver mais entregas<\/button>/);
  assert.doesNotMatch(pageHtmlOffline, /data-recent-delivery-play/);
  assert.doesNotMatch(pageHtmlOffline, /<dialog\b|<video\b/);

  // 2. videosLive=true (fixture simulando pós-upload)
  const liveManifest: RecentDeliveriesManifest = {
    ...baseManifest,
    videosLive: true,
  };
  const liveItems = getRecentDeliveries({
    manifest: liveManifest,
    r2Origin: "https://midia.suagaragem.net",
  });
  const withVideo = liveItems.find((it) => it.id === "2026-11-ecosport-branca");
  assert.ok(withVideo?.video);
  assert.equal(
    withVideo.video.src,
    "https://midia.suagaragem.net/vendidos-recentes/videos/2026-11-ecosport-branca.mp4",
  );
  assert.equal(withVideo.playLabel, "Assistir vídeo da entrega do Ford EcoSport");

  // Item só foto (sem vídeo) continua sem vídeo mesmo com videosLive=true
  const photoOnly = liveItems.find((it) => it.id === "2026-10-ecosport");
  assert.ok(photoOnly);
  assert.equal(photoOnly.video, null);

  const pageHtmlLive = renderToStaticMarkup(
    createElement(RecentDeliveriesPageSection, { items: liveItems }),
  );
  assert.match(pageHtmlLive, /data-recent-delivery-play=""/);
  assert.match(pageHtmlLive, /aria-label="Assistir vídeo da entrega do Volkswagen Voyage"/);
  assert.match(pageHtmlLive, /<dialog\b/);
  // <video> NÃO pode ser montado antes do clique do usuário (lazy/facade).
  assert.doesNotMatch(pageHtmlLive, /<video\b/);
});

test("HomeRecentDeliveriesStrip e VehicleModelDeliveries renderizam conforme regras de performance e modelo", () => {
  const homeHtml = renderToStaticMarkup(createElement(HomeRecentDeliveriesStrip));
  assert.equal(
    (homeHtml.match(/data-recent-delivery-item=""/g) ?? []).length,
    RECENT_DELIVERIES_HOME_LIMIT,
  );
  assert.doesNotMatch(homeHtml, /loading="eager"/);
  assert.doesNotMatch(homeHtml, /fetchpriority="high"/i);
  assert.match(homeHtml, /snap-x snap-mandatory/);
  assert.match(homeHtml, /lg:grid-cols-4/);

  // Ficha com modelo presente nas entregas (Toyota Corolla -> 2 itens)
  const corollaMatches = getRecentDeliveriesForVehicle({
    brand: "Toyota",
    model: "Corolla XEi 2.0",
  });
  assert.ok(corollaMatches.length >= 2);
  assert.ok(corollaMatches.length <= RECENT_DELIVERIES_FICHA_LIMIT);

  const fichaCorollaHtml = renderToStaticMarkup(
    createElement(VehicleModelDeliveries, {
      brand: "Toyota",
      model: "Corolla",
      displayLabel: "Toyota Corolla",
    }),
  );
  assert.match(fichaCorollaHtml, /Entregas de Toyota Corolla pela Garagem/);
  assert.doesNotMatch(fichaCorollaHtml, /loading="eager"/);

  // Ficha sem entregas daquele modelo não renderiza nada
  const fichaEmptyHtml = renderToStaticMarkup(
    createElement(VehicleModelDeliveries, {
      brand: "Jeep",
      model: "Compass",
      displayLabel: "Jeep Compass",
    }),
  );
  assert.equal(fichaEmptyHtml, "");
});

test("integração nas páginas /vendidos, home, ficha e script de upload R2 respeita ordem e regras do site", () => {
  const vendidosPage = readRepoFile("src/app/(site)/vendidos/page.tsx");
  assert.ok(vendidosPage.includes("RecentDeliveriesPageSection"));
  assert.ok(
    vendidosPage.indexOf("<RecentDeliveriesPageSection") <
      vendidosPage.indexOf("<InstaDeliveriesGrid"),
    "Entregas recentes deve ficar acima do grid do Instagram em /vendidos",
  );
  assert.ok(vendidosPage.includes("WhatsAppButton"));
  assert.doesNotMatch(vendidosPage, /Sua Garagem/i);

  const homePage = readRepoFile("src/app/(catalog)/page.tsx");
  assert.ok(homePage.includes("<HomeTestimonials"));
  assert.ok(homePage.includes("<HomeRecentDeliveriesStrip"));
  assert.ok(
    homePage.indexOf("<HomeTestimonials") <
      homePage.indexOf("<HomeRecentDeliveriesStrip"),
    "Faixa de entregas recentes deve vir depois dos depoimentos na home",
  );
  assert.ok(
    homePage.indexOf("<HomeRecentDeliveriesStrip") <
      homePage.indexOf('href="/vendidos"'),
    "Faixa de entregas recentes deve ficar antes do link Ver entregas e veículos vendidos",
  );

  const fichaPage = readRepoFile("src/app/(vehicle)/estoque/[id]/page.tsx");
  assert.ok(fichaPage.includes("<VehicleModelDeliveries"));
  assert.ok(
    fichaPage.indexOf("<VehicleModelDeliveries") <
      fichaPage.indexOf("<DeferredSimilarVehicles"),
    "Entregas do modelo devem ficar acima de Carros/Motos na mesma faixa",
  );
  assert.ok(
    fichaPage.indexOf("<DeferredSimilarVehicles") <
      fichaPage.indexOf("<MissingModelForm"),
    "Formulário Não encontrou o modelo? deve continuar abaixo de Carros na mesma faixa",
  );
  assert.doesNotMatch(fichaPage, /Encontre seu próximo seminovo/i);

  const uploadScript = readRepoFile("scripts/upload-vendidos-recentes-videos.ts");
  assert.match(uploadScript, /uploadR2Object/);
  assert.match(uploadScript, /video\/mp4/);
  assert.match(uploadScript, /--dry-run/);
  assert.match(uploadScript, /--send/);
  assert.doesNotMatch(uploadScript, /console\.(?:log|error|warn)\([^)]*apiToken/);
});
