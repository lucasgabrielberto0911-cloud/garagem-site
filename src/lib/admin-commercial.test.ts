import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { afterSaleMessage, financingSimulationDown, formatCartaCreditoPhrase, hasFinancingDetails, hasFinancingInstallments, hasInvalidCartaCreditoDate, matchesSaleDocumentSnapshot, matchesSaleReceiptSnapshot, sanitizeContractPaymentText, signalExceedsTotal, signalMismatch, formatContractPaymentRow, parseContractPaymentsJson, parseVehicleCustomerIds, resolveIdField, simulateFinancing, suggestPrice, sumContractPayments, summarizeContractPayments, validateReissueFinancingPayment } from "./admin-commercial";
import { rgAfterCustomerChange } from "./commercial-client";
import { commercialPdf, expensesPdf, groupExpenseCosts, preparationPdf, PREPARATION_CELL_SIZE, PREPARATION_COLS } from "./commercial-pdf";
import { parsePreparationForm } from "./preparation";
import { PDFArray, PDFDocument, PDFPage, decodePDFRawStream, PDFRawStream } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { moneyInWords } from "./money-words";

test("Price calcula taxa zero, juros e rejeita valores inválidos", () => {
  assert.deepEqual(simulateFinancing(12000, 2000, 0, 10), { principal: 10000, installment: 1000, total: 12000, interest: 0 });
  assert.equal(simulateFinancing(60000, 10000, 1.5, 48).installment, 1468.75);
  for (const args of [[0, 0, 1, 12], [100, 100, 1, 12], [100, -1, 1, 12], [100, 0, -1, 12], [100, 0, 11, 12], [100, 0, 1, 0], [100, 0, 1, 1.5], [NaN, 0, 1, 12], [Infinity, 0, 1, 12]]) assert.throws(() => simulateFinancing(...args as [number, number, number, number]));
});
test("documento de venda só reutiliza snapshot atual de comprador, total e pagamentos", () => {
  const sale = { customerId: "cliente-b", cpf: "11144477735", name: "Bruno Cliente", phone: "27999990000", rg: "123456", address: "Rua A, 10", total: 55000, payments: [{ method: "pix" as const, amount: 55000 }] };
  const current = { customerId: sale.customerId, cpf: sale.cpf, total: sale.total, payments: sale.payments };
  const snapshot = { ...current, customer: sale.name, phone: sale.phone, rg: sale.rg, address: sale.address };
  assert.equal(matchesSaleDocumentSnapshot(snapshot, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...snapshot, customer: "Bruno Atualizado" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...snapshot, phone: "27988887777" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...snapshot, rg: "654321" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...snapshot, address: "Rua B, 20" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...current, customerId: "cliente-a" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...current, total: 60000 }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...current, payments: [{ method: "pix", amount: 60000 }] }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ customer: "Cliente antigo", total: 60000 }, sale), false);
});
test("nova tentativa só retorna recibo e proposta da venda atual", () => {
  const sale = { customerId: "cliente-b", cpf: "11144477735", total: 55000, payments: [{ method: "pix" as const, amount: 50000 }, { method: "sinal" as const, amount: 5000 }] };
  const currentProposal = { customerId: sale.customerId, cpf: sale.cpf, total: sale.total, payments: sale.payments };
  const currentReceipt = { ...currentProposal, amount: 5000, payments: [{ method: "sinal" as const, amount: 5000 }] };
  assert.equal(matchesSaleDocumentSnapshot(currentProposal, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...currentProposal, customerId: "cliente-a", total: 60000 }, sale), false);
  assert.equal(matchesSaleReceiptSnapshot(currentReceipt, sale), true);
  assert.equal(matchesSaleReceiptSnapshot({ ...currentReceipt, customerId: "cliente-a" }, sale), false);
  assert.equal(matchesSaleReceiptSnapshot({ ...currentReceipt, total: 60000 }, sale), false);
  assert.equal(matchesSaleReceiptSnapshot({ ...currentReceipt, amount: 4000 }, sale), false);
  assert.equal(matchesSaleReceiptSnapshot(currentReceipt, { ...sale, payments: [{ method: "pix", amount: 55000 }] }), false);
});
test("reemissão mantém pagamentos em ordem diferente e exige CPF atual", () => {
  const sale = {
    customerId: "cliente-b", cpf: "111.444.777-35", total: 60000,
    payments: [{ method: "pix" as const, amount: 55000 }, { method: "sinal" as const, amount: 5000 }],
  };
  const reissued = { customerId: sale.customerId, cpf: "11144477735", total: sale.total, payments: [...sale.payments].reverse() };
  assert.equal(matchesSaleDocumentSnapshot(reissued, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...reissued, cpf: "529.982.247-25" }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...reissued, payments: [{ method: "sinal", amount: 4000 }, sale.payments[0]] }, sale), false);
});
test("reemissão preserva data do recibo sem tornar a nova tentativa obsoleta", () => {
  const sale = {
    customerId: "cliente-b", cpf: "11144477735", total: 60000,
    payments: [{ method: "pix" as const, amount: 55000 }, { method: "sinal" as const, amount: 5000 }],
  };
  const receiptDate = "2026-10-21T12:00:00.000Z";
  const initial = { customerId: sale.customerId, cpf: sale.cpf, total: sale.total, signal: { amount: 5000, date: receiptDate }, payments: sale.payments };
  const reissuedPayments = parseContractPaymentsJson(JSON.stringify([
    { method: "sinal", amount: 5000, signalDate: receiptDate }, sale.payments[0],
  ]));
  assert.ok(reissuedPayments);
  assert.equal(matchesSaleDocumentSnapshot({ ...initial, payments: reissuedPayments }, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...initial, payments: [{ method: "sinal", amount: 4000, signalDate: receiptDate }, sale.payments[0]] }, sale), false);
});
test("sugestão respeita custo, margem mínima e dias de giro", () => {
  const base = { price: 60000, purchase: 50000, costs: 2000, days: 90, margin: 4000, consigned: false };
  assert.equal(suggestPrice(base)?.price, 57000);
  assert.equal(suggestPrice({ ...base, days: 30 })?.price, 59400);
  assert.equal(suggestPrice({ ...base, purchase: null }), null);
  assert.equal(suggestPrice({ ...base, consigned: true }), null);
  assert.equal(suggestPrice({ ...base, days: 0 })?.price, 60000);
});
test("pós-venda usa Garagem, não inclui preço e omite link ausente", () => {
  for (const kind of ["entrega", "satisfacao", "documentacao", "revisao"]) {
    const text = afterSaleMessage(kind, "João", "Civic 2020");
    assert.ok(text.includes("João"));
    assert.ok(!/Sua Garagem|R\$|undefined|\{/.test(text));
  }
  assert.ok(afterSaleMessage("satisfacao", "Ana", "Civic", "https://google.com/test").includes("https://google.com/test"));
});
test("PDF com Sora e Inter preserva acentos e pagina condições longas", async () => {
  const data = { customer: "João Gonçalves", cpf: "", phone: "27999990000", vehicle: "Citroën C3", plate: "ABC1D23", amount: 1234.56, payment: "Pix", conditions: "Condição válida. ".repeat(200), seller: "Vendedor", date: "2026-10-19T12:00:00Z" };
  const bytes = await commercialPdf("proposta", data, "teste-local");
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), "%PDF-");
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 2);
  assert.equal(pdf.getTitle(), "Garagem — Proposta comercial");
});
test("recibo de sinal típico cabe em uma página e assina como a empresa", async () => {
  const data = { customer: "João Gonçalves", cpf: "123.456.789-09", phone: "27999990000", vehicle: "Citroën C3", plate: "ABC1D23", amount: 5000, total: 60000, payment: "Pix", conditions: "Reserva por 7 dias.", seller: "vendedor@exemplo.com", date: "2026-10-19T12:00:00Z", year: 2019, yearModel: 2020, color: "Prata", km: 48200 };
  const pdf = await PDFDocument.load(await commercialPdf("recibo", data, "teste-local"));
  assert.equal(pdf.getPageCount(), 1);
  const contrato = await PDFDocument.load(await commercialPdf("contrato", data, "teste-local"));
  assert.equal(contrato.getTitle(), "Garagem — Contrato de compra e venda");
});
test("recibo com dados no tamanho máximo e observação curta continua em uma página", async () => {
  const long = "Palavra".repeat(30);
  const base = { cpf: "123.456.789-09", phone: "27999990000", plate: "ABC1D23", amount: 5000, total: 60000, payment: "WWWW ".repeat(40), seller: "x", date: "2026-10-19T12:00:00Z", year: 2019, yearModel: 2020, km: 48200 };
  const wide = (n: number) => "W".repeat(n);
  for (const extra of [
    { customer: "Ana", vehicle: "Citroën C3", color: "Prata", conditions: "Reserva por 7 dias." },
    { customer: long, vehicle: long, color: long, conditions: "Reserva por 7 dias." },
    { customer: "Nome Sobrenome ".repeat(11), vehicle: "Marca Modelo Versão ".repeat(10), color: "Azul Marinho Metálico", conditions: "Reserva por 7 dias." },
    { customer: wide(200), vehicle: wide(200), color: wide(50), conditions: "Reserva por 7 dias.", plate: wide(30), cpf: wide(40), phone: wide(40) },
    { customer: "MMMM MMMM ".repeat(20), vehicle: "MMMM MMMM ".repeat(20), color: "MMMM MMMM", conditions: "Reserva por 7 dias." },
  ]) {
    const pdf = await PDFDocument.load(await commercialPdf("recibo", { ...base, ...extra }, "teste-local"));
    assert.equal(pdf.getPageCount(), 1, extra.customer.slice(0, 12));
  }
});
test("recibo com observação longa continua na 2ª página sem cortar o texto", async () => {
  const words = Array.from({ length: 160 }, (_, i) => `palavra${i + 1}`);
  const conditions = `${words.join(" ")} FIM`;
  const data = { customer: "João Gonçalves", cpf: "123.456.789-09", phone: "27999990000", vehicle: "Citroën C3", plate: "ABC1D23", amount: 5000, total: 60000, payment: "Pix", conditions, seller: "x", date: "2026-10-19T12:00:00Z", year: 2019, yearModel: 2020, color: "Prata", km: 48200 };
  const bytes = await commercialPdf("recibo", data, "teste-local");
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
  // Sem binário externo: captura o texto desenhado em cada página.
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  try {
    await commercialPdf("recibo", data, "teste-local");
  } finally {
    PDFPage.prototype.drawText = original;
  }
  const text = drawn.join(" ").replace(/\s+/g, " ");
  // Rodapé e cabeçalho da 2ª página ficam no meio do texto: compara só as palavras da observação, em ordem.
  assert.equal((text.match(/palavra\d+|FIM/g) ?? []).join(" "), conditions);
  assert.ok(text.includes("Página 1 de 2") && text.includes("Página 2 de 2"));
});
test("valor por extenso usa 'e' antes da última parte", () => {
  assert.equal(moneyInWords(1_500_000), "um milhão e quinhentos mil reais");
  assert.equal(moneyInWords(1_234_000), "um milhão, duzentos e trinta e quatro mil reais");
  assert.equal(moneyInWords(5000), "cinco mil reais");
});

