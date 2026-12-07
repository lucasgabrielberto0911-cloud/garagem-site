import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ADMIN_VEHICLE_FORM_FIPE_ENABLED } from "./admin-vehicle-form-fipe";
import { IdentitySection } from "@/components/admin/vehicle-form/sections/IdentitySection";
import { PriceStatusSection } from "@/components/admin/vehicle-form/sections/PriceStatusSection";
import { SpecsSection } from "@/components/admin/vehicle-form/sections/SpecsSection";
import { ReviewStep } from "@/components/admin/vehicle-form/ReviewStep";
import { QuickLegendShortcut } from "@/components/admin/vehicle-form/QuickLegendShortcut";
import { VehicleWizardNav } from "@/components/admin/VehicleWizardNav";
import { parseLegend } from "./legend-parser";
import { computeLegendMerge, findQuickLegendConflicts } from "./quick-legend";
import { panelGuide, promptVersion } from "./admin-ai/ajuda-painel";
import { PHOTO_BLOB_ORIGIN } from "./public-photo-url";
import type { VehicleFormModel } from "@/components/admin/vehicle-form/useVehicleFormState";

function stubForm(overrides: Partial<VehicleFormModel> = {}): VehicleFormModel {
  const noop = () => {};
  return {
    fipe: { quote: null, remember: noop },
    fipeExcludeId: undefined,
    step: 4,
    setStep: noop,
    photos: [
      {
        id: "foto-1",
        url: `${PHOTO_BLOB_ORIGIN}/veiculos/teste/capa.jpg`,
        thumbnailUrl: null,
      },
    ],
    setPhotos: noop,
    photosUploading: false,
    setPhotosUploading: noop,
    draftScope: "new",
    draftSaving: false,
    setDraftSaving: noop,
    dirty: false,
    setDirty: noop,
    state: {},
    formAction: noop,
    saving: false,
    pendingAction: false,
    startTransition: noop,
    changePhotos: noop,
    accessories: [],
    setAccessoriesState: noop,
    setAccessories: noop,
    consigned: false,
    setConsigned: noop,
    category: "carro",
    setCategory: noop,
    locationCity: "linhares",
    setLocationCity: noop,
    fuel: "Flex",
    setFuel: noop,
    transmission: "Automático",
    setTransmission: noop,
    errors: {},
    setErrors: noop,
    revealSections: noop,
    values: { price: "59.900,00", km: "45.000" },
    setValues: noop,
    brand: "Honda",
    setBrand: noop,
    model: "Civic",
    setModel: noop,
    version: "EXL 2.0",
    setVersion: noop,
    color: "Prata",
    setColor: noop,
    year: "2020",
    setYear: noop,
    yearModel: "2021",
    setYearModel: noop,
    plate: "",
    setPlate: noop,
    plateEnd: "",
    engine: "2.0",
    setEngine: noop,
    purchase: "",
    setPurchase: noop,
    description: "Veículo revisado.",
    setDescription: noop,
    status: "disponivel",
    setStatus: noop,
    autoLegendData: { current: {} },
    legendRevision: 0,
    setLegendRevision: noop,
    changeLegendField: noop,
    applyLegend: noop,
    fuelOptions: ["Flex", "Gasolina"],
    transmissionOptions: ["Manual", "Automático"],
    isMoto: false,
    transmissionAlert: null,
    transmissionSuggestion: "",
    canFixTransmission: false,
    listedPrice: 59900,
    priceMismatch: null,
    priceSaveBlocked: false,
    alreadySold: false,
    changeCategory: noop,
    handlePlateChange: noop,
    changeStep: noop,
    validate: () => true,
    sectionProps: (id: string) => ({ id: `secao-${id}`, title: id, errorCount: 0 }),
    statusLabel: "Disponível",
    ...overrides,
  } as unknown as VehicleFormModel;
}

test("flag da FIPE no formulário de veículo nasce desligada por padrão", () => {
  assert.equal(ADMIN_VEHICLE_FORM_FIPE_ENABLED, false);
});

