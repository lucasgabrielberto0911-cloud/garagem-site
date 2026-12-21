import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { searchEligibleVehicleType, withSearchProductTypes } from "./jsonld-product-type";

test("Car e Motorcycle passam a anunciar Product; tipos já compostos ficam estáveis", () => {
  assert.deepEqual(searchEligibleVehicleType("Car"), ["Product", "Car"]);
  assert.deepEqual(searchEligibleVehicleType("Motorcycle"), ["Product", "Motorcycle"]);
  assert.deepEqual(searchEligibleVehicleType(["Car"]), ["Product", "Car"]);
  const ready = ["Product", "Car"];
  assert.equal(searchEligibleVehicleType(ready), ready);
  assert.equal(searchEligibleVehicleType("AutoDealer"), "AutoDealer");
  const organization = ["Organization", "AutoDealer"];
  assert.equal(searchEligibleVehicleType(organization), organization);
});

test("o script público só promove o veículo e o item da lista, sem alterar a loja", () => {
  const dealer = { "@type": "AutoDealer", name: "Garagem" };
  assert.equal(withSearchProductTypes(dealer), dealer);

  const vehicle = { "@type": "Car", name: "HB20", offers: { "@type": "Offer", price: 64900 } };
  assert.deepEqual(withSearchProductTypes(vehicle)["@type"], ["Product", "Car"]);
  assert.equal(withSearchProductTypes(vehicle).offers.price, 64900);

  const list = {
    "@type": "ItemList",
    itemListElement: [
      { "@type": "ListItem", item: { "@type": "Car", name: "HB20" } },
      { "@type": "ListItem", item: { "@type": "Motorcycle", name: "CG" } },
      { "@type": "ListItem", name: "sem oferta" },
    ],
  };
  const rendered = withSearchProductTypes(list);
  assert.equal(rendered["@type"], "ItemList");
  assert.deepEqual(rendered.itemListElement[0].item?.["@type"], ["Product", "Car"]);
  assert.deepEqual(rendered.itemListElement[1].item?.["@type"], ["Product", "Motorcycle"]);
  assert.equal(rendered.itemListElement[2], list.itemListElement[2]);
});

test("JsonLd aplica a promoção antes de serializar", () => {
  const src = readFileSync(new URL("../components/JsonLd.tsx", import.meta.url), "utf8");
  assert.match(src, /withSearchProductTypes/);
});
