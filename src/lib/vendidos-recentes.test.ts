import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HomeRecentDeliveriesStrip,
  RecentDeliveriesPageSection,
  VehicleModelDeliveries,
} from "@/components/site/RecentDeliveries";
import { RecentDeliveryCard } from "@/components/site/RecentDeliveryCard";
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
  isE2eVideosLiveOverrideEnabled,
  isValidRecentDeliveryLqip,
  matchesRecentDeliveryModel,
  normalizeDeliveryBrand,
  normalizeDeliveryModel,
  pickFallbackWidth,
  resolveRecentDeliveryItem,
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

test("buildRecentDeliveryVideoUrl valida file e prefixo, respeita R2_PUBLIC_URL e rejeita entradas inválidas", () => {
  const prev = process.env.R2_PUBLIC_URL;
  try {
    delete process.env.R2_PUBLIC_URL;
    assert.equal(
      buildRecentDeliveryVideoUrl("vendidos-recentes/videos/", "2026-12-voyage-branco.mp4"),
      `${PHOTO_R2_ORIGIN}/vendidos-recentes/videos/2026-12-voyage-branco.mp4`,
    );

    process.env.R2_PUBLIC_URL = "https://midia.suagaragem.net/";
    assert.equal(
      buildRecentDeliveryVideoUrl("/vendidos-recentes/videos", "2026-12-voyage-branco.mp4"),
      "https://midia.suagaragem.net/vendidos-recentes/videos/2026-12-voyage-branco.mp4",
    );

    // Arquivos inválidos: traversal, barra, extensão diferente, caracteres inválidos
    for (const badFile of [
      "../segredo.mp4",
      "2026..voyage.mp4",
      "/2026-12-voyage-branco.mp4",
      "sub/2026-12-voyage-branco.mp4",
      "sub\\2026-12-voyage-branco.mp4",
      "-invalido.mp4",
      "2026-12-voyage.webm",
      "video com espaco.mp4",
      "",
    ]) {
      assert.equal(
        buildRecentDeliveryVideoUrl("vendidos-recentes/videos/", badFile),
        null,
        `deveria rejeitar file=${JSON.stringify(badFile)}`,
      );
    }

    // Prefixos inválidos: traversal, barra invertida, segmento vazio ou inválido
    for (const badPrefix of [
      "",
      "/",
      "vendidos-recentes/../outro/",
      "vendidos-recentes\\videos/",
      "vendidos-recentes//videos/",
      "vendidos recentes/videos/",
    ]) {
      assert.equal(
        buildRecentDeliveryVideoUrl(badPrefix, "2026-12-voyage-branco.mp4"),
        null,
        `deveria rejeitar prefix=${JSON.stringify(badPrefix)}`,
      );
    }

    // resolveRecentDeliveryItem descarta vídeo inválido sem quebrar o card
    const sampleWithVideo = getRecentDeliveriesManifest().items.find((it) => it.video);
    assert.ok(sampleWithVideo?.video);
    const resolvedBadFile = resolveRecentDeliveryItem(
      {
        ...sampleWithVideo,
        video: { ...sampleWithVideo.video, file: "../hack.mp4" },
      },
      {
        videosLive: true,
        videoKeyPrefix: "vendidos-recentes/videos/",
        r2Origin: "https://midia.suagaragem.net",
      },
    );
    assert.ok(resolvedBadFile);
    assert.equal(resolvedBadFile.video, null);

    const resolvedBadPrefix = resolveRecentDeliveryItem(sampleWithVideo, {
      videosLive: true,
      videoKeyPrefix: "vendidos/../videos/",
      r2Origin: "https://midia.suagaragem.net",
    });
    assert.ok(resolvedBadPrefix);
    assert.equal(resolvedBadPrefix.video, null);
  } finally {
    if (prev === undefined) delete process.env.R2_PUBLIC_URL;
    else process.env.R2_PUBLIC_URL = prev;
  }
});

