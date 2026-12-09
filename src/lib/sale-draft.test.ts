import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolveRestoredSaleStage,
  safeAdminDraftPayload,
  saleDraftFields,
} from "./sale-draft";

test("rascunho permite valores, vendedor e etapas, sem copiar cliente, documentos ou texto livre", () => {
  const source = {
    stage: 2, total: "10.000,00", seller: "Lucas", commission: "500,00", signal: true, includeProposal: true,
    customer: { cpf: "11144477735", rg: "RG fictício", address: "Rua Fictícia", phone: "27999990000" },
    ids: { rg: "RG fictício" }, phone: "27999990000", conditions: "Rua Fictícia",
    vehicle: { reservedCustomer: { phone: "27999990000" } },
    payments: [{ method: "financiamento", amount: 10000, installments: 12, bank: "Rua Fictícia", phone: "27999990000" }],
  };
  assert.deepEqual(saleDraftFields(source), {
    vehicleId: null, customerId: null,
    stage: 2, total: "10.000,00", seller: "Lucas", commission: "500,00", signal: true, includeProposal: true,
    payments: [{ method: "financiamento", amount: 10000, installments: 12 }],
  });
  const stored = safeAdminDraftPayload("sale:new:any", { fields: source, cpf: "11144477735" });
  assert.deepEqual(stored, { fields: saleDraftFields(source) });
  assert.doesNotMatch(JSON.stringify(stored), /11144477735|RG fictício|Rua Fictícia|27999990000/);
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