test("IdentitySection e PriceStatusSection escondem FIPE com flag off e exibem com flag on", () => {
  const form = stubForm();

  const identityOff = renderToStaticMarkup(createElement(IdentitySection, { form }));
  assert.doesNotMatch(identityOff, /FIPE|Buscar na FIPE/);

  const identityOn = renderToStaticMarkup(
    createElement(IdentitySection, { form, fipeEnabled: true }),
  );
  assert.match(identityOn, /Buscar na FIPE/);
  assert.match(identityOn, /A consulta não usa a placa/);

  const priceOff = renderToStaticMarkup(createElement(PriceStatusSection, { form }));
  assert.doesNotMatch(priceOff, /FIPE|média do estoque/);

  const priceOn = renderToStaticMarkup(
    createElement(PriceStatusSection, { form, fipeEnabled: true }),
  );
  assert.match(priceOn, /Consultar referência FIPE/);
});

test("PriceStatusSection exibe cidade, destaque e consignado fora de details recolhido", () => {
  const form = stubForm();
  const html = renderToStaticMarkup(createElement(PriceStatusSection, { form }));
  assert.match(html, /Onde está o veículo/);
  assert.match(html, /Linhares/);
  assert.match(html, /Serra/);
  assert.match(html, /Destaque na home/);
  assert.match(html, /Consignado/);
  assert.doesNotMatch(html, /brand-yellow/);

  // Cadastro e edição usam PriceStatusSection na etapa de preço, sem repetir MoreDetailsSection no ReviewStep.
  const createSource = readFileSync(
    "src/components/admin/vehicle-form/CreateWizard.tsx",
    "utf8",
  );
  const editSource = readFileSync(
    "src/components/admin/vehicle-form/EditLayout.tsx",
    "utf8",
  );
  const reviewSource = readFileSync(
    "src/components/admin/vehicle-form/ReviewStep.tsx",
    "utf8",
  );
  assert.match(createSource, /<PriceStatusSection\b/);
  assert.match(editSource, /<PriceStatusSection\b/);
  assert.doesNotMatch(reviewSource, /MoreDetailsSection/);
  assert.match(createSource, /Uso interno \(opcional\)/);
  assert.doesNotMatch(createSource, /Mais detalhes \(opcional\)/);
});

test("SpecsSection agrupa opcionais sob Mais da ficha (opcional), sem repetir Mais detalhes", () => {
  const html = renderToStaticMarkup(
    createElement(SpecsSection, { form: stubForm() }),
  );
  assert.match(html, /Mais da ficha \(opcional\)/);
  assert.doesNotMatch(html, /Mais detalhes \(opcional\)/);
});

test("Colar legenda no início da etapa de dados existe no cadastro e na edição sem trocar de etapa sozinho", () => {
  const shortcutSource = readFileSync(
    "src/components/admin/vehicle-form/QuickLegendShortcut.tsx",
    "utf8",
  );
  const createSource = readFileSync(
    "src/components/admin/vehicle-form/CreateWizard.tsx",
    "utf8",
  );
  const editSource = readFileSync(
    "src/components/admin/vehicle-form/EditLayout.tsx",
    "utf8",
  );
  assert.match(createSource, /step === 1 \? <QuickLegendShortcut\b/);
  assert.match(editSource, /step === 1 \? <QuickLegendShortcut\b/);
  assert.ok(
    editSource.indexOf("<QuickLegendShortcut") <
      editSource.indexOf("<IdentitySection"),
  );
  assert.doesNotMatch(createSource, /goToLegend/);
  assert.doesNotMatch(editSource, /goToLegend/);
  assert.doesNotMatch(shortcutSource, /changeStep|setStep/);
  assert.match(shortcutSource, /Usar valor da legenda/);

  const shortcutHtml = renderToStaticMarkup(
    createElement(QuickLegendShortcut, { form: stubForm({ step: 1 }) }),
  );
  assert.match(shortcutHtml, /data-testid="quick-legend-shortcut"/);
  assert.match(shortcutHtml, /Colar legenda/);
  assert.match(shortcutHtml, /Campos já preenchidos não são sobrescritos/);
});

