import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isSignalReceiptSnapshot,
  parseSaleDateInput,
  parseSaleFlowInput,
  resolveBuyer,
  resolveLockedSaleSignal,
  resolveSaleVehiclePlate,
  resolveSignal,
  validateSaleEditProtections,
  validateSalePayments,
} from "./sale-flow";
import { resolveClientEditSignalLock } from "./sale-flow-validation";
import { localDateInput } from "./admin-date";
import {
  defaultEarlyReleasePaidAmount,
  parseAndValidateEarlyRelease,
} from "./admin-commercial";

const base = {
  vehicleId: "v1", total: 50000, payments: [{ method: "pix", amount: 50000 }],
  customerId: "novo", customerName: " Maria ", customerPhone: "(27) 99999-1234",
};
const parse = (patch: Record<string, unknown> = {}) => parseSaleFlowInput(JSON.stringify({ ...base, ...patch }));
const message = (r: ReturnType<typeof parse>) => (r.ok ? "" : r.message);
const SUM = "A soma dos pagamentos deve ser igual ao valor negociado.";

test("JSON inválido ou não objeto", () => {
  assert.equal(message(parseSaleFlowInput("{")), "Dados da venda inválidos.");
  assert.equal(message(parseSaleFlowInput("[]")), "Dados da venda inválidos.");
  assert.equal(message(parseSaleFlowInput("null")), "Dados da venda inválidos.");
});

test("payload válido normaliza campos", () => {
  const r = parse({ seller: " Ana ", commission: 100 });
  assert.ok(r.ok);
  assert.equal(r.value.customerName, "Maria");
  assert.equal(r.value.customerPhone, "27999991234");
  assert.equal(r.value.sellerName, "Ana");
  assert.equal(r.value.commission, 100);
  assert.equal(r.value.total, 50000);
  assert.equal(r.value.cpf, "");
});

test("soma, total e veículo", () => {
  assert.equal(message(parse({ vehicleId: "" })), SUM);
  assert.equal(message(parse({ total: 0 })), SUM);
  assert.equal(message(parse({ total: "abc" })), SUM);
  assert.equal(message(parse({ total: 50000.123 })), SUM);
  assert.equal(message(parse({ payments: [] })), SUM);
  assert.equal(message(parse({ payments: [{ method: "pix", amount: 49000 }] })), SUM);
});

test("forma de pagamento repetida e incompleta", () => {
  assert.equal(message(parse({ payments: [{ method: "pix", amount: 25000 }, { method: "pix", amount: 25000 }] })), "Selecione cada forma de pagamento uma única vez.");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000 }] })), "Financiamento: informe o banco (mínimo 2 caracteres).");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "A", installments: 48, installmentAmount: 1200 }] })), "Financiamento: informe o banco (mínimo 2 caracteres).");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "B".repeat(121), installments: 48, installmentAmount: 1200 }] })), "Financiamento: informe o banco com até 120 caracteres.");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "Santander" }] })), "Financiamento: informe o número de parcelas (inteiro de 1 a 120).");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "Santander", installments: 12.5, installmentAmount: 1200 }] })), "Financiamento: informe o número de parcelas (inteiro de 1 a 120).");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "Santander", installments: 121, installmentAmount: 1200 }] })), "Financiamento: informe o número de parcelas (inteiro de 1 a 120).");
  assert.equal(message(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "Santander", installments: 48 }] })), "Financiamento: informe o valor da parcela.");
  assert.ok(parse({ payments: [{ method: "financiamento", amount: 50000, bank: "Santander", installments: 48, installmentAmount: 1450.5 }] }).ok);
  assert.equal(message(parse({ payments: [{ method: "cartao", amount: 50000 }] })), "Complete os campos da forma de pagamento selecionada.");
  assert.equal(message(parse({ payments: [{ method: "troca", amount: 50000, tradeVehicle: "Gol" }] })), "Complete os campos da forma de pagamento selecionada.");
  assert.equal(message(parse({ payments: [{ method: "carta_credito", amount: 50000, administrator: "X" }] })), "Carta de crédito: informe a administradora (mínimo 2 caracteres).");
  assert.equal(message(parse({ payments: [{ method: "carta_credito", amount: 50000, administrator: "Porto Seguro", expectedDate: "2026-02-30" }] })), "Carta de crédito: informe uma data prevista de liberação válida.");
  assert.equal(message(parse({ payments: [{ method: "carta_credito", amount: 50000, administrator: "Porto Seguro", expectedDate: "24/12/2026" }] })), "Carta de crédito: informe uma data prevista de liberação válida.");
  const okCarta = parse({
    total: 80000,
    payments: [
      { method: "pix", amount: 29000 },
      { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" },
    ],
  });
  assert.ok(okCarta.ok);
  assert.equal(okCarta.value.payments[1].administrator, "Porto Seguro Consórcios");
  assert.equal(okCarta.value.payments[1].expectedDate, "2026-12-24");
  const okCartaSemData = parse({
    payments: [{ method: "carta_credito", amount: 50000, administrator: "Bradesco Consórcios" }],
  });
  assert.ok(okCartaSemData.ok);
  assert.equal(okCartaSemData.value.payments[0].expectedDate, undefined);
});

