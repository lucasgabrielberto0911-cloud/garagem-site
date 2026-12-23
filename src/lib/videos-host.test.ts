import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import nextConfig from "../../next.config.mjs";
import { proxy } from "../proxy";
import {
  getTrustedVideosOrigin,
  hasTrustedMutationOrigin,
  hasTrustedVideosOrigin,
} from "./admin-request-origin";
import { signToken } from "./jwt";
import { signVideosToken, VIDEOS_SESSION_COOKIE } from "./videos-auth";
import {
  isInternalVideosPath,
  isReservedLocalVideosHost,
  isVideosAppHost,
  isVideosBeforeFilesHost,
  resolveVideosHostAction,
  VIDEOS_BEFORE_FILES_HOSTS,
  VIDEOS_BEFORE_FILES_REWRITES,
} from "./videos-host";

const SAVED_SECRET = process.env.JWT_SECRET;
const SAVED_HOSTS = process.env.VIDEOS_APP_HOSTS;

test.beforeEach(() => {
  process.env.JWT_SECRET = "garagem-test-secret-videos-host";
  process.env.VIDEOS_APP_HOSTS = "videos.localhost,preview-videos.test";
});

test.after(() => {
  if (SAVED_SECRET === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = SAVED_SECRET;
  if (SAVED_HOSTS === undefined) delete process.env.VIDEOS_APP_HOSTS;
  else process.env.VIDEOS_APP_HOSTS = SAVED_HOSTS;
});

test("isVideosAppHost aceita subdomínio padrão e VIDEOS_APP_HOSTS (com ou sem porta)", () => {
  assert.equal(isVideosAppHost("videos.suagaragem.net"), true);
  assert.equal(isVideosAppHost("VIDEOS.SUAGARAGEM.NET"), true);
  assert.equal(isVideosAppHost("videos.localhost:3362"), true);
  assert.equal(isVideosAppHost("preview-videos.test"), true);
  assert.equal(isVideosAppHost("www.suagaragem.net"), false);
  assert.equal(isVideosAppHost("suagaragem.net"), false);
  assert.equal(isVideosAppHost("evil-videos.suagaragem.net"), false);
  assert.equal(isVideosAppHost(""), false);
});

test("resolveVideosHostAction permite apenas rotas do app de vídeos e devolve 404 para o site", () => {
  assert.deepEqual(resolveVideosHostAction("/"), {
    type: "rewrite",
    destination: "/videos-app",
    requiresAuth: true,
  });
  assert.deepEqual(resolveVideosHostAction("/login"), {
    type: "rewrite",
    destination: "/videos-app/login",
    requiresAuth: false,
  });
  assert.deepEqual(resolveVideosHostAction("/manifest.webmanifest"), {
    type: "rewrite",
    destination: "/videos-app/manifest.webmanifest",
    requiresAuth: false,
  });
  assert.deepEqual(resolveVideosHostAction("/apple-touch-icon.png"), {
    type: "rewrite",
    destination: "/videos-icons/apple-touch-icon.png",
    requiresAuth: false,
  });
  assert.deepEqual(resolveVideosHostAction("/api/videos/auth/login"), {
    type: "next",
    requiresAuth: false,
    isApi: true,
  });
  assert.deepEqual(resolveVideosHostAction("/api/videos/lotes"), {
    type: "next",
    requiresAuth: true,
    isApi: true,
  });
  assert.deepEqual(resolveVideosHostAction("/videos-sw.js"), {
    type: "next",
    requiresAuth: false,
    isApi: false,
  });
  assert.deepEqual(resolveVideosHostAction("/videos-icons/icon-192.png"), {
    type: "next",
    requiresAuth: false,
    isApi: false,
  });

  // Rotas do site e caminhos internos bloqueados no host de vídeos
  for (const blocked of [
    "/estoque",
    "/admin",
    "/vender",
    "/videos-app",
    "/videos-app/login",
    "/sw.js",
    "/api/admin/drafts",
    "/api/auth/login",
  ]) {
    const res = resolveVideosHostAction(blocked);
    assert.equal(res.type, "not-found", `${blocked} deveria dar 404`);
  }
});

test("proxy bloqueia /videos-app e /api/videos no host principal com 404", async () => {
  assert.equal(isInternalVideosPath("/videos-app"), true);
  assert.equal(isInternalVideosPath("/videos-app/login"), true);
  assert.equal(isInternalVideosPath("/api/videos/lotes"), true);
  assert.equal(isInternalVideosPath("/estoque"), false);

  const resPage = await proxy(
    new NextRequest("https://www.suagaragem.net/videos-app"),
  );
  assert.equal(resPage.status, 404);

  const resLogin = await proxy(
    new NextRequest("https://www.suagaragem.net/videos-app/login"),
  );
  assert.equal(resLogin.status, 404);

  const resApi = await proxy(
    new NextRequest("https://www.suagaragem.net/api/videos/lotes"),
  );
  assert.equal(resApi.status, 404);
});

test("proxy no host de vídeos exige sessão própria, redireciona / para /login e dá 404 em rotas do site", async () => {
  // Sem cookie -> / redireciona para /login
  const unauthHome = await proxy(
    new NextRequest("https://videos.suagaragem.net/"),
  );
  assert.equal(unauthHome.status, 307);
  assert.equal(
    unauthHome.headers.get("location"),
    "https://videos.suagaragem.net/login",
  );

  // /login passa no proxy e delega o rewrite interno para beforeFiles (sem proxy HTTP loopback)
  const loginRes = await proxy(
    new NextRequest("https://videos.suagaragem.net/login"),
  );
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.headers.get("x-middleware-next"), "1");
  assert.equal(loginRes.headers.get("x-middleware-rewrite"), null);
  assert.equal(loginRes.headers.get("x-robots-tag"), "noindex, nofollow");

  // Em host extra configurado só em runtime (fora de beforeFiles), usa fallback NextResponse.rewrite
  const previewLoginRes = await proxy(
    new NextRequest("https://preview-videos.test/login"),
  );
  assert.equal(previewLoginRes.status, 200);
  assert.equal(
    previewLoginRes.headers.get("x-middleware-rewrite"),
    "https://preview-videos.test/videos-app/login",
  );
  assert.equal(previewLoginRes.headers.get("x-robots-tag"), "noindex, nofollow");

  // /estoque no host de vídeos -> 404 simples sem site
  const estoqueOnVideos = await proxy(
    new NextRequest("https://videos.suagaragem.net/estoque"),
  );
  assert.equal(estoqueOnVideos.status, 404);

  // Cookie do admin NÃO vale no host de vídeos
  const adminToken = await signToken({ adminId: "adm_1", email: "a@b.com" }, "7d");
  const withAdminToken = new NextRequest("https://videos.suagaragem.net/api/videos/lotes", {
    headers: { cookie: `${VIDEOS_SESSION_COOKIE}=${adminToken}` },
  });
  const resWithAdmin = await proxy(withAdminToken);
  assert.equal(resWithAdmin.status, 401);

  // Token de vídeos válido libera / para o rewrite interno em beforeFiles
  const videosToken = await signVideosToken({
    adminId: "adm_1",
    email: "a@b.com",
    fingerprint: "fp_123",
  });
  const authedHome = await proxy(
    new NextRequest("https://videos.suagaragem.net/", {
      headers: { cookie: `${VIDEOS_SESSION_COOKIE}=${videosToken}` },
    }),
  );
  assert.equal(authedHome.status, 200);
  assert.equal(authedHome.headers.get("x-middleware-next"), "1");
  assert.equal(authedHome.headers.get("x-middleware-rewrite"), null);
  assert.equal(authedHome.headers.get("x-robots-tag"), "noindex, nofollow");

  // Token de vídeos NÃO vale no painel /admin do host principal
  const videosOnAdmin = await proxy(
    new NextRequest("https://www.suagaragem.net/api/admin/drafts", {
      headers: { cookie: `session=${videosToken}` },
    }),
  );
  assert.equal(videosOnAdmin.status, 401);
});

