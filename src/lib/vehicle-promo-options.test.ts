import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMO_BADGE_OPTIONS,
  PROMO_HOOK_OPTIONS,
  PROMO_WHATSAPP_UTM,
  appendPromoUtm,
  resolveDefaultPromoHook,
  resolvePromoBadgeFromLegacy,
  resolvePromoBadgeText,
  resolveVehicleEmoji,
  shouldHidePromoPrice,
} from "./vehicle-promo-options";

test("resolvePromoBadgeText: suporta presets, legado booleano e sempre oculta para vendido/aguardando entrega", () => {
  assert.equal(resolvePromoBadgeText("none", false), "");
  assert.equal(resolvePromoBadgeText("acabou_de_chegar", false), "ACABOU DE CHEGAR");
  assert.equal(resolvePromoBadgeText("baixou_preco", false), "BAIXOU O PREÇO");
  assert.equal(resolvePromoBadgeText("garantia_3_meses", false), "GARANTIA 3 MESES");
  assert.equal(resolvePromoBadgeText(true, false), "ACABOU DE CHEGAR");
  assert.equal(resolvePromoBadgeText(false, false), "");
  assert.equal(resolvePromoBadgeText("baixou_preco", true), "");
  assert.equal(resolvePromoBadgeText("garantia_3_meses", true), "");
  assert.equal(resolvePromoBadgeText(true, true), "");
  assert.equal(PROMO_BADGE_OPTIONS.length, 4);
  assert.equal(PROMO_HOOK_OPTIONS.length, 3);
});

test("shouldHidePromoPrice e resolveDefaultPromoHook: bloqueiam preço em vendido, aguardando_entrega e gancho entregue", () => {
  assert.equal(shouldHidePromoPrice("disponivel", "novidade"), false);
  assert.equal(shouldHidePromoPrice("disponivel", "oportunidade"), false);
  assert.equal(shouldHidePromoPrice("disponivel", "entregue"), true);
  assert.equal(shouldHidePromoPrice("vendido", "novidade"), true);
  assert.equal(shouldHidePromoPrice("aguardando_entrega", "novidade"), true);
  assert.equal(shouldHidePromoPrice("aguardando_entrega", "oportunidade"), true);
  assert.equal(resolveDefaultPromoHook(false), "novidade");
  assert.equal(resolveDefaultPromoHook(true), "entregue");
});

test("resolveVehicleEmoji: usa moto para categoria moto e carro para demais", () => {
  assert.equal(resolveVehicleEmoji("moto"), "🏍️");
  assert.equal(resolveVehicleEmoji(" Moto "), "🏍️");
  assert.equal(resolveVehicleEmoji("carro"), "🚗");
  assert.equal(resolveVehicleEmoji(null), "🚗");
  assert.equal(resolveVehicleEmoji(undefined), "🚗");
});

test("appendPromoUtm: adiciona UTMs limpas preservando caminho canônico", () => {
  const result = appendPromoUtm(
    "https://www.suagaragem.net/estoque/toyota-corolla-2022-abc123",
  );
  const parsed = new URL(result);
  assert.equal(parsed.pathname, "/estoque/toyota-corolla-2022-abc123");
  assert.equal(parsed.searchParams.get("utm_source"), PROMO_WHATSAPP_UTM.utm_source);
  assert.equal(parsed.searchParams.get("utm_medium"), PROMO_WHATSAPP_UTM.utm_medium);
  assert.equal(parsed.searchParams.get("utm_campaign"), PROMO_WHATSAPP_UTM.utm_campaign);
  assert.equal(appendPromoUtm(""), "");
});

test("resolvePromoBadgeFromLegacy: prioriza badge explícito, depois legado e bloqueia em vendido", () => {
  assert.equal(resolvePromoBadgeFromLegacy("baixou_preco", false, true, false), "baixou_preco");
  assert.equal(resolvePromoBadgeFromLegacy("none", true, true, false), "none");
  assert.equal(resolvePromoBadgeFromLegacy(undefined, true, false, false), "acabou_de_chegar");
  assert.equal(resolvePromoBadgeFromLegacy(undefined, false, true, false), "none");
  assert.equal(resolvePromoBadgeFromLegacy(undefined, undefined, true, false), "acabou_de_chegar");
  assert.equal(resolvePromoBadgeFromLegacy("garantia_3_meses", true, true, true), "none");
});