test("comprador, comissão, CPF e identificadores", () => {
  assert.equal(message(parse({ customerName: " " })), "Informe nome e telefone válidos do comprador.");
  assert.equal(message(parse({ customerPhone: "1234" })), "Informe nome e telefone válidos do comprador.");
  assert.equal(message(parse({ commission: -1 })), "Comissão inválida.");
  assert.equal(message(parse({ commission: "x" })), "Comissão inválida.");
  assert.equal(message(parse({ cpf: "111.111.111-11" })), "CPF inválido. Confira os 11 dígitos.");
  assert.ok(parse({ cpf: "529.982.247-25" }).ok);
  assert.equal(message(parse({ renavam: "12" })), "RENAVAM deve ter 11 dígitos.");
  assert.equal(message(parse({ chassis: "ABC" })), "Chassi deve ter 17 caracteres (letras e números).");
  assert.equal(message(parse({ rg: "x".repeat(21) })), "RG deve ter até 20 caracteres.");
  assert.match(message(parse({ plate: "ABC1D234" })), /Placa do veículo inválida/);
  assert.match(message(parse({ plate: "1234567" })), /Placa do veículo inválida/);
  const mercosul = parse({ plate: " abc-1d23 " });
  assert.ok(mercosul.ok);
  assert.equal(mercosul.value.plate, "ABC1D23");
  const antigo = parse({ plate: "abc-1234" });
  assert.ok(antigo.ok);
  assert.equal(antigo.value.plate, "ABC1234");
});

test("resolveSaleVehiclePlate: não sobrescreve placa existente, normaliza quando vazia e exige quando obrigatória", () => {
  assert.deepEqual(resolveSaleVehiclePlate("XYZ9K88", "ABC1D23"), {
    ok: true,
    plate: "XYZ9K88",
    shouldSaveOnVehicle: false,
    plateEnd: null,
  });
  assert.deepEqual(resolveSaleVehiclePlate("XYZ9K88", "invalida"), {
    ok: true,
    plate: "XYZ9K88",
    shouldSaveOnVehicle: false,
    plateEnd: null,
  });
  assert.deepEqual(resolveSaleVehiclePlate(null, " abc-1d23 "), {
    ok: true,
    plate: "ABC1D23",
    shouldSaveOnVehicle: true,
    plateEnd: "3",
  });
  assert.deepEqual(resolveSaleVehiclePlate("", "abc-1234"), {
    ok: true,
    plate: "ABC1234",
    shouldSaveOnVehicle: true,
    plateEnd: "4",
  });
  const missing = resolveSaleVehiclePlate(null, "");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "PLATE_REQUIRED");

  const invalid = resolveSaleVehiclePlate(null, "ABC1D234");
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.code, "PLATE_INVALID");

  assert.deepEqual(resolveSaleVehiclePlate(null, "", { required: false }), {
    ok: true,
    plate: "",
    shouldSaveOnVehicle: false,
    plateEnd: null,
  });
});

test("comissão ausente vira null", () => {
  const r = parse();
  assert.ok(r.ok);
  assert.equal(r.value.commission, null);
});

