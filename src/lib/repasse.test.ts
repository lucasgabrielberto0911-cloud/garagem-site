import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFPage } from "pdf-lib";
import {
  DEFAULT_REPASSE_FUEL,
  DEFAULT_REPASSE_TRANSMISSION,
  REPASSE_CONTRACT_KIND,
  REPASSE_RECEIPT_KIND,
  REPASSE_STATUS,
  isRepasseDocumentKind,
  isRepasseStatus,
  isRepasseVehicle,
  validateRepasseVehicleInput,
} from "./repasse";
import {
  detachRepassePromissoriesForDelete,
  formatCpfOrCnpjBR,
  hasMatchingRepasseUpdatedAt,
  isValidCnpj,
  parseRepasseFlowInput,
} from "./repasse-flow";
import { commercialPdf, type DocumentSnapshot } from "./commercial-pdf";
import { commercialStoreSnapshot } from "./commercial-store";
import { COMPANY_STAMP_LINES } from "./company-stamp";

// Todos os dados abaixo são 100% fictícios (placa, CPF, CNPJ, chassi, RENAVAM, telefone, nomes).
const FICTITIOUS_CPF = "52998224725";
const FICTITIOUS_CNPJ = "11222333000181";
const FICTITIOUS_VEHICLE = {
  brand: "Volkswagen",
  model: "Gol",
  version: "1.6 MSI Trendline",
  year: 2017,
  yearModel: 2018,
  color: "Prata",
  plate: "RPV1A23",
  renavam: "01234567890",
  chassis: "9BWAA05U5JT000123",
  km: 132400,
  fuel: "Flex",
  transmission: "Manual",
  conditionNotes:
    "Para-choque traseiro com risco superficial, pneus dianteiros meia-vida e ar-condicionado precisando de carga de gás.",
};

test("helpers de identificação reconhecem status e kinds de repasse", () => {
  assert.equal(isRepasseStatus(REPASSE_STATUS), true);
  assert.equal(isRepasseStatus("disponivel"), false);
  assert.equal(isRepasseStatus("vendido"), false);
  assert.equal(isRepasseVehicle({ status: "repasse" }), true);
  assert.equal(isRepasseVehicle({ status: "vendido" }), false);
  assert.equal(isRepasseDocumentKind(REPASSE_CONTRACT_KIND), true);
  assert.equal(isRepasseDocumentKind(REPASSE_RECEIPT_KIND), true);
  assert.equal(isRepasseDocumentKind("contrato"), false);
  assert.equal(isRepasseDocumentKind("recibo"), false);
});

test("validateRepasseVehicleInput valida placa, chassi, RENAVAM, anos, km e aplica defaults", () => {
  const ok = validateRepasseVehicleInput({
    brand: "Fiat",
    model: "Uno",
    year: 2015,
    yearModel: 2016,
    plate: "abc-1234",
    km: 145000,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.plate, "ABC1234");
    assert.equal(ok.value.plateEnd, "4");
    assert.equal(ok.value.fuel, DEFAULT_REPASSE_FUEL);
    assert.equal(ok.value.transmission, DEFAULT_REPASSE_TRANSMISSION);
    assert.equal(ok.value.chassis, null);
    assert.equal(ok.value.renavam, null);
  }

  const badPlate = validateRepasseVehicleInput({
    ...FICTITIOUS_VEHICLE,
    plate: "12345",
  });
  assert.equal(badPlate.ok, false);
  if (!badPlate.ok) assert.equal(badPlate.field, "plate");

  const badChassis = validateRepasseVehicleInput({
    ...FICTITIOUS_VEHICLE,
    chassis: "CURTO123",
  });
  assert.equal(badChassis.ok, false);
  if (!badChassis.ok) assert.equal(badChassis.field, "chassis");

  const badRenavam = validateRepasseVehicleInput({
    ...FICTITIOUS_VEHICLE,
    renavam: "12345",
  });
  assert.equal(badRenavam.ok, false);
  if (!badRenavam.ok) assert.equal(badRenavam.field, "renavam");

  const badYearModel = validateRepasseVehicleInput({
    ...FICTITIOUS_VEHICLE,
    year: 2020,
    yearModel: 2019,
  });
  assert.equal(badYearModel.ok, false);
  if (!badYearModel.ok) assert.equal(badYearModel.field, "yearModel");
});

