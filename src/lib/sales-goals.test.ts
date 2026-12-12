import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSaleNotes,
  computeMonthlyGoalAndLeaderboard,
  computeMonthlySalesGoal,
  computeSalesLeaderboard,
  extractPublicSaleNotes,
  extractSaleCommission,
  extractSaleRealCommission,
  extractSaleSeller,
  extractSaleSellerOrNull,
  formatSaleNotes,
  getDaysRemainingInMonth,
  hasSaleCommission,
  mergeContractConditions,
} from "./sales-goals";

test("getDaysRemainingInMonth usa o calendário de America/Sao_Paulo nas fronteiras de mês e ano", () => {
  // 30/11/2026 22:00 BRT = 01/12/2026 01:00 UTC -> ainda é último dia de novembro (1 dia restante, não 31)
  const nov30NightBrt = new Date("2026-11-30T22:00:00-03:00");
  assert.equal(nov30NightBrt.getUTCMonth(), 11); // dezembro em UTC
  assert.equal(getDaysRemainingInMonth(nov30NightBrt), 1);

  // 31/12/2026 23:00 BRT = 01/01/2027 02:00 UTC -> último dia de dezembro (1 dia restante, não 31)
  const dec31NightBrt = new Date("2026-12-31T23:00:00-03:00");
  assert.equal(dec31NightBrt.getUTCFullYear(), 2027); // 2027 em UTC
  assert.equal(getDaysRemainingInMonth(dec31NightBrt), 1);

  // Ano bissexto: 28/02/2024 em BRT -> faltam 2 dias (28 e 29)
  assert.equal(getDaysRemainingInMonth(new Date("2024-02-28T12:00:00-03:00")), 2);

  // Ritmo diário acompanha a fronteira de BRT (4 carros faltando em 1 dia restante = 4/dia)
  const goalAtBoundary = computeMonthlySalesGoal({
    now: nov30NightBrt,
    salesCount: 6,
    salesRevenue: 300_000,
    goalUnits: 10,
    goalRevenue: 500_000,
  });
  assert.equal(goalAtBoundary.daysRemaining, 1);
  assert.equal(goalAtBoundary.paceNeededPerDay, 4);
});

test("computeMonthlySalesGoal: calcula progresso, restantes e ritmo diário", () => {
  // Dia 15 de um mês de 31 dias (ex: 15 de Outubro de 2026 em BRT) -> 17 dias restantes (31 - 15 + 1)
  const now = new Date("2026-10-15T12:00:00-03:00");
  const result = computeMonthlySalesGoal({
    now,
    salesCount: 6,
    salesRevenue: 300_000,
    goalUnits: 10,
    goalRevenue: 500_000,
  });

  assert.equal(result.monthCount, 6);
  assert.equal(result.goalUnits, 10);
  assert.equal(result.unitsPercent, 60);
  assert.equal(result.revenuePercent, 60);
  assert.equal(result.unitsRemaining, 4);
  assert.equal(result.revenueRemaining, 200_000);
  assert.equal(result.daysRemaining, 17);
  // 4 restantes / 17 dias = ~0.24 carros/dia
  assert.equal(result.paceNeededPerDay, 0.24);
  assert.equal(result.isGoalReached, false);
});

test("computeMonthlySalesGoal: atinge e supera a meta", () => {
  const result = computeMonthlySalesGoal({
    salesCount: 12,
    salesRevenue: 600_000,
    goalUnits: 10,
    goalRevenue: 500_000,
  });

  assert.equal(result.unitsPercent, 100);
  assert.equal(result.revenuePercent, 100);
  assert.equal(result.unitsRemaining, 0);
  assert.equal(result.isGoalReached, true);
});

