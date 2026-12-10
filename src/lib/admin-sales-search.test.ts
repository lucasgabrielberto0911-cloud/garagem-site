import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSalesFilterParams,
  escapeLikePattern,
  normalizeSalesQuery,
  parseSalesLowPriceFilter,
  parseSalesPaymentFilter,
  parseSalesSellerFilter,
  SALE_SELLER_PG_REGEX,
  SALES_PAYMENT_FILTER_OPTIONS,
  salesExtraFiltersWhere,
  salesLowPriceWhere,
  salesPaymentWhere,
  salesSearchWhere,
  salesSellerWhere,
  UNASSIGNED_SELLER_FILTER,
} from "./admin-sales-search";

test("parseSalesPaymentFilter valida por allowlist e rejeita valores arbitrários", () => {
  for (const option of SALES_PAYMENT_FILTER_OPTIONS) {
    assert.equal(parseSalesPaymentFilter(option), option);
    assert.equal(parseSalesPaymentFilter(`  ${option}  `), option);
  }
  assert.equal(parseSalesPaymentFilter(""), "");
  assert.equal(parseSalesPaymentFilter(null), "");
  assert.equal(parseSalesPaymentFilter("pix"), "");
  assert.equal(parseSalesPaymentFilter("'; DROP TABLE Sale; --"), "");
});

test("parseSalesSellerFilter normaliza espaços/controles, limita tamanho e preserva sentinela", () => {
  assert.equal(parseSalesSellerFilter(null), "");
  assert.equal(parseSalesSellerFilter("   "), "");
  assert.equal(
    parseSalesSellerFilter(UNASSIGNED_SELLER_FILTER),
    UNASSIGNED_SELLER_FILTER,
  );
  assert.equal(parseSalesSellerFilter("  Lucas\n\tSilva  "), "Lucas Silva");
  assert.equal(parseSalesSellerFilter("a".repeat(120)).length, 80);
});

test("parseSalesLowPriceFilter aceita apenas 1 e true", () => {
  assert.equal(parseSalesLowPriceFilter("1"), true);
  assert.equal(parseSalesLowPriceFilter("true"), true);
  assert.equal(parseSalesLowPriceFilter("TRUE"), true);
  assert.equal(parseSalesLowPriceFilter("0"), false);
  assert.equal(parseSalesLowPriceFilter("false"), false);
  assert.equal(parseSalesLowPriceFilter(""), false);
  assert.equal(parseSalesLowPriceFilter(null), false);
});

test("escapeLikePattern e salesSearchWhere escapam barra, % e _", () => {
  assert.equal(escapeLikePattern(String.raw`100% _a\b`), String.raw`100\% \_a\\b`);
  assert.equal(normalizeSalesQuery("a".repeat(150)).length, 120);

  const where = salesSearchWhere(String.raw`50% _onix`);
  const and = where.AND as Array<{ OR: Array<Record<string, unknown>> }>;
  assert.equal(and.length, 2);
  const firstCustomer = and[0].OR[0] as {
    customer: { is: { name: { contains: string } } };
  };
  const secondCustomer = and[1].OR[0] as {
    customer: { is: { name: { contains: string } } };
  };
  assert.equal(firstCustomer.customer.is.name.contains, String.raw`50\%`);
  assert.equal(secondCustomer.customer.is.name.contains, String.raw`\_onix`);
});