test("atalho Colar legenda na edição preenche campos vazios e protege campos, descrição e opcionais já preenchidos", () => {
  const existingData = {
    price: "58.900,00",
    km: "32.000",
    year: "2021",
    yearModel: "2022",
    color: "Branco",
    transmission: "Automático",
    fuel: "Flex",
    engine: "",
  };
  const existingDescription = "Veículo revisado e com garantia.";
  const existingAccessories = ["Conforto: Ar-condicionado"];
  const emptyAuto = {
    data: {},
    description: undefined,
    accessories: undefined,
  };

  // Legenda parcial (sem descrição/opcionais): preenche Motor vazio e não apaga descrição/opcionais nem sobrescreve Cor/Ano.
  const partialParsed = parseLegend("Cor: Preto\nAno: 2020/2021\nMotor: 2.0");
  const partialMerge = computeLegendMerge({
    parsed: partialParsed,
    currentData: existingData,
    currentDescription: existingDescription,
    currentAccessories: existingAccessories,
    auto: emptyAuto,
    preserveExistingText: true,
  });
  assert.deepEqual(partialMerge.fieldUpdates, { engine: "2.0" });
  assert.equal(partialMerge.descriptionUpdate, undefined);
  assert.equal(partialMerge.accessoriesUpdate, undefined);

  const partialConflicts = findQuickLegendConflicts({
    detectedData: partialParsed.data,
    detectedDescription: partialParsed.description,
    detectedAccessories: partialParsed.accessories,
    currentData: { ...existingData, ...partialMerge.fieldUpdates },
    currentDescription: existingDescription,
    currentAccessories: existingAccessories,
  });
  assert.deepEqual(
    partialConflicts.map((item) =>
      item.kind === "field" ? item.field : item.kind,
    ),
    ["year", "yearModel", "color"],
  );

  // Legenda completa com descrição e opcionais novos: também não sobrescreve sem confirmação e expõe divergência.
  const fullParsed = parseLegend(
    "Único dono, revisado na concessionária.\nCor: Preto\n\nConforto:\n✅ Direção elétrica",
  );
  const fullMerge = computeLegendMerge({
    parsed: fullParsed,
    currentData: existingData,
    currentDescription: existingDescription,
    currentAccessories: existingAccessories,
    auto: emptyAuto,
    preserveExistingText: true,
  });
  assert.equal(fullMerge.descriptionUpdate, undefined);
  assert.equal(fullMerge.accessoriesUpdate, undefined);
  const fullConflicts = findQuickLegendConflicts({
    detectedData: fullParsed.data,
    detectedDescription: fullParsed.description,
    detectedAccessories: fullParsed.accessories,
    currentData: existingData,
    currentDescription: existingDescription,
    currentAccessories: existingAccessories,
  });
  assert.deepEqual(
    fullConflicts.map((item) =>
      item.kind === "field" ? item.field : item.kind,
    ),
    ["color", "description", "accessories"],
  );

  // No cadastro com formulário vazio, a legenda preenche dados, descrição e opcionais direto sem gerar divergência.
  const blankData = {
    price: "",
    km: "",
    year: "",
    yearModel: "",
    color: "",
    transmission: "",
    fuel: "",
    engine: "",
  };
  const createMerge = computeLegendMerge({
    parsed: fullParsed,
    currentData: blankData,
    currentDescription: "",
    currentAccessories: [],
    auto: emptyAuto,
    preserveExistingText: true,
  });
  assert.equal(createMerge.fieldUpdates.color, "Preto");
  assert.equal(
    createMerge.descriptionUpdate,
    "Único dono, revisado na concessionária.",
  );
  assert.deepEqual(createMerge.accessoriesUpdate, [
    "Conforto: Direção elétrica",
  ]);
});

