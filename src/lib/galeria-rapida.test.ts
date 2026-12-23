import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { VehicleGallery } from "@/components/site/VehicleGallery";

const gallerySource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../components/site/VehicleGallery.tsx"),
  "utf8",
);

test("galeria da ficha carrega só a capa com loading eager (vizinha lazy) e não baixa todas de uma vez", () => {
  const photos = ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    url: `https://pub-teste.r2.dev/${id}-g800.webp`,
  }));

  const html = renderToStaticMarkup(
    createElement(VehicleGallery, { photos, alt: "Fiat Strada" }),
  );

  const slides = html.match(/<li\b[\s\S]*?<\/li>/g) ?? [];
  assert.equal(slides.length, 5);

  // Apenas o slide 0 (capa/LCP) carrega eager com alta prioridade.
  assert.match(slides[0], /<img\b/, "slide 0 deve renderizar <img>");
  assert.doesNotMatch(slides[0], /loading="lazy"/, "slide 0 não pode ter loading=\"lazy\"");
  assert.match(slides[0], /loading="eager"/, "slide 0 deve ter loading=\"eager\"");

  // Slide vizinho (1) já fica montado para o snap, mas em lazy para não disputar banda do LCP.
  assert.match(slides[1], /<img\b/, "slide 1 deve renderizar <img>");
  assert.match(slides[1], /loading="lazy"/, "slide 1 deve usar loading=\"lazy\"");
  assert.doesNotMatch(slides[1], /loading="eager"/, "slide 1 não pode ter loading=\"eager\"");

  // Slides distantes (2, 3 e 4) ainda não baixam na abertura.
  for (const idx of [2, 3, 4]) {
    assert.doesNotMatch(slides[idx], /<img\b/, `slide ${idx} não deve baixar na abertura`);
    assert.doesNotMatch(slides[idx], /bg-asphalt/, `slide ${idx} não deve usar fundo preto`);
  }

  // Apenas a capa tem alta prioridade; vizinha baixa sem disputar o LCP.
  assert.match(slides[0], /fetchPriority="high"/);
  assert.match(slides[0], /decoding="sync"/);
  assert.match(slides[0], /object-contain/);
  assert.match(slides[0], /bg-gradient-to-br/);
  assert.doesNotMatch(slides[0], /data-photo-lqip/);
  assert.equal(
    (slides[0].match(/<img\b/g) ?? []).length,
    1,
    "sem LQIP, a capa mantém só a foto real e o degradê de fallback",
  );
  assert.doesNotMatch(slides[1], /fetchPriority="high"/);
  assert.doesNotMatch(slides[2], /fetchPriority="high"/);
});

test("capa recebe LQIP inline no HTML sem segunda imagem cheia só para o blur", () => {
  const coverLqip =
    "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
  const html = renderToStaticMarkup(
    createElement(VehicleGallery, {
      photos: [{ id: "a", url: "https://pub-teste.r2.dev/a-g800.webp" }],
      alt: "Fiat Strada",
      coverLqip,
    }),
  );
  const slide = html.match(/<li\b[\s\S]*?<\/li>/)?.[0] ?? "";

  assert.match(slide, /data-photo-lqip=""/);
  assert.match(slide, /background-image:url\(/);
  assert.match(slide, /data:image\/webp;base64,/);
  assert.match(slide, /bg-cover bg-center blur-2xl/);

  const images = slide.match(/<img\b[^>]*>/g) ?? [];
  assert.equal(images.length, 1, "a única <img> da capa deve ser a foto real");
  assert.match(images[0], /alt="Fiat Strada/);
  assert.match(images[0], /fetchPriority="high"/);
  assert.match(images[0], /decoding="sync"/);
  assert.match(images[0], /object-contain/);
  assert.doesNotMatch(images[0], /alt=""/);
});

test("controles da galeria ficam fora do palco da foto, sem cobrir o LCP, e ainda abrem o lightbox", () => {
  const coverLqip =
    "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
  const photos = ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    url: `https://pub-teste.r2.dev/${id}-g800.webp`,
  }));

  const html = renderToStaticMarkup(
    createElement(VehicleGallery, { photos, alt: "Fiat Strada", coverLqip }),
  );
  const controlsStart = html.indexOf('data-gallery-controls=""');
  assert.ok(controlsStart > 0, "faixa de controles deve existir fora do palco");

  const stageHtml = html.slice(0, controlsStart);
  const thumbsStart = html.indexOf('hidden h-[4.25rem] lg:block');
  const controlsHtml = html.slice(controlsStart, thumbsStart > controlsStart ? thumbsStart : undefined);

  // Palco da foto: termina logo depois do </ul>, sem chrome sobreposto.
  assert.match(stageHtml, /<\/ul><\/div><div\s*$/);
  assert.doesNotMatch(stageHtml, />Ver as 5 fotos<|>Ampliar foto</);
  assert.doesNotMatch(stageHtml, /aria-label="Foto anterior"|aria-label="Próxima foto"/);
  assert.doesNotMatch(stageHtml, /aria-live="polite"|1\/5/);
  assert.match(stageHtml, /data-photo-lqip=""/);
  assert.match(stageHtml, /object-contain/);

  // Controles fora da foto: sem absolute/fixed e sem faixa preta chapada.
  assert.match(controlsHtml, />Ver as 5 fotos</);
  assert.match(controlsHtml, /aria-label="Foto anterior"/);
  assert.match(controlsHtml, /aria-label="Próxima foto"/);
  assert.match(controlsHtml, /aria-live="polite"[^>]*>1\/5</);
  assert.doesNotMatch(controlsHtml, /\babsolute\b|\bfixed\b/);
  assert.doesNotMatch(controlsHtml, /\bbg-black\b|\bbg-asphalt\b/);
  assert.doesNotMatch(controlsHtml, /\btext-xs\b/);

  // Com 1 foto: botão "Ampliar foto" fora do palco, sem setas nem contador.
  const singleHtml = renderToStaticMarkup(
    createElement(VehicleGallery, { photos: [photos[0]], alt: "Fiat Strada", coverLqip }),
  );
  const singleControlsStart = singleHtml.indexOf('data-gallery-controls=""');
  assert.ok(singleControlsStart > 0);
  assert.doesNotMatch(singleHtml.slice(0, singleControlsStart), />Ampliar foto</);
  assert.match(singleHtml.slice(singleControlsStart), />Ampliar foto</);
  assert.doesNotMatch(singleHtml.slice(singleControlsStart), /Foto anterior|Próxima foto|aria-live/);

  // Clique no botão continua abrindo o PhotoLightbox.
  const controlsSrc = gallerySource.slice(gallerySource.indexOf('data-gallery-controls=""'));
  assert.match(
    controlsSrc,
    /onClick=\{\(\) => setZoomOpen\(true\)\}[\s\S]*?Ver as \$\{total\} fotos[\s\S]*?Ampliar foto/,
  );
  assert.match(controlsSrc, /\{zoomOpen \? \([\s\S]*?<PhotoLightbox/);
});
