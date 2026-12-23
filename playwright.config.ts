import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

if (process.env.E2E_TEST !== "1") throw new Error("Use E2E_TEST=1 com o banco local de testes.");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
if (!["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) || !["/ci", "/garagem_e2e"].includes(database.pathname)) throw new Error("Browser E2E aceita apenas o banco local dedicado.");
if (process.env.LEAD_WEBHOOK_URL || process.env.RESEND_API_KEY || process.env.LEAD_NOTIFY_TO || process.env.LEAD_NOTIFY_EMAIL) throw new Error("Desligue notificações externas no E2E.");
const port = Number(process.env.E2E_PORT || 3362);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("E2E_PORT deve ser uma porta entre 1024 e 65535.");
const baseURL = `http://127.0.0.1:${port}`;
const videosMockStateFile = process.env.E2E_VIDEOS_MOCK_STATE_FILE || join(tmpdir(), `garagem-e2e-videos-mock-${port}.json`);
const nodeRequireFlags = [
  process.env.NODE_OPTIONS ?? "",
  `--require=${resolve("e2e/videos-drive-provider.cjs")}`,
  ...(process.env.E2E_ADMIN_AI_MOCK === "1" ? [`--require=${resolve("e2e/admin-ai-provider.cjs")}`] : []),
].filter(Boolean).join(" ");

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  testIgnore: "**/compatibilidade/**",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL,
    browserName: "chromium",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {},
  },
  projects: [
    { name: "mobile-320", use: { viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true } },
    { name: "mobile-390", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "mobile-430", use: { viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    // Segredo exclusivo do servidor E2E, limitado ao banco local acima.
    env: {
      JWT_SECRET: "garagem-e2e-local-sem-acesso-externo", PURCHASE_EVALUATOR_ENABLED: "1", PURCHASE_FIPE_HISTORY_ENABLED: "0",
      NODE_OPTIONS: nodeRequireFlags,
      VIDEOS_APP_HOSTS: "videos.localhost,preview.example.test",
      GOOGLE_DRIVE_CLIENT_ID: "e2e-fake-client-id",
      GOOGLE_DRIVE_CLIENT_SECRET: "e2e-fake-client-secret",
      GOOGLE_DRIVE_REFRESH_TOKEN: "e2e-fake-refresh-token",
      GOOGLE_OAUTH_TOKEN_URL: "http://mock-videos-drive.invalid/token",
      GOOGLE_DRIVE_API_BASE: "http://mock-videos-drive.invalid",
      GOOGLE_DRIVE_UPLOAD_BASE: "http://mock-videos-drive.invalid/upload",
      VIDEOS_WEBHOOK_URL: "http://mock-videos-webhook.invalid/hook",
      VIDEOS_WEBHOOK_SECRET: "e2e-videos-webhook-secret",
      E2E_VIDEOS_MOCK_STATE_FILE: videosMockStateFile,
      ...(process.env.E2E_ADMIN_AI_MOCK === "1" ? {
        ADMIN_AI_NVIDIA_API_KEY: "e2e-admin-ia-sem-valor",
      } : {}),
    },
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