const pix = [{ method: "pix" as const, amount: 50000 }];
const withSignal = [{ method: "pix" as const, amount: 40000 }, { method: "sinal" as const, amount: 10000 }];

test("sinal: sem sinal e sem reserva", () => {
  assert.equal(resolveSignal({ payments: pix, total: 50000, signalEnabled: false, reservation: null }), undefined);
});

test("sinal: informado nos pagamentos", () => {
  assert.deepEqual(resolveSignal({ payments: withSignal, total: 50000, signalEnabled: true, reservation: null }), { amount: 10000, reservationId: undefined });
});

test("sinal: reserva com depósito prevalece e exige coerência", () => {
  assert.deepEqual(resolveSignal({ payments: withSignal, total: 50000, signalEnabled: true, reservation: { id: "r1", deposit: 10000 } }), { amount: 10000, reservationId: "r1" });
  assert.throws(() => resolveSignal({ payments: withSignal, total: 50000, signalEnabled: true, reservation: { id: "r1", deposit: 5000 } }), /INVALID_SIGNAL/);
  assert.throws(() => resolveSignal({ payments: pix, total: 50000, signalEnabled: false, reservation: { id: "r1", deposit: 5000 } }), /RESERVATION_SIGNAL_REQUIRED/);
});

test("sinal: inválidos", () => {
  assert.throws(() => resolveSignal({ payments: [{ method: "pix", amount: 50000 }, { method: "sinal", amount: 0 }], total: 50000, signalEnabled: true, reservation: null }), /INVALID_SIGNAL/);
  assert.throws(() => resolveSignal({ payments: [{ method: "sinal", amount: 60000 }], total: 50000, signalEnabled: true, reservation: null }), /INVALID_SIGNAL/);
  assert.throws(() => resolveSignal({ payments: withSignal, total: 50000, signalEnabled: false, reservation: null }), /INVALID_SIGNAL/);
});

type Row = Record<string, unknown>;
function fakeTx(opts: { byId?: Row; byIdentity?: Row | null } = {}) {
  const calls: string[] = [];
  const tx = {
    $queryRaw: async () => { calls.push("lock"); return []; },
    customer: {
      findUnique: async ({ where }: { where: { id: string } }) => { calls.push(`find:${where.id}`); return opts.byId && opts.byId.id === where.id ? opts.byId : null; },
      findFirst: async () => { calls.push("dup"); return opts.byIdentity ?? null; },
      create: async ({ data }: { data: Row }) => { calls.push("create"); return { id: "novo-id", ...data }; },
      update: async ({ data, where }: { data: Row; where: { id: string } }) => { calls.push("update"); return { id: where.id, ...data }; },
    },
  };
  return { tx: tx as unknown as Parameters<typeof resolveBuyer>[0], calls };
}
const buyer = { customerId: "novo", customerName: "Maria", customerPhone: "27999991234", cpf: "", rg: "", address: " Rua A ", hasReservation: false };

test("resolveBuyer cria cliente novo", async () => {
  const { tx, calls } = fakeTx();
  const c = await resolveBuyer(tx, buyer);
  assert.equal(c.id, "novo-id");
  assert.equal(c.address, "Rua A");
  assert.equal(c.cpf, null);
  assert.deepEqual(calls, ["lock", "dup", "create"]);
});

test("resolveBuyer recusa duplicado", async () => {
  const { tx } = fakeTx({ byIdentity: { id: "x" } });
  await assert.rejects(resolveBuyer(tx, buyer), /DUPLICATE_CUSTOMER/);
});

test("resolveBuyer atualiza cliente existente e preserva cpf/rg antigos", async () => {
  const { tx, calls } = fakeTx({ byId: { id: "c1", cpf: "52998224725", rg: "123", address: "Antiga" } });
  const c = await resolveBuyer(tx, { ...buyer, customerId: "c1", address: undefined });
  assert.equal(c.id, "c1");
  assert.equal(c.cpf, "52998224725");
  assert.equal(c.rg, "123");
  assert.equal(c.address, "Antiga");
  assert.deepEqual(calls, ["find:c1", "lock", "lock", "dup", "update"]);
});

test("resolveBuyer: cliente inexistente", async () => {
  await assert.rejects(resolveBuyer(fakeTx().tx, { ...buyer, customerId: "zzz" }), /CUSTOMER_INVALID/);
});