test("extractSaleSeller e extractSaleCommission: extrai de campos diretos ou de notes", () => {
  // Campo direto
  assert.equal(extractSaleSeller({ sellerName: "Carlos" }), "Carlos");
  assert.equal(extractSaleSellerOrNull({ sellerName: "Carlos" }), "Carlos");
  assert.equal(extractSaleSellerOrNull({ notes: "Pago no PIX" }), null);
  assert.equal(
    extractSaleCommission({ salePrice: 100_000, commission: 1500 }),
    1500,
  );

  // Fallback padrão 1,5% em extractSaleCommission (legado)
  assert.equal(
    extractSaleCommission({ salePrice: 100_000, commission: null }, 1.5),
    1500,
  );

  // Comissão real: sem vendedor nem comissão = R$ 0 (sem comissão fantasma)
  assert.equal(
    extractSaleRealCommission({ salePrice: 100_000, notes: "Pago no PIX" }, 1.5),
    0,
  );
  // Vendedor identificado sem comissão explícita -> 1,5% padrão
  assert.equal(
    extractSaleRealCommission(
      { salePrice: 100_000, notes: "PIX [vendedor: Roberto]" },
      1.5,
    ),
    1500,
  );

  // Embutido em notes
  const notesWithMeta = "Cliente de Linhares [vendedor: Roberto | comissao: 1800]";
  assert.equal(extractSaleSeller({ notes: notesWithMeta }), "Roberto");
  assert.equal(
    extractSaleCommission({ salePrice: 100_000, notes: notesWithMeta }),
    1800,
  );
  assert.equal(
    extractSaleRealCommission({ salePrice: 100_000, notes: notesWithMeta }),
    1800,
  );
  assert.equal(cleanSaleNotes(notesWithMeta), "Cliente de Linhares");
});

test("formatSaleNotes: formata notas preservando texto e metadados", () => {
  const notes = formatSaleNotes("Pago à vista no PIX", "Lucas", 2000);
  assert.equal(notes, "Pago à vista no PIX [vendedor: Lucas | comissao: 2000]");

  const clean = formatSaleNotes(
    "Pago à vista no PIX [vendedor: Lucas | comissao: 2000]",
    "Marcos",
    2500,
  );
  assert.equal(clean, "Pago à vista no PIX [vendedor: Marcos | comissao: 2500]");
});

test("computeSalesLeaderboard: sem vendedor fica fora do ranking e sem comissão fantasma", () => {
  const sales = [
    {
      id: "s1",
      salePrice: 100_000,
      sellerName: "Lucas",
      commission: 1500,
    },
    {
      id: "s2",
      salePrice: 80_000,
      sellerName: "Lucas",
      // Sem comissão explícita, mas com vendedor -> 1,5% = 1200
    },
    {
      id: "s3",
      salePrice: 120_000,
      sellerName: "Carlos",
      commission: 1800,
    },
    {
      id: "s4",
      salePrice: 50_000,
      sellerName: null,
      notes: "Sem vendedor",
    },
  ];

  const result = computeSalesLeaderboard(sales, 1.5);

  // Comissão fantasma de s4 (R$ 750) NÃO entra! Total = 1500 + 1200 + 1800 = 4500
  assert.equal(result.totalCommission, 4500);
  assert.equal(result.totalCount, 4);
  assert.equal(result.totalRevenue, 350_000);

  // Apenas vendedores reais entram no ranking; "Geral" nunca aparece
  assert.equal(result.leaderboard.length, 2);
  assert.equal(result.leaderboard.some((item) => item.seller === "Geral"), false);

  assert.equal(result.leaderboard[0].seller, "Lucas");
  assert.equal(result.leaderboard[0].count, 2);
  assert.equal(result.leaderboard[0].revenue, 180_000);
  assert.equal(result.leaderboard[0].commission, 2700);

  assert.equal(result.leaderboard[1].seller, "Carlos");
  assert.equal(result.leaderboard[1].count, 1);
  assert.equal(result.leaderboard[1].revenue, 120_000);
  assert.equal(result.leaderboard[1].commission, 1800);

  // Venda sem vendedor aparece separada em unassigned com comissão R$ 0
  assert.deepEqual(result.unassigned, {
    count: 1,
    revenue: 50_000,
    commission: 0,
  });

  // Total exibido na tela = soma do ranking + unassigned
  const sumComm =
    result.leaderboard.reduce((acc, item) => acc + item.commission, 0) +
    result.unassigned.commission;
  assert.equal(result.totalCommission, sumComm);
});