test("isE2eVideosLiveOverrideEnabled só ativa vídeos com E2E_TEST=1 fora da Vercel", () => {
  const prevE2e = process.env.E2E_TEST;
  const prevOverride = process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE;
  const prevVercel = process.env.VERCEL;
  try {
    delete process.env.E2E_TEST;
    delete process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE;
    delete process.env.VERCEL;
    assert.equal(isE2eVideosLiveOverrideEnabled(), false);
    assert.ok(getRecentDeliveries().every((it) => it.video === null));

    process.env.E2E_TEST = "1";
    assert.equal(isE2eVideosLiveOverrideEnabled(), true);
    assert.ok(getRecentDeliveries().some((it) => it.video !== null));

    process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE = "0";
    assert.equal(isE2eVideosLiveOverrideEnabled(), false);

    delete process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE;
    process.env.VERCEL = "1";
    assert.equal(isE2eVideosLiveOverrideEnabled(), false);
  } finally {
    if (prevE2e === undefined) delete process.env.E2E_TEST;
    else process.env.E2E_TEST = prevE2e;
    if (prevOverride === undefined) delete process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE;
    else process.env.E2E_RECENT_DELIVERIES_VIDEOS_LIVE = prevOverride;
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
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

const ALLOWED_PUBLIC_EXTENSIONS = new Set([".webp"]);

function listAllFilesUnder(
  dir: string,
  prefix = "",
  visitedRealDirs = new Set<string>(),
): { files: string[]; symlinks: string[] } {
  const realDir = realpathSync(dir);
  if (visitedRealDirs.has(realDir)) {
    return { files: [], symlinks: [] };
  }
  visitedRealDirs.add(realDir);

  const files: string[] = [];
  const symlinks: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(dir, entry.name);

    if (entry.isSymbolicLink()) {
      symlinks.push(rel);
      try {
        const targetStat = statSync(full);
        if (targetStat.isDirectory()) {
          const nested = listAllFilesUnder(full, rel, visitedRealDirs);
          files.push(...nested.files);
          symlinks.push(...nested.symlinks);
        } else {
          files.push(rel);
        }
      } catch {
        // Symlink quebrado ainda entra na listagem para falhar explicitamente.
        files.push(rel);
      }
      continue;
    }

    if (entry.isDirectory()) {
      const nested = listAllFilesUnder(full, rel, visitedRealDirs);
      files.push(...nested.files);
      symlinks.push(...nested.symlinks);
    } else {
      files.push(rel);
    }
  }

  return { files, symlinks };
}

function auditPublicVendidosDir(
  dir: string,
  prefix: string,
  referencedFiles: ReadonlySet<string>,
) {
  const { files, symlinks } = listAllFilesUnder(dir, prefix);
  const disallowedExtensionFiles = files.filter(
    (rel) => !ALLOWED_PUBLIC_EXTENSIONS.has(extname(rel).toLowerCase()),
  );
  const orphanFiles = files.filter((rel) => !referencedFiles.has(rel));
  return {
    files,
    symlinks,
    disallowedExtensionFiles,
    orphanFiles,
  };
}

test("manifesto vendidos-recentes.json é íntegro, sincronizado com public/ e sem arquivos órfãos", () => {
  const manifest = getRecentDeliveriesManifest();
  assert.equal(manifest.videoKeyPrefix, "vendidos-recentes/videos/");
  assert.equal(manifest.videosLive, false);
  assert.ok(
    manifest.items.length >= 20,
    `manifesto deve conter piso absoluto de ao menos 20 entregas (encontrou ${manifest.items.length})`,
  );
  assert.ok(
    manifest.items.length > RECENT_DELIVERIES_PAGE_SIZE,
    "manifesto deve conter mais entregas que uma página",
  );

  const seenIds = new Set<string>();
  const referencedFiles = new Set<string>();
  let photoCount = 0;
  let videoCount = 0;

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
      photoCount += 1;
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
        referencedFiles.add(rel);
      }
    }

    if (item.video) {
      videoCount += 1;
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
        referencedFiles.add(rel);
      }
    }

    const caption = formatRecentDeliveryCaption(item);
    assert.doesNotMatch(caption, /Sua Garagem|R\$\s*\d|parcela/i);
  }

  assert.ok(photoCount > 0, "manifesto deve conter fotos");
  assert.ok(videoCount > 0, "manifesto deve conter vídeos");
  assert.ok(
    referencedFiles.size >= 100,
    `manifesto deve referenciar piso absoluto de ao menos 100 arquivos (encontrou ${referencedFiles.size})`,
  );

  // Varre TODOS os arquivos de public/vendidos-recentes/ (incluindo subpastas e symlinks):
  // qualquer extensão fora da allowlist .webp (case-insensitive) ou arquivo não citado no JSON falha.
  const audit = auditPublicVendidosDir(
    join(repoRoot, "public/vendidos-recentes"),
    "vendidos-recentes",
    referencedFiles,
  );
  assert.deepEqual(
    audit.symlinks,
    [],
    `symlinks não permitidos em public/vendidos-recentes/: ${audit.symlinks.join(", ")}`,
  );
  assert.deepEqual(
    audit.disallowedExtensionFiles,
    [],
    `arquivos fora da allowlist .webp em public/vendidos-recentes/: ${audit.disallowedExtensionFiles.join(", ")}`,
  );
  assert.deepEqual(
    audit.orphanFiles,
    [],
    `arquivos órfãos em public/vendidos-recentes/: ${audit.orphanFiles.join(", ")}`,
  );
  assert.equal(audit.files.length, referencedFiles.size);

  // Guarda intencional de regressão da regra "sem valor de parcela":
  // o vídeo original do HB20S de outubro (2026-10-hb20s) exibia conversa de WhatsApp com valor
  // de parcela e foi removido, mantendo apenas a foto com ano 2024. Não remova esta asserção
  // nem reintroduza vídeo neste item; só atualize se o registro for legitimamente removido/renomeado.
  const hb20sOct = manifest.items.find((it) => it.id === "2026-10-hb20s");
  assert.ok(hb20sOct, "manifesto deve manter a foto do HB20S de outubro");
  assert.equal(hb20sOct.year, "2024");
  assert.ok(hb20sOct.photo !== null);
  assert.equal(hb20sOct.video, null);

  // Confere que o item sem modelo do manifesto nunca entra no casamento de ficha.
  const noModelItem = manifest.items.find((it) => it.model === null);
  assert.ok(noModelItem, "manifesto deve conter o item sem modelo confirmado");
  const vwMatches = getRecentDeliveriesForVehicle({ brand: "Volkswagen", model: "Gol" });
  assert.ok(vwMatches.every((it) => it.id !== noModelItem.id));
});

