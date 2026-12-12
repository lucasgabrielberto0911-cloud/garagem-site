import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatListedAgo,
  formatModelName,
  formatVehicleLabel,
  isValidPlate,
  normalizePlate,
  resolvePlateEnd,
} from "./format";

test("FOX da FIPE vira Fox na vitrine, sem virar sigla", () => {
  assert.equal(formatModelName("FOX 1.6"), "Fox 1.6");
  assert.equal(formatModelName("LANCER"), "Lancer");
  assert.equal(formatVehicleLabel("Volkswagen", "FOX 1.6"), "Volkswagen Fox 1.6");
  assert.equal(formatModelName("BMW"), "BMW");
  assert.equal(formatModelName("GII"), "GII");
});

test("formatListedAgo aceita Date e ISO sem quebrar", () => {
  assert.equal(formatListedAgo(new Date()), "Anunciado hoje");
  assert.equal(formatListedAgo(new Date().toISOString()), "Anunciado hoje");
  assert.equal(formatListedAgo("não-é-data"), "");
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
  assert.equal(formatListedAgo(twoDaysAgo.toISOString()), "Anunciado há 2 dias");
});

test("final da placa: usa a placa interna e preserva o cadastrado sem ela", () => {
  assert.equal(resolvePlateEnd("ABC-1234", "7"), "4");
  assert.equal(resolvePlateEnd("", "7"), "7");
  assert.equal(resolvePlateEnd("", null), "");
});

test("validação e normalização de placa (antigo, Mercosul, minúsculas, traço/espaço e inválidos)", () => {
  assert.equal(isValidPlate("ABC1234"), true);
  assert.equal(isValidPlate("abc-1234"), true);
  assert.equal(isValidPlate(" abc 1234 "), true);
  assert.equal(isValidPlate("ABC1D23"), true);
  assert.equal(isValidPlate("abc-1d23"), true);
  assert.equal(isValidPlate(" abc 1d23 "), true);

  assert.equal(normalizePlate("abc-1234"), "ABC1234");
  assert.equal(normalizePlate(" abc 1d23 "), "ABC1D23");

  for (const invalid of [
    "",
    "   ",
    "ABC123",
    "ABC1D2",
    "ABC1D234",
    "ABC12345",
    "1234567",
    "ABCD123",
    "ABC12D3",
    "ABC-1234!",
    "../segredo",
  ]) {
    assert.equal(isValidPlate(invalid), false, `deveria rejeitar ${invalid}`);
  }
});
