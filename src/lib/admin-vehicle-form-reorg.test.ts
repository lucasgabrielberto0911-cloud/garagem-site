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

test("Colar legenda no início da etapa de dados não troca de etapa sozinho", () => {
  const shortcutSource = readFileSync(
    "src/components/admin/vehicle-form/QuickLegendShortcut.tsx",
    "utf8",
  );
  const createSource = readFileSync(
    "src/components/admin/vehicle-form/CreateWizard.tsx",
    "utf8",
  );
  assert.match(createSource, /step === 1 \? <QuickLegendShortcut\b/);
  assert.doesNotMatch(createSource, /goToLegend/);
  assert.doesNotMatch(shortcutSource, /changeStep|setStep/);
  assert.match(shortcutSource, /Usar valor da legenda/);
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
