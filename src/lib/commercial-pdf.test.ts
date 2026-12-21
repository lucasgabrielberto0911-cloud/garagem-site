import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFPage } from "pdf-lib";
import { businessDay } from "./admin-date";
import { commercialPdf, preparationPdf, PDF_STORE, type DocumentSnapshot } from "./commercial-pdf";
import { COMPANY_STAMP_HEIGHT, COMPANY_STAMP_LINES, COMPANY_STAMP_WIDTH } from "./company-stamp";

const base: DocumentSnapshot = {
  customer: "Maria Souza", cpf: "52998224725", phone: "27999999999", vehicle: "Fiat Argo", plate: "ABC1D23",
  amount: 1000, payment: "Pix", conditions: "", seller: "x@y.z", date: new Date().toISOString(),
};

async function pages(kind: string, data: DocumentSnapshot) {
  const out = await commercialPdf(kind, data, "id1", 1);
  const bytes = out instanceof Uint8Array ? out : new Uint8Array((out as { bytes: ArrayBuffer }).bytes ?? (out as ArrayBuffer));
  return (await PDFDocument.load(bytes)).getPageCount();
}

test("recibo: observação longa vai para a 2ª página, sem cortar", async () => {
  const short = await pages("recibo", base);
  const long = await pages("recibo", { ...base, conditions: "Observação muito longa. ".repeat(150) });
  assert.equal(short, 1);
  assert.ok(long >= 2);
});

test("contrato aceita a garantia da ficha", async () => {
  assert.ok((await pages("contrato", { ...base, amount: 50000, total: 50000, warranty: "3 meses de motor e câmbio" })) >= 1);
});

test("contrato informa endereço cadastral na cláusula, sem alterar cabeçalho", async () => {
  const drawn: { text: string; y: number }[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) {
    drawn.push({ text, y: options?.y ?? 0 });
    return original.call(this, text, options);
  };
  try {
    await commercialPdf("contrato", { ...base, amount: 50000, total: 50000 }, "id1", 1);
  } finally {
    PDFPage.prototype.drawText = original;
  }

  const clause = drawn.filter(({ y }) => y < 730).map(({ text }) => text).join(" ");
  const header = drawn.filter(({ y }) => y >= 730).map(({ text }) => text).join(" ");
  assert.ok(clause.includes(`com sede em ${PDF_STORE.registeredAddress}`));
  assert.ok(!clause.includes(`${PDF_STORE.registeredAddress}, ${PDF_STORE.city}/${PDF_STORE.stateCode}`));
  assert.ok(!header.includes(PDF_STORE.registeredAddress));
});

test("PDF de preparação quebra palavras longas sem cortar o conteúdo e usa a capacidade por página", async () => {
  const drawn: { text: string; x: number; font: NonNullable<Parameters<PDFPage["drawText"]>[1]>["font"] }[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) {
    drawn.push({ text, x: options?.x ?? 0, font: (options && options.font) as NonNullable<Parameters<PDFPage["drawText"]>[1]>["font"] });
    return original.call(this, text, options);
  };
  let bytes: Uint8Array;
  try {
    bytes = await preparationPdf(Array.from({ length: 35 }, (_, i) => ({
      brand: "Toyota", model: `Carro ${i}`,
      ready: false, posted: false,
    })), new Date("2026-10-21T12:00:00Z"));
    drawn.length = 0;
    await preparationPdf([{ brand: "Toyota", model: "Hilux SW4 SRX Diamond 2.8 4x4 Turbo Diesel Automático 7 Lugares SW4/SRX/DIAMOND/2.8/4X4/TURBO/DIESEL/AUTOMATICO", ready: false, posted: false }], new Date("2026-10-21T12:00:00Z"));
  } finally {
    PDFPage.prototype.drawText = original;
  }
  assert.equal((await PDFDocument.load(bytes!)).getPageCount(), 2);
  const modelX = 28 + 65 + 3;
  const modelLines = drawn.filter(({ x }) => x === modelX).map(({ text }) => text);
  assert.ok(modelLines.some(text => text.includes("Lugares")));
  const longWordLines = modelLines.filter(text => /^[A-Z0-9./]+$/.test(text) && text.includes("/"));
  assert.ok(longWordLines.length > 1);
  assert.ok(longWordLines.every(text => (drawn.find(item => item.text === text && item.x === modelX)?.font?.widthOfTextAtSize(text, 7) ?? 0) <= 104));
});