test("resolveBuyer: reserva de outro comprador", async () => {
  const r = { ...buyer, hasReservation: true, reservationCustomerId: "c1" };
  await assert.rejects(resolveBuyer(fakeTx().tx, { ...r, customerId: "c2" }), /RESERVATION_CUSTOMER/);
  await assert.rejects(resolveBuyer(fakeTx().tx, { ...r, customerId: "" }), /RESERVATION_CUSTOMER/);
});

test("resolveBuyer: usa o cliente da reserva quando nada foi escolhido", async () => {
  const { tx } = fakeTx({ byId: { id: "c1", cpf: null, rg: null, address: null } });
  const c = await resolveBuyer(tx, { ...buyer, customerId: "", customerName: "", customerPhone: "", hasReservation: true, reservationCustomerId: "c1" });
  assert.equal(c.id, "c1");
});

test("validateSalePayments aplica as mesmas validações da criação na edição (soma, carta, financiamento, troca, cartão)", () => {
  assert.equal(
    validateSalePayments(67000, [
      { method: "pix", amount: 29000 },
      { method: "carta_credito", amount: 38000, administrator: "Banco Exemplo", expectedDate: "2026-12-14" },
    ]).ok,
    true,
  );
  // Soma não fecha
  const mismatch = validateSalePayments(67000, [
    { method: "pix", amount: 29000 },
    { method: "carta_credito", amount: 37000, administrator: "Banco Exemplo" },
  ]);
  assert.equal(mismatch.ok, false);
  // Carta de crédito sem administradora
  const noAdmin = validateSalePayments(67000, [
    { method: "pix", amount: 29000 },
    { method: "carta_credito", amount: 38000, administrator: "A" },
  ]);
  assert.equal(noAdmin.ok, false);
  // Carta de crédito com data inválida
  const badDate = validateSalePayments(67000, [
    { method: "pix", amount: 29000 },
    { method: "carta_credito", amount: 38000, administrator: "Banco Exemplo", expectedDate: "2026-02-30" },
  ]);
  assert.equal(badDate.ok, false);
  // Financiamento sem banco/parcelas
  const badFin = validateSalePayments(50000, [
    { method: "financiamento", amount: 50000, installments: 48 },
  ]);
  assert.equal(badFin.ok, false);
  // Troca sem placa
  const badTrade = validateSalePayments(50000, [
    { method: "troca", amount: 20000, tradeVehicle: "Gol 2018" },
    { method: "pix", amount: 30000 },
  ]);
  assert.equal(badTrade.ok, false);
  // Cartão sem parcelas
  const badCard = validateSalePayments(50000, [
    { method: "cartao", amount: 50000 },
  ]);
  assert.equal(badCard.ok, false);
});

test("validateSaleEditProtections protege sinal de reserva/recibo e promissórias vinculadas contra remoção, alteração e duplicação", () => {
  // Sinal bloqueado preservado -> ok
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [
        { method: "sinal", amount: 5000 },
        { method: "pix", amount: 45000 },
      ],
      lockedSignalAmount: 5000,
    }).ok,
    true,
  );
  // Tenta remover ou alterar sinal bloqueado -> erro
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [{ method: "pix", amount: 50000 }],
      lockedSignalAmount: 5000,
    }).ok,
    false,
  );
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [
        { method: "sinal", amount: 4000 },
        { method: "pix", amount: 46000 },
      ],
      lockedSignalAmount: 5000,
    }).ok,
    false,
  );

  // Promissórias vinculadas preservadas -> ok
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [
        { method: "pix", amount: 40000 },
        { method: "promissoria", amount: 10000, noteIds: ["n1", "n2"] },
      ],
      linkedPromissoryNoteIds: ["n2", "n1"],
      linkedPromissoryTotal: 10000,
    }).ok,
    true,
  );
  // Tenta remover promissória vinculada -> erro
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [{ method: "pix", amount: 50000 }],
      linkedPromissoryNoteIds: ["n1"],
      linkedPromissoryTotal: 10000,
    }).ok,
    false,
  );
  // Tenta trocar ou duplicar nota na edição -> erro
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [
        { method: "pix", amount: 40000 },
        { method: "promissoria", amount: 10000, noteIds: ["n1", "n3"] },
      ],
      linkedPromissoryNoteIds: ["n1", "n2"],
      linkedPromissoryTotal: 10000,
    }).ok,
    false,
  );
  // Tenta adicionar promissória em venda que não tinha -> erro
  assert.equal(
    validateSaleEditProtections({
      total: 50000,
      payments: [
        { method: "pix", amount: 40000 },
        { method: "promissoria", amount: 10000, noteIds: ["n1"] },
      ],
      linkedPromissoryNoteIds: [],
    }).ok,
    false,
  );
});

