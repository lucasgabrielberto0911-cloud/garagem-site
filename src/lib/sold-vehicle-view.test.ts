import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReissuePaymentsPayload,
  commercialDocumentKindLabel,
  daysInStockUntilSale,
  extractSalePaymentBreakdown,
  extractSaleSellerSummary,
  findContractForSale,
  findPreviousContractForReissue,
  formatSoldPaymentLine,
  isSoldVehicleView,
  mergeCommercialDocumentsWithSaleContract,
  normalizePromissoryNoteIds,
  shouldRenderSoldVehicleView,
  soldVehicleHeaderFacts,
  type SoldCommercialDoc,
} from "./sold-vehicle-view";

test("isSoldVehicleView e shouldRenderSoldVehicleView limitam visão própria à aba operacao", () => {
  assert.equal(isSoldVehicleView({ status: "vendido", sale: null }), true);
  assert.equal(
    isSoldVehicleView({ status: "vendido", sale: { id: "s1" } }),
    true,
  );
  assert.equal(
    isSoldVehicleView({ status: "disponivel", sale: { id: "s1" } }),
    true,
  );
  assert.equal(isSoldVehicleView({ status: "disponivel", sale: null }), false);
  assert.equal(isSoldVehicleView({ status: "reservado", sale: null }), false);

  assert.equal(
    shouldRenderSoldVehicleView({ status: "vendido", sale: { id: "s1" } }, "operacao"),
    true,
  );
  assert.equal(
    shouldRenderSoldVehicleView({ status: "vendido", sale: { id: "s1" } }, "anuncio"),
    false,
  );
  assert.equal(
    shouldRenderSoldVehicleView({ status: "vendido", sale: { id: "s1" } }, "fotos"),
    false,
  );
  assert.equal(
    shouldRenderSoldVehicleView({ status: "disponivel", sale: null }, "operacao"),
    false,
  );
});

test("daysInStockUntilSale calcula dias corridos em America/Sao_Paulo inclusive virada de dia", () => {
  const created = new Date("2026-10-01T12:00:00-03:00");
  const sold = new Date("2026-10-16T12:00:00-03:00");
  assert.equal(daysInStockUntilSale(created, sold), 15);
  assert.equal(daysInStockUntilSale(sold, created), 0);
  assert.equal(daysInStockUntilSale(created, null), null);

  // 23:30 de 01/10 -> 00:30 de 02/10 em Brasília = 1 dia corrido (não 0).
  const lateNight = new Date("2026-10-01T23:30:00-03:00");
  const earlyNextMorning = new Date("2026-10-02T00:30:00-03:00");
  assert.equal(daysInStockUntilSale(lateNight, earlyNextMorning), 1);

  // Mesmo dia civil em Brasília = 0 dias.
  const sameDayMorning = new Date("2026-10-01T08:00:00-03:00");
  const sameDayEvening = new Date("2026-10-01T22:45:00-03:00");
  assert.equal(daysInStockUntilSale(sameDayMorning, sameDayEvening), 0);
});

test("soldVehicleHeaderFacts monta versão, ano, placa, km e cor", () => {
  assert.deepEqual(
    soldVehicleHeaderFacts({
      version: "LTZ 1.0 Turbo",
      year: 2022,
      yearModel: 2023,
      plate: "ABC1D23",
      km: 34500,
      color: "Prata",
    }),
    ["LTZ 1.0 Turbo", "2022/2023", "ABC1D23", "34.500 km", "Prata"],
  );
});