test("contrato: cláusula de promissórias traz todas as notas, valores e vencimentos e pagina lotes longos", async () => {
  const drawn: { text: string; y: number }[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) {
    drawn.push({ text, y: options?.y ?? 0 });
    return original.call(this, text, options);
  };
  const notes = Array.from({ length: 60 }, (_, index) => ({ id: `nota-${index}`, number: index + 1, amount: 100.01, dueDate: "2027-01-31" }));
  try {
    const count = await pages("contrato", { ...base, amount: 6000.60, total: 6000.60, payments: [{ method: "promissoria", amount: 6000.60, noteIds: notes.map((note) => note.id), notes }] });
    assert.ok(count >= 3);
  } finally { PDFPage.prototype.drawText = original; }
  const text = drawn.map((item) => item.text).join(" ");
  for (const note of notes) assert.ok(text.includes(`Nota promissória nº ${note.number} ·`));
  assert.ok(text.includes("100,01"));
  assert.ok(text.includes("31/01/2027"));
  assert.ok(text.includes("não representa quitação"));
  assert.ok(drawn.every((item) => item.y >= 15), "nenhum texto abaixo da página");
});


test("proposta tem conteúdo próprio, sem cláusulas ou assinatura contratual", async () => {
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  try {
    const bytes = await commercialPdf("proposta", { ...base, payments: [{ method: "pix", amount: 1000 }], conditions: "Validade de três dias." }, "proposta-ficticia", 9);
    assert.match((await PDFDocument.load(bytes)).getTitle()!, /Proposta comercial/);
  } finally { PDFPage.prototype.drawText = original; }
  const text = drawn.join(" ");
  assert.match(text, /PROPOSTA COMERCIAL/);
  assert.match(text, /não registra aceite, pagamento, quitação ou transferência/);
  assert.match(text, /Validade de três dias/);
  assert.doesNotMatch(text, /justo e contratado|CLÁUSULA|Contrato de compra e venda|TESTEMUNHA|Rubrique/);
});

test("reimpressão usa identificação da loja preservada na emissão", async () => {
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  try {
    await commercialPdf("contrato", { ...base, store: { ...PDF_STORE, version: 1, legalName: "Loja Fictícia Original", cnpj: "00.000.000/0001-00", city: "Cidade Fictícia", address: "Rua Fictícia, 1", registeredAddress: "Sede Fictícia Original", whatsappLabel: "(00) 00000-0000", email: "original@local.test" } }, "historico", 1);
  } finally { PDFPage.prototype.drawText = original; }
  const text = drawn.join(" ");
  for (const expected of ["Loja Fictícia Original", "Sede Fictícia Original", "Rua Fictícia, 1", "original@local.test", "Cidade Fictícia"]) assert.ok(text.includes(expected), expected);
  assert.ok(!text.includes(PDF_STORE.legalName));
});

test("contrato e recibo exibem a frase da carta de crédito com e sem data prevista sem deslocar fuso", async () => {
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  try {
    await commercialPdf("contrato", {
      ...base,
      amount: 80000,
      total: 80000,
      payment: "À vista/PIX (R$ 29.000,00) + Carta de crédito (R$ 51.000,00)",
      payments: [
        { method: "pix", amount: 29000 },
        { method: "carta_credito", amount: 51000, administrator: "Porto Seguro Consórcios", expectedDate: "2026-12-24" },
      ],
    }, "contrato-carta-com-data", 10);
    const withDateText = drawn.join(" ").replace(/\s+/g, " ");
    assert.ok(
      withDateText.includes("R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026"),
      withDateText,
    );

    drawn.length = 0;
    await commercialPdf("contrato", {
      ...base,
      amount: 50000,
      total: 50000,
      payment: "Carta de crédito (R$ 50.000,00)",
      payments: [
        { method: "carta_credito", amount: 50000, administrator: "Bradesco Consórcios" },
      ],
    }, "contrato-carta-sem-data", 11);
    const withoutDateText = drawn.join(" ").replace(/\s+/g, " ");
    assert.ok(
      withoutDateText.includes("R$ 50.000,00 mediante carta de crédito de consórcio contemplada, administradora Bradesco Consórcios"),
      withoutDateText,
    );
    assert.ok(!withoutDateText.includes("liberação prevista em"));

    drawn.length = 0;
    await commercialPdf("recibo", {
      ...base,
      amount: 5000,
      total: 80000,
      payment: "Sinal (R$ 5.000,00)",
      payments: [
        { method: "sinal", amount: 5000 },
        { method: "carta_credito", amount: 75000, administrator: "Porto Seguro Consórcios", expectedDate: "2027-01-01" },
      ],
    }, "recibo-carta", 12);
    const receiptText = drawn.join(" ").replace(/\s+/g, " ");
    assert.ok(
      receiptText.includes("Saldo da venda: R$ 75.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 01/01/2027."),
      receiptText,
    );
  } finally {
    PDFPage.prototype.drawText = original;
  }
});

