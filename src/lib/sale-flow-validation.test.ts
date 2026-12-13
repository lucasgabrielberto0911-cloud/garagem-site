import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyMoneyDraftsToPayments,
  computeRemainingForPayment,
  duplicateCustomerQueries,
  findDuplicateCustomer,
  firstSaleProblem,
  hasReservationCustomerMismatch,
  lastMethodEligibleForRemaining,
  mergeCustomerCandidates,
  missingContractFields,
  parseMoneyDraftBR,
  resolveHeldDeposit,
  SALE_STAGE,
  validateSaleStage,
  type SaleDraft,
} from "./sale-flow-validation";

const ok: SaleDraft = {
  vehicleId: "v1",
  customer: { name: "Maria Teste", phone: "(27) 99999-1234", cpf: "" },
  total: 50000,
  payments: [{ method: "pix", amount: 50000 }],
  commission: "",
};
const stage = (n: number, patch: Partial<SaleDraft> = {}) =>
  validateSaleStage(n, { ...ok, ...patch });

test("rascunho completo não tem problema em nenhuma das 3 etapas", () => {
  assert.equal(firstSaleProblem(ok), null);
});

test("etapa 0: veículo e cliente (nome, telefone com DDD e CPF válido)", () => {
  assert.match(stage(SALE_STAGE.vehicleCustomer, { vehicleId: "" }) ?? "", /veículo/i);
  assert.match(stage(SALE_STAGE.vehicleCustomer, { customer: null }) ?? "", /cliente/i);
  assert.match(
    stage(SALE_STAGE.vehicleCustomer, { customer: { ...ok.customer!, name: " " } }) ?? "",
    /nome/i,
  );
  assert.match(
    stage(SALE_STAGE.vehicleCustomer, { customer: { ...ok.customer!, phone: "123" } }) ?? "",
    /telefone/i,
  );
  assert.match(
    stage(SALE_STAGE.vehicleCustomer, { customer: { ...ok.customer!, cpf: "111.111.111-11" } }) ?? "",
    /CPF/,
  );
  assert.equal(
    stage(SALE_STAGE.vehicleCustomer, { customer: { ...ok.customer!, cpf: "529.982.247-25" } }),
    null,
  );
  assert.match(
    stage(SALE_STAGE.vehicleCustomer, { vehicleHasPlate: false, plate: "" }) ?? "",
    /placa do veículo/i,
  );
  assert.match(
    stage(SALE_STAGE.vehicleCustomer, { vehicleHasPlate: false, plate: "ABC1D234" }) ?? "",
    /Placa do veículo inválida/i,
  );
  assert.equal(
    stage(SALE_STAGE.vehicleCustomer, { vehicleHasPlate: false, plate: "abc-1234" }),
    null,
  );
  assert.equal(
    stage(SALE_STAGE.vehicleCustomer, { vehicleHasPlate: false, plate: "abc1d23" }),
    null,
  );
  assert.equal(
    stage(SALE_STAGE.vehicleCustomer, { vehicleHasPlate: true, plate: "" }),
    null,
  );
});

test("etapa 1: pagamento — total, forma, campos da forma e soma com diferença em reais", () => {
  assert.match(stage(SALE_STAGE.payment, { total: 0 }) ?? "", /total/i);
  assert.match(stage(SALE_STAGE.payment, { payments: [] }) ?? "", /forma de pagamento/i);
  assert.match(
    stage(SALE_STAGE.payment, { payments: [{ method: "cartao", amount: 50000 }] }) ?? "",
    /parcelas/,
  );
  assert.match(
    stage(SALE_STAGE.payment, { payments: [{ method: "troca", amount: 50000, tradeVehicle: "Gol" }] }) ?? "",
    /placa/,
  );
  assert.match(
    stage(SALE_STAGE.payment, { payments: [{ method: "pix", amount: 0 }] }) ?? "",
    /valor/i,
  );
  assert.match(
    stage(SALE_STAGE.payment, { payments: [{ method: "pix", amount: 49000 }] }) ?? "",
    /Faltam .*1\.000,00/,
  );
  assert.match(
    stage(SALE_STAGE.payment, { payments: [{ method: "pix", amount: 51000 }] }) ?? "",
    /passam .*1\.000,00/,
  );
});

test("financiamento exige banco (2 a 120 chars), parcelas inteiras (1 a 120) e valor da parcela e soma entrada adicional ao financiado", () => {
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, installments: 48, installmentAmount: 1150 }],
    }),
    "Financiamento: informe o banco (mínimo 2 caracteres).",
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, bank: "A", installments: 48, installmentAmount: 1150 }],
    }),
    "Financiamento: informe o banco (mínimo 2 caracteres).",
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, bank: "B".repeat(121), installments: 48, installmentAmount: 1150 }],
    }),
    "Financiamento: informe o banco com até 120 caracteres.",
  );
  for (const invalidInstallments of [undefined, 0, -5, 12.5, 121]) {
    assert.equal(
      stage(SALE_STAGE.payment, {
        payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, bank: "Santander", installments: invalidInstallments, installmentAmount: 1150 }],
      }),
      "Financiamento: informe o número de parcelas (inteiro de 1 a 120).",
    );
  }
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, bank: "Santander", installments: 48 }],
    }),
    "Financiamento: informe o valor da parcela.",
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 40000, downPayment: 10000, bank: "Santander", installments: 48, installmentAmount: 1150 }],
    }),
    null,
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "financiamento", amount: 50000, bank: "BV", installments: 120, installmentAmount: 850 }],
    }),
    null,
  );
});

