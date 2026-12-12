import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canPersistSaleDraft,
  maskDraftConditions,
  resolveRestoredSaleStage,
  resolveSaleDraftStatus,
  restoreSaleDraftState,
  safeAdminDraftPayload,
  saleDraftFields,
} from "./sale-draft";

test("rascunho permite valores, vendedor, condições, financiamento e carta de crédito sem copiar dados pessoais do cliente", () => {
  const source = {
    stage: 2, total: "80.000,00", seller: "Lucas", commission: "500,00", signal: true, includeProposal: true,
    conditions: "Carta contemplada liberada em 14 dias.\nTapetes inclusos.",
    customer: { cpf: "11144477735", rg: "RG fictício", address: "Rua Fictícia", phone: "27999990000" },
    ids: { rg: "RG fictício" }, phone: "27999990000",
    vehicle: { reservedCustomer: { phone: "27999990000" } },
    payments: [
      { method: "financiamento", amount: 10000, installments: 12, installmentAmount: 980.5, bank: "Santander", phone: "27999990000" },
      { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24", phone: "27999990000" },
    ],
  };
  assert.deepEqual(saleDraftFields(source), {
    vehicleId: null, customerId: null,
    stage: 2, plate: "", saleDate: "", earlyRelease: null, total: "80.000,00", seller: "Lucas", commission: "500,00", signal: true, includeProposal: true,
    conditions: "Carta contemplada liberada em 14 dias.\nTapetes inclusos.",
    payments: [
      { method: "financiamento", amount: 10000, installments: 12, installmentAmount: 980.5, bank: "Santander" },
      { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" },
    ],
  });
  const stored = safeAdminDraftPayload("sale:new:any", { fields: source, cpf: "11144477735" });
  assert.deepEqual(stored, { fields: saleDraftFields(source) });
  assert.doesNotMatch(JSON.stringify(stored), /11144477735|RG fictício|Rua Fictícia|27999990000/);
});

test("rascunho mascara CPF, RG, CEP, e-mail, telefone brasileiro e sequências longas em conditions e preserva texto normal", () => {
  const sensitive = [
    "Cliente CPF 529.982.247-25, 529 982 247 25 ou 11144477735,",
    "RG 12.345.678, RG: 1234567, RG MG-12.345.678, doc 12.345.678-9, doc 1.234.567-X,",
    "CEP 29000-000 e 29900123,",
    "email cliente.teste@exemplo.com.br,",
    "contato (27) 99999-1234, 27 98888-7777, 2799999-1234, 27.99999.1234, +55 (27) 9 9123-4567, fixo 3371-1234, protocolo 123456789.",
  ].join(" ");
  const draftWithSensitive = saleDraftFields({ conditions: sensitive });
  assert.doesNotMatch(
    draftWithSensitive.conditions,
    /529\.982\.247-25|529 982 247 25|11144477735|12\.345\.678|1234567|1\.234\.567-X|29000-000|29900123|cliente\.teste@exemplo\.com\.br|99999-1234|98888-7777|2799999-1234|27\.99999\.1234|9123-4567|3371-1234|123456789/,
  );
  assert.ok(draftWithSensitive.conditions.includes("[removido]"));
  assert.equal(
    maskDraftConditions("Ligar (27) 99999-1234 · CPF 529.982.247-25"),
    "Ligar [removido] · CPF [removido]",
  );
  assert.equal(
    maskDraftConditions("Tel 2799999-1234 / 27.99999.1234 · CPF 529 982 247 25"),
    "Tel [removido] / [removido] · CPF [removido]",
  );
  assert.equal(
    maskDraftConditions("RG 12.345.678 · CEP 29000-000 · mail joao@garagem.net"),
    "[removido] · CEP [removido] · mail [removido]",
  );

  // Sem falsos positivos: valores em reais, datas, parcelas (48x), km, placa e texto normal preservados.
  const normal =
    "Entrada de R$ 29.000,00 e saldo via carta de crédito de R$ 51.000,00 liberada em 14 dias (previsto 24/12/2026 ou 2026-12-24). 48x de R$ 1.890,50. Veículo com 120.000 km, placa ABC-1234 e chassi 9BWZZZ377VT004251. RG pendente na entrega. Tapetes inclusos.";
  assert.equal(saleDraftFields({ conditions: normal }).conditions, normal);
});

test("rascunho antigo sem conditions, banco ou campos da carta de crédito continua abrindo e descarta data inválida", () => {
  const legacy = saleDraftFields({
    vehicleId: "veh-old",
    customerId: "cust-old",
    stage: 1,
    total: "50.000,00",
    payments: [
      { method: "financiamento", amount: 40000, downPayment: 10000, installments: 24 },
      { method: "carta_credito", amount: 10000, administrator: "  Bradesco\nConsórcios ", expectedDate: "2026-02-30" },
    ],
  });
  assert.equal(legacy.conditions, "");
  assert.deepEqual(legacy.payments, [
    { method: "financiamento", amount: 40000, downPayment: 10000, installments: 24 },
    { method: "carta_credito", amount: 10000, administrator: "Bradesco Consórcios" },
  ]);
});

test("rascunho conserva IDs de veículo/cliente, vendedor e resumo das notas sem copiar dados pessoais", () => {
  const result = saleDraftFields({
    vehicleId: "veiculo-ficticio",
    customerId: "cliente-ficticio",
    seller: "Carlos",
    stage: 1,
    payments: [{
      method: "promissoria", amount: 100, noteIds: ["nota-ficticia"],
      notes: [{ id: "nota-ficticia", number: 1, amount: 100, dueDate: "2027-01-31", issuer: { cpf: "11144477735" } }],
    }],
  });
  assert.equal(result.vehicleId, "veiculo-ficticio");
  assert.equal(result.customerId, "cliente-ficticio");
  assert.equal(result.seller, "Carlos");
  assert.equal(result.stage, 1);
  assert.deepEqual(result.payments[0].noteIds, ["nota-ficticia"]);
  assert.deepEqual(result.payments[0].notes, [{ id: "nota-ficticia", number: 1, amount: 100, dueDate: "2027-01-31" }]);
  assert.doesNotMatch(JSON.stringify(result), /issuer|11144477735/);
});

test("resolveRestoredSaleStage retoma a etapa salva quando veículo e cliente são restaurados", () => {
  assert.equal(resolveRestoredSaleStage(2, true, true), 2);
  assert.equal(resolveRestoredSaleStage(1, true, true), 1);
  assert.equal(resolveRestoredSaleStage(4, true, true), 2);
  assert.equal(resolveRestoredSaleStage(2, true, false), 0);
  assert.equal(resolveRestoredSaleStage(2, false, true), 0);
  assert.equal(resolveRestoredSaleStage(-1, true, true), 0);
});

test("rascunho legado ou malformado é filtrado também na leitura", () => {
  const safe = saleDraftFields({ stage: 99, total: { phone: "27999990000" }, seller: { cpf: "11144477735" }, commission: "Rua Fictícia", payments: [null, { method: "cpf", amount: 100 }, { method: "pix", amount: Infinity, installments: { cpf: "11144477735" } }] });
  assert.equal(safe.stage, 2);
  assert.equal(safe.total, "");
  assert.equal(safe.seller, "");
  assert.equal(safe.commission, "");
  assert.deepEqual(safe.payments, [{ method: "pix", amount: 0 }]);
  assert.deepEqual(safeAdminDraftPayload("sale:new:any", null), { fields: saleDraftFields(null) });
});

test("contrato dos rascunhos de veículos continua preservado", () => {
  const payload = { fields: { model: "Fictício" }, photos: [] };
  assert.deepEqual(safeAdminDraftPayload("vehicle:new", payload), payload);
});

test("restoreSaleDraftState restaura veículo, cliente e vendedor via resolveEntities e retoma etapa", async () => {
  let calledWith: { vehicleId?: string | null; customerId?: string | null } | null = null;
  const saved = saleDraftFields({
    vehicleId: "veh-1",
    customerId: "cust-1",
    stage: 2,
    total: "65.000,00",
    seller: "Lucas",
    commission: "1.200,00",
    signal: true,
    includeProposal: true,
    conditions: "Saldo em carta de crédito.",
    payments: [
      { method: "pix", amount: 29000 },
      { method: "carta_credito", amount: 36000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" },
    ],
  });

  const restored = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: null,
    resolveEntities: async (input) => {
      calledWith = input;
      return {
        vehicle: { id: "veh-1", chassis: "9BWZZZ377VT004251", renavam: "12345678901" },
        customer: { id: "cust-1", rg: "MG-12.345.678" },
      };
    },
  });

  assert.deepEqual(calledWith, { vehicleId: "veh-1", customerId: "cust-1" });
  assert.equal(restored.vehicle?.id, "veh-1");
  assert.equal(restored.customer?.id, "cust-1");
  assert.equal(restored.stage, 2);
  assert.equal(restored.seller, "Lucas");
  assert.equal(restored.commission, "1.200,00");
  assert.equal(restored.conditions, "Saldo em carta de crédito.");
  assert.deepEqual(restored.payments[1], {
    method: "carta_credito",
    amount: 36000,
    administrator: "Porto Seguro Consórcios",
    expectedDate: "2026-12-24",
  });
  assert.deepEqual(restored.ids, {
    plate: "",
    chassis: "9BWZZZ377VT004251",
    renavam: "12345678901",
    rg: "MG-12.345.678",
  });
});

test("restoreSaleDraftState preserva placa digitada só quando o veículo restaurado não tem placa cadastrada", async () => {
  const saved = saleDraftFields({
    vehicleId: "veh-sem-placa",
    customerId: "cust-1",
    stage: 2,
    plate: "abc-1d23",
  });
  assert.equal(saved.plate, "ABC1D23");

  const withoutPlate = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({
      vehicle: { id: "veh-sem-placa", plate: null, chassis: null, renavam: null },
      customer: null,
    }),
  });
  assert.equal(withoutPlate.ids.plate, "ABC1D23");
  assert.equal(withoutPlate.stage, 2);

  const nowHasPlate = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({
      vehicle: { id: "veh-sem-placa", plate: "XYZ9K88", chassis: null, renavam: null },
      customer: null,
    }),
  });
  assert.equal(nowHasPlate.ids.plate, "");
  assert.equal(nowHasPlate.stage, 2);

  const savedWithoutPlate = saleDraftFields({
    vehicleId: "veh-sem-placa",
    customerId: "cust-1",
    stage: 2,
    plate: "",
  });
  const missingPlateBackToZero = await restoreSaleDraftState(savedWithoutPlate, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({
      vehicle: { id: "veh-sem-placa", plate: null, chassis: null, renavam: null },
      customer: null,
    }),
  });
  assert.equal(missingPlateBackToZero.stage, 0);
});