test("Relatório de gastos segue a ordem das categorias e ordena por data só dentro de cada uma", () => {
  const costs = [
    { kind: "mecanica", description: "a", amount: 1, date: "2026-10-01" },
    { kind: "despachante", description: "b", amount: 1, date: "2026-10-20" },
    { kind: "mecanica", description: "c", amount: 1, date: "2026-09-01" },
  ];
  const groups = groupExpenseCosts(costs);
  assert.deepEqual([...groups.keys()], ["despachante", "mecanica"]);
  assert.deepEqual(groups.get("mecanica")!.map((c) => c.description), ["c", "a"]);
});

test("Relatório de gastos mantém o título do Resumo na mesma página da caixa", async () => {
  const costs = Array.from({ length: 20 }, (_, i) => ({ kind: "mecanica", description: `Gasto ${i}`, amount: 100, date: `2026-10-${String(i + 1).padStart(2, "0")}` }));
  for (let n = 14; n <= 22; n++) {
    const bytes = await expensesPdf({ vehicle: "Fiat Uno 2015", plate: "ABC1D23", consigned: false, purchasePrice: 20000, salePrice: 30000, sold: false, costs: costs.slice(0, n), kindLabel: (k) => k });
    const doc = await PDFDocument.load(bytes);
    // Título de seção = retângulo de marca 3x13 (path "3 13 l"); a caixa do Resumo é o retângulo largo (507) da última página.
    const last = doc.getPages().at(-1)!;
    const streams = doc.context.lookup(last.node.normalizedEntries().Contents);
    const refs = streams instanceof PDFArray ? streams.asArray() : [last.node.normalizedEntries().Contents];
    const content = refs.map((r) => doc.context.lookup(r)).filter((o): o is PDFRawStream => o instanceof PDFRawStream).map((o) => Buffer.from(decodePDFRawStream(o).decode()).toString("latin1")).join("\n");
    assert.match(content, /0 13 l\n3 13 l[\s\S]*\n507\.\d+ \d+ l/, `n=${n}: título e caixa na mesma página`);
  }
});