test("videos.localhost sem VIDEOS_APP_HOSTS é bloqueado no proxy antes de beforeFiles", async () => {
  process.env.VIDEOS_APP_HOSTS = "";
  assert.equal(isReservedLocalVideosHost("videos.localhost:3362"), true);
  assert.equal(isReservedLocalVideosHost("www.suagaragem.net"), false);
  assert.equal(isVideosAppHost("videos.localhost:3362"), false);

  const resLogin = await proxy(
    new NextRequest("http://127.0.0.1:3362/login", {
      headers: { host: "videos.localhost:3362" },
    }),
  );
  assert.equal(resLogin.status, 404);

  const resManifest = await proxy(
    new NextRequest("http://127.0.0.1:3362/manifest.webmanifest", {
      headers: { host: "videos.localhost:3362" },
    }),
  );
  assert.equal(resManifest.status, 404);
});

test("next.config.mjs registra beforeFiles rewrites apenas para hosts de vídeos e sincronizados com videos-host", async () => {
  assert.equal(isVideosBeforeFilesHost("videos.suagaragem.net"), true);
  assert.equal(isVideosBeforeFilesHost("videos.localhost:3362"), true);
  assert.equal(isVideosBeforeFilesHost("preview-videos.test"), false);
  assert.equal(isVideosBeforeFilesHost("www.suagaragem.net"), false);

  const rewritesFn = nextConfig.rewrites;
  assert.ok(typeof rewritesFn === "function");
  const rewrites = await rewritesFn();
  assert.ok(rewrites && !Array.isArray(rewrites));
  const beforeFiles = rewrites.beforeFiles ?? [];

  for (const host of VIDEOS_BEFORE_FILES_HOSTS) {
    for (const expected of VIDEOS_BEFORE_FILES_REWRITES) {
      const match = beforeFiles.find(
        (rule) =>
          rule.source === expected.source &&
          rule.destination === expected.destination &&
          rule.has?.some((h) => h.type === "host" && h.value === host),
      );
      assert.ok(
        match,
        `beforeFiles deveria mapear ${host}${expected.source} -> ${expected.destination}`,
      );
    }
  }

  // Garante que todas as regras em beforeFiles exigem host de vídeos (nunca afetam o site principal)
  for (const rule of beforeFiles) {
    assert.ok(
      rule.has?.some(
        (h) => h.type === "host" && VIDEOS_BEFORE_FILES_HOSTS.includes(h.value),
      ),
      `Regra beforeFiles sem filtro de host de vídeos: ${JSON.stringify(rule)}`,
    );
  }
});