test("restoreSaleDraftState propaga erro quando resolveEntities falha (sem zerar nem marcar salvo)", async () => {
  const saved = saleDraftFields({
    vehicleId: "veh-1",
    customerId: "cust-1",
    stage: 1,
    total: "50.000,00",
  });

  await assert.rejects(
    () =>
      restoreSaleDraftState(saved, {
        initialVehicle: null,
        initialCustomer: null,
        resolveEntities: async () => {
          throw new Error("falha transitória de rede");
        },
      }),
    /falha transitória/,
  );
});

test("restoreSaleDraftState volta para etapa 0 se o veículo salvo não estiver mais disponível", async () => {
  const saved = saleDraftFields({
    vehicleId: "veh-vendido",
    customerId: "cust-1",
    stage: 2,
    seller: "Carlos",
  });

  const restored = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "12345" },
    resolveEntities: async () => ({
      vehicle: null,
      customer: null,
    }),
  });

  assert.equal(restored.vehicle, null);
  assert.equal(restored.customer?.id, "cust-1");
  assert.equal(restored.stage, 0);
  assert.equal(restored.seller, "Carlos");
});

test("saleDraftFields e restoreSaleDraftState persistem earlyRelease sem PII e descartam se veículo sumir ou mudar", async () => {
  const saved = saleDraftFields({
    vehicleId: "veh-1",
    customerId: "cust-1",
    stage: 1,
    saleDate: "2026-10-18",
    earlyRelease: {
      enabled: true,
      releaseDate: "2026-10-18",
      paidAmountText: "20.000,00",
      retainCrvUntilSettlement: false,
      fallbackDaysText: "7",
      cpf: "11144477735",
    },
  });
  assert.deepEqual(saved.earlyRelease, {
    enabled: true,
    releaseDate: "2026-10-18",
    paidAmountText: "20.000,00",
    retainCrvUntilSettlement: false,
    fallbackDaysText: "7",
  });
  assert.doesNotMatch(JSON.stringify(saved), /11144477735/);

  // Desativa e sanitiza valores inválidos
  assert.equal(saleDraftFields({ earlyRelease: { enabled: false, releaseDate: "2026-10-18" } }).earlyRelease, null);
  assert.deepEqual(
    saleDraftFields({
      earlyRelease: {
        enabled: true,
        releaseDate: "2026-02-30",
        paidAmountText: "Rua X",
        fallbackDaysText: "abc",
      },
    }).earlyRelease,
    {
      enabled: true,
      releaseDate: "",
      paidAmountText: "",
      retainCrvUntilSettlement: true,
      fallbackDaysText: "",
    },
  );

  // Mesmo veículo -> restaura earlyRelease
  const restoredSameVehicle = await restoreSaleDraftState(saved, {
    initialVehicle: { id: "veh-1", plate: "ABC1D23", chassis: null, renavam: null },
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({ vehicle: null, customer: null }),
  });
  assert.deepEqual(restoredSameVehicle.earlyRelease, saved.earlyRelease);

  // Veículo não encontrado ou diferente -> descarta earlyRelease (mesmo cuidado da placa)
  const restoredMissingVehicle = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({ vehicle: null, customer: null }),
  });
  assert.equal(restoredMissingVehicle.earlyRelease, null);

  const restoredDifferentVehicle = await restoreSaleDraftState(saved, {
    initialVehicle: null,
    initialCustomer: { id: "cust-1", rg: "" },
    resolveEntities: async () => ({
      vehicle: { id: "veh-outro", plate: "DEF2E34", chassis: null, renavam: null },
      customer: null,
    }),
  });
  assert.equal(restoredDifferentVehicle.earlyRelease, null);
});

