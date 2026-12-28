import { test, expect, devices } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const db = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
if (
  process.env.E2E_TEST !== "1" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
  !["/ci", "/garagem_e2e"].includes(db.pathname)
) {
  throw new Error("Vídeos E2E exige banco local dedicado.");
}

const port = Number(process.env.E2E_PORT || 3362);
const MAIN_ORIGIN = `http://127.0.0.1:${port}`;
const VIDEOS_ORIGIN = `http://videos.localhost:${port}`;
const STATE_FILE =
  process.env.E2E_VIDEOS_MOCK_STATE_FILE ||
  join(tmpdir(), `garagem-e2e-videos-mock-${port}.json`);

const prisma = new PrismaClient();

type MockDriveState = {
  folders: Record<string, { id: string; name: string }>;
  sessions: Record<
    string,
    {
      sessionId: string;
      fileId: string;
      loteId: string;
      name: string;
      size: number;
      mimeType: string;
      origin: string;
    }
  >;
  completedFiles: Record<
    string,
    {
      id: string;
      loteId: string;
      name: string;
      size: string;
      md5Checksum: string;
      mimeType: string;
    }
  >;
  manifests: Record<
    string,
    {
      fileId: string;
      content: {
        versao: number;
        loteId: string;
        nome: string;
        descricao: string;
        status: string;
        totalBytes: number;
        origem: string;
        arquivos: Array<{
          nome: string;
          driveFileId: string;
          tamanho: number;
          md5: string | null;
          original: boolean;
        }>;
        webhook?: { ok: boolean; status: number | null };
      };
    }
  >;
  webhooks: Array<{
    signature: string | null;
    rawBody: string;
    body: {
      evento: string;
      loteId: string;
      nome: string;
      status: string;
      manifestFileId: string;
      totalBytes: number;
      arquivos: unknown[];
    };
  }>;
};

function resetMockState() {
  const initial: MockDriveState = {
    folders: {},
    sessions: {},
    completedFiles: {},
    manifests: {},
    webhooks: [],
  };
  writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2), "utf8");
}

function readMockState(): MockDriveState {
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as MockDriveState;
}

function markFileCompletedInMockState(sessionId: string) {
  const state = readMockState();
  const sess = state.sessions[sessionId];
  if (!sess) return null;
  const completed = {
    id: sess.fileId,
    loteId: sess.loteId,
    name: sess.name,
    size: String(sess.size),
    md5Checksum: `md5_${sess.fileId}`,
    mimeType: sess.mimeType,
  };
  state.completedFiles[sess.fileId] = completed;
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  return completed;
}

const iphone15 = devices["iPhone 15"];

