import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { StockBrandShortcuts } from "@/components/site/StockBrandShortcuts";

test("chips de marca no estoque são pequenos, sem cidade e sem query string", () => {
  const html = renderToStaticMarkup(
    createElement(StockBrandShortcuts, { brands: ["Honda", "Fiat"] }),
  );
  assert.match(html, /data-stock-brand-shortcuts=""/);
  assert.match(html, /href="\/marca\/honda"/);
  assert.match(html, /href="\/marca\/fiat"/);
  assert.match(html, /href="\/modelos"/);
  assert.match(html, /text-xs/);
  assert.match(html, /min-h-11/);
  assert.doesNotMatch(html, /cidade|Linhares/i);
  assert.doesNotMatch(html, /parcela|gold|#ffc72c/i);
  assert.doesNotMatch(html, /estoque\?/);

  const empty = renderToStaticMarkup(
    createElement(StockBrandShortcuts, { brands: [] }),
  );
  assert.equal(empty, "");

  const browse = readFileSync("src/components/site/EstoqueBrowse.tsx", "utf8");
  const page = readFileSync("src/app/(catalog)/estoque/page.tsx", "utf8");
  assert.match(browse, /StockBrandShortcuts/);
  assert.ok(browse.indexOf("<StockBrandShortcuts") < browse.indexOf("<StockInfiniteList"));
  assert.match(page, /brands=\{listed\.map/);
});
