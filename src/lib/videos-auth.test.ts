import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readSessionToken } from "./auth";
import { signToken } from "./jwt";
import {
  VIDEOS_JWT_AUDIENCE,
  VIDEOS_SESSION_COOKIE,
  VIDEOS_SESSION_MAX_AGE,
  signVideosToken,
  verifyVideosSessionToken,
  videosSessionCookieOptions,
} from "./videos-auth";

const SAVED_SECRET = process.env.JWT_SECRET;

test.beforeEach(() => {
  process.env.JWT_SECRET = "garagem-test-secret-videos-auth";
});

test.after(() => {
  if (SAVED_SECRET === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = SAVED_SECRET;
});

test("cookie de vídeos tem 90 dias, HttpOnly, SameSite=Lax e é host-only (sem Domain)", () => {
  assert.equal(VIDEOS_SESSION_COOKIE, "videos_session");
  assert.equal(VIDEOS_SESSION_MAX_AGE, 90 * 24 * 60 * 60);

  const opts = videosSessionCookieOptions();
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.sameSite, "lax");
  assert.equal(opts.path, "/");
  assert.equal(opts.maxAge, 90 * 24 * 60 * 60);
  assert.equal("domain" in opts, false);
});

test("JWT de vídeos usa aud/purpose distintos e expiração de 90 dias", async () => {
  const token = await signVideosToken({
    adminId: "adm_99",
    email: "lucas@suagaragem.net",
    fingerprint: "fp_abc",
  });

  const payload = await verifyVideosSessionToken(token);
  assert.equal(payload.adminId, "adm_99");
  assert.equal(payload.email, "lucas@suagaragem.net");
  assert.equal(payload.fingerprint, "fp_abc");
  assert.equal(payload.purpose, VIDEOS_JWT_AUDIENCE);
  assert.equal(payload.aud, VIDEOS_JWT_AUDIENCE);

  const ttl = (payload.exp ?? 0) - (payload.iat ?? 0);
  assert.equal(ttl, 90 * 24 * 60 * 60);
});

test("token do admin não vale em vídeos e token de vídeos não vale no admin", async () => {
  const adminToken = await signToken(
    { adminId: "adm_1", email: "admin@suagaragem.net", fingerprint: "fp_1" },
    "7d",
  );
  const videosToken = await signVideosToken({
    adminId: "adm_1",
    email: "admin@suagaragem.net",
    fingerprint: "fp_1",
  });

  // Admin aceita token de admin, rejeita token de vídeos
  const adminOk = await readSessionToken(adminToken);
  assert.equal(adminOk.adminId, "adm_1");
  await assert.rejects(() => readSessionToken(videosToken));

  // Vídeos aceita token de vídeos, rejeita token de admin
  const videosOk = await verifyVideosSessionToken(videosToken);
  assert.equal(videosOk.adminId, "adm_1");
  await assert.rejects(() => verifyVideosSessionToken(adminToken));
});

test("login de vídeos usa a mesma validação de hash e headers de segurança do admin", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const credentialsSource = readFileSync(join(here, "admin-credentials.ts"), "utf8");
  const videosLoginRoute = readFileSync(
    join(here, "../app/api/videos/auth/login/route.ts"),
    "utf8",
  );

  assert.match(
    credentialsSource,
    /passwordMatchesStoredHash\(password, admin\?\.passwordHash\)/,
  );
  assert.match(credentialsSource, /if \(!admin \|\| !valid\)/);
  assert.doesNotMatch(credentialsSource, /bcrypt\.compare/);
  assert.match(credentialsSource, /loginThrottleHeaders\(rate\.retryAfterSec/);
  assert.match(credentialsSource, /loginResponseHeaders\(\)/);

  assert.match(videosLoginRoute, /authenticateAdminCredentials/);
  assert.match(videosLoginRoute, /loginResponseHeaders\(\)/);
  assert.match(videosLoginRoute, /headers: auth\.headers/);
});