test.describe("Garagem Vídeos (subdomínio isolado e upload resumable)", () => {
  // Executa na viewport/device de iPhone 15 no projeto mobile-390 para evitar 4x duplicação
  test.beforeEach(({ }, testInfo) => {
    test.skip(
      testInfo.project.name !== "mobile-390",
      "Suíte Garagem Vídeos roda em viewport dedicada de iPhone 15 (mobile-390).",
    );
    resetMockState();
  });

  test.afterAll(async () => {
    try {
      rmSync(STATE_FILE, { force: true });
    } catch {
      // ignora limpeza
    }
    await prisma.$disconnect();
  });

  test("isola hosts: principal bloqueia videos-app e subdomínio bloqueia o site", async ({
    request,
  }) => {
    // Host principal não expõe /videos-app nem /api/videos/*
    const mainVideosPage = await request.get(`${MAIN_ORIGIN}/videos-app`);
    expect(mainVideosPage.status()).toBe(404);

    const mainVideosApi = await request.post(`${MAIN_ORIGIN}/api/videos/lotes`, {
      data: { descricao: "Teste" },
    });
    expect(mainVideosApi.status()).toBe(404);

    // Host de vídeos não expõe o site (/estoque, /admin, /videos-app direto)
    const videosEstoque = await request.get(`${VIDEOS_ORIGIN}/estoque`);
    expect(videosEstoque.status()).toBe(404);
    expect(await videosEstoque.text()).not.toContain("Seminovos");

    const videosAdmin = await request.get(`${VIDEOS_ORIGIN}/admin`);
    expect(videosAdmin.status()).toBe(404);

    // Manifest próprio servido no host de vídeos
    const manifestRes = await request.get(`${VIDEOS_ORIGIN}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.name).toBe("Garagem Vídeos");
    expect(manifest.short_name).toBe("Vídeos");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(
      manifest.icons.some((icon) => icon.src.startsWith("/videos-icons/")),
    ).toBeTruthy();

    for (const host of ["preview.example.test", `preview.example.test:${port}`]) {
      const options = { headers: { host }, maxRedirects: 0 };
      const login = await request.get(`${MAIN_ORIGIN}/login?x=1`, options);
      expect(login.status()).toBe(200);
      expect(login.headers()["x-robots-tag"]).toContain("noindex");
      const extraManifest = await request.get(`${MAIN_ORIGIN}/manifest.webmanifest`, options);
      expect(extraManifest.status()).toBe(200);
      expect((await extraManifest.json()).name).toBe("Garagem Vídeos");
      expect((await request.get(MAIN_ORIGIN, options)).status()).toBe(307);
      expect((await request.get(`${MAIN_ORIGIN}/estoque`, options)).status()).toBe(404);
      expect((await request.get(`${MAIN_ORIGIN}/videos-app/login`, options)).status()).toBe(404);
    }

    // Manifest do site principal continua intacto e sem conflito
    const mainManifestRes = await request.get(`${MAIN_ORIGIN}/manifest.webmanifest`);
    expect(mainManifestRes.status()).toBe(200);
    const mainManifest = (await mainManifestRes.json()) as {
      name: string;
      short_name: string;
    };
    expect(mainManifest.short_name).toBe("Garagem");
    expect(mainManifest.name).not.toBe("Garagem Vídeos");
  });

  test("login, envio em pedaços de 2 vídeos com queda 503/offline, reload no meio, retomada e manifest/webhook", async ({
    browser,
  }) => {
    const email = `videos-${randomUUID()}@local.test`;
    const password = "videos-e2e-senha-123";
    const admin = await prisma.admin.create({
      data: {
        name: "Lucas Teste",
        email,
        passwordHash: await bcrypt.hash(password, 4),
      },
    });

    const context = await browser.newContext({
      viewport: iphone15.viewport,
      userAgent: iphone15.userAgent,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    // Estado da simulação de upload resumable no navegador (page.route)
    const sessionProgress = new Map<string, number>();
    const chunkStartsBySession = new Map<string, number[]>();
    const probeCountsBySession = new Map<string, number>();
    let injected503 = false;
    let reloadTriggered = false;
    let resolveReadyForReload: (() => void) | null = null;
    const readyForReloadPromise = new Promise<void>((resolve) => {
      resolveReadyForReload = resolve;
    });

    await page.route("https://mock-drive-upload.invalid/session/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const sessionId = url.pathname.split("/").pop() || "";
      const contentRange = req.headers()["content-range"] || "";
      const corsHeaders = {
        "Access-Control-Allow-Origin": VIDEOS_ORIGIN,
        "Access-Control-Allow-Methods": "PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Range, Content-Type",
        "Access-Control-Expose-Headers": "Range",
      };

      if (req.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: corsHeaders });
        return;
      }

      const confirmed = sessionProgress.get(sessionId) ?? 0;

      // Probe de retomada: Content-Range: bytes */TOTAL
      const probeMatch = contentRange.match(/^bytes \*\/(\d+)$/);
      if (probeMatch) {
        const total = Number.parseInt(probeMatch[1], 10);
        probeCountsBySession.set(
          sessionId,
          (probeCountsBySession.get(sessionId) ?? 0) + 1,
        );
        if (confirmed >= total && total > 0) {
          const completed = markFileCompletedInMockState(sessionId);
          await route.fulfill({
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(completed),
          });
          return;
        }
        await route.fulfill({
          status: 308,
          headers: {
            ...corsHeaders,
            ...(confirmed > 0 ? { Range: `bytes=0-${confirmed - 1}` } : {}),
          },
        });
        return;
      }

      // Envio de pedaço: Content-Range: bytes START-END/TOTAL
      const chunkMatch = contentRange.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      if (!chunkMatch) {
        await route.fulfill({ status: 400, headers: corsHeaders, body: "bad range" });
        return;
      }

      const start = Number.parseInt(chunkMatch[1], 10);
      const end = Number.parseInt(chunkMatch[2], 10);
      const total = Number.parseInt(chunkMatch[3], 10);

      // Injeta uma falha 503 no primeiro segundo pedaço para validar retentativa + retomada
      if (!injected503 && start > 0) {
        injected503 = true;
        await route.fulfill({
          status: 503,
          headers: corsHeaders,
          body: "temporary unavailable",
        });
        return;
      }

      const starts = chunkStartsBySession.get(sessionId) ?? [];
      starts.push(start);
      chunkStartsBySession.set(sessionId, starts);

      // Garante que nunca regrediu para 0 depois de confirmar o primeiro pedaço
      expect(start).toBeLessThanOrEqual(confirmed);
      const nextConfirmed = Math.max(confirmed, end + 1);
      sessionProgress.set(sessionId, nextConfirmed);

      if (nextConfirmed < total) {
        await route.fulfill({
          status: 308,
          headers: {
            ...corsHeaders,
            Range: `bytes=0-${nextConfirmed - 1}`,
          },
        });
        // Dispara sinal de reload após confirmar o 1º pedaço do 1º arquivo
        if (!reloadTriggered && nextConfirmed === 8 * 1024 * 1024) {
          reloadTriggered = true;
          resolveReadyForReload?.();
        }
        return;
      }

      const completed = markFileCompletedInMockState(sessionId);
      await route.fulfill({
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        body: JSON.stringify(completed),
      });
    });

    try {
      // 1. Acesso não autenticado em / redireciona para /login
      await page.goto(`${VIDEOS_ORIGIN}/`);
      await expect(page).toHaveURL(`${VIDEOS_ORIGIN}/login`);

      // Confirma ausência de elementos do site (sem header/footer/chat/GA4/Meta)
      await expect(page.locator("header nav")).toHaveCount(0);
      await expect(page.locator("footer")).toHaveCount(0);

      // 2. Login próprio no subdomínio
      await page.getByLabel("E-mail").fill(email);
      await page.getByLabel("Senha", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Entrar" }).click();
      await expect(page).toHaveURL(`${VIDEOS_ORIGIN}/`);

      // Confirma cookie host-only videos_session
      const cookies = await context.cookies(VIDEOS_ORIGIN);
      const videosCookie = cookies.find((c) => c.name === "videos_session");
      expect(videosCookie).toBeTruthy();
      expect(videosCookie?.httpOnly).toBe(true);

      // Confirma elementos essenciais da tela de envio
      await expect(
        page.getByText(/Mantenha o app aberto e a tela ligada/i),
      ).toBeVisible();
      await expect(page.getByLabel("Descrição do lote")).toBeVisible();

      // 3. Preenche descrição e seleciona 2 arquivos sintéticos de 9 MiB (2 pedaços cada: 8 MiB + 1 MiB)
      await page.getByLabel("Descrição do lote").fill("Civic prata 2020 externo");

      const chunkedSize = 9 * 1024 * 1024;
      const buf1 = Buffer.alloc(chunkedSize, 0x41);
      const buf2 = Buffer.alloc(chunkedSize, 0x42);

      await page.locator("#videos-file-input").setInputFiles([
        { name: "civic-frente.mp4", mimeType: "video/mp4", buffer: buf1 },
        { name: "civic-interior.mp4", mimeType: "video/mp4", buffer: buf2 },
      ]);

      await expect(page.getByText("civic-frente.mp4")).toBeVisible();
      await expect(page.getByText("civic-interior.mp4")).toBeVisible();

      // 4. Inicia o envio
      await page.getByRole("button", { name: /Enviar vídeos/i }).click();

      // Espera o primeiro pedaço de 8 MiB ser confirmado e recarrega a página no meio!
      await readyForReloadPromise;
      await page.reload();

      // Simula breve queda offline e retorno online após o reload
      await context.setOffline(true);
      await page.waitForTimeout(250);
      await context.setOffline(false);

      // 5. Aguarda a retomada automática concluir ambos os arquivos e exibir "Lote enviado"
      await expect(page.getByText("Lote enviado", { exact: true })).toBeVisible({
        timeout: 25_000,
      });

      // Verifica que houve falha 503 e probe de retomada, sem nunca reenviar o byte 0
      expect(injected503).toBe(true);
      let totalProbes = 0;
      for (const count of probeCountsBySession.values()) {
        totalProbes += count;
      }
      expect(totalProbes).toBeGreaterThanOrEqual(1);

      for (const [, starts] of chunkStartsBySession) {
        const zeroCount = starts.filter((s) => s === 0).length;
        expect(zeroCount).toBe(1);
        expect(starts.some((s) => s === 8 * 1024 * 1024)).toBe(true);
      }

      // 6. Confere manifest.json e webhook no mock do servidor
      const finalState = readMockState();
      const folderIds = Object.keys(finalState.folders);
      expect(folderIds).toHaveLength(1);
      const loteId = folderIds[0]!;
      const savedManifest = finalState.manifests[loteId]?.content;
      expect(savedManifest).toBeTruthy();
      expect(savedManifest.status).toBe("completo");
      expect(savedManifest.origem).toBe("garagem-videos");
      expect(savedManifest.arquivos).toHaveLength(2);
      expect(savedManifest.totalBytes).toBe(chunkedSize * 2);
      expect(savedManifest.webhook).toEqual({ ok: true, status: 200 });

      expect(finalState.webhooks).toHaveLength(1);
      const hook = finalState.webhooks[0]!;
      expect(hook.body.evento).toBe("lote.concluido");
      expect(hook.body.loteId).toBe(loteId);
      expect(hook.body.status).toBe("completo");
      const expectedSig = `sha256=${createHmac("sha256", "e2e-videos-webhook-secret").update(hook.rawBody).digest("hex")}`;
      expect(hook.signature).toBe(expectedSig);

      // 7. Logout limpa a sessão e volta para /login
      await page.getByRole("button", { name: /^Sair/i }).click();
      await expect(page).toHaveURL(`${VIDEOS_ORIGIN}/login`);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
      await prisma.admin.delete({ where: { id: admin.id } });
    }
  });
});