test("parseSaleDateInput e parseSaleFlowInput: padrão hoje (SP), aceita passada sem deslocar UTC e recusa futura", () => {
  // 09/12/2026 22:30 BRT = 10/12/2026 01:30 UTC -> hoje em SP ainda é 2026-12-09
  const nowSp = new Date("2026-12-09T22:30:00-03:00");

  const def = parseSaleDateInput(undefined, nowSp);
  assert.equal(def.ok, true);
  if (def.ok) {
    assert.equal(def.isoDate, "2026-12-09");
    assert.equal(localDateInput(def.date), "2026-12-09");
  }

  const past = parseSaleDateInput("2026-12-01", nowSp);
  assert.equal(past.ok, true);
  if (past.ok) {
    assert.equal(past.isoDate, "2026-12-01");
    assert.equal(localDateInput(past.date), "2026-12-01");
  }

  // 2026-12-10 já é amanhã em SP (mesmo sendo hoje em UTC!) -> deve recusar
  const future = parseSaleDateInput("2026-12-10", nowSp);
  assert.equal(future.ok, false);
  if (!future.ok) assert.match(future.message, /futura/i);

  const invalid = parseSaleDateInput("2026-02-30", nowSp);
  assert.equal(invalid.ok, false);

  const tooOld = parseSaleDateInput("1989-12-31", nowSp);
  assert.equal(tooOld.ok, false);

  // Integração com parseSaleFlowInput
  const okFlow = parseSaleFlowInput(
    JSON.stringify({ ...base, saleDate: "2026-12-05" }),
    nowSp,
  );
  assert.equal(okFlow.ok, true);
  if (okFlow.ok) {
    assert.equal(okFlow.value.saleDateIso, "2026-12-05");
    assert.equal(localDateInput(okFlow.value.saleDate), "2026-12-05");
  }

  const futureFlow = parseSaleFlowInput(
    JSON.stringify({ ...base, saleDate: "2026-12-15" }),
    nowSp,
  );
  assert.equal(futureFlow.ok, false);
});