test("findContractForSale e extractSalePaymentBreakdown vinculam contrato apenas à própria venda (nunca a outra venda)", () => {
  const docs: SoldCommercialDoc[] = [
    {
      id: "doc-sale-old",
      kind: "contrato",
      number: 10,
      date: "01/11/2026",
      saleId: "sale-cancelada",
      customerId: "cust-antigo",
      payments: [{ method: "pix", amount: 30000 }],
    },
    {
      id: "doc-sale-1",
      kind: "contrato",
      number: 12,
      date: "09/12/2026",
      saleId: "sale-1",
      customerId: "cust-1",
      signal: { amount: 2000, receiptId: "7" },
      payments: [
        { method: "sinal", amount: 2000 },
        {
          method: "financiamento",
          amount: 40000,
          downPayment: 8000,
          bank: "Santander",
          installments: 48,
        },
        {
          method: "troca",
          amount: 15000,
          tradeVehicle: "Fiat Uno 2015",
          tradePlate: "ODB4A12",
        },
        { method: "pix", amount: 5000 },
      ],
    },
  ];

  // Venda 1 casa com seu próprio contrato.
  assert.equal(
    findContractForSale({ id: "sale-1", customerId: "cust-1" }, docs)?.id,
    "doc-sale-1",
  );
  const detailed = extractSalePaymentBreakdown(
    { id: "sale-1", customerId: "cust-1", paymentMethod: "Misto" },
    docs,
  );
  assert.equal(detailed.fromContract, true);
  assert.equal(detailed.lines.length, 4);
  assert.match(detailed.lines[0], /Sinal: R\$\s*2\.000,00 \(recibo nº 7\)/);
  assert.match(
    detailed.lines[1],
    /Financiamento: entrada R\$\s*8\.000,00 · financiado R\$\s*40\.000,00 · Santander · 48x/,
  );
  assert.match(
    detailed.lines[2],
    /Troca: Fiat Uno 2015 · placa ODB4A12 · R\$\s*15\.000,00/,
  );
  assert.match(detailed.lines[3], /À vista\/PIX: R\$\s*5\.000,00/);

  // Venda 2 (sem contrato próprio) NÃO pode herdar contrato de sale-1 nem de sale-cancelada.
  assert.equal(
    findContractForSale({ id: "sale-2", customerId: "cust-2" }, docs),
    null,
  );
  const noFallback = extractSalePaymentBreakdown(
    {
      id: "sale-2",
      customerId: "cust-2",
      paymentMethod: "À vista (Pix/dinheiro)",
    },
    docs,
  );
  assert.equal(noFallback.fromContract, false);
  assert.equal(noFallback.summary, "À vista (Pix/dinheiro)");
  assert.deepEqual(noFallback.lines, []);
});

test("findContractForSale aceita contrato legado sem saleId somente quando casa cliente/CPF da venda", () => {
  const legacyByCustomerId: SoldCommercialDoc[] = [
    {
      id: "doc-legado-id",
      kind: "contrato",
      number: 5,
      date: "10/08/2026",
      saleId: null,
      customerId: "cust-a",
      payments: [{ method: "pix", amount: 42000 }],
    },
  ];
  assert.equal(
    findContractForSale({ id: "sale-a", customerId: "cust-a" }, legacyByCustomerId)?.id,
    "doc-legado-id",
  );
  assert.equal(
    findContractForSale({ id: "sale-b", customerId: "cust-b" }, legacyByCustomerId),
    null,
  );

  const legacyByCpf: SoldCommercialDoc[] = [
    {
      id: "doc-legado-cpf",
      kind: "contrato",
      number: 6,
      date: "11/08/2026",
      saleId: null,
      customerId: null,
      cpf: "529.982.247-25",
      payments: [{ method: "pix", amount: 50000 }],
    },
  ];
  assert.equal(
    findContractForSale(
      {
        id: "sale-cpf",
        customerId: "cust-cpf",
        customer: { id: "cust-cpf", cpf: "52998224725" },
      },
      legacyByCpf,
    )?.id,
    "doc-legado-cpf",
  );
  assert.equal(
    findContractForSale(
      {
        id: "sale-other",
        customerId: "cust-other",
        customer: { id: "cust-other", cpf: "11144477735" },
      },
      legacyByCpf,
    ),
    null,
  );
});