test("legenda nova sem ano/campos nunca apaga valores já preenchidos e edição manual sai do modo auto", () => {
  const blankData = {
    price: "",
    km: "",
    year: "",
    yearModel: "",
    color: "",
    transmission: "",
    fuel: "",
    engine: "",
  };
  const emptyAuto = {
    data: {},
    description: undefined,
    accessories: undefined,
  };

  // 1. Atalho da Etapa 1 preenche Cor e Ano 2020/2021 no modo automático.
  const firstParsed = parseLegend("Cor: Preto\nAno: 2020/2021");
  const firstMerge = computeLegendMerge({
    parsed: firstParsed,
    currentData: blankData,
    currentDescription: "",
    currentAccessories: [],
    auto: emptyAuto,
    preserveExistingText: true,
  });
  assert.deepEqual(firstMerge.fieldUpdates, {
    color: "Preto",
    year: "2020",
    yearModel: "2021",
  });
  const afterFirst = { ...blankData, ...firstMerge.fieldUpdates };

  // 2. Legenda seguinte na Etapa 3 sem ano/cor (só texto e preço) NÃO apaga ano nem cor.
  const secondParsed = parseLegend("Veículo revisado.\nPreço: R$ 59.900,00");
  const secondMerge = computeLegendMerge({
    parsed: secondParsed,
    currentData: afterFirst,
    currentDescription: "",
    currentAccessories: [],
    auto: firstMerge.nextAuto,
    preserveExistingText: false,
  });
  assert.equal(secondMerge.fieldUpdates.year, undefined);
  assert.equal(secondMerge.fieldUpdates.yearModel, undefined);
  assert.equal(secondMerge.fieldUpdates.color, undefined);
  assert.equal(secondMerge.fieldUpdates.price, "59.900,00");

  // 3. Campo ainda em modo auto (price) é atualizado quando a legenda seguinte traz novo valor não vazio.
  const afterSecond = { ...afterFirst, ...secondMerge.fieldUpdates };
  const thirdParsed = parseLegend("Veículo revisado.\nPreço: R$ 61.900,00");
  const thirdMerge = computeLegendMerge({
    parsed: thirdParsed,
    currentData: afterSecond,
    currentDescription: "Veículo revisado.",
    currentAccessories: [],
    auto: secondMerge.nextAuto,
    preserveExistingText: false,
  });
  assert.equal(thirdMerge.fieldUpdates.price, "61.900,00");
  assert.equal(thirdMerge.fieldUpdates.year, undefined);
  assert.equal(thirdMerge.fieldUpdates.yearModel, undefined);

  // 4. Após edição manual (marca auto removida), legenda nova com outro ano NÃO sobrescreve o ano editado.
  const manualAuto = {
    ...thirdMerge.nextAuto,
    data: { ...thirdMerge.nextAuto.data },
  };
  delete manualAuto.data.year;
  delete manualAuto.data.yearModel;
  const fourthParsed = parseLegend("Ano: 2023/2024");
  const fourthMerge = computeLegendMerge({
    parsed: fourthParsed,
    currentData: { ...afterSecond, ...thirdMerge.fieldUpdates },
    currentDescription: "Veículo revisado.",
    currentAccessories: [],
    auto: manualAuto,
    preserveExistingText: false,
  });
  assert.equal(fourthMerge.fieldUpdates.year, undefined);
  assert.equal(fourthMerge.fieldUpdates.yearModel, undefined);

  // 5. No atalho (preserveExistingText), colar legenda sem texto/opcionais nunca apaga os já preenchidos.
  const shortcutBlankText = computeLegendMerge({
    parsed: parseLegend("Motor: 2.0"),
    currentData: afterSecond,
    currentDescription: "Descrição já preenchida.",
    currentAccessories: ["Conforto: Ar-condicionado"],
    auto: {
      data: thirdMerge.nextAuto.data,
      description: "Descrição já preenchida.",
      accessories: ["Conforto: Ar-condicionado"],
    },
    preserveExistingText: true,
  });
  assert.equal(shortcutBlankText.descriptionUpdate, undefined);
  assert.equal(shortcutBlankText.accessoriesUpdate, undefined);
  assert.equal(shortcutBlankText.fieldUpdates.engine, "2.0");

  // 6. useVehicleFormState limpa a marca auto em todos os setters manuais de campos da legenda.
  const formStateSource = readFileSync(
    "src/components/admin/vehicle-form/useVehicleFormState.ts",
    "utf8",
  );
  for (const field of [
    "year",
    "yearModel",
    "color",
    "fuel",
    "transmission",
    "engine",
    "price",
    "km",
  ]) {
    assert.match(
      formStateSource,
      new RegExp(`delete autoLegendData\\.current\\.${field}`),
    );
  }
});