test("parseAndValidateEarlyRelease e totalLetterAmount validam coerência de valores, datas e prazo", () => {
  const payments = [
    { method: "pix" as const, amount: 29000 },
    {
      method: "carta_credito" as const,
      amount: 38000,
      totalLetterAmount: 70000,
      administrator: "Banco Exemplo",
      expectedDate: "2026-12-14",
    },
  ];
  assert.equal(defaultEarlyReleasePaidAmount(payments), 29000);

  // Desativada -> undefined
  assert.deepEqual(parseAndValidateEarlyRelease(null, 67000, payments), { ok: true, value: undefined });
  assert.deepEqual(parseAndValidateEarlyRelease({ enabled: false }, 67000, payments), { ok: true, value: undefined });

  // Exemplo fictício completo (sem prazo fixo -> fallbackDays undefined)
  const validNoDays = parseAndValidateEarlyRelease(
    {
      enabled: true,
      releaseDate: "2026-12-09",
      paidAmount: 29000,
      remainingAmount: 38000,
      retainCrvUntilSettlement: true,
    },
    67000,
    payments,
  );
  assert.equal(validNoDays.ok, true);
  if (validNoDays.ok) {
    assert.equal(validNoDays.value?.remainingAmount, 38000);
    assert.equal(validNoDays.value?.fallbackDays, undefined);
    assert.equal(validNoDays.value?.creditLetter?.totalAmount, 70000);
    assert.equal(validNoDays.value?.creditLetter?.usedAmount, 38000);
    assert.equal(validNoDays.value?.creditLetter?.administrator, "Banco Exemplo");
    assert.equal(validNoDays.value?.creditLetter?.expectedDate, "2026-12-14");
  }

  // Data inválida
  assert.equal(
    parseAndValidateEarlyRelease(
      { enabled: true, releaseDate: "2026-02-30", paidAmount: 29000 },
      67000,
      payments,
    ).ok,
    false,
  );

  // Valor já pago >= total (sem saldo restante)
  assert.equal(
    parseAndValidateEarlyRelease(
      { enabled: true, releaseDate: "2026-12-09", paidAmount: 67000 },
      67000,
      payments,
    ).ok,
    false,
  );

  // Saldo divergente do total - já pago
  assert.equal(
    parseAndValidateEarlyRelease(
      { enabled: true, releaseDate: "2026-12-09", paidAmount: 29000, remainingAmount: 30000 },
      67000,
      payments,
    ).ok,
    false,
  );

  // Prazo em dias inválido (0, decimal, > 365)
  for (const badDays of [0, -3, 2.5, 400]) {
    assert.equal(
      parseAndValidateEarlyRelease(
        { enabled: true, releaseDate: "2026-12-09", paidAmount: 29000, fallbackDays: badDays },
        67000,
        payments,
      ).ok,
      false,
    );
  }

  // Valor usado da carta > valor total da carta -> rejeitado em validateSalePayments e parseAndValidateEarlyRelease
  assert.equal(
    validateSalePayments(67000, [
      { method: "pix", amount: 29000 },
      { method: "carta_credito", amount: 38000, totalLetterAmount: 30000, administrator: "Banco Exemplo" },
    ]).ok,
    false,
  );
  assert.equal(
    parseAndValidateEarlyRelease(
      { enabled: true, releaseDate: "2026-12-09", paidAmount: 29000, creditLetter: { totalAmount: 30000 } },
      67000,
      payments,
    ).ok,
    false,
  );
});

test("isSignalReceiptSnapshot diferencia recibo de sinal de recibo comum/quitação e tolera recibo antigo de reserva", () => {
  // Recibo emitido pela venda com payments sinal -> true
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 5000,
      payment: "Sinal",
      payments: [{ method: "sinal", amount: 5000 }],
      saleId: "venda-1",
    }),
    true,
  );
  // Recibo emitido pelo painel de reserva com payment "Sinal" -> true
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 2000,
      payment: "Sinal",
      reservationId: "res-1",
    }),
    true,
  );
  // Recibo antigo de reserva (sem payments, payment "PIX", reservationId presente e sem saleId) -> true
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 1500,
      payment: "PIX",
      reservationId: "res-1",
      saleId: null,
    }),
    true,
  );
  // Recibo com signal.amount correspondente -> true
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 3000,
      signal: { amount: 3000 },
      saleId: "venda-1",
    }),
    true,
  );
  // Recibo de quitação / valor cheio pós-venda (sem "sinal", sem payments sinal) -> false
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 50000,
      total: 50000,
      payment: "À vista/PIX",
      saleId: "venda-1",
    }),
    false,
  );
  // Recibo pós-venda com reservationId herdado da reserva convertida, mas payment não é sinal -> false
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 50000,
      total: 50000,
      payment: "À vista/PIX",
      reservationId: "res-1",
      saleId: "venda-1",
    }),
    false,
  );
  // Recibo com payments preenchido sem method sinal -> false
  assert.equal(
    isSignalReceiptSnapshot({
      amount: 50000,
      payment: "Sinal",
      payments: [{ method: "pix", amount: 50000 }],
      saleId: "venda-1",
    }),
    false,
  );
  // Valor zerado ou snapshot nulo -> false
  assert.equal(isSignalReceiptSnapshot(null), false);
  assert.equal(isSignalReceiptSnapshot({ amount: 0, payment: "Sinal" }), false);
});