test("canPersistSaleDraft bloqueia gravação quando restore falhou ou rascunho não está pronto", () => {
  assert.equal(
    canPersistSaleDraft({
      ready: false,
      restoreFailed: true,
      closed: false,
      snapshot: '{"stage":0}',
      saved: "",
    }),
    false,
  );
  assert.equal(
    canPersistSaleDraft({
      ready: true,
      restoreFailed: true,
      closed: false,
      snapshot: '{"stage":0}',
      saved: "",
    }),
    false,
  );
  assert.equal(
    canPersistSaleDraft({
      ready: false,
      restoreFailed: false,
      closed: false,
      snapshot: '{"stage":0}',
      saved: "",
    }),
    false,
  );
  assert.equal(
    canPersistSaleDraft({
      ready: true,
      restoreFailed: false,
      closed: true,
      snapshot: '{"stage":1}',
      saved: '{"stage":0}',
    }),
    false,
  );
  assert.equal(
    canPersistSaleDraft({
      ready: true,
      restoreFailed: false,
      closed: false,
      snapshot: '{"stage":0}',
      saved: '{"stage":0}',
    }),
    false,
  );
  assert.equal(
    canPersistSaleDraft({
      ready: true,
      restoreFailed: false,
      closed: false,
      snapshot: '{"stage":1}',
      saved: '{"stage":0}',
    }),
    true,
  );
});