test("parseRepasseFlowInput valida pagamento dividido, data futura, CNPJ de lojista e liberação antecipada", () => {
  const now = new Date("2026-12-12T15:00:00Z");

  assert.equal(isValidCnpj(FICTITIOUS_CNPJ), true);
  assert.equal(isValidCnpj("11111111111111"), false);
  assert.equal(formatCpfOrCnpjBR(FICTITIOUS_CNPJ), "11.222.333/0001-81");

  const validConsumer = parseRepasseFlowInput(
    JSON.stringify({
      vehicle: FICTITIOUS_VEHICLE,
      buyerProfile: "consumidor",
      customerId: "novo",
      customerName: "Carlos Exemplo Fictício",
      customerPhone: "(27) 99999-0001",
      cpf: FICTITIOUS_CPF,
      total: 26500,
      payments: [
        { method: "sinal", amount: 2500 },
        { method: "pix", amount: 14000 },
        { method: "cartao", amount: 10000, installments: 6 },
      ],
      saleDate: "2026-12-12",
      conditions: "Entrega combinada no pátio após conferência do PIX.",
    }),
    now,
  );
  assert.equal(validConsumer.ok, true);
  if (validConsumer.ok) {
    assert.equal(validConsumer.value.buyerProfile, "consumidor");
    assert.equal(validConsumer.value.payments.length, 3);
    assert.equal(validConsumer.value.vehicle.plate, "RPV1A23");
  }

  const validLojista = parseRepasseFlowInput(
    JSON.stringify({
      vehicle: FICTITIOUS_VEHICLE,
      buyerProfile: "lojista",
      customerId: "novo",
      customerName: "Multimarcas Teste Fictício Ltda",
      customerPhone: "27999990002",
      cpf: FICTITIOUS_CNPJ,
      total: 24000,
      payments: [{ method: "pix", amount: 24000 }],
      saleDate: "2026-12-10",
    }),
    now,
  );
  assert.equal(validLojista.ok, true);
  if (validLojista.ok) {
    assert.equal(validLojista.value.buyerProfile, "lojista");
    assert.equal(validLojista.value.cpf, FICTITIOUS_CNPJ);
  }

  const futureDate = parseRepasseFlowInput(
    JSON.stringify({
      vehicle: FICTITIOUS_VEHICLE,
      buyerProfile: "consumidor",
      customerId: "novo",
      customerName: "Carlos Exemplo",
      customerPhone: "27999990001",
      cpf: FICTITIOUS_CPF,
      total: 26500,
      payments: [{ method: "pix", amount: 26500 }],
      saleDate: "2026-12-13",
    }),
    now,
  );
  assert.equal(futureDate.ok, false);
  if (!futureDate.ok) assert.match(futureDate.message, /futura/i);

  const mismatchPayments = parseRepasseFlowInput(
    JSON.stringify({
      vehicle: FICTITIOUS_VEHICLE,
      buyerProfile: "consumidor",
      customerId: "novo",
      customerName: "Carlos Exemplo",
      customerPhone: "27999990001",
      cpf: FICTITIOUS_CPF,
      total: 26500,
      payments: [{ method: "pix", amount: 20000 }],
      saleDate: "2026-12-12",
    }),
    now,
  );
  assert.equal(mismatchPayments.ok, false);
});