test("findPreviousContractForReissue só pré-preenche quando o contrato pertence ao comprador atual", () => {
  const docs: SoldCommercialDoc[] = [
    {
      id: "doc-c1",
      kind: "contrato",
      number: 10,
      date: "10/12/2026",
      saleId: "sale-1",
      customerId: "cust-1",
      payments: [{ method: "pix", amount: 67000 }],
    },
    {
      id: "doc-cpf",
      kind: "contrato",
      number: 9,
      date: "09/12/2026",
      saleId: "sale-cpf",
      customerId: null,
      cpf: "111.444.777-35",
      payments: [{ method: "pix", amount: 50000 }],
    },
  ];

  // Mesmo comprador -> pré-preenche
  assert.equal(
    findPreviousContractForReissue(
      { id: "sale-1", customerId: "cust-1" },
      docs,
    )?.id,
    "doc-c1",
  );
  // Comprador mudou -> não pré-preenche (embora findContractForSale continue vendo que a venda tem contrato)
  assert.equal(
    findContractForSale({ id: "sale-1", customerId: "cust-2" }, docs)?.id,
    "doc-c1",
  );
  assert.equal(
    findPreviousContractForReissue(
      { id: "sale-1", customerId: "cust-2" },
      docs,
    ),
    null,
  );
  // Venda sem comprador -> não pré-preenche
  assert.equal(
    findPreviousContractForReissue({ id: "sale-1", customerId: null }, docs),
    null,
  );
  // Contrato legado sem customerId mas com CPF do comprador atual -> pré-preenche
  assert.equal(
    findPreviousContractForReissue(
      {
        id: "sale-cpf",
        customerId: "cust-cpf",
        customer: { id: "cust-cpf", cpf: "11144477735" },
      },
      docs,
    )?.id,
    "doc-cpf",
  );
  // Contrato legado sem customerId com CPF diferente -> não pré-preenche
  assert.equal(
    findPreviousContractForReissue(
      {
        id: "sale-cpf",
        customerId: "cust-other",
        customer: { id: "cust-other", cpf: null },
      },
      docs,
    ),
    null,
  );
});