test("resolveLockedSaleSignal consolida reserva e recibo e bloqueia divergência com mensagem clara", () => {
  assert.deepEqual(resolveLockedSaleSignal({}), { status: "none" });
  assert.deepEqual(resolveLockedSaleSignal({ reservationDeposit: 2500 }), {
    status: "locked",
    amount: 2500,
    source: "reservation",
  });
  assert.deepEqual(
    resolveLockedSaleSignal({
      receipt: { amount: 3000, number: 12, date: "2026-12-09T12:00:00.000Z" },
    }),
    {
      status: "locked",
      amount: 3000,
      source: "receipt",
      receiptNumber: 12,
      receiptDate: "2026-12-09T12:00:00.000Z",
    },
  );
  assert.deepEqual(
    resolveLockedSaleSignal({
      reservationDeposit: 3000,
      receipt: { amount: 3000, number: 12, date: "2026-12-09T12:00:00.000Z" },
    }),
    {
      status: "locked",
      amount: 3000,
      source: "both",
      receiptNumber: 12,
      receiptDate: "2026-12-09T12:00:00.000Z",
    },
  );
  const conflict = resolveLockedSaleSignal({
    reservationDeposit: 2000,
    receipt: { amount: 3000, number: 15 },
  });
  assert.equal(conflict.status, "conflict");
  if (conflict.status === "conflict") {
    assert.equal(conflict.reservationDeposit, 2000);
    assert.equal(conflict.receiptAmount, 3000);
    assert.match(conflict.message, /2000,00/);
    assert.match(conflict.message, /3000,00/);
    assert.match(conflict.message, /recibo de sinal nº 15/i);
  }
});

test("parseSaleFlowInput rejeita observações públicas acima de 3.000 caracteres com erro de campo", () => {
  const withMetaUnderLimit = `${"A".repeat(2990)}\n[vendedor: Vendedor Ficticio | comissao: 500]`;
  const okRes = parse({ conditions: withMetaUnderLimit });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.value.publicConditions.length, 2990);
  }

  const tooLong = parse({ conditions: "B".repeat(3001) });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) {
    assert.equal(tooLong.field, "conditions");
    assert.match(tooLong.message, /3\.000/);
  }
});

test("resolveClientEditSignalLock alinha cliente com servidor ao trocar para cliente novo digitado", () => {
  const initialLock = resolveLockedSaleSignal({ reservationDeposit: 2500 });
  const baseInput = {
    originalCustomerId: "cust-a",
    initialSignalLock: initialLock,
    reservation: { customerId: "cust-a", deposit: 2500, status: "convertida" },
    existingSignalReceipt: null,
  };

  // Mesmo comprador -> mantém lock inicial
  assert.deepEqual(
    resolveClientEditSignalLock({ ...baseInput, customerId: "cust-a", hasTypedNewCustomer: false }),
    initialLock,
  );

  // Troca para novo cliente digitado ("novo" com nome/telefone) sem recibo vinculado à venda -> não trava pela reserva do comprador anterior
  assert.deepEqual(
    resolveClientEditSignalLock({ ...baseInput, customerId: "novo", hasTypedNewCustomer: true }),
    { status: "none" },
  );

  // Troca para novo cliente digitado com recibo vinculado apenas à reserva (saleLinked: false) -> não trava
  assert.deepEqual(
    resolveClientEditSignalLock({
      ...baseInput,
      customerId: "novo",
      hasTypedNewCustomer: true,
      existingSignalReceipt: { amount: 2500, number: 9, date: "2026-10-10T12:00:00.000Z", saleLinked: false },
    }),
    { status: "none" },
  );

  // Troca para novo cliente digitado com recibo vinculado à própria venda (saleLinked: true) -> trava só pelo recibo da venda
  assert.deepEqual(
    resolveClientEditSignalLock({
      ...baseInput,
      customerId: "novo",
      hasTypedNewCustomer: true,
      existingSignalReceipt: { amount: 2500, number: 9, date: "2026-10-10T12:00:00.000Z", saleLinked: true },
    }),
    {
      status: "locked",
      amount: 2500,
      source: "receipt",
      receiptNumber: 9,
      receiptDate: "2026-10-10T12:00:00.000Z",
    },
  );

  // Troca para outro cliente cadastrado diferente -> sem lock de reserva
  assert.deepEqual(
    resolveClientEditSignalLock({ ...baseInput, customerId: "cust-b", hasTypedNewCustomer: false }),
    { status: "none" },
  );
});
