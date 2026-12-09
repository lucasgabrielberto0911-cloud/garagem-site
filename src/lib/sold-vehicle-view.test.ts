import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  commercialDocumentKindLabel,
  daysInStockUntilSale,
  extractSalePaymentBreakdown,
  extractSaleSellerSummary,
  isSoldVehicleView,
  soldVehicleHeaderFacts,
  type SoldCommercialDoc,
} from "./sold-vehicle-view";

const readSrc = (path: string) =>
  readFileSync(join(process.cwd(), "src", path), "utf8");

test("isSoldVehicleView ativa quando status é vendido ou existe venda vinculada", () => {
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
});

test("daysInStockUntilSale calcula dias até a venda e nunca conta sem data de venda", () => {
  const created = new Date("2026-10-01T12:00:00Z");
  const sold = new Date("2026-10-16T12:00:00Z");
  assert.equal(daysInStockUntilSale(created, sold), 15);
  assert.equal(daysInStockUntilSale(sold, created), 0);
  assert.equal(daysInStockUntilSale(created, null), null);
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

test("extractSalePaymentBreakdown detalha pagamentos do snapshot do contrato ou usa Sale.paymentMethod", () => {
  const docs: SoldCommercialDoc[] = [
    {
      id: "doc-1",
      kind: "contrato",
      number: 12,
      date: "09/12/2026",
      saleId: "sale-1",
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
  const detailed = extractSalePaymentBreakdown(
    { id: "sale-1", paymentMethod: "Misto" },
    docs,
  );
  assert.equal(detailed.fromContract, true);
  assert.equal(detailed.lines.length, 4);
  assert.match(detailed.lines[0], /Sinal: R\$\s*2\.000,00 \(recibo nº 7\)/);
  assert.match(detailed.lines[1], /Financiamento: entrada R\$\s*8\.000,00 · financiado R\$\s*40\.000,00 · Santander · 48x/);
  assert.match(detailed.lines[2], /Troca: Fiat Uno 2015 · placa ODB4A12 · R\$\s*15\.000,00/);
  assert.match(detailed.lines[3], /À vista\/PIX: R\$\s*5\.000,00/);

  const fallback = extractSalePaymentBreakdown(
    { id: "sale-2", paymentMethod: "À vista (Pix/dinheiro)" },
    [],
  );
  assert.equal(fallback.fromContract, false);
  assert.equal(fallback.summary, "À vista (Pix/dinheiro)");
  assert.deepEqual(fallback.lines, []);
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

test("visão de carro vendido omite blocos de anúncio/reserva/simulação e exibe documentos em lista", () => {
  const viewSrc = readSrc("components/admin/SoldVehicleView.tsx");
  assert.match(viewSrc, /VENDIDO/);
  assert.match(viewSrc, /Vendido em/);
  assert.match(viewSrc, /Ficou .* no estoque/);
  assert.match(viewSrc, /Editar venda/);
  assert.match(viewSrc, /\/admin\/vendas\?venda=\$\{sale\.id\}/);
  assert.match(viewSrc, /Venda não registrada/);
  assert.match(viewSrc, /Registrar dados da venda/);
  assert.match(viewSrc, /Documentos da venda/);
  assert.match(viewSrc, /Abrir\/Imprimir/);
  assert.match(viewSrc, /\?inline/);
  assert.match(viewSrc, /Baixar/);
  assert.match(viewSrc, /Gerar nova versão do contrato/);
  assert.match(viewSrc, /mode:\s*"sold"/);

  assert.doesNotMatch(viewSrc, /No estoque há/);
  assert.doesNotMatch(viewSrc, /Sugestão de preço/);
  assert.doesNotMatch(viewSrc, /Reserva com sinal/);
  assert.doesNotMatch(viewSrc, /Histórico de simulações/);
  assert.doesNotMatch(viewSrc, /Iniciar venda/);

  const pageSrc = readSrc("app/admin/veiculos/[id]/page.tsx");
  assert.match(pageSrc, /isSoldVehicleView\(vehicle\)/);
  assert.match(pageSrc, /<SoldVehicleView/);
});
