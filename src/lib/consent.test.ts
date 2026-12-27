import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  hasMarketingConsent,
  isConsentChoice,
  readStoredConsent,
  rememberAdVisit,
  shouldLoadMetaPixel,
} from "./consent";

test("consentimento de marketing só vale com accepted", () => {
  assert.equal(isConsentChoice("accepted"), true);
  assert.equal(isConsentChoice("essential"), true);
  assert.equal(isConsentChoice("all"), false);
  assert.equal(hasMarketingConsent("accepted"), true);
  assert.equal(hasMarketingConsent("essential"), false);
  assert.equal(hasMarketingConsent(null), false);
});

test("sem window não lê consentimento", () => {
  assert.equal(readStoredConsent(), null);
});

test("visita de anúncio lembrada na aba não supera escolha só o essencial", () => {
  assert.equal(shouldLoadMetaPixel("essential", "", true), false);
  assert.equal(shouldLoadMetaPixel(null, "", true), true);
  assert.equal(shouldLoadMetaPixel(null, "", false), false);
  assert.equal(rememberAdVisit("?fbclid=abc"), false, "sem window não grava");
});

test("pixel sobe no aceite e em visita de anúncio pendente, nunca com só o essencial", () => {
  assert.equal(shouldLoadMetaPixel("accepted", ""), true);
  assert.equal(shouldLoadMetaPixel("essential", "?fbclid=abc"), false);
  assert.equal(shouldLoadMetaPixel("essential", "?utm_source=facebook"), false);
  assert.equal(shouldLoadMetaPixel("essential", "?utm_source=Facebook"), false);
  assert.equal(shouldLoadMetaPixel("essential", "?utm_source=IG"), false);
  assert.equal(shouldLoadMetaPixel("essential", ""), false);
  assert.equal(shouldLoadMetaPixel("essential", "?utm_source=google"), false);
  assert.equal(shouldLoadMetaPixel(null, ""), false);
  assert.equal(shouldLoadMetaPixel(null, "?fbclid=IwAR"), true);
  assert.equal(
    shouldLoadMetaPixel(null, "?utm_source=meta&utm_medium=dinamico"),
    true,
  );
  assert.equal(shouldLoadMetaPixel(null, "?utm_source=instagram"), true);
  assert.equal(shouldLoadMetaPixel(null, "?utm_source=google"), false);
});

test("fbevents sobe afterInteractive, não no idle", () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../components/MetaPixel.tsx"),
    "utf8",
  );
  assert.match(source, /strategy="afterInteractive"/);
  assert.doesNotMatch(source, /lazyOnload/);
  assert.match(source, /fbq\('track', 'PageView'\)/);
  assert.match(source, /document\.createElement\("script"\)/);
  assert.match(source, /script\.text = stubScript/);
});