test("computeMonthlyGoalAndLeaderboard: fronteiras do mês no fuso -03:00 e coerência meta = placar", () => {
  // Referência: 10 de dezembro de 2026 às 15:00 BRT
  const now = new Date("2026-12-10T15:00:00-03:00");
  const sales = [
    // 30/11/2026 23:59:59 -03:00 -> mês anterior, NÃO entra
    {
      id: "prev-edge",
      salePrice: 90_000,
      saleDate: new Date("2026-11-30T23:59:59-03:00"),
      notes: "[vendedor: Vendedor Anterior | comissao: 1350]",
    },
    // 01/12/2026 00:00:00 -03:00 -> primeiro instante do mês, ENTRA
    {
      id: "curr-start",
      salePrice: 29_900,
      saleDate: new Date("2026-12-01T00:00:00-03:00"),
      notes: "PIX [vendedor: Vendedor Teste | comissao: 500]",
    },
    // 05/12/2026 sem vendedor -> ENTRA na meta e em unassigned, sem comissão
    {
      id: "curr-unassigned",
      salePrice: 50_100,
      saleDate: new Date("2026-12-05T12:00:00-03:00"),
      notes: "Sem vendedor informado",
    },
    // 01/01/2027 00:00:00 -03:00 -> mês seguinte (virada de ano), NÃO entra
    {
      id: "next-edge",
      salePrice: 120_000,
      saleDate: new Date("2027-01-01T00:00:00-03:00"),
      notes: "[vendedor: Futuro | comissao: 1800]",
    },
  ];

  const { salesGoal, leaderboard } = computeMonthlyGoalAndLeaderboard(sales, {
    now,
    goalUnits: 10,
    goalRevenue: 500_000,
  });

  // Meta e placar devem bater exatamente
  const boardCount =
    leaderboard.leaderboard.reduce((acc, item) => acc + item.count, 0) +
    leaderboard.unassigned.count;
  const boardRevenue =
    leaderboard.leaderboard.reduce((acc, item) => acc + item.revenue, 0) +
    leaderboard.unassigned.revenue;

  assert.equal(salesGoal.monthCount, 2);
  assert.equal(salesGoal.monthRevenue, 80_000);
  assert.equal(salesGoal.monthCount, boardCount);
  assert.equal(salesGoal.monthRevenue, boardRevenue);
  assert.equal(leaderboard.leaderboard.length, 1);
  assert.equal(leaderboard.leaderboard[0].seller, "Vendedor Teste");
  assert.equal(leaderboard.unassigned.count, 1);
  assert.equal(leaderboard.unassigned.revenue, 50_100);
  assert.equal(leaderboard.totalCommission, 500);
});

test("computeMonthlyGoalAndLeaderboard: lista vazia", () => {
  const { salesGoal, leaderboard } = computeMonthlyGoalAndLeaderboard([], {
    now: new Date("2026-12-10T12:00:00-03:00"),
  });

  assert.equal(salesGoal.monthCount, 0);
  assert.equal(salesGoal.monthRevenue, 0);
  assert.equal(salesGoal.unitsPercent, 0);
  assert.equal(salesGoal.revenuePercent, 0);
  assert.equal(leaderboard.totalCount, 0);
  assert.equal(leaderboard.totalRevenue, 0);
  assert.equal(leaderboard.totalCommission, 0);
  assert.deepEqual(leaderboard.leaderboard, []);
  assert.deepEqual(leaderboard.unassigned, {
    count: 0,
    revenue: 0,
    commission: 0,
  });
});

test("computeMonthlyGoalAndLeaderboard: rejeita vendas sem saleDate válida", () => {
  const now = new Date("2026-12-10T12:00:00-03:00");
  const sales = [
    {
      id: "valid",
      salePrice: 40_000,
      saleDate: new Date("2026-12-05T12:00:00-03:00"),
      notes: "[vendedor: Ana | comissao: 600]",
    },
    {
      id: "missing-date",
      salePrice: 99_000,
      saleDate: undefined as unknown as Date,
      notes: "[vendedor: Fantasma | comissao: 1500]",
    },
    {
      id: "empty-date",
      salePrice: 88_000,
      saleDate: "",
      notes: "[vendedor: Fantasma2 | comissao: 1200]",
    },
    {
      id: "invalid-date",
      salePrice: 77_000,
      saleDate: new Date("invalid"),
      notes: "[vendedor: Fantasma3 | comissao: 1000]",
    },
  ];

  const { salesGoal, leaderboard } = computeMonthlyGoalAndLeaderboard(sales, {
    now,
  });

  assert.equal(salesGoal.monthCount, 1);
  assert.equal(salesGoal.monthRevenue, 40_000);
  assert.equal(leaderboard.totalCount, 1);
  assert.equal(leaderboard.totalCommission, 600);
  assert.equal(leaderboard.leaderboard.length, 1);
  assert.equal(leaderboard.leaderboard[0].seller, "Ana");
});

test("hasSaleCommission: sem vendedor nem valor não mostra comissão", () => {
  assert.equal(hasSaleCommission({ notes: "Pago no PIX" }), false);
  assert.equal(hasSaleCommission({ notes: "x [vendedor: Lucas]" }), true);
  assert.equal(hasSaleCommission({ sellerName: "Lucas" }), true);
  assert.equal(hasSaleCommission({ commission: 0 }), true);
});