test("salesPaymentWhere gera consulta que casa formas simples e combinadas", () => {
  assert.deepEqual(salesPaymentWhere(""), {});
  assert.deepEqual(salesPaymentWhere("invalido"), {});

  assert.deepEqual(salesPaymentWhere("Troca + valor"), {
    paymentMethod: { contains: "troca", mode: "insensitive" },
  });
  assert.deepEqual(salesPaymentWhere("Financiamento"), {
    paymentMethod: { contains: "financiamento", mode: "insensitive" },
  });

  const pixWhere = salesPaymentWhere("À vista (Pix/dinheiro)");
  assert.ok(Array.isArray(pixWhere.OR));
  const pixTerms = (
    pixWhere.OR as Array<{ paymentMethod: { contains: string } }>
  ).map((c) => c.paymentMethod.contains);
  assert.deepEqual(pixTerms, ["pix", "à vista", "a vista", "dinheiro"]);

  const cartaWhere = salesPaymentWhere("Carta de crédito");
  assert.ok(Array.isArray(cartaWhere.OR));
  const cartaTerms = (
    cartaWhere.OR as Array<{ paymentMethod: { contains: string } }>
  ).map((c) => c.paymentMethod.contains);
  assert.deepEqual(cartaTerms, ["carta de crédito", "carta de credito"]);

  // Demais variantes acentuadas e sem acento do vocabulário canônico
  const accentedCases: Array<[string, string[]]> = [
    ["Consórcio", ["consórcio", "consorcio"]],
    ["Cartão", ["cartão", "cartao"]],
    ["Promissória", ["promissória", "promissoria"]],
    ["Histórico", ["histórico", "historico"]],
  ];
  for (const [filter, expected] of accentedCases) {
    const clause = salesPaymentWhere(filter);
    assert.ok(Array.isArray(clause.OR));
    const terms = (
      clause.OR as Array<{ paymentMethod: { contains: string } }>
    ).map((c) => c.paymentMethod.contains);
    assert.deepEqual(terms, expected);
  }

  assert.deepEqual(salesPaymentWhere("Sinal"), {
    paymentMethod: { contains: "sinal", mode: "insensitive" },
  });
  assert.deepEqual(salesPaymentWhere("Outro"), {
    paymentMethod: { contains: "outro", mode: "insensitive" },
  });
});

test("salesSellerWhere evita colisão de prefixo, escapa %/_, cobre tag sem espaço e Sem vendedor", () => {
  assert.deepEqual(salesSellerWhere(""), {});
  assert.ok(SALE_SELLER_PG_REGEX.includes("vendedor:"));

  const unassigned = salesSellerWhere(UNASSIGNED_SELLER_FILTER);
  assert.deepEqual(unassigned, {
    OR: [
      { notes: null },
      { NOT: { notes: { contains: "[vendedor:", mode: "insensitive" } } },
    ],
  });

  const lucas = salesSellerWhere("Lucas");
  assert.deepEqual(lucas, {
    OR: [
      { notes: { contains: "[vendedor: Lucas]", mode: "insensitive" } },
      { notes: { contains: "[vendedor: Lucas |", mode: "insensitive" } },
      { notes: { contains: "[vendedor: Lucas|", mode: "insensitive" } },
      { notes: { contains: "[vendedor:Lucas]", mode: "insensitive" } },
      { notes: { contains: "[vendedor:Lucas |", mode: "insensitive" } },
      { notes: { contains: "[vendedor:Lucas|", mode: "insensitive" } },
    ],
  });

  const special = salesSellerWhere("Ana_100%");
  const patterns = (special.OR as Array<{ notes: { contains: string } }>).map(
    (c) => c.notes.contains,
  );
  assert.deepEqual(patterns, [
    String.raw`[vendedor: Ana\_100\%]`,
    String.raw`[vendedor: Ana\_100\% |`,
    String.raw`[vendedor: Ana\_100\%|`,
    String.raw`[vendedor:Ana\_100\%]`,
    String.raw`[vendedor:Ana\_100\% |`,
    String.raw`[vendedor:Ana\_100\%|`,
  ]);
});

test("salesLowPriceWhere e salesExtraFiltersWhere combinam apenas filtros ativos", () => {
  assert.deepEqual(salesLowPriceWhere(false), {});
  assert.deepEqual(salesLowPriceWhere(true), { salePrice: { lt: 1000 } });
  assert.deepEqual(salesExtraFiltersWhere({}), {});

  const combined = salesExtraFiltersWhere({
    q: "Corolla",
    payment: "Carta de crédito",
    seller: "Lucas",
    lowPrice: true,
  });
  assert.ok(Array.isArray(combined.AND));
  assert.equal(combined.AND.length, 4);
});

test("buildSalesFilterParams monta URLSearchParams coerente sem parâmetros vazios", () => {
  const empty = buildSalesFilterParams({ period: "all", q: "  ", payment: "invalido" });
  assert.equal(empty.toString(), "");

  const full = buildSalesFilterParams({
    period: "month",
    q: "HB20",
    payment: "Carta de crédito",
    seller: UNASSIGNED_SELLER_FILTER,
    lowPrice: true,
  });
  assert.equal(full.get("period"), "month");
  assert.equal(full.get("q"), "HB20");
  assert.equal(full.get("payment"), "Carta de crédito");
  assert.equal(full.get("seller"), UNASSIGNED_SELLER_FILTER);
  assert.equal(full.get("lowPrice"), "1");
});
