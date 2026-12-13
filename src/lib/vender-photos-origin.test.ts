import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { POST } from "../app/api/vender/photos/route";

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../app/api/vender/photos/route.ts"),
  "utf8",
);

test("POST /api/vender/photos rejeita Origin ausente ou cruzada antes do upload", async () => {
  const missing = await POST(
    new Request("https://garagem.test/api/vender/photos", {
      method: "POST",
      headers: { host: "garagem.test" },
    }),
  );
  assert.equal(missing.status, 403);
  assert.equal(missing.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await missing.json(), { error: "Origem inválida." });

  const cross = await POST(
    new Request("https://garagem.test/api/vender/photos", {
      method: "POST",
      headers: { host: "garagem.test", origin: "https://atacante.test" },
    }),
  );
  assert.equal(cross.status, 403);
});

test("429 do upload de vender declara Retry-After e a origem é checada primeiro", () => {
  const post = src.slice(src.indexOf("export async function POST"));
  const originIdx = post.indexOf("hasTrustedMutationOrigin");
  const limitIdx = post.indexOf("checkVenderPhotoRateLimit");
  assert.ok(originIdx >= 0 && originIdx < limitIdx);
  assert.match(post, /"Retry-After": String\(Math\.max\(1, limited\.retryAfterSec/);
});