test("buildReissuePaymentsPayload preserva promissória vinculada ou bloqueia explicitamente", () => {
  const preserved = buildReissuePaymentsPayload({
    signalAmount: 2000,
    previousSignalDate: "2026-12-01",
    manualPayments: [{ method: "pix", amount: 30000 }],
    preservedPromissory: {
      status: "preserved",
      payment: {
        method: "promissoria",
        amount: 10000,
        noteIds: ["n1", "n2"],
        notes: [
          { id: "n1", number: 101, amount: 5000, dueDate: "2027-01-10" },
          { id: "n2", number: 102, amount: 5000, dueDate: "2027-02-10" },
        ],
      },
    },
  });
  assert.equal(preserved.ok, true);
  if (preserved.ok) {
    assert.equal(preserved.payments.length, 3);
    assert.deepEqual(
      preserved.payments.map((item) => item.method),
      ["sinal", "pix", "promissoria"],
    );
    assert.deepEqual(preserved.payments[2].noteIds, ["n1", "n2"]);
    assert.equal(preserved.payments[2].notes?.length, 2);
  }

  const blocked = buildReissuePaymentsPayload({
    signalAmount: 0,
    manualPayments: [{ method: "pix", amount: 40000 }],
    preservedPromissory: {
      status: "blocked",
      amount: 10000,
      reason: "As promissórias não podem ser preservadas.",
    },
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.match(blocked.message, /promissórias/i);
  }
});

test("extractSaleSellerSummary lê tag de vendedor/comissão e limpa observações", () => {
  const withSeller = extractSaleSellerSummary({
    salePrice: 60000,
    notes: "Entrega combinada sexta. [vendedor: Lucas | comissao: 1200]",
  });
  assert.equal(withSeller.seller, "Lucas");
  assert.equal(withSeller.hasExplicitSeller, true);
  assert.equal(withSeller.commission, 1200);
  assert.equal(withSeller.cleanNotes, "Entrega combinada sexta.");

  const withoutSeller = extractSaleSellerSummary({
    salePrice: 60000,
    notes: "Sem observações extras",
  });
  assert.equal(withoutSeller.seller, "Geral");
  assert.equal(withoutSeller.hasExplicitSeller, false);
  assert.equal(withoutSeller.commission, null);
  assert.equal(withoutSeller.cleanNotes, "Sem observações extras");
});

test("commercialDocumentKindLabel traduz tipos de documento", () => {
  assert.equal(commercialDocumentKindLabel("contrato"), "Contrato");
  assert.equal(commercialDocumentKindLabel("recibo"), "Recibo");
  assert.equal(commercialDocumentKindLabel("proposta"), "Proposta");
});

test("mergeCommercialDocumentsWithSaleContract preserva ordem cronológica e sinaliza contrato fora da janela", () => {
  const recent = [
    { id: "doc-3", createdAt: new Date("2026-12-03T10:00:00Z") },
    { id: "doc-2", createdAt: new Date("2026-12-02T10:00:00Z") },
  ];
  const alreadyPresent = mergeCommercialDocumentsWithSaleContract(
    recent,
    recent[1],
  );
  assert.equal(alreadyPresent.pinnedOlderContract, false);
  assert.deepEqual(
    alreadyPresent.documents.map((d) => d.id),
    ["doc-3", "doc-2"],
  );

  const olderContract = {
    id: "doc-1",
    createdAt: new Date("2026-11-15T10:00:00Z"),
  };
  const mergedOlder = mergeCommercialDocumentsWithSaleContract(
    recent,
    olderContract,
  );
  assert.equal(mergedOlder.pinnedOlderContract, true);
  assert.deepEqual(
    mergedOlder.documents.map((d) => d.id),
    ["doc-3", "doc-2", "doc-1"],
  );

  // Mesmo se o contrato retornado tiver timestamp intermediário, ordena estritamente desc.
  const middleContract = {
    id: "doc-mid",
    createdAt: new Date("2026-12-02T18:00:00Z"),
  };
  const mergedMiddle = mergeCommercialDocumentsWithSaleContract(
    recent,
    middleContract,
  );
  assert.equal(mergedMiddle.pinnedOlderContract, true);
  assert.deepEqual(
    mergedMiddle.documents.map((d) => d.id),
    ["doc-3", "doc-mid", "doc-2"],
  );
});

test("normalizePromissoryNoteIds filtra valores inválidos, vazios e duplicados", () => {
  assert.deepEqual(normalizePromissoryNoteIds(undefined), []);
  assert.deepEqual(normalizePromissoryNoteIds(null), []);
  assert.deepEqual(normalizePromissoryNoteIds("n1"), []);
  assert.deepEqual(
    normalizePromissoryNoteIds([" n1 ", "", 123, "n2", "n1", "   "]),
    ["n1", "n2"],
  );
});

test("formatSoldPaymentLine e extractSalePaymentBreakdown exibem carta de crédito (com e sem data) e financiamento completo ou legado", () => {
  assert.equal(
    formatSoldPaymentLine({
      method: "carta_credito",
      amount: 51000,
      administrator: "Porto Seguro Consórcios",
      expectedDate: "2026-12-24",
    }),
    "Carta de crédito: R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
  );
  assert.equal(
    formatSoldPaymentLine({
      method: "carta_credito",
      amount: 15000,
      administrator: "Bradesco Consórcios",
    }),
    "Carta de crédito: R$ 15.000,00 mediante carta de crédito de consórcio contemplada, administradora Bradesco Consórcios",
  );
  assert.match(
    formatSoldPaymentLine({
      method: "financiamento",
      amount: 40000,
      downPayment: 10000,
      bank: "Santander",
      installments: 48,
      installmentAmount: 1234.56,
    }),
    /Financiamento: entrada R\$\s*10\.000,00 · financiado R\$\s*40\.000,00 · Santander · 48x de R\$\s*1\.234,56/,
  );
  assert.match(
    formatSoldPaymentLine({
      method: "financiamento",
      amount: 40000,
      installments: 24,
    }),
    /Financiamento: financiado R\$\s*40\.000,00 · 24x$/,
  );

  const docs: SoldCommercialDoc[] = [
    {
      id: "doc-carta",
      kind: "contrato",
      number: 20,
      date: "10/12/2026",
      saleId: "sale-carta",
      customerId: "cust-carta",
      payments: [
        { method: "pix", amount: 29000 },
        {
          method: "carta_credito",
          amount: 51000,
          administrator: "Porto Seguro Consórcios",
          expectedDate: "2026-12-24",
        },
      ],
    },
  ];
  const breakdown = extractSalePaymentBreakdown(
    { id: "sale-carta", customerId: "cust-carta", paymentMethod: "À vista/PIX (R$ 29.000,00) + Carta de crédito (R$ 51.000,00)" },
    docs,
  );
  assert.equal(breakdown.fromContract, true);
  assert.equal(breakdown.lines.length, 2);
  assert.match(breakdown.lines[0], /À vista\/PIX: R\$\s*29\.000,00/);
  assert.equal(
    breakdown.lines[1],
    "Carta de crédito: R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
  );
});