test("parseRepasseFlowInput exige CNPJ válido para lojista e CPF válido para consumidor (padrão seguro)", () => {
  const now = new Date("2026-12-12T15:00:00Z");
  const basePayload = {
    vehicle: FICTITIOUS_VEHICLE,
    customerId: "novo",
    customerName: "Comprador Fictício",
    customerPhone: "27999990009",
    total: 24000,
    payments: [{ method: "pix", amount: 24000 }],
    saleDate: "2026-12-12",
  };

  // Lojista sem documento -> bloqueia
  const lojistaBlank = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "lojista", cpf: "" }),
    now,
  );
  assert.equal(lojistaBlank.ok, false);
  if (!lojistaBlank.ok) {
    assert.equal(lojistaBlank.field, "cpf");
    assert.match(lojistaBlank.message, /CNPJ válido/i);
  }

  // Lojista com CPF (pessoa física) -> bloqueia e orienta usar Consumidor final
  const lojistaWithCpf = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "lojista", cpf: FICTITIOUS_CPF }),
    now,
  );
  assert.equal(lojistaWithCpf.ok, false);
  if (!lojistaWithCpf.ok) {
    assert.equal(lojistaWithCpf.field, "cpf");
    assert.match(lojistaWithCpf.message, /CNPJ/i);
    assert.match(lojistaWithCpf.message, /Consumidor final/i);
  }

  // Lojista com CNPJ inválido -> bloqueia
  const lojistaInvalidCnpj = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "lojista", cpf: "11222333000199" }),
    now,
  );
  assert.equal(lojistaInvalidCnpj.ok, false);
  if (!lojistaInvalidCnpj.ok) assert.equal(lojistaInvalidCnpj.field, "cpf");

  // Consumidor sem CPF -> bloqueia
  const consumerBlank = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "consumidor", cpf: "" }),
    now,
  );
  assert.equal(consumerBlank.ok, false);
  if (!consumerBlank.ok) {
    assert.equal(consumerBlank.field, "cpf");
    assert.match(consumerBlank.message, /CPF válido/i);
  }

  // Consumidor com CNPJ -> bloqueia (precisa CPF válido)
  const consumerWithCnpj = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "consumidor", cpf: FICTITIOUS_CNPJ }),
    now,
  );
  assert.equal(consumerWithCnpj.ok, false);
  if (!consumerWithCnpj.ok) assert.equal(consumerWithCnpj.field, "cpf");

  // Perfil desconhecido cai no padrão seguro "consumidor" e exige CPF válido
  const unknownProfile = parseRepasseFlowInput(
    JSON.stringify({ ...basePayload, buyerProfile: "outro-qualquer", cpf: FICTITIOUS_CPF }),
    now,
  );
  assert.equal(unknownProfile.ok, true);
  if (unknownProfile.ok) {
    assert.equal(unknownProfile.value.buyerProfile, "consumidor");
  }
});

test("hasMatchingRepasseUpdatedAt exige token não vazio e igual ao updatedAt atual", () => {
  const current = new Date("2026-12-12T15:30:00.123Z");
  assert.equal(hasMatchingRepasseUpdatedAt("", current), false);
  assert.equal(hasMatchingRepasseUpdatedAt("   ", current), false);
  assert.equal(hasMatchingRepasseUpdatedAt(null, current), false);
  assert.equal(hasMatchingRepasseUpdatedAt(undefined, current), false);
  assert.equal(hasMatchingRepasseUpdatedAt("2026-12-12T15:30:00.000Z", current), false);
  assert.equal(hasMatchingRepasseUpdatedAt("2026-12-12T15:30:00.123Z", current), true);
});

test("detachRepassePromissoriesForDelete bloqueia nota paga e desvincula notas vinculadas e canceladas", async () => {
  // Cenário 1: nota paga bloqueia exclusão
  const paidNotes = [
    { id: "n1", saleId: "sale-1", status: "paga" },
    { id: "n2", saleId: "sale-1", status: "cancelada" },
  ];
  await assert.rejects(
    () =>
      detachRepassePromissoriesForDelete(
        {
          promissoryNote: {
            findFirst: async ({ where }) =>
              paidNotes.find((n) => n.saleId === where.saleId && n.status === where.status)
                ? { id: "n1" }
                : null,
            updateMany: async () => ({ count: 0 }),
          },
        },
        "sale-1",
      ),
    /PROMISSORY_PAID_LOCK/,
  );

  // Cenário 2: nota vinculada volta para "emitida" e nota cancelada tem saleId zerado mantendo status "cancelada"
  const notes: Array<{ id: string; saleId: string | null; status: string }> = [
    { id: "n-linked", saleId: "sale-2", status: "vinculada" },
    { id: "n-canceled", saleId: "sale-2", status: "cancelada" },
    { id: "n-other", saleId: "sale-99", status: "vinculada" },
  ];

  const outcome = await detachRepassePromissoriesForDelete(
    {
      promissoryNote: {
        findFirst: async ({ where }) => {
          const found = notes.find(
            (n) => n.saleId === where.saleId && n.status === where.status,
          );
          return found ? { id: found.id } : null;
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const note of notes) {
            if (note.saleId !== where.saleId) continue;
            const statusOk =
              typeof where.status === "string"
                ? note.status === where.status
                : note.status !== where.status.not;
            if (!statusOk) continue;
            note.saleId = data.saleId;
            if (data.status !== undefined) note.status = data.status;
            count += 1;
          }
          return { count };
        },
      },
    },
    "sale-2",
  );

  assert.equal(outcome.releasedLinked, 1);
  assert.equal(outcome.detachedOthers, 1);
  assert.deepEqual(notes[0], { id: "n-linked", saleId: null, status: "emitida" });
  assert.deepEqual(notes[1], { id: "n-canceled", saleId: null, status: "cancelada" });
  assert.deepEqual(notes[2], { id: "n-other", saleId: "sale-99", status: "vinculada" });
});