test("navegação de etapas usa no mínimo 14px (text-sm) com alvos >= 44px e proteção para 320px", () => {
  const wizardNavSource = readFileSync(
    "src/components/admin/VehicleWizardNav.tsx",
    "utf8",
  );
  const editLayoutSource = readFileSync(
    "src/components/admin/vehicle-form/EditLayout.tsx",
    "utf8",
  );
  assert.doesNotMatch(wizardNavSource, /\btext-xs\b/);
  assert.doesNotMatch(editLayoutSource, /\btext-xs\b/);
  assert.match(wizardNavSource, /grid-cols-4[^"]*text-sm/);
  assert.match(editLayoutSource, /grid-cols-4[^"]*text-sm/);
  assert.match(wizardNavSource, /min-w-0/);
  assert.match(editLayoutSource, /min-w-0/);
  assert.match(wizardNavSource, /min-h-\[44px\]/);
  assert.match(editLayoutSource, /min-h-\[44px\]/);

  const navHtml = renderToStaticMarkup(
    createElement(VehicleWizardNav, {
      step: 1,
      errorSteps: [],
      disabled: false,
      onStepSelect: () => {},
      onBack: () => {},
      onNext: () => {},
    }),
  );
  assert.match(navHtml, /text-sm/);
  assert.doesNotMatch(navHtml, /\btext-xs\b/);
});

test("ajuda-painel reflete o fluxo novo em 4 etapas sem aba Fotos e documenta ?etapa=fotos", () => {
  assert.notEqual(promptVersion, "ajuda-painel-v1");
  assert.doesNotMatch(panelGuide, /aba Fotos gerencia imagens/i);
  assert.match(panelGuide, /4 etapas/);
  assert.match(panelGuide, /\?etapa=fotos/);
  assert.match(panelGuide, /Fotos e vídeo/);
  assert.match(panelGuide, /Colar legenda/);
});

test("prévia nasce aberta na etapa 4 e revisão exibe recado somente leitura do catálogo da Meta", () => {
  const summarySource = readFileSync(
    "src/components/admin/vehicle-form/VehicleFormSummary.tsx",
    "utf8",
  );
  assert.match(summarySource, /useState\(true\)/);

  const eligibleHtml = renderToStaticMarkup(
    createElement(ReviewStep, { mode: "create", form: stubForm() }),
  );
  assert.match(eligibleHtml, /data-testid="review-catalog-status"/);
  assert.match(eligibleHtml, /Entra no catálogo/);
  assert.doesNotMatch(eligibleHtml, /Mandar para a Meta|Enviar para a Meta/i);

  const consignedHtml = renderToStaticMarkup(
    createElement(ReviewStep, {
      mode: "edit",
      form: stubForm({ consigned: true }),
    }),
  );
  assert.match(consignedHtml, /Não entra no catálogo/);
  assert.match(consignedHtml, /Consignado \(nunca entra\)/);
});

test("edição tem barra única com 4 abas (sem aba gêmea Fotos) e avaliador de compra preserva FIPE", () => {
  const editPageSource = readFileSync(
    "src/app/admin/veiculos/[id]/page.tsx",
    "utf8",
  );
  assert.doesNotMatch(editPageSource, /tab="fotos"/);
  assert.match(editPageSource, /tab="anuncio"/);
  assert.match(editPageSource, /tab="venda"/);
  assert.match(editPageSource, /tab="operacao"/);
  assert.match(editPageSource, /tab="verificado"/);
  assert.match(editPageSource, /resolveInitialVehicleStep/);
});