test("hasTrustedVideosOrigin aceita somente origem do subdomínio sem afrouxar o admin", () => {
  const valid = new Request("http://127.0.0.1:3362/api/videos/lotes", {
    method: "POST",
    headers: {
      host: "videos.suagaragem.net",
      origin: "https://videos.suagaragem.net",
    },
  });
  assert.equal(hasTrustedVideosOrigin(valid), true);
  assert.equal(getTrustedVideosOrigin(valid), "https://videos.suagaragem.net");

  const validLocal = new Request("http://127.0.0.1:3362/api/videos/lotes", {
    method: "POST",
    headers: {
      host: "videos.localhost:3362",
      origin: "http://videos.localhost:3362",
    },
  });
  assert.equal(hasTrustedVideosOrigin(validLocal), true);
  assert.equal(getTrustedVideosOrigin(validLocal), "http://videos.localhost:3362");

  // Host principal não passa em hasTrustedVideosOrigin
  const mainSite = new Request("https://www.suagaragem.net/api/videos/lotes", {
    method: "POST",
    headers: {
      host: "www.suagaragem.net",
      origin: "https://www.suagaragem.net",
    },
  });
  assert.equal(hasTrustedVideosOrigin(mainSite), false);

  // Origem cruzada rejeitada tanto em vídeos quanto no admin
  const crossOriginOnAdmin = new Request("https://www.suagaragem.net/api/admin/drafts", {
    method: "POST",
    headers: {
      host: "www.suagaragem.net",
      origin: "https://videos.suagaragem.net",
    },
  });
  assert.equal(hasTrustedMutationOrigin(crossOriginOnAdmin), false);
});