test("contrato com sinal, entrada e financiamento calcula linhas e assina Garagem Motorcycle Ltda", async () => {
  const data = {
    customer: "Carlos Silva",
    cpf: "123.456.789-01",
    phone: "27999991111",
    vehicle: "Toyota Corolla XEi",
    plate: "ABC1D23",
    amount: 100000,
    payment: "Entrada + Financiamento Santander",
    conditions: "Transferência em até 30 dias.",
    seller: "vendedor@garagem.net",
    date: "2026-10-20T12:00:00Z",
    signal: { amount: 10000, receiptId: "42" },
    downPayment: 20000,
    financed: 70000,
  };
  const bytes = await commercialPdf("contrato", data, "teste-contrato", 43);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Garagem — Contrato de compra e venda");
  assert.ok(pdf.getPageCount() >= 2);
});

test("contrato com sinal manual sem recibo vinculado, entrada e financiamento não exibe 'recibo de sinal nº'", async () => {
  const data = {
    customer: "Mariana Souza",
    cpf: "987.654.321-09",
    phone: "27999992222",
    vehicle: "Honda HR-V EXL",
    plate: "XYZ9K88",
    amount: 120000,
    payment: "Entrada + Financiamento Itaú",
    conditions: "Veículo entregue revisado com garantia de 90 dias.",
    seller: "vendedor@garagem.net",
    date: "2026-10-20T14:00:00Z",
    signal: { amount: 15000 },
    downPayment: 25000,
    financed: 80000,
  };
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  let bytes: Uint8Array;
  try {
    bytes = await commercialPdf("contrato", data, "teste-contrato-manual", 44);
  } finally {
    PDFPage.prototype.drawText = original;
  }
  const text = drawn.join(" ");
  assert.ok(!text.includes("recibo de sinal nº"), "sinal manual sem recibo vinculado não deve apresentar 'recibo de sinal nº'");
  assert.ok(text.includes("recibo de sinal emitido pela VENDEDORA"), "sinal manual sem recibo vinculado exibe descrição padrão da VENDEDORA");
  assert.ok(text.includes("15.000,00"), "tabela de pagamento exibe o sinal de 15.000,00");
  assert.ok(text.includes("25.000,00"), "tabela de pagamento exibe a entrada de 25.000,00");
  assert.ok(text.includes("80.000,00"), "tabela de pagamento exibe o valor financiado de 80.000,00");
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Garagem — Contrato de compra e venda");
  assert.ok(pdf.getPageCount() >= 2);
});