test("varredura de órfãos detecta extensões fora da allowlist .webp, caixa diferente, subpastas e symlinks", () => {
  const sandbox = mkdtempSync(join(tmpdir(), "vendidos-audit-test-"));
  try {
    const publicDir = join(sandbox, "vendidos-recentes");
    const postersDir = join(publicDir, "posters");
    const externalDir = join(sandbox, "externo");
    mkdirSync(postersDir, { recursive: true });
    mkdirSync(externalDir, { recursive: true });

    // Arquivo válido citado no manifesto
    writeFileSync(join(publicDir, "ok-400.webp"), "webp");
    // Extensões proibidas (minúscula e maiúscula) e arquivo sem extensão
    writeFileSync(join(publicDir, "vazado.mp4"), "mp4");
    writeFileSync(join(postersDir, "foto.JPG"), "jpg");
    writeFileSync(join(postersDir, "README"), "txt");
    // .WEBP maiúsculo e .webp órfão não citados no manifesto
    writeFileSync(join(publicDir, "orfao-400.WEBP"), "webp-upper");
    writeFileSync(join(postersDir, "orfao-poster-400.webp"), "webp-orphan");
    // Symlink de diretório (com arquivo .MP4 dentro), symlink de arquivo, ciclo e symlink quebrado
    writeFileSync(join(externalDir, "clipe.MP4"), "mp4-symlink");
    symlinkSync(externalDir, join(publicDir, "link-dir"));
    symlinkSync(join(externalDir, "clipe.MP4"), join(publicDir, "link-file.mp4"));
    symlinkSync(publicDir, join(publicDir, "link-ciclo"));
    symlinkSync(join(sandbox, "nao-existe.webp"), join(publicDir, "link-quebrado.webp"));

    const referenced = new Set(["vendidos-recentes/ok-400.webp"]);
    const audit = auditPublicVendidosDir(publicDir, "vendidos-recentes", referenced);

    assert.deepEqual(
      [...audit.disallowedExtensionFiles].sort(),
      [
        "vendidos-recentes/link-dir/clipe.MP4",
        "vendidos-recentes/link-file.mp4",
        "vendidos-recentes/posters/README",
        "vendidos-recentes/posters/foto.JPG",
        "vendidos-recentes/vazado.mp4",
      ],
    );
    assert.deepEqual(
      [...audit.orphanFiles].sort(),
      [
        "vendidos-recentes/link-dir/clipe.MP4",
        "vendidos-recentes/link-file.mp4",
        "vendidos-recentes/link-quebrado.webp",
        "vendidos-recentes/orfao-400.WEBP",
        "vendidos-recentes/posters/README",
        "vendidos-recentes/posters/foto.JPG",
        "vendidos-recentes/posters/orfao-poster-400.webp",
        "vendidos-recentes/vazado.mp4",
      ],
    );
    assert.deepEqual(
      [...audit.symlinks].sort(),
      [
        "vendidos-recentes/link-ciclo",
        "vendidos-recentes/link-dir",
        "vendidos-recentes/link-file.mp4",
        "vendidos-recentes/link-quebrado.webp",
      ],
    );
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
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
  assert.match(pageHtmlLive, /<dialog\b[^>]*aria-describedby=/);
  assert.match(
    pageHtmlLive,
    /Vídeo da entrega\. Use os controles do player; Esc fecha\./,
  );
  // <video> NÃO pode ser montado antes do clique do usuário (lazy/facade).
  assert.doesNotMatch(pageHtmlLive, /<video\b/);

  // RecentDeliveryCard: com vídeo usa alt="" (o botão de play descreve); sem vídeo mantém alt descritivo.
  const cardWithVideoHtml = renderToStaticMarkup(
    createElement(RecentDeliveryCard, {
      item: withVideo,
      sizes: "46vw",
    }),
  );
  assert.match(cardWithVideoHtml, /<img\b[^>]*alt=""/);

  const cardWithoutVideoHtml = renderToStaticMarkup(
    createElement(RecentDeliveryCard, {
      item: photoOnly,
      sizes: "46vw",
    }),
  );
  assert.match(
    cardWithoutVideoHtml,
    new RegExp(`alt="${photoOnly.alt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`),
  );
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

  // Ficha com modelo presente nas entregas (Toyota Corolla -> 1 item após remover 2026-10-corolla-2018)
  const corollaMatches = getRecentDeliveriesForVehicle({
    brand: "Toyota",
    model: "Corolla XEi 2.0",
  });
  assert.ok(corollaMatches.length >= 1);
  assert.ok(corollaMatches.length <= RECENT_DELIVERIES_FICHA_LIMIT);
  assert.ok(corollaMatches.every((it) => it.id !== "2026-10-corolla-2018"));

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
  assert.match(uploadScript, /createReadStream/);
  assert.match(uploadScript, /MAX_VIDEO_BYTES/);
  assert.match(uploadScript, /NOVO nome de arquivo/);
  assert.doesNotMatch(uploadScript, /console\.(?:log|error|warn)\([^)]*apiToken/);

  const dialogSource = readRepoFile(
    "src/components/site/RecentDeliveryVideoDialog.tsx",
  );
  assert.match(dialogSource, /aria-describedby=\{descId\}/);
  assert.match(dialogSource, /tabIndex=\{-1\}/);
  assert.match(dialogSource, /video\.focus\(\)/);
});

test("CLI upload-vendidos-recentes-videos valida argumentos, faltantes (dry-run e send) e limite de 40 MB", () => {
  const scriptPath = join(repoRoot, "scripts/upload-vendidos-recentes-videos.ts");
  const tsxBin = join(repoRoot, "node_modules/.bin/tsx");
  const runCli = (args: string[]) =>
    spawnSync(tsxBin, [scriptPath, ...args], {
      cwd: repoRoot,
      encoding: "utf8",
    });

  // --dir sem valor ou seguido de outra flag -> erro de uso claro
  const missingDirVal = runCli(["--dir", "--send"]);
  assert.notEqual(missingDirVal.status, 0);
  assert.match(missingDirVal.stderr, /Uso inválido.*--dir/);

  const missingManifestVal = runCli(["--dir", tmpdir(), "--manifest"]);
  assert.notEqual(missingManifestVal.status, 0);
  assert.match(missingManifestVal.stderr, /Uso inválido.*--manifest/);

  const sandboxDir = mkdtempSync(join(tmpdir(), "vendidos-upload-test-"));
  try {
    const manifestFile = join(sandboxDir, "manifest.json");
    writeFileSync(
      manifestFile,
      JSON.stringify({
        videoKeyPrefix: "vendidos-recentes/videos/",
        videosLive: false,
        items: [
          {
            id: "a",
            month: "2026-12",
            brand: "VW",
            model: "Voyage",
            year: null,
            color: null,
            city: null,
            art: false,
            photo: null,
            video: {
              file: "2026-12-a.mp4",
              width: 720,
              height: 1280,
              durationSec: 10,
              poster: { width: 720, height: 1280, widths: [400], base: "/x", lqip: "" },
            },
          },
          {
            id: "b",
            month: "2026-12",
            brand: "Ford",
            model: "Ka",
            year: null,
            color: null,
            city: null,
            art: false,
            photo: null,
            video: {
              file: "2026-12-b.mp4",
              width: 720,
              height: 1280,
              durationSec: 12,
              poster: { width: 720, height: 1280, widths: [400], base: "/y", lqip: "" },
            },
          },
        ],
      }),
    );

    // Cria diretório com apenas 1 dos 2 vídeos do manifesto
    const fsVideosDir = mkdtempSync(join(sandboxDir, "vids-"));
    writeFileSync(join(fsVideosDir, "2026-12-a.mp4"), Buffer.from("fake-mp4-data"));

    // 1. Sem --send (dry-run): lista o faltante e sai com código != 0
    const dryMissing = runCli(["--dir", fsVideosDir, "--manifest", manifestFile]);
    assert.notEqual(dryMissing.status, 0);
    assert.match(dryMissing.stderr, /2026-12-b\.mp4/);
    assert.match(dryMissing.stdout, /\[dry-run\] PUT vendidos-recentes\/videos\/2026-12-a\.mp4/);

    // 2. Com --send: erro fatal antes de enviar qualquer coisa (não precisa nem de R2)
    const sendMissing = runCli([
      "--dir",
      fsVideosDir,
      "--manifest",
      manifestFile,
      "--send",
    ]);
    assert.notEqual(sendMissing.status, 0);
    assert.match(sendMissing.stderr, /Envio abortado.*2026-12-b\.mp4|Faltando no diretório/);
    assert.doesNotMatch(sendMissing.stdout, /\[ok /);

    // 3. Adiciona o segundo vídeo dentro do limite -> dry-run passa com código 0
    writeFileSync(join(fsVideosDir, "2026-12-b.mp4"), Buffer.from("fake-mp4-data-2"));
    const dryOk = runCli(["--dir", fsVideosDir, "--manifest", manifestFile]);
    assert.equal(dryOk.status, 0, dryOk.stderr);
    assert.match(dryOk.stdout, /Simulação concluída: 2 vídeo\(s\)/);

    // 4. Vídeo acima de 40 MB (arquivo esparso) -> erro claro de limite
    truncateSync(join(fsVideosDir, "2026-12-b.mp4"), 41 * 1024 * 1024);
    const oversized = runCli(["--dir", fsVideosDir, "--manifest", manifestFile]);
    assert.notEqual(oversized.status, 0);
    assert.match(oversized.stderr, /limite permitido.*40\.00 MB/i);
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true });
  }
});
