import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);

test("EditLayout mantém as 4 etapas com botões de acesso direto, Salvar alterações sempre visível e menu de ações (M5)", () => {
  const editLayout = readFileSync(
    new URL("src/components/admin/vehicle-form/EditLayout.tsx", root),
    "utf8",
  );
  const actionsMenu = readFileSync(
    new URL("src/components/admin/vehicle-form/VehicleActionsMenu.tsx", root),
    "utf8",
  );
  const vehicleForm = readFileSync(
    new URL("src/components/admin/vehicle-form/VehicleForm.tsx", root),
    "utf8",
  );

  const wizardNav = readFileSync(
    new URL("src/components/admin/VehicleWizardNav.tsx", root),
    "utf8",
  );

  // EditLayout tem navegação de etapas com botões clicáveis para qualquer etapa, fonte >= 14px e rótulos unificados
  assert.match(editLayout, /<VehicleFormFooter>/);
  assert.match(editLayout, /onClick=\{\(\) => changeStep\(current\)\}/);
  assert.match(editLayout, /WIZARD_STEP_SHORT_LABELS/);
  assert.match(editLayout, /step === 1 \? <QuickLegendShortcut\b/);
  assert.doesNotMatch(editLayout, /\btext-xs\b/);
  assert.doesNotMatch(wizardNav, /\btext-xs\b/);
  assert.match(wizardNav, /"Preço e anúncio"/);
  // Botão Salvar alterações sempre visível no rodapé da edição (fora de condicional step === 4)
  assert.match(editLayout, /Salvar alterações/);
  assert.doesNotMatch(editLayout, /step === 4 \?/);
  // PriceStatusSection ("essencial") aparece antes da Legenda ("itens") na etapa 3
  assert.ok(
    editLayout.indexOf("<PriceStatusSection") < editLayout.indexOf("<LegendSection"),
  );

  // VehicleForm só intercepta submit antes da etapa 4 no modo create; em edit salva direto
  assert.match(vehicleForm, /if \(mode === "create" && step !== 4\)/);

  // VehicleActionsMenu não está mais hidden e expõe o botão "Mais ações do anúncio" + 4 ações no ActionSheet
  assert.doesNotMatch(actionsMenu, /<div hidden>/);
  assert.match(actionsMenu, /aria-label="Mais ações do anúncio"/);
  assert.match(actionsMenu, /label="Ver no site"/);
  assert.match(actionsMenu, /label="Kit de divulgação"/);
  assert.match(actionsMenu, /label="Iniciar venda"/);
  assert.match(actionsMenu, /label="Excluir definitivamente"/);
});