test("contrato só inclui cláusula de sinal quando o snapshot tem sinal e financiamento não exibe juros", async () => {
  const texts: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { texts.push(text); return original.call(this, text, options); };
  try {
    const data = {
      customer: "Ana Costa", cpf: "12345678900", phone: "27999990000", vehicle: "Fiat Argo", plate: "ABC1D23",
      amount: 50000, payment: "Financiamento", conditions: "", seller: "vendedor@garagem.net", date: "2026-10-20T12:00:00Z",
      payments: [{ method: "financiamento" as const, amount: 50000, installments: 48, installmentAmount: 1250 }],
    };
    await commercialPdf("contrato", data, "contrato-sem-sinal");
    const withoutSignal = texts.join(" ");
    assert.doesNotMatch(withoutSignal, /cláusula 8ª — da desistência e do sinal|sinal pago é garantia|natureza de garantia \(arras\)/i);
    assert.match(withoutSignal, /cláusula 8ª — do foro/i);
    assert.match(withoutSignal, /1\.250,00/);
    assert.doesNotMatch(withoutSignal, /juros|taxa a\.m\./i);

    texts.length = 0;
    await commercialPdf("contrato", { ...data, signal: { amount: 5000 }, payments: [
      { method: "sinal", amount: 5000 }, { method: "financiamento", amount: 45000, installments: 48, installmentAmount: 1125 },
    ] }, "contrato-com-sinal");
    const withSignal = texts.join(" ");
    assert.match(withSignal, /cláusula 8ª — da desistência e do sinal/i);
    assert.match(withSignal, /sinal pago é garantia/);
    assert.match(withSignal, /cláusula 9ª — do foro/i);

    texts.length = 0;
    await commercialPdf("contrato", { ...data, conditions: "Entrega após compensação." }, "contrato-sem-sinal-com-condicoes");
    const withoutSignalWithConditions = texts.join(" ");
    assert.match(withoutSignalWithConditions, /cláusula 8ª — das condições adicionais/i);
    assert.match(withoutSignalWithConditions, /cláusula 9ª — do foro/i);

    texts.length = 0;
    await commercialPdf("contrato", {
      ...data, conditions: "Entrega após compensação.", signal: { amount: 5000 },
      payments: [{ method: "sinal", amount: 5000 }, { method: "financiamento", amount: 45000 }],
    }, "contrato-com-sinal-com-condicoes");
    const withSignalAndConditions = texts.join(" ");
    assert.match(withSignalAndConditions, /cláusula 8ª — da desistência e do sinal/i);
    assert.match(withSignalAndConditions, /cláusula 9ª — das condições adicionais/i);
    assert.match(withSignalAndConditions, /cláusula 10ª — do foro/i);
  } finally {
    PDFPage.prototype.drawText = original;
  }
});

test("PDF de carros em preparação gera páginas e valida o formulário", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ brand: "Fiat", model: `Punto ${i}`, color: null, year: null, km: 1000, plate: null, ready: i % 2 === 0, posted: false }));
  const doc = await PDFDocument.load(await preparationPdf(rows, new Date("2026-10-20T15:00:00Z")));
  assert.ok(doc.getPageCount() >= 2);
  assert.equal((await PDFDocument.load(await preparationPdf([]))).getPageCount(), 1);
  const form = new FormData();
  assert.equal(parsePreparationForm(form).ok, false);
  form.set("brand", "Fiat"); form.set("model", "Uno"); form.set("plate", "abc-1234"); form.set("ready", "on"); form.set("purchasePrice", "10.500,00");
  const parsed = parsePreparationForm(form);
  assert.ok(parsed.ok && parsed.data.plate === "ABC1234" && parsed.data.ready && parsed.data.purchasePrice === 10500);
  form.set("plate", "123");
  assert.equal(parsePreparationForm(form).ok, false);
});

test("PDF de preparação: colunas comportam data, valor e cabeçalhos completos", async () => {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(await readFile("public/fonts/Inter-Regular.ttf"));
  const semi = await doc.embedFont(await readFile("public/fonts/Inter-SemiBold.ttf"));
  assert.ok(PREPARATION_COLS.reduce((n, c) => n + c.w, 0) <= 595.28 - 56);
  const col = (label: string) => PREPARATION_COLS.find((c) => c.label === label)!.w;
  for (const [label, text] of [["Compra", "20/10/2026"], ["Valor", "R$ 1.250.000,00"], ["Placa", "ABC1D23"], ["KM", "199.999"]]) {
    assert.ok(regular.widthOfTextAtSize(text, PREPARATION_CELL_SIZE) <= col(label) - 6, `${label} cortado`);
  }
  for (const c of PREPARATION_COLS) assert.ok(semi.widthOfTextAtSize(c.label.toUpperCase(), 7) <= c.w - 4, `cabeçalho ${c.label} estoura`);
  const rows = [{ brand: "Fiat", model: "Punto", color: null, year: 2020, km: 1000, plate: "ABC1D23", purchasedAt: "2026-10-20T15:00:00Z", purchasePrice: 125000, ready: true, posted: true }];
  assert.equal((await PDFDocument.load(await preparationPdf(rows))).getPageCount(), 1);
});

test("PDF de preparação é A4 e completa a tabela com caixas e linhas em branco", async () => {
  const drawn: string[] = [];
  let rectangles = 0;
  const drawText = PDFPage.prototype.drawText;
  const drawRectangle = PDFPage.prototype.drawRectangle;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return drawText.call(this, text, options); };
  PDFPage.prototype.drawRectangle = function (options) { rectangles++; return drawRectangle.call(this, options); };
  let bytes: Uint8Array;
  try {
    bytes = await preparationPdf([{ brand: "Volkswagen", model: "Gol G5 Completo", ready: true, posted: false }], new Date("2026-10-20T15:00:00Z"));
  } finally {
    PDFPage.prototype.drawText = drawText;
    PDFPage.prototype.drawRectangle = drawRectangle;
  }
  const doc = await PDFDocument.load(bytes);
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(Math.abs(width - 595) < 1 && Math.abs(height - 842) < 1);
  assert.ok(drawn.includes("Volkswagen") && drawn.includes("Gol G5 Completo"));
  assert.ok(!drawn.some((text) => text.includes("…")));
  assert.ok(rectangles >= 16 + 2, "tabela preenchida com linhas e caixinhas retangulares");
});