test("contrato exibe banco e parcela do financiamento e preserva formato para financiamento antigo sem banco/parcela", async () => {
  const drawn: string[] = [];
  const original = PDFPage.prototype.drawText;
  PDFPage.prototype.drawText = function (text, options) { drawn.push(text); return original.call(this, text, options); };
  try {
    await commercialPdf("contrato", {
      ...base,
      amount: 60000,
      total: 60000,
      payment: "Financiamento Santander 48x de R$ 1.234,56 (R$ 50.000,00)",
      payments: [
        { method: "financiamento", amount: 50000, downPayment: 10000, bank: "Santander", installments: 48, installmentAmount: 1234.56 },
      ],
    }, "contrato-fin-novo", 13);
    const newText = drawn.join(" ").replace(/\s+/g, " ");
    assert.ok(newText.includes("Financiamento (Santander, 48x de R$ 1.234,56)"), newText);

    drawn.length = 0;
    await commercialPdf("contrato", {
      ...base,
      amount: 60000,
      total: 60000,
      payment: "Financiamento 24x (R$ 50.000,00)",
      payments: [
        { method: "financiamento", amount: 50000, downPayment: 10000, installments: 24 },
      ],
    }, "contrato-fin-legado", 14);
    const legacyText = drawn.join(" ").replace(/\s+/g, " ");
    assert.ok(legacyText.includes("Financiamento (24x)"), legacyText);
  } finally {
    PDFPage.prototype.drawText = original;
  }
});
test("contrato desenha as 5 linhas do carimbo sobre a assinatura da vendedora sem aumentar páginas", async () => {
  const drawn: { text: string; x: number; y: number }[] = [];
  const lines: { startX: number; startY: number; endX: number; endY: number }[] = [];
  const origText = PDFPage.prototype.drawText;
  const origLine = PDFPage.prototype.drawLine;
  PDFPage.prototype.drawText = function (text, options) {
    drawn.push({ text, x: options?.x ?? 0, y: options?.y ?? 0 });
    return origText.call(this, text, options);
  };
  PDFPage.prototype.drawLine = function (options) {
    lines.push({ startX: options.start.x, startY: options.start.y, endX: options.end.x, endY: options.end.y });
    return origLine.call(this, options);
  };
  let pageCount = 0;
  try {
    const bytes = await commercialPdf("contrato", { ...base, amount: 50000, total: 50000, warranty: "3 meses de motor e câmbio" }, "id-carimbo", 1);
    pageCount = (await PDFDocument.load(bytes)).getPageCount();
  } finally {
    PDFPage.prototype.drawText = origText;
    PDFPage.prototype.drawLine = origLine;
  }

  assert.equal(pageCount, 3, "contrato continua com 3 páginas, igual à main");

  const vendedora = drawn.find((item) => item.text === "VENDEDORA");
  const dateLine = drawn.find((item) => item.text.startsWith(`${PDF_STORE.city}/${PDF_STORE.stateCode},`));
  assert.ok(vendedora, "rótulo VENDEDORA desenhado");
  assert.ok(dateLine, "linha de local e data desenhada");

  // Coluna da VENDEDORA: MARGIN = 44 até 44 + (507.28 - 40) / 2 = 277.64
  const vendedoraMaxX = 44 + (595.28 - 88 - 40) / 2;
  const sigLineY = vendedora.y + 14;
  for (const stampLine of COMPANY_STAMP_LINES) {
    const match = drawn.find((item) => item.text === stampLine);
    assert.ok(match, `linha do carimbo ausente: ${stampLine}`);
    assert.ok(match.x >= 44 && match.x <= vendedoraMaxX, `carimbo fora da coluna da VENDEDORA: ${stampLine}`);
    assert.ok(match.y > sigLineY && match.y < dateLine.y - 4, `carimbo fora do vão entre data e linha: ${stampLine}`);
  }

  // Confirma que os 8 segmentos (4 colchetes em L) foram desenhados dentro da caixa do carimbo.
  const stampX = 44 + (vendedoraMaxX - 44 - COMPANY_STAMP_WIDTH) / 2;
  const stampY = sigLineY + 4;
  const bracketLines = lines.filter(
    (l) =>
      Math.min(l.startX, l.endX) >= stampX - 1 &&
      Math.max(l.startX, l.endX) <= stampX + COMPANY_STAMP_WIDTH + 1 &&
      Math.min(l.startY, l.endY) >= stampY - 1 &&
      Math.max(l.startY, l.endY) <= stampY + COMPANY_STAMP_HEIGHT + 1,
  );
  assert.equal(bracketLines.length, 8, "4 colchetes em L (8 traços) desenhados em vetor");
});

