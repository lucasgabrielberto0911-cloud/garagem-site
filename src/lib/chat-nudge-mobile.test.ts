import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../components/site/ChatNudge.tsx"),
  "utf8",
);

test("o balão de dúvida da ficha não aparece no celular, onde o WhatsApp é o CTA", () => {
  assert.match(src, /max-width:\s*1023px/);
  assert.match(src, /hidden[\s\S]*lg:flex/);
  assert.match(src, /data-chat-nudge=""/);
  assert.match(src, /Pergunte aqui/);
});