test("contrato com múltiplas formas de pagamento (PIX, Financiamento, Troca, Cartão e Sinal) lista todas no PDF e soma bate com o total", async () => {
  const rawPayments = JSON.stringify([
    { method: "sinal", amount: 5000, signalDate: "2026-10-18" },
    { method: "pix", amount: 15000 },
    { method: "troca", amount: 30000, tradeVehicle: "Fiat Palio 2015", tradePlate: "ODB4A12" },
    { method: "cartao", amount: 10000, installments: 10 },
    { method: "financiamento", amount: 50000, downPayment: 10000, bank: "Santander", installments: 48 },
  ]);
  const payments = parseContractPaymentsJson(rawPayments);
  assert.ok(payments);
  assert.equal(payments.length, 5);
  assert.equal(sumContractPayments(payments), 120000);
  const summary = summarizeContractPayments(payments);
  assert.ok(summary.includes("À vista/PIX"));
  assert.ok(summary.includes("Financiamento Santander 48x"));
  assert.ok(summary.includes("Troca Fiat Palio 2015"));
  assert.ok(summary.includes("Cartão 10x"));
  assert.ok(summary.includes("Sinal"));
  assert.equal(formatContractPaymentRow(payments[2]), "(−) Troca — veículo na troca (Fiat Palio 2015 · placa ODB4A12)");

  const data = {
    customer: "Roberto Almeida",
    cpf: "111.222.333-44",
    phone: "27999993333",
    vehicle: "Jeep Compass Longitude",
    plate: "BRA2E19",
    amount: 120000,
    payment: summary,
    payments,
    signal: { amount: 5000, receiptId: "55", date: "2026-10-18T12:00:00Z" },
    conditions: "Revisado e com transferência em 30 dias.",
    seller: "vendedor@garagem.net",
    date: "2026-10-20T15:00:00Z",
  };
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  let bytes: Uint8Array;
  try {
    bytes = await commercialPdf("contrato", data, "teste-contrato-multiplo", 56);
  } finally {
    PDFPage.prototype.drawText = original;
  }
  const text = drawn.join(" ");
  assert.ok(text.includes("Garagem Motorcycle Ltda"), "vendedor sempre Garagem Motorcycle Ltda");
  assert.ok(text.includes("recibo de sinal nº 55"), "sinal referencia recibo vinculado");
  assert.ok(text.includes("À vista / PIX"), "lista PIX no PDF");
  assert.ok(text.includes("Fiat Palio 2015 · placa ODB4A12"), "lista veículo e placa da troca no PDF");
  assert.ok(text.includes("Cartão (10x)"), "lista cartão com parcelas no PDF");
  assert.ok(text.includes("Entrada do financiamento"), "lista entrada do financiamento no PDF");
  assert.ok(text.includes("Financiamento (Santander, 48x)"), "lista financiamento com banco e parcelas no PDF");
  assert.ok(text.includes("0,00"), "saldo a pagar zera quando a soma das formas bate com o total");
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Garagem — Contrato de compra e venda");
  assert.ok(pdf.getPageCount() >= 2);
});

test("sinal da lista deve bater com o sinal persistido (alteração e omissão)", () => {
  const pix = { method: "pix" as const, amount: 90000 };
  assert.equal(signalMismatch([{ method: "sinal", amount: 10000 }, pix], 10000), undefined);
  assert.ok(signalMismatch([{ method: "sinal", amount: 20000 }, pix], 10000));
  assert.ok(signalMismatch([pix], 10000));
  assert.equal(signalMismatch([pix], 0), undefined);
});

test("sinal pode cobrir o total, mas não superá-lo", () => {
  assert.equal(signalExceedsTotal(60000, 60000), false);
  assert.equal(signalExceedsTotal(60000.01, 60000), true);
});

test("simulação usa o valor financiado: demais meios entram na entrada equivalente", () => {
  const items = [
    { method: "sinal" as const, amount: 10000 }, { method: "pix" as const, amount: 15000 },
    { method: "troca" as const, amount: 25000 }, { method: "financiamento" as const, amount: 60000 },
  ];
  const down = financingSimulationDown(110000, items);
  assert.equal(down, 50000);
  assert.equal(simulateFinancing(110000, down!, 1.5, 48).installment, simulateFinancing(60000, 0, 1.5, 48).installment);
  assert.equal(financingSimulationDown(110000, [{ method: "pix", amount: 110000 }]), undefined);
});

test("PDF: rótulo longo da troca quebra linha e não invade o valor", async () => {
  const drawn: { text: string; x: number; y: number }[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push({ text, x: options?.x ?? 0, y: options?.y ?? 0 }); return original.call(this, text, options); };
  try {
    await commercialPdf("contrato", {
      customer: "Ana", cpf: "", phone: "", vehicle: "Civic", plate: "AAA1A11", amount: 110000, payment: "x",
      payments: [{ method: "troca", amount: 25000, tradeVehicle: "Toyota Corolla Cross XRE 2.0 Flex 16V Automático 2023", tradePlate: "ABC1D23" }, { method: "pix", amount: 85000 }],
      conditions: "ok", seller: "v", date: "2026-10-20T15:00:00Z",
    }, "t-longo", 1);
  } finally { PDFPage.prototype.drawText = original; }
  const label = drawn.filter((d) => /Troca|Corolla|ABC1D23/.test(d.text));
  assert.ok(label.length >= 2, "rótulo quebrou em mais de uma linha");
  const val = drawn.find((d) => d.text === "R$ 25.000,00" || d.text.includes("25.000,00"));
  assert.ok(val);
  // linhas do rótulo na mesma altura do valor não podem chegar ao x do valor
  assert.ok(label.every((l) => l.y !== val!.y || l.x < val!.x));
});