test("recibo e proposta não desenham o carimbo da loja", async () => {
  for (const kind of ["recibo", "proposta"] as const) {
    const drawn: string[] = [];
    const origText = PDFPage.prototype.drawText;
    PDFPage.prototype.drawText = function (text, options) {
      if (!text.startsWith("Contrato de compra e venda · Nº ")) {
        drawn.push(text);
      }
      return origText.call(this, text, options);
    };
    try {
      await commercialPdf(kind, { ...base, amount: 1000, total: 50000 }, `id-${kind}`, 2);
    } finally {
      PDFPage.prototype.drawText = origText;
    }
    const fullText = drawn.join(" ");
    for (const stampLine of COMPANY_STAMP_LINES) {
      assert.ok(!fullText.includes(stampLine), `${kind} não deve conter linha do carimbo: ${stampLine}`);
    }
    assert.ok(!fullText.includes("Insc. Est.:"), `${kind} não deve conter Insc. Est.:`);
  }
});

test("contrato e recibo desenham a placa informada na venda em vez de linha em branco ou Não informada", async () => {
  const captureText = async (kind: "contrato" | "recibo", plate: string) => {
    const drawn: string[] = [];
    const origText = PDFPage.prototype.drawText;
    PDFPage.prototype.drawText = function (text, options) {
      if (!text.startsWith("Contrato de compra e venda · Nº ")) {
        drawn.push(text);
      }
      return origText.call(this, text, options);
    };
    try {
      await commercialPdf(
        kind,
        {
          ...base,
          vehicle: "Chevrolet Onix",
          color: "Prata",
          chassis: "9BWZZZ377VT004251",
          renavam: "12345678901",
          plate,
          amount: kind === "recibo" ? 5000 : 65000,
          total: 65000,
          payment: kind === "recibo" ? "Sinal" : "À vista/PIX",
          payments: [{ method: kind === "recibo" ? "sinal" : "pix", amount: kind === "recibo" ? 5000 : 65000 }],
        },
        `id-placa-${kind}`,
        7,
      );
    } finally {
      PDFPage.prototype.drawText = origText;
    }
    return drawn;
  };

  const contractWithPlate = await captureText("contrato", "ABC1D23");
  assert.ok(contractWithPlate.includes("ABC1D23"), "contrato deve exibir placa ABC1D23");
  assert.ok(!contractWithPlate.includes("__________"), "contrato preenchido não deve desenhar placa em branco");

  const contractBlank = await captureText("contrato", "");
  assert.ok(contractBlank.includes("__________"), "contrato sem placa no snapshot mantém linha em branco");

  const receiptWithPlate = await captureText("recibo", "ABC1234");
  assert.ok(receiptWithPlate.includes("ABC1234"), "recibo deve exibir placa na tabela");
  assert.ok(receiptWithPlate.join(" ").includes("placa ABC1234"), "recibo deve exibir placa na declaração");
  assert.ok(!receiptWithPlate.includes("Não informada"), "recibo com placa não deve exibir Não informada");
});