async function renderAndCollectText(kind: string, snapshot: DocumentSnapshot) {
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) {
    drawn.push(text);
    return original.call(this, text, options);
  };
  try {
    const bytes = await commercialPdf(kind, snapshot, "rep-ficticio-1", 401);
    const loaded = await PDFDocument.load(bytes);
    return {
      bytes,
      pageCount: loaded.getPageCount(),
      lines: drawn,
      fullText: drawn.join(" "),
    };
  } finally {
    PDFPage.prototype.drawText = original;
  }
}

test("PDF de contrato-repasse (consumidor) traz REPASSE, sem garantia, estado do veículo, carimbo oficial e sem aviso de advogado", async () => {
  const snapshot: DocumentSnapshot = {
    store: commercialStoreSnapshot(),
    isRepasse: true,
    buyerProfile: "consumidor",
    vehicleCondition: FICTITIOUS_VEHICLE.conditionNotes,
    customer: "Carlos Exemplo Fictício",
    cpf: "529.982.247-25",
    rg: "1234567 ES",
    address: "Rua das Palmeiras Fictícias, 100, Centro, Linhares/ES",
    phone: "(27) 99999-0001",
    vehicle: "Volkswagen Gol 1.6 MSI Trendline",
    year: 2017,
    yearModel: 2018,
    color: "Prata",
    plate: "RPV1A23",
    renavam: FICTITIOUS_VEHICLE.renavam,
    chassis: FICTITIOUS_VEHICLE.chassis,
    km: FICTITIOUS_VEHICLE.km,
    total: 26500,
    amount: 26500,
    payment: "Sinal + À vista/PIX + Cartão",
    payments: [
      { method: "sinal", amount: 2500 },
      { method: "pix", amount: 14000 },
      { method: "cartao", amount: 10000 },
    ],
    signal: { amount: 2500, receiptId: "400", date: "2026-12-12T15:00:00.000Z" },
    conditions: "Retirada do veículo agendada para o mesmo dia.",
    seller: "Garagem",
    date: "2026-12-12T15:00:00.000Z",
  };

  const { pageCount, fullText } = await renderAndCollectText(
    REPASSE_CONTRACT_KIND,
    snapshot,
  );

  assert.ok(pageCount >= 2, "contrato completo deve paginar adequadamente");
  assert.match(fullText, /CONTRATO DE COMPRA E VENDA DE VEÍCULO — REPASSE/);
  assert.match(fullText, /sem garantia contratual/i);
  assert.match(fullText, /não oferece garantia contratual/i);
  assert.match(fullText, /abaixo do valor de mercado/i);
  assert.match(fullText, /não foi anunciado nem exposto ao público/i);
  assert.match(fullText, /Para-choque traseiro com risco superficial/i);
  assert.doesNotMatch(
    fullText,
    /vistoriou pessoalmente/i,
    "Cláusula de vistoria não deve impor declaração potencialmente falsa de vistoria pessoal",
  );
  assert.match(fullText, /teve plena oportunidade de vistoriar o veículo/i);
  assert.match(fullText, /mecânico, funileiro ou perito/i);
  assert.match(fullText, /declarando ciência do estado descrito/i);
  assert.match(
    fullText,
    /Permanece apenas a garantia legal que o Código de Defesa do Consumidor/i,
  );
  assert.match(fullText, /vícios ocultos não aparentes nem informados/i);
  assert.match(fullText, /itens de desgaste/i);
  assert.doesNotMatch(
    fullText,
    /90 \(noventa\) dias/i,
    "Cláusula do consumidor no repasse não deve prometer 90 dias de motor/câmbio",
  );
  assert.match(fullText, /RPV1A23/);
  assert.match(fullText, /9BWAA05U5JT000123/);
  assert.match(fullText, /01234567890/);
  assert.doesNotMatch(fullText, /advogado/i, "PDF não deve conter aviso de revisão por advogado");

  // Carimbo oficial da empresa presente na assinatura da vendedora
  for (const stampLine of COMPANY_STAMP_LINES) {
    assert.ok(
      fullText.includes(stampLine),
      `Carimbo da vendedora deve conter linha: ${stampLine}`,
    );
  }
});