test("Chassi, RENAVAM e RG: normaliza, aceita vazio e rejeita tamanho inválido", () => {
  assert.deepEqual(parseVehicleCustomerIds({}), { chassis: "", renavam: "", rg: "" , error: undefined });
  const ok = parseVehicleCustomerIds({ chassis: " 9bwzzz377vt004251 ", renavam: "1234.567.890-1", rg: " MG-12.345.678 " });
  assert.deepEqual(ok, { chassis: "9BWZZZ377VT004251", renavam: "12345678901", rg: "MG-12.345.678", error: undefined });
  assert.match(parseVehicleCustomerIds({ chassis: "ABC123" }).error ?? "", /17 caracteres/);
  assert.match(parseVehicleCustomerIds({ renavam: "12345" }).error ?? "", /11 dígitos/);
  assert.match(parseVehicleCustomerIds({ rg: "1".repeat(21) }).error ?? "", /RG/);
});

test("contrato com chassi, RENAVAM e RG gera PDF válido e mantém observação longa", async () => {
  const data = { customer: "Maria Souza", cpf: "123.456.789-09", rg: "MG-12.345.678", chassis: "9BWZZZ377VT004251", renavam: "12345678901", phone: "27999990000", vehicle: "Fiat Uno", plate: "ABC1D23", amount: 20000, total: 20000, payment: "Pix", conditions: "Condição válida. ".repeat(200), seller: "x", date: "2026-10-19T12:00:00Z" };
  const pdf = await PDFDocument.load(await commercialPdf("contrato", data, "teste-local"));
  assert.equal(pdf.getTitle(), "Garagem — Contrato de compra e venda");
  assert.ok(pdf.getPageCount() >= 2);
});

test("Chassi/RENAVAM/RG: ausente mantém o salvo, vazio enviado remove", () => {
  assert.equal(resolveIdField(false, "", "9BWZZZ377VT004251"), "9BWZZZ377VT004251");
  assert.equal(resolveIdField(true, "", "9BWZZZ377VT004251"), "");
  assert.equal(resolveIdField(true, "123", null), "123");
  assert.equal(resolveIdField(false, "", null), "");
});
test("trocar o cliente limpa o RG digitado para não gravar no cliente errado", () => {
  assert.equal(rgAfterCustomerChange("a", "b", "12345"), "");
  assert.equal(rgAfterCustomerChange("a", "", "12345"), "");
  assert.equal(rgAfterCustomerChange("a", "a", "12345"), "12345");
});

test("contrato: promissória é preservada no parser e comparada pelos IDs sem depender da ordem", () => {
  const payment = { method: "promissoria" as const, amount: 1500, noteIds: ["nota-2", "nota-1"] };
  const parsed = parseContractPaymentsJson(JSON.stringify([payment]));
  assert.deepEqual(parsed, [payment]);
  assert.match(summarizeContractPayments([payment]), /Promissória/);
  assert.match(formatContractPaymentRow(payment), /Promissórias/);
  const sale = { customerId: "cliente", cpf: "52998224725", total: 1500, payments: [payment] };
  const snapshot = { ...sale, payments: [{ ...payment, noteIds: ["nota-1", "nota-2"], notes: [{ id: "nota-1", number: 1, amount: 1500, dueDate: "2027-01-31" }] }] };
  assert.equal(matchesSaleDocumentSnapshot(snapshot, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...sale, payments: [{ ...payment, noteIds: ["nota-3"] }] }, sale), false);
  assert.equal(sumContractPayments([payment, { method: "pix", amount: 0.01 }]), 1500.01);
});

