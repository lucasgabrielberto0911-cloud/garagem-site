import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("ficha desktop e mobile não exibem o bloco Próximos passos", () => {
  for (const path of [
    "src/app/(vehicle)/estoque/[id]/page.tsx",
    "src/components/site/VehicleMobileDossier.tsx",
  ]) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /VehicleNextSteps|Próximos passos|data-next-steps|proximos-passos/);
  }
});