test("observações da venda saem no contrato e no recibo sem metadados internos de vendedor/comissão ou sinal automático", async () => {
  const capture = async (kind: "contrato" | "recibo", conditions: string) => {
    const drawn: string[] = [];
    const origText = PDFPage.prototype.drawText;
    PDFPage.prototype.drawText = function (text, options) {
      if (!text.startsWith("Contrato de compra e venda · Nº ")) {
        drawn.push(text);
      }
      return origText.call(this, text, options);
    };
    try {
      await commercialPdf(
        kind,
        {
          ...base,
          plate: "ABC1D23",
          amount: kind === "recibo" ? 5000 : 65000,
          total: 65000,
          payment: kind === "recibo" ? "Sinal" : "À vista/PIX",
          payments: [{ method: kind === "recibo" ? "sinal" : "pix", amount: kind === "recibo" ? 5000 : 65000 }],
          conditions,
        },
        `id-obs-${kind}`,
        9,
      );
    } finally {
      PDFPage.prototype.drawText = origText;
    }
    return drawn.join(" ");
  };

  const dirtyNotes = [
    "Veículo será entregue com revisão feita e laudo aprovado.",
    "[vendedor: Vendedor Ficticio | comissao: 1200]",
    "Sinal recebido: R$ 5000.00 (incluído no total da venda).",
  ].join("\n");

  const contractText = await capture("contrato", dirtyNotes);
  assert.ok(contractText.includes("DAS CONDIÇÕES ADICIONAIS"));
  assert.ok(contractText.includes("Veículo será entregue com revisão feita e laudo aprovado."));
  assert.ok(!contractText.includes("[vendedor:"));
  assert.ok(!contractText.includes("comissao:"));
  assert.ok(!contractText.includes("incluído no total da venda"));

  const receiptText = await capture("recibo", dirtyNotes);
  assert.ok(receiptText.includes("Observações: Veículo será entregue com revisão feita e laudo aprovado."));
  assert.ok(!receiptText.includes("[vendedor:"));
  assert.ok(!receiptText.includes("comissao:"));
  assert.ok(!receiptText.includes("incluído no total da venda"));
});

test("data da venda escolhida aparece no contrato e no recibo sem deslocamento de fuso", async () => {
  const chosenDate = businessDay("2026-12-09").toISOString();
  for (const kind of ["contrato", "recibo"] as const) {
    const drawn: string[] = [];
    const origText = PDFPage.prototype.drawText;
    PDFPage.prototype.drawText = function (text, options) {
      if (!text.startsWith("Contrato de compra e venda · Nº ")) {
        drawn.push(text);
      }
      return origText.call(this, text, options);
    };
    try {
      await commercialPdf(
        kind,
        {
          ...base,
          plate: "ABC1D23",
          date: chosenDate,
          amount: kind === "recibo" ? 5000 : 67000,
          total: 67000,
          payment: kind === "recibo" ? "Sinal" : "À vista/PIX",
          payments: [{ method: kind === "recibo" ? "sinal" : "pix", amount: kind === "recibo" ? 5000 : 67000 }],
        },
        `id-data-${kind}`,
        11,
      );
    } finally {
      PDFPage.prototype.drawText = origText;
    }
    const text = drawn.join(" ");
    assert.ok(text.includes("Emitido em 09/12/2026"), `${kind} deve mostrar 09/12/2026 no cabeçalho`);
    assert.ok(!text.includes("às 12:00"), `${kind} não deve inventar horário 12:00 para data civil`);
    assert.ok(text.includes("9 de dezembro de 2026"), `${kind} deve mostrar 9 de dezembro de 2026 antes das assinaturas`);
    assert.ok(!text.includes("8 de dezembro de 2026"), `${kind} não pode deslocar para dia anterior por UTC`);
  }
});