test("carta de crédito: frase com e sem data, parse seguro, soma, resumo limitado a 200 e snapshot", () => {
  const withDate = {
    method: "carta_credito" as const,
    amount: 51000,
    administrator: "Porto Seguro Consórcios",
    expectedDate: "2026-12-24",
  };
  const withoutDate = {
    method: "carta_credito" as const,
    amount: 15000,
    administrator: "Bradesco Consórcios",
  };

  assert.equal(
    formatCartaCreditoPhrase(withDate),
    "R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
  );
  assert.equal(
    formatCartaCreditoPhrase(withoutDate),
    "R$ 15.000,00 mediante carta de crédito de consórcio contemplada, administradora Bradesco Consórcios",
  );
  assert.equal(
    formatContractPaymentRow(withDate),
    "(−) R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
  );
  assert.equal(
    formatContractPaymentRow(withoutDate),
    "(−) R$ 15.000,00 mediante carta de crédito de consórcio contemplada, administradora Bradesco Consórcios",
  );

  // Soma com PIX + carta de crédito.
  assert.equal(sumContractPayments([{ method: "pix", amount: 29000 }, withDate]), 80000);

  // Resumo conciso e respeitando limite de 200 caracteres sem perder métodos nem valores.
  assert.match(summarizeContractPayments([withoutDate]), /^Carta de crédito \(R\$\s*15\.000,00\)$/);
  const longSummary = summarizeContractPayments([
    { method: "pix", amount: 29000 },
    { method: "financiamento", amount: 40000, bank: "B".repeat(120), installments: 60, installmentAmount: 1234.56, downPayment: 10000 },
    { method: "troca", amount: 20000, tradeVehicle: "V".repeat(120), tradePlate: "ABC1D23" },
    { method: "carta_credito", amount: 51000, administrator: "A".repeat(120), expectedDate: "2026-12-24" },
  ]);
  assert.ok(longSummary.length <= 200, `resumo excedeu 200 chars: ${longSummary.length}`);
  assert.ok(longSummary.includes("…"), `esperava truncamento de campos livres com reticências: ${longSummary}`);
  assert.match(longSummary, /À vista\/PIX \(R\$\s*29\.000,00\)/);
  assert.match(longSummary, /Financiamento .* \(R\$\s*40\.000,00\)/);
  assert.match(longSummary, /Troca .* \(R\$\s*20\.000,00\)/);
  assert.match(longSummary, /Carta de crédito \(R\$\s*51\.000,00\)/);

  // Parse aceita data válida, limita administradora a 120 chars, preserva banco legado até 160 chars e descarta datas inválidas.
  const parsed = parseContractPaymentsJson(JSON.stringify([
    { method: "carta_credito", amount: 51000, administrator: ` ${"A".repeat(150)} `, expectedDate: "2026-12-24" },
    { method: "carta_credito", amount: 10000, administrator: "Consórcio X", expectedDate: "2026-02-30" },
    { method: "carta_credito", amount: 5000, administrator: "Consórcio Y", expectedDate: "24/12/2026" },
    { method: "carta_credito", amount: 3000, administrator: "Consórcio Z", expectedDate: "invalida" },
    { method: "financiamento", amount: 20000, bank: ` ${"S".repeat(150)} `, installments: 48, installmentAmount: 650.5 },
    { method: "financiamento", amount: 15000, bank: "L".repeat(180), installments: 36 },
  ]));
  assert.ok(parsed);
  assert.equal(parsed[0].administrator?.length, 120);
  assert.equal(parsed[0].expectedDate, "2026-12-24");
  assert.equal(parsed[1].expectedDate, undefined);
  assert.equal(parsed[2].expectedDate, undefined);
  assert.equal(parsed[3].expectedDate, undefined);
  assert.equal(parsed[4].bank?.length, 150);
  assert.equal(parsed[5].bank?.length, 160);

  // Sanitização remove caracteres de formato/bidi (\p{Cf}), troca controles (\p{Cc}) por espaço e colapsa quebras de linha/espaços.
  const sanitized = parseContractPaymentsJson(JSON.stringify([
    { method: "financiamento", amount: 30000, bank: "  Banco\r\n\tSantander\u0000\u0007   Brasil  ", installments: 24, installmentAmount: 1500 },
    { method: "carta_credito", amount: 40000, administrator: "\uFEFFPorto\nSeguro\u0008\u200B   Consórcios\t\u200E" },
    { method: "troca", amount: 10000, tradeVehicle: "Fiat\nPalio\u001F  2018", tradePlate: " ABC\n1D\u000023 " },
  ]));
  assert.ok(sanitized);
  assert.equal(sanitized[0].bank, "Banco Santander Brasil");
  assert.equal(sanitized[1].administrator, "Porto Seguro Consórcios");
  assert.equal(sanitized[2].tradeVehicle, "Fiat Palio 2018");
  assert.equal(sanitized[2].tradePlate, "ABC 1D 23");
  assert.equal(sanitizeContractPaymentText("A\r\n\u0000\t  B", 20), "A B");
  assert.equal(sanitizeContractPaymentText("BV\u0000Financeira", 120), "BV Financeira");
  assert.equal(sanitizeContractPaymentText("\uFEFF\u200BBV\u200E\u0000Financeira\u202E", 120), "BV Financeira");

  // Detector de data inválida para validação no servidor.
  assert.equal(hasInvalidCartaCreditoDate([withDate, withoutDate, { method: "carta_credito", amount: 1000, expectedDate: "" }]), false);
  assert.equal(hasInvalidCartaCreditoDate([{ method: "carta_credito", amount: 1000, expectedDate: "2026-02-30" }]), true);
  assert.equal(hasInvalidCartaCreditoDate([{ method: "carta_credito", amount: 1000, expectedDate: "24/12/2026" }]), true);

  // matchesSaleDocumentSnapshot compara administrator e expectedDate, sem quebrar vendas antigas.
  const sale = {
    customerId: "cliente-c",
    cpf: "52998224725",
    total: 80000,
    payments: [{ method: "pix" as const, amount: 29000 }, withDate],
  };
  assert.equal(matchesSaleDocumentSnapshot({ ...sale, payments: [{ expectedDate: "2026-12-24", administrator: "Porto Seguro Consórcios", amount: 51000, method: "carta_credito" }, { method: "pix", amount: 29000 }] }, sale), true);
  assert.equal(matchesSaleDocumentSnapshot({ ...sale, payments: [{ method: "pix", amount: 29000 }, { ...withDate, administrator: "Outra Administradora" }] }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...sale, payments: [{ method: "pix", amount: 29000 }, { ...withDate, expectedDate: "2027-01-10" }] }, sale), false);
  assert.equal(matchesSaleDocumentSnapshot({ ...sale, payments: [{ method: "pix", amount: 29000 }, { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios" }] }, sale), false);

  // Compatibilidade com venda antiga de financiamento (sem banco/parcela e com banco legado de 150 chars em JSON × payments cru).
  const legacySale = {
    customerId: "cliente-legado",
    cpf: "52998224725",
    total: 50000,
    payments: [{ method: "financiamento" as const, amount: 40000, downPayment: 10000, installments: 24 }],
  };
  assert.equal(matchesSaleDocumentSnapshot(JSON.parse(JSON.stringify(legacySale)), legacySale), true);

  const longLegacyBank = `Banco Legado ${"X".repeat(137)}`;
  assert.equal(longLegacyBank.length, 150);
  const longBankSnapshot = JSON.parse(JSON.stringify({
    customerId: "cliente-legado-150",
    cpf: "52998224725",
    total: 50000,
    payments: [{ method: "financiamento", amount: 50000, bank: longLegacyBank, installments: 48 }],
  }));
  assert.equal(
    matchesSaleDocumentSnapshot(longBankSnapshot, {
      customerId: "cliente-legado-150",
      cpf: "52998224725",
      total: 50000,
      payments: [{ method: "financiamento", amount: 50000, bank: longLegacyBank, installments: 48 }],
    }),
    true,
  );
});

test("reemissão de financiamento: protege contra apagar dados/parcelas existentes, exige completo no 1º contrato e valida tipos estritos", () => {
  assert.equal(hasFinancingDetails([{ method: "financiamento", amount: 50000, installments: 48 }]), false);
  assert.equal(hasFinancingDetails([{ method: "financiamento", amount: 50000, bank: "Santander" }]), true);
  assert.equal(hasFinancingDetails([{ method: "financiamento", amount: 50000, installmentAmount: 1500 }]), true);
  assert.equal(hasFinancingInstallments([{ method: "financiamento", amount: 50000, bank: "Santander" }]), false);
  assert.equal(hasFinancingInstallments([{ method: "financiamento", amount: 50000, installments: 48 }]), true);

  // Contrato anterior tinha banco, parcela e parcelas: não pode apagar nenhum dos três.
  const prevFull = { hasPreviousContract: true, hadDetails: true, hadInstallments: true };
  assert.match(validateReissueFinancingPayment({ bank: "", installmentAmount: 1500, installments: 48 }, prevFull) ?? "", /banco/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 0, installments: 48 }, prevFull) ?? "", /parcela/i);
  assert.match(validateReissueFinancingPayment({ bank: "A", installmentAmount: 1500, installments: 48 }, prevFull) ?? "", /mínimo 2/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 0 }, prevFull) ?? "", /parcelas/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500 }, prevFull) ?? "", /parcelas/i);
  assert.match(
    validateReissueFinancingPayment({ bank: "Santander", rawInstallmentAmount: "1.500,00", installmentAmount: 1500, rawInstallments: "", installments: undefined }, prevFull) ?? "",
    /parcelas/i,
  );
  assert.equal(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 48 }, prevFull), null);

  // Contrato legado sem banco/parcela mas com parcelas: aceita ausência de banco/parcela, mas não deixa apagar parcelas nem preenchimento parcial.
  const prevLegacy = { hasPreviousContract: true, hadDetails: false, hadInstallments: true };
  assert.equal(validateReissueFinancingPayment({ bank: "", installmentAmount: 0, installments: 48 }, prevLegacy), null);
  assert.match(validateReissueFinancingPayment({ bank: "", installmentAmount: 0, installments: 0 }, prevLegacy) ?? "", /parcelas/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 0, installments: 48 }, prevLegacy) ?? "", /parcela/i);
  assert.match(validateReissueFinancingPayment({ bank: "", installmentAmount: 1500, installments: 48 }, prevLegacy) ?? "", /banco/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 12.5 }, prevLegacy) ?? "", /1 a 120/i);
  assert.equal(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 48 }, prevLegacy), null);

  // Primeiro contrato manual (sem contrato anterior): aplica validateNewFinancingPayment (banco, parcelas e valor da parcela).
  const firstManual = { hasPreviousContract: false, hadDetails: false, hadInstallments: false };
  assert.match(validateReissueFinancingPayment({ bank: "", installmentAmount: 0, installments: 48 }, firstManual) ?? "", /banco/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 0 }, firstManual) ?? "", /parcelas/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 0, installments: 48 }, firstManual) ?? "", /valor da parcela/i);
  assert.equal(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: 48 }, firstManual), null);

  // Tipos estritos (achado 6): string/boolean em installmentAmount ou installments são rejeitados.
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: "1500", installments: 48 }, prevFull) ?? "", /parcela/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: true, installments: 48 }, prevFull) ?? "", /parcela/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: "48" }, prevFull) ?? "", /parcelas/i);
  assert.match(validateReissueFinancingPayment({ bank: "Santander", installmentAmount: 1500, installments: true }, prevFull) ?? "", /parcelas/i);
});

test("guarda de público: src/app público e src/components/site não referenciam dados internos de pagamento/parcela", () => {
  const root = process.cwd();
  const publicDirs = [path.join(root, "src/app"), path.join(root, "src/components/site")];
  const excludedPrefixes = [path.join(root, "src/app/admin"), path.join(root, "src/app/api/admin")];
  const hits: string[] = [];

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (excludedPrefixes.some((prefix) => fullPath === prefix || fullPath.startsWith(`${prefix}${path.sep}`))) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!/\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
      const content = readFileSync(fullPath, "utf8");
      if (/\b(installmentAmount|administrator|paymentMethod|summarizeContractPayments|formatContractPaymentRow)\b/.test(content)) {
        hits.push(path.relative(root, fullPath));
      }
    }
  }

  for (const dir of publicDirs) walk(dir);
  assert.deepEqual(
    hits,
    [],
    `arquivos públicos não podem referenciar installmentAmount/administrator/paymentMethod/summarizeContractPayments/formatContractPaymentRow: ${hits.join(", ")}`,
  );
});