test("resolveSaleDraftStatus invalida 'Rascunho guardado' no mesmo render de uma nova edição", () => {
  const saved = '{"stage":2,"seller":""}';
  const edited = '{"stage":2,"seller":"Lucas Rascunho"}';
  const savedLabel = "Rascunho guardado por 24 horas, somente para seu usuário.";

  assert.equal(
    resolveSaleDraftStatus({
      ready: true,
      restoreFailed: false,
      closed: false,
      json: saved,
      savedJson: saved,
      status: savedLabel,
      saveError: null,
    }),
    savedLabel,
  );

  assert.equal(
    resolveSaleDraftStatus({
      ready: true,
      restoreFailed: false,
      closed: false,
      json: edited,
      savedJson: saved,
      status: savedLabel,
      saveError: null,
    }),
    "Guardando rascunho…",
  );

  assert.equal(
    resolveSaleDraftStatus({
      ready: true,
      restoreFailed: false,
      closed: false,
      json: edited,
      savedJson: saved,
      status: "Não foi possível guardar.",
      saveError: { snapshot: edited, message: "Não foi possível guardar." },
    }),
    "Não foi possível guardar.",
  );

  assert.equal(
    resolveSaleDraftStatus({
      ready: true,
      restoreFailed: false,
      closed: false,
      json: '{"stage":2,"seller":"Lucas Atualizado"}',
      savedJson: saved,
      status: "Não foi possível guardar.",
      saveError: { snapshot: edited, message: "Não foi possível guardar." },
    }),
    "Guardando rascunho…",
  );
});