test("carta de crédito exige administradora (mín. 2 chars), aceita sem data e rejeita data inválida", () => {
  assert.match(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "carta_credito", amount: 50000, administrator: "A" }],
    }) ?? "",
    /administradora/i,
  );
  assert.match(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "carta_credito", amount: 50000, administrator: "Porto Seguro", expectedDate: "2026-02-30" }],
    }) ?? "",
    /data prevista/i,
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [{ method: "carta_credito", amount: 50000, administrator: "Porto Seguro" }],
    }),
    null,
  );
  assert.equal(
    stage(SALE_STAGE.payment, {
      payments: [
        { method: "pix", amount: 20000 },
        { method: "carta_credito", amount: 30000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" },
      ],
    }),
    null,
  );
});

test("etapa 2 (revisão): comissão vazia vale, inválida não", () => {
  assert.equal(stage(SALE_STAGE.review, { commission: "1.500,00" }), null);
  assert.match(stage(SALE_STAGE.review, { commission: "abc" }) ?? "", /Comissão/);
});

test("firstSaleProblem aponta a primeira etapa com erro", () => {
  const problem = firstSaleProblem({
    ...ok,
    customer: { ...ok.customer!, phone: "1" },
    total: 0,
  });
  assert.equal(problem?.stage, SALE_STAGE.vehicleCustomer);
});

test("computeRemainingForPayment calcula 'Usar o restante' descontando outras formas, sinal e entrada", () => {
  assert.equal(
    computeRemainingForPayment(50000, [{ method: "pix", amount: 0 }], "pix"),
    50000,
  );
  assert.equal(
    computeRemainingForPayment(
      50000,
      [
        { method: "sinal", amount: 5000 },
        { method: "troca", amount: 15000 },
        { method: "pix", amount: 1000 },
      ],
      "pix",
    ),
    30000,
  );
  assert.equal(
    computeRemainingForPayment(
      60000,
      [
        { method: "sinal", amount: 5000 },
        { method: "financiamento", amount: 0, downPayment: 10000, installments: 48 },
      ],
      "financiamento",
    ),
    45000,
  );
  assert.equal(
    computeRemainingForPayment(
      20000,
      [
        { method: "troca", amount: 25000 },
        { method: "pix", amount: 0 },
      ],
      "pix",
    ),
    0,
  );
});

test("missingContractFields lista exatamente RG, endereço, CPF, chassi e RENAVAM em branco", () => {
  const allMissing = missingContractFields({
    customer: { cpf: "", address: "" },
    ids: { chassis: "", renavam: "", rg: "" },
  });
  assert.deepEqual(
    allMissing.map((item) => item.label),
    ["RG", "endereço", "CPF", "chassi", "RENAVAM"],
  );

  const partial = missingContractFields({
    customer: { cpf: "529.982.247-25", address: "Av. Principal, 100" },
    ids: { chassis: "9BWZZZ377VT004251", renavam: "", rg: "" },
  });
  assert.deepEqual(
    partial.map((item) => ({ label: item.label, section: item.section })),
    [
      { label: "RG", section: "customer" },
      { label: "RENAVAM", section: "vehicle" },
    ],
  );

  const noneMissing = missingContractFields({
    customer: { cpf: "529.982.247-25", address: "Av. Principal, 100" },
    ids: { chassis: "9BWZZZ377VT004251", renavam: "12345678901", rg: "1234567-ES" },
  });
  assert.deepEqual(noneMissing, []);
});

test("findDuplicateCustomer encontra cadastro existente por telefone ou CPF", () => {
  const candidates = [
    { id: "c1", name: "Ana", phone: "27999990001", cpf: "52998224725" },
    { id: "c2", name: "Bruno", phone: "27988880002", cpf: null },
  ];
  assert.equal(
    findDuplicateCustomer(candidates, { phone: "(27) 98888-0002" })?.id,
    "c2",
  );
  assert.equal(
    findDuplicateCustomer(candidates, { cpf: "529.982.247-25" })?.id,
    "c1",
  );
  assert.equal(
    findDuplicateCustomer(candidates, { phone: "(27) 97777-9999", cpf: "" }),
    null,
  );
});

