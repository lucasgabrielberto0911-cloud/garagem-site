import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { stubPageFotos } from "./stub-fotos";

type RecentManifest = {
  items: Array<{
    id: string;
    video: { file: string } | null;
  }>;
};

const manifest = JSON.parse(
  readFileSync(
    join(process.cwd(), "src/data/vendidos-recentes.json"),
    "utf8",
  ),
) as RecentManifest;

const totalRecentDeliveries = manifest.items.length;

test("seção Entregas recentes aparece no topo de /vendidos, pagina com Ver mais entregas e player modal monta <video> só no clique com foco acessível", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("garagem_consent", "essential"),
  );
  await stubPageFotos(page);

  const requestedVideos: string[] = [];
  await page.route("**/*.mp4", (route) => {
    requestedVideos.push(route.request().url());
    return route.fulfill({
      status: 200,
      contentType: "video/mp4",
      body: Buffer.alloc(0),
    });
  });

  await page.goto("/vendidos");

  // 1. Seção "Entregas recentes" no topo, acima da grade do Instagram.
  const recentSection = page.locator("[data-recent-deliveries-section]");
  const instaSection = page.locator("[data-insta-deliveries]");
  await expect(recentSection).toBeVisible();
  await expect(instaSection).toBeVisible();
  await expect(
    recentSection.getByRole("heading", {
      level: 2,
      name: "Entregas recentes",
    }),
  ).toBeVisible();

  const recentBox = await recentSection.boundingBox();
  const instaBox = await instaSection.boundingBox();
  expect(recentBox).not.toBeNull();
  expect(instaBox).not.toBeNull();
  expect(recentBox!.y).toBeLessThan(instaBox!.y);

  // 2. Grade inicia com 12 itens e "Ver mais entregas" aumenta a contagem com aria-live.
  const gridItems = recentSection.locator("[data-recent-deliveries-grid] > li");
  const initialCount = Math.min(12, totalRecentDeliveries);
  await expect(gridItems).toHaveCount(initialCount);

  const loadMoreBtn = recentSection.getByRole("button", {
    name: "Ver mais entregas",
    exact: true,
  });
  const liveStatus = recentSection.locator("[data-recent-deliveries-status]");
  await expect(liveStatus).toHaveAttribute("aria-live", "polite");

  if (totalRecentDeliveries > initialCount) {
    await expect(loadMoreBtn).toBeVisible();
    await loadMoreBtn.click();
    const expectedSecondCount = Math.min(24, totalRecentDeliveries);
    await expect(gridItems).toHaveCount(expectedSecondCount);
    await expect(liveStatus).toHaveText(
      `Mais ${expectedSecondCount - initialCount} entregas recentes carregadas`,
    );
  }

  // 3. Antes do clique no play: zero <video> montado e zero requisição .mp4.
  const dialog = recentSection.locator("[data-recent-delivery-dialog]");
  const video = recentSection.locator("[data-recent-delivery-video]");
  await expect(dialog).not.toBeVisible();
  await expect(video).toHaveCount(0);
  expect(requestedVideos).toHaveLength(0);

  // 4. Botão de play ativo no servidor E2E (via E2E_TEST=1).
  const firstPlayBtn = recentSection
    .locator("[data-recent-delivery-play]")
    .first();
  await expect(firstPlayBtn).toBeVisible();

  // Card com botão de play tem img alt="" (sem anúncio duplicado); card sem vídeo mantém alt descritivo.
  const cardWithVideoImg = firstPlayBtn.locator("..").locator("img");
  await expect(cardWithVideoImg).toHaveAttribute("alt", "");

  const cardWithoutVideo = gridItems
    .filter({ hasNot: page.locator("[data-recent-delivery-play]") })
    .first();
  if ((await cardWithoutVideo.count()) > 0) {
    const plainAlt =
      (await cardWithoutVideo.locator("img").getAttribute("alt")) ?? "";
    expect(plainAlt).toMatch(/entregue a cliente da Garagem$/);
  }

  // 5. Clique no play abre o <dialog>, monta <video> sob demanda e move foco para o <video>.
  await firstPlayBtn.click();

  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("open", "");
  const describedById = await dialog.getAttribute("aria-describedby");
  expect(describedById).toBeTruthy();
  await expect(page.locator(`[id="${describedById}"]`)).toHaveText(
    "Vídeo da entrega. Use os controles do player; Esc fecha.",
  );

  await expect(video).toHaveCount(1);
  await expect(video).toHaveAttribute("controls", "");
  await expect(video).toHaveAttribute("playsinline", "");
  await expect(video).toHaveAttribute("preload", "none");
  await expect(video).toHaveAttribute("tabindex", "-1");
  const videoSrc = (await video.getAttribute("src")) ?? "";
  expect(videoSrc).toMatch(/^https?:\/\/.+\/vendidos-recentes\/videos\/.+\.mp4$/);
  await expect(video).toBeFocused();

  // 6. Tecla Escape fecha o dialog, desmonta <video> e devolve foco ao botão de origem.
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(video).toHaveCount(0);
  await expect(firstPlayBtn).toBeFocused();

  // 7. Reabrir e fechar pelo botão "Fechar vídeo" também desmonta e devolve o foco.
  await firstPlayBtn.click();
  await expect(dialog).toBeVisible();
  await expect(video).toHaveCount(1);
  await dialog.getByRole("button", { name: "Fechar vídeo", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(video).toHaveCount(0);
  await expect(firstPlayBtn).toBeFocused();
});
