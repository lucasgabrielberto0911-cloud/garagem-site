import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CookieConsent } from "@/components/CookieConsent";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("WCAG 4.1.2: aviso de cookies usa região nomeada não modal, nunca role=dialog", () => {
  const html = renderToStaticMarkup(createElement(CookieConsent));

  assert.doesNotMatch(html, /\brole="dialog"/);
  assert.doesNotMatch(html, /\baria-modal=/);

  // Região nomeada com descrição associada ao parágrafo explicativo.
  assert.match(html, /\brole="region"/);
  assert.match(html, /\baria-label="Consentimento de cookies"/);

  const describedByMatch = html.match(/\baria-describedby="([^"]+)"/);
  assert.ok(describedByMatch, "aria-describedby ausente na região do aviso");
  const descriptionId = describedByMatch[1];
  assert.match(
    html,
    new RegExp(
      `<p\\s+id="${escapeRegExp(descriptionId)}"[^>]*>Usamos cookies para medir visitas e anúncios\\.`,
    ),
  );

  // Botões com alvo mínimo >= 44px no celular, foco visível e link de Privacidade preservados.
  assert.match(
    html,
    /<a[^>]*href="\/privacidade"[^>]*>Privacidade<\/a>/,
  );
  assert.match(
    html,
    /<button[^>]*min-h-11[^>]*focus-visible:ring-2[^>]*>Aceitar<\/button>/,
  );
  assert.match(
    html,
    /<button[^>]*min-h-11[^>]*focus-visible:ring-2[^>]*>Só o essencial<\/button>/,
  );
});

test("aviso de cookies não rouba foco ao montar e preserva escolhas de consentimento", () => {
  const source = readFileSync(join(srcRoot, "components/CookieConsent.tsx"), "utf8");

  assert.doesNotMatch(source, /\brole="dialog"/);
  assert.doesNotMatch(source, /\baria-modal\b/);
  assert.doesNotMatch(source, /\bautoFocus\b/);
  assert.doesNotMatch(source, /\.focus\(/);
  assert.match(source, /writeStoredConsent\("accepted"\)/);
  assert.match(source, /writeStoredConsent\("essential"\)/);
});