test("comissão sem vendedor: reconhece o formato salvo em notes e soma no total sem criar vendedor", () => {
  const notes = formatSaleNotes(null, null, 2000);
  assert.equal(notes, "[comissao: 2000]");
  assert.equal(hasSaleCommission({ notes }), true);
  assert.equal(extractSaleCommission({ salePrice: 100_000, notes }), 2000);
  assert.equal(extractSaleRealCommission({ salePrice: 100_000, notes }), 2000);
  assert.equal(extractSaleSeller({ notes }), "Geral");
  assert.equal(extractSaleSellerOrNull({ notes }), null);

  const board = computeSalesLeaderboard([
    { id: "c1", salePrice: 100_000, notes },
  ]);
  assert.equal(board.leaderboard.length, 0);
  assert.deepEqual(board.unassigned, {
    count: 1,
    revenue: 100_000,
    commission: 2000,
  });
  assert.equal(board.totalCommission, 2000);

  const zero = formatSaleNotes(null, null, 0);
  assert.equal(hasSaleCommission({ notes: zero }), true);
  assert.equal(extractSaleCommission({ salePrice: 100_000, notes: zero }), 0);
  assert.equal(extractSaleRealCommission({ salePrice: 100_000, notes: zero }), 0);
  assert.equal(formatSaleNotes(zero, null, null), null);
});

test("tags legadas de vendedor com variações de espaçamento alinham extrator e limpeza", () => {
  assert.equal(
    extractSaleSellerOrNull({ notes: "Obs [vendedor:Lucas]" }),
    "Lucas",
  );
  assert.equal(
    extractSaleSellerOrNull({ notes: "Obs [vendedor:  Lucas   Gabriel  | comissao: 900]" }),
    "Lucas Gabriel",
  );
  assert.equal(
    extractSaleSellerOrNull({ notes: "Obs [VENDEDOR:Ana_100%|comissao:500]" }),
    "Ana_100%",
  );
  assert.equal(
    extractSaleRealCommission({
      salePrice: 50_000,
      notes: "Obs [vendedor:  Lucas  | comissao: 900]",
    }),
    900,
  );
  assert.equal(
    cleanSaleNotes("Obs [vendedor:  Lucas   Gabriel  | comissao: 900]"),
    "Obs",
  );
  // Tag vazia ou somente espaços não cria vendedor
  assert.equal(extractSaleSellerOrNull({ notes: "Obs [vendedor:   ]" }), null);
  assert.equal(
    extractSaleSellerOrNull({ notes: "Obs [vendedor:   | comissao: 400]" }),
    null,
  );
  assert.equal(
    extractSaleRealCommission({
      salePrice: 50_000,
      notes: "Obs [vendedor:   | comissao: 400]",
    }),
    400,
  );
});

test("extractPublicSaleNotes remove metadados internos de vendedor, comissão e linha automática de sinal", () => {
  const raw = [
    "Entregar com tapetes novos e revisão de 10 mil km feita.",
    "[vendedor: Lucas | comissao: 1500]",
    "Sinal recebido: R$ 5000.00 (incluído no total da venda).",
  ].join("\n");
  assert.equal(
    extractPublicSaleNotes(raw),
    "Entregar com tapetes novos e revisão de 10 mil km feita.",
  );
  assert.equal(
    extractPublicSaleNotes("[vendedor: Ana | comissao: 800]\nSinal recebido: R$ 2.000,00 (incluído no total da venda)."),
    "",
  );
});

test("mergeContractConditions unifica observações da venda e condições do contrato sem duplicação", () => {
  assert.equal(
    mergeContractConditions(
      "Entrega com tanque cheio [vendedor: Lucas | comissao: 900]",
      "Entrega com tanque cheio",
    ),
    "Entrega com tanque cheio",
  );
  assert.equal(
    mergeContractConditions(
      "Entrega com tanque cheio e laudo cautelar.",
      "Entrega com tanque cheio",
    ),
    "Entrega com tanque cheio e laudo cautelar.",
  );
  assert.equal(
    mergeContractConditions(
      "Entregar com chave reserva.",
      "Transferência em até 15 dias.",
    ),
    "Entregar com chave reserva.\n\nTransferência em até 15 dias.",
  );
  assert.equal(
    mergeContractConditions(
      "[vendedor: Carlos | comissao: 500]",
      "Inclui jogo de tapetes.",
    ),
    "Inclui jogo de tapetes.",
  );
});
