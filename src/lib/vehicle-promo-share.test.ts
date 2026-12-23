import test from "node:test";
import assert from "node:assert/strict";
import { canSharePromoFiles, sharePromoFile } from "./vehicle-promo-share";

test("sharePromoFile: usa navigator.share com arquivo quando suportado", async () => {
  let sharedData: ShareData | undefined;
  let fallbackDownloaded = false;
  const nav = {
    canShare: () => true,
    share: async (data: ShareData) => {
      sharedData = data;
    },
  };
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
  const result = await sharePromoFile({
    blob,
    fileName: "carro-story.png",
    title: "Corolla",
    text: "Legenda pronta",
    navigatorImpl: nav,
    onFallbackDownload: () => {
      fallbackDownloaded = true;
    },
  });
  assert.equal(result, "shared");
  assert.equal(fallbackDownloaded, false);
  assert.equal(sharedData?.files?.length, 1);
  assert.equal(sharedData?.text, "Legenda pronta");
});

test("sharePromoFile: retorna cancelled em AbortError sem acionar fallback", async () => {
  let fallbackDownloaded = false;
  const nav = {
    canShare: () => true,
    share: async () => {
      const err = new Error("User cancelled");
      err.name = "AbortError";
      throw err;
    },
  };
  const result = await sharePromoFile({
    blob: new Blob([new Uint8Array([1])], { type: "image/png" }),
    fileName: "carro.png",
    title: "Corolla",
    navigatorImpl: nav,
    onFallbackDownload: () => {
      fallbackDownloaded = true;
    },
  });
  assert.equal(result, "cancelled");
  assert.equal(fallbackDownloaded, false);
});

test("sharePromoFile: faz fallback para download e cópia quando Web Share não suporta arquivos", async () => {
  let downloadedName = "";
  let copiedText = "";
  const nav = { canShare: () => false };
  const file = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
  assert.equal(canSharePromoFiles(nav, file), false);
  assert.equal(canSharePromoFiles(null, file), false);

  const result = await sharePromoFile({
    blob: new Blob([new Uint8Array([1])], { type: "image/png" }),
    fileName: "fallback-story.png",
    title: "Corolla",
    text: "Texto para copiar",
    navigatorImpl: nav,
    onFallbackDownload: (_blob, name) => {
      downloadedName = name;
    },
    onFallbackCopyText: async (text) => {
      copiedText = text;
    },
  });
  assert.equal(result, "fallback");
  assert.equal(downloadedName, "fallback-story.png");
  assert.equal(copiedText, "Texto para copiar");
});