test("PDF de contrato-repasse (lojista) aplica Código Civil arts. 441-446 sem CDC e mantém carimbo", async () => {
  const snapshot: DocumentSnapshot = {
    store: commercialStoreSnapshot(),
    isRepasse: true,
    buyerProfile: "lojista",
    vehicleCondition: "Veículo com pintura queimada no teto e revisão pendente.",
    customer: "Multimarcas Teste Fictício Ltda",
    cpf: "11.222.333/0001-81",
    address: "Av. Comercial Fictícia, 500, Linhares/ES",
    phone: "(27) 99999-0002",
    vehicle: "Fiat Palio Fire 1.0",
    year: 2015,
    yearModel: 2015,
    color: "Branco",
    plate: "LOJ2B34",
    km: 158000,
    total: 21000,
    amount: 21000,
    payment: "À vista/PIX",
    payments: [{ method: "pix", amount: 21000 }],
    conditions: "",
    seller: "Garagem",
    date: "2026-12-12T15:00:00.000Z",
  };

  const { fullText } = await renderAndCollectText(REPASSE_CONTRACT_KIND, snapshot);
  assert.match(fullText, /CONTRATO DE COMPRA E VENDA DE VEÍCULO — REPASSE/);
  assert.match(fullText, /revendedor/i);
  assert.match(fullText, /não se submete ao Código de Defesa do Consumidor/i);
  assert.match(fullText, /arts\. 441 a 446 do Código Civil/i);
  assert.match(fullText, /sem garantia contratual/i);
  assert.match(fullText, /CNPJ sob o nº 11\.222\.333\/0001-81/);
  assert.doesNotMatch(fullText, /vistoriou pessoalmente/i);
  assert.match(fullText, /teve plena oportunidade de vistoriar o veículo/i);
  for (const stampLine of COMPANY_STAMP_LINES) {
    assert.ok(fullText.includes(stampLine));
  }
});

test("PDF de recibo-repasse identifica repasse sem garantia contratual e não desenha carimbo", async () => {
  const snapshot: DocumentSnapshot = {
    store: commercialStoreSnapshot(),
    isRepasse: true,
    buyerProfile: "consumidor",
    customer: "Carlos Exemplo Fictício",
    cpf: "529.982.247-25",
    phone: "(27) 99999-0001",
    vehicle: "Volkswagen Gol 1.6 MSI Trendline",
    year: 2017,
    yearModel: 2018,
    color: "Prata",
    plate: "RPV1A23",
    km: 132400,
    total: 26500,
    amount: 2500,
    payment: "Sinal (Repasse)",
    payments: [{ method: "sinal", amount: 2500 }],
    conditions: "",
    seller: "Garagem",
    date: "2026-12-12T15:00:00.000Z",
  };

  const { fullText } = await renderAndCollectText(REPASSE_RECEIPT_KIND, snapshot);
  assert.match(fullText, /RECIBO DE SINAL — REPASSE/);
  assert.match(fullText, /regime de REPASSE/i);
  assert.match(fullText, /sem garantia contratual/i);
  assert.ok(!fullText.includes(COMPANY_STAMP_LINES[0]), "Recibo não desenha carimbo");
});