test("duplicateCustomerQueries busca telefone E CPF separadamente e mergeCustomerCandidates mescla sem duplicar", () => {
  const queries = duplicateCustomerQueries({
    phone: "(27) 98888-0002",
    cpf: "529.982.247-25",
  });
  assert.deepEqual(queries, ["27988880002", "52998224725"]);

  // Telefone já cadastrado + CPF novo único: busca separada encontra o cadastro pelo telefone.
  const byPhone = [{ id: "c2", name: "Bruno", phone: "27988880002", cpf: null }];
  const byCpf: typeof byPhone = [];
  const merged = mergeCustomerCandidates([byPhone, byCpf]);
  assert.equal(
    findDuplicateCustomer(merged, {
      phone: "(27) 98888-0002",
      cpf: "529.982.247-25",
    })?.id,
    "c2",
  );

  // Deduplica quando ambos retornam o mesmo registro.
  const deduped = mergeCustomerCandidates([
    [{ id: "c1", name: "Ana" }],
    [{ id: "c1", name: "Ana" }, { id: "c2", name: "Bruno" }],
  ]);
  assert.deepEqual(
    deduped.map((c) => c.id),
    ["c1", "c2"],
  );
});

test("lastMethodEligibleForRemaining e applyMoneyDraftsToPayments respeitam promissória e valores sem blur", () => {
  // pix -> promissória: promissória é a última escolhida, então não mostra botão no card anterior.
  assert.equal(
    lastMethodEligibleForRemaining([
      { method: "pix", amount: 10000 },
      { method: "promissoria", amount: 5000 },
    ]),
    null,
  );
  // promissória -> pix: pix é a última escolhida.
  assert.equal(
    lastMethodEligibleForRemaining([
      { method: "promissoria", amount: 5000 },
      { method: "pix", amount: 0 },
    ]),
    "pix",
  );
  // sinal não desloca a última forma escolhida.
  assert.equal(
    lastMethodEligibleForRemaining([
      { method: "troca", amount: 15000 },
      { method: "sinal", amount: 2000 },
    ]),
    "troca",
  );

  // Valor digitado em rascunho ainda sem blur (ex.: "15.000," antes dos centavos).
  assert.equal(parseMoneyDraftBR("15.000,"), 15000);
  const withDrafts = applyMoneyDraftsToPayments(
    [
      { method: "troca", amount: 0 },
      { method: "pix", amount: 0 },
    ],
    { troca: "15.000," },
  );
  assert.equal(computeRemainingForPayment(50000, withDrafts, "pix"), 35000);

  // Carta de crédito é elegível para "Usar o restante" e respeita digitação sem blur.
  assert.equal(
    lastMethodEligibleForRemaining([
      { method: "pix", amount: 29000 },
      { method: "carta_credito", amount: 0, administrator: "Porto Seguro" },
    ]),
    "carta_credito",
  );
  const cartaWithDraft = applyMoneyDraftsToPayments(
    [
      { method: "pix", amount: 0 },
      { method: "carta_credito", amount: 0, administrator: "Porto Seguro" },
    ],
    { pix: "29.000," },
  );
  assert.equal(computeRemainingForPayment(80000, cartaWithDraft, "carta_credito"), 51000);

  // Valor da parcela em digitação sem blur é aplicado no financiamento.
  const finWithDraft = applyMoneyDraftsToPayments(
    [{ method: "financiamento", amount: 40000, bank: "Santander", installments: 48 }],
    { parcela: "1.234,56" },
  );
  assert.equal(finWithDraft[0].installmentAmount, 1234.56);
});

test("resolveHeldDeposit e hasReservationCustomerMismatch só aplicam sinal ao titular da reserva", () => {
  const vehicle = {
    reservation: { customerId: "cust-titular", deposit: 3000 },
  };
  assert.equal(resolveHeldDeposit(vehicle, { id: "cust-titular" }), 3000);
  assert.equal(
    hasReservationCustomerMismatch(vehicle, { id: "cust-titular", name: "Ana", phone: "27999990001" }),
    false,
  );

  // Outro cliente cadastrado.
  assert.equal(resolveHeldDeposit(vehicle, { id: "cust-outro" }), null);
  assert.equal(
    hasReservationCustomerMismatch(vehicle, { id: "cust-outro", name: "João", phone: "27999990002" }),
    true,
  );

  // Cliente novo digitado manualmente (id vazio).
  assert.equal(resolveHeldDeposit(vehicle, { id: "" }), null);
  assert.equal(
    hasReservationCustomerMismatch(vehicle, { id: "", name: "Manual", phone: "27999990003" }),
    true,
  );

  // Validação de etapa e submit bloqueiam explicitamente quando há divergência de titular da reserva.
  const mismatchDraft = {
    vehicleId: "v1",
    customer: { name: "João", phone: "(27) 99999-0002", cpf: "" },
    total: 50000,
    payments: [{ method: "pix" as const, amount: 50000 }],
    commission: "",
    hasReservationMismatch: true,
  };
  assert.match(
    validateSaleStage(SALE_STAGE.vehicleCustomer, mismatchDraft) ?? "",
    /reserva ativa pertence a outro comprador/i,
  );
  assert.equal(firstSaleProblem(mismatchDraft)?.stage, SALE_STAGE.vehicleCustomer);
});
