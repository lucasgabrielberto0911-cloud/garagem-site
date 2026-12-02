import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import {
  DUMMY_ADMIN_PASSWORD_HASH,
  loginResponseHeaders,
  loginThrottleHeaders,
  passwordMatchesStoredHash,
} from "./admin-login-security";

const loginRoute = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../app/api/auth/login/route.ts"),
  "utf8",
);

test("hash dummy é bcrypt de custo 10 e não valida senha real", async () => {
  assert.match(DUMMY_ADMIN_PASSWORD_HASH, /^\$2[aby]\$10\$/);
  assert.equal(await bcrypt.compare("timing-dummy", DUMMY_ADMIN_PASSWORD_HASH), true);
  assert.equal(await passwordMatchesStoredHash("qualquer-senha", null), false);
  assert.equal(await passwordMatchesStoredHash("qualquer-senha", undefined), false);
  assert.equal(await passwordMatchesStoredHash("qualquer-senha", "nao-e-hash"), false);
});

test("hash armazenado válido autentica e o inválido não vaza exceção", async () => {
  const hash = await bcrypt.hash("senha-correta", 10);
  assert.equal(await passwordMatchesStoredHash("senha-correta", hash), true);
  assert.equal(await passwordMatchesStoredHash("outra", hash), false);
  assert.equal(await passwordMatchesStoredHash("x", "$2b$10$broken"), false);
});

test("429 de login leva Retry-After e respostas não vão para cache", () => {
  assert.deepEqual(loginThrottleHeaders(12), {
    "Cache-Control": "private, no-store",
    "Retry-After": "12",
  });
  assert.equal(loginThrottleHeaders(0)["Retry-After"], "1");
  assert.equal(loginResponseHeaders()["Cache-Control"], "private, no-store");
});

test("rota de login compara senha mesmo sem admin e manda Retry-After no 429", () => {
  assert.match(loginRoute, /passwordMatchesStoredHash\(password, admin\?\.passwordHash\)/);
  assert.match(loginRoute, /if \(!admin \|\| !valid\)/);
  assert.doesNotMatch(loginRoute, /bcrypt\.compare/);
  assert.match(loginRoute, /loginThrottleHeaders\(rate\.retryAfterSec/);
  assert.match(loginRoute, /loginResponseHeaders\(\)/);
});