test("contrato traz Cláusula 3 com ressalva de condições adicionais, § da Cláusula 2 genérico e numeração correta em todas as combinações", async () => {
  const captureContract = async (patch: Partial<DocumentSnapshot>) => {
    const drawn: string[] = [];
    const origText = PDFPage.prototype.drawText;
    PDFPage.prototype.drawText = function (text, options) {
      if (!text.startsWith("Contrato de compra e venda · Nº ")) {
        drawn.push(text);
      }
      return origText.call(this, text, options);
    };
    let pageCount = 0;
    try {
      const bytes = await commercialPdf(
        "contrato",
        {
          ...base,
          plate: "ABC1D23",
          amount: 67000,
          total: 67000,
          date: businessDay("2026-12-09").toISOString(),
          payment: "À vista/PIX (R$ 29.000,00) + Carta de crédito (R$ 38.000,00)",
          payments: [
            { method: "pix", amount: 29000 },
            {
              method: "carta_credito",
              amount: 38000,
              totalLetterAmount: 70000,
              administrator: "Banco Exemplo",
              expectedDate: "2026-12-14",
            },
          ],
          ...patch,
        },
        "id-clausulas",
        15,
      );
      pageCount = (await PDFDocument.load(bytes)).getPageCount();
    } finally {
      PDFPage.prototype.drawText = origText;
    }
    return { text: drawn.join(" "), pageCount };
  };

  // 1) Sem sinal e sem liberação/condições -> Cláusula 8ª Do foro; sem liberação antecipada
  const plain = await captureContract({ conditions: "", earlyRelease: undefined, signal: undefined });
  assert.ok(plain.text.includes("salvo se houver condições adicionais neste contrato"));
  assert.ok(plain.text.includes("§ 1º Em caso de pagamento complementar por financiamento, carta de crédito de consórcio"));
  assert.ok(!plain.text.includes("§ 2º"));
  assert.ok(!plain.text.includes("liberação e entrega antecipada"));
  assert.ok(!plain.text.includes("DAS CONDIÇÕES ADICIONAIS"));
  assert.ok(plain.text.includes("CLÁUSULA 8ª — DO FORO"));
  assert.ok(plain.pageCount <= 4, `número de páginas razoável (recebido ${plain.pageCount})`);

  // 2) Sem sinal + liberação antecipada (exemplo fictício do Lucas) + observação extra -> 8ª Condições, 9ª Foro
  const earlyWithObs = await captureContract({
    conditions: "Veículo entregue com chave reserva e manual.",
    earlyRelease: {
      releaseDate: "2026-12-09",
      paidAmount: 29000,
      remainingAmount: 38000,
      retainCrvUntilSettlement: true,
      fallbackDays: 5,
      creditLetter: {
        totalAmount: 70000,
        usedAmount: 38000,
        administrator: "Banco Exemplo",
        expectedDate: "2026-12-14",
      },
    },
  });
  assert.ok(earlyWithObs.text.includes("CLÁUSULA 8ª — DAS CONDIÇÕES ADICIONAIS"));
  assert.ok(earlyWithObs.text.includes("CLÁUSULA 9ª — DO FORO"));
  assert.ok(earlyWithObs.text.includes("entrega antecipada do veículo"));
  assert.ok(earlyWithObs.text.includes("09/12/2026"));
  assert.ok(earlyWithObs.text.includes("R$ 29.000,00"));
  assert.ok(earlyWithObs.text.includes("R$ 38.000,00"));
  assert.ok(earlyWithObs.text.includes("R$ 70.000,00"));
  assert.ok(earlyWithObs.text.includes("Banco Exemplo"));
  assert.ok(earlyWithObs.text.includes("14/12/2026"));
  assert.ok(earlyWithObs.text.includes("CRV/ATPV-e"));
  assert.ok(earlyWithObs.text.includes("prazo de 5 dias"));
  assert.ok(earlyWithObs.text.includes("Veículo entregue com chave reserva e manual."));
  assert.ok(earlyWithObs.pageCount <= 4, `páginas razoáveis com liberação antecipada (${earlyWithObs.pageCount})`);

  // 3) Com sinal e sem condições/liberação -> § 1º + § 2º, 8ª Desistência/sinal, 9ª Foro
  const withSignalOnly = await captureContract({
    signal: { amount: 5000, receiptId: "3" },
    conditions: "",
    earlyRelease: undefined,
  });
  assert.ok(withSignalOnly.text.includes("§ 1º O sinal tem natureza de garantia"));
  assert.ok(withSignalOnly.text.includes("§ 2º Em caso de pagamento complementar por financiamento, carta de crédito de consórcio"));
  assert.ok(withSignalOnly.text.includes("CLÁUSULA 8ª — DA DESISTÊNCIA E DO SINAL"));
  assert.ok(withSignalOnly.text.includes("CLÁUSULA 9ª — DO FORO"));
  assert.ok(!withSignalOnly.text.includes("CLÁUSULA 10ª"));

  // 4) Com sinal + liberação antecipada (sem prazo fixo em dias) -> 8ª Desistência/sinal, 9ª Condições, 10ª Foro
  const withSignalAndEarly = await captureContract({
    signal: { amount: 5000, receiptId: "3" },
    conditions: "",
    earlyRelease: {
      releaseDate: "2026-12-09",
      paidAmount: 29000,
      remainingAmount: 38000,
      retainCrvUntilSettlement: false,
    },
  });
  assert.ok(withSignalAndEarly.text.includes("CLÁUSULA 8ª — DA DESISTÊNCIA E DO SINAL"));
  assert.ok(withSignalAndEarly.text.includes("CLÁUSULA 9ª — DAS CONDIÇÕES ADICIONAIS"));
  assert.ok(withSignalAndEarly.text.includes("CLÁUSULA 10ª — DO FORO"));
  assert.ok(!withSignalAndEarly.text.includes("permanecerão retidos em poder da VENDEDORA"));
  assert.ok(withSignalAndEarly.text.includes("ajustar imediatamente outra forma de quitação"));
});
