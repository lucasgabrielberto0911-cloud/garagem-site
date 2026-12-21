import { test as base, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
const localDatabase =
  process.env.E2E_TEST === "1" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) &&
  ["/ci", "/garagem_e2e"].includes(database.pathname);

const db = new PrismaClient();

type SaleFixture = { vehicleId: string; customerId: string; adminId: string };

const test = base.extend<{ saleData: SaleFixture }>({
  saleData: async ({ page, context, baseURL }, run) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `carta-credito-${suffix}@local.test`;
    const password = "carta-credito-local-123";
    const admin = await db.admin.create({
      data: {
        name: "Teste Carta de Crédito",
        email,
        passwordHash: await bcrypt.hash(password, 4),
      },
    });
    const customer = await db.customer.create({
      data: {
        name: `Comprador Carta ${suffix}`,
        cpf: "52998224725",
        phone: `279${randomInt(10000000, 99999999)}`,
        address: "Av. Central, 200, Linhares/ES",
      },
    });
    const vehicle = await db.vehicle.create({
      data: {
        brand: "Chevrolet",
        model: `Onix Premier ${suffix}`,
        year: 2023,
        yearModel: 2024,
        km: 18500,
        price: 80000,
        fuel: "Flex",
        transmission: "Automático",
        plate: "ABC1D23",
      },
    });
    try {
      await page.route("**/fotos/**", (route) =>
        route.fulfill({
          path: "public/branding/placeholder-car.png",
          contentType: "image/png",
        }),
      );
      await page.route("**/*.supabase.co/storage/**", (route) => route.abort());
      await page.setExtraHTTPHeaders({
        "X-Forwarded-For": `198.19.${randomInt(256)}.${randomInt(1, 255)}`,
      });
      const login = await page.request.post("/api/auth/login", {
        data: { email, password },
      });
      expect(login.ok()).toBeTruthy();
      const cookie = login.headers()["set-cookie"].split(";")[0];
      await context.addCookies([
        {
          name: "session",
          value: cookie.slice("session=".length),
          url: baseURL!,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
      await page.goto(
        `/admin/vendas/nova?veiculo=${vehicle.id}&cliente=${customer.id}`,
      );
      await run({ vehicleId: vehicle.id, customerId: customer.id, adminId: admin.id });
    } finally {
      await db.sale.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.commercialDocument.deleteMany({
        where: { vehicleId: vehicle.id },
      });
      await db.vehicleReservation.deleteMany({
        where: { vehicleId: vehicle.id },
      });
      await db.vehicle.delete({ where: { id: vehicle.id } });
      await db.customer.delete({ where: { id: customer.id } });
      await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await db.adminDraft.deleteMany({ where: { adminId: admin.id } });
      await db.admin.delete({ where: { id: admin.id } });
    }
  },
});

test.skip(!localDatabase, "Requer banco local dedicado e E2E_TEST=1.");
test.afterAll(async () => {
  await db.$disconnect();
});

async function advance(page: Page, heading: string) {
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: heading, exact: true }),
  ).toBeVisible();
}

test("venda com PIX + Carta de crédito, condições na etapa Pagamento, ficha do vendido e reemissão", async ({
  page,
  saleData,
}) => {
  test.setTimeout(120_000);
  await advance(page, "Pagamento");

  await page.getByRole("button", { name: "+ À vista/PIX", exact: true }).click();
  const pixCard = page.locator('[data-sale-payment="pix"]');
  await pixCard.getByLabel("Valor", { exact: true }).fill("29.000,00");
  await pixCard.getByLabel("Valor", { exact: true }).blur();

  await page
    .getByRole("button", { name: "+ Carta de crédito", exact: true })
    .click();
  const cartaCard = page.locator('[data-sale-payment="carta_credito"]');
  await cartaCard
    .getByRole("button", { name: /Usar o restante/ })
    .click();
  await expect(cartaCard.getByLabel("Valor", { exact: true })).toHaveValue(
    "51.000,00",
  );
  await cartaCard
    .getByLabel("Administradora", { exact: true })
    .fill("Porto Seguro Consórcios");
  await cartaCard
    .getByLabel("Data prevista de liberação", { exact: true })
    .fill("2026-12-24");

  await page
    .getByLabel("Condições da negociação", { exact: true })
    .fill("Saldo via carta de crédito contemplada em até 14 dias.");

  await advance(page, "Revisar e gerar contrato");
  await expect(
    page.getByText(
      "Carta de crédito: R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Saldo via carta de crédito contemplada em até 14 dias."),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Rascunho guardado" }),
  ).toBeVisible();

  // Recarrega na revisão e confirma que rascunho preservou etapa, carta de crédito e condições.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Revisar e gerar contrato", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Carta de crédito: R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Saldo via carta de crédito contemplada em até 14 dias."),
  ).toBeVisible();

  // Link "Editar condições" volta para a etapa Pagamento com foco no textarea.
  await page
    .getByRole("button", { name: "Editar condições", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Pagamento", exact: true }),
  ).toBeVisible();
  const conditionsField = page.getByLabel("Condições da negociação", {
    exact: true,
  });
  await expect(conditionsField).toBeFocused();
  expect(
    await page.evaluate(
      () => document.activeElement?.getAttribute("data-sale-field") ?? null,
    ),
  ).toBe("conditions");
  await conditionsField.fill(
    "Saldo via carta de crédito contemplada em até 14 dias. Tapetes inclusos.",
  );

  await advance(page, "Revisar e gerar contrato");
  await expect(
    page.getByText(
      "Saldo via carta de crédito contemplada em até 14 dias. Tapetes inclusos.",
    ),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Gerar contrato e registrar venda" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Venda registrada", exact: true }),
  ).toBeVisible();

  const contract = await db.commercialDocument.findFirstOrThrow({
    where: { vehicleId: saleData.vehicleId, kind: "contrato" },
  });
  expect(contract.snapshot).toMatchObject({
    total: 80000,
    conditions:
      "Saldo via carta de crédito contemplada em até 14 dias. Tapetes inclusos.",
    payments: [
      { method: "pix", amount: 29000 },
      {
        method: "carta_credito",
        amount: 51000,
        administrator: "Porto Seguro Consórcios",
        expectedDate: "2026-12-24",
      },
    ],
  });

  const pdfResponse = await page.request.get(
    `/api/admin/documentos/${contract.id}`,
  );
  expect(pdfResponse.status()).toBe(200);
  expect(pdfResponse.headers()["content-type"]).toBe("application/pdf");
  expect(
    (await PDFDocument.load(await pdfResponse.body())).getPageCount(),
  ).toBeGreaterThanOrEqual(2);

  // Ficha do carro vendido mostra a frase completa da carta de crédito.
  await page.getByRole("link", { name: "Ver carro vendido", exact: true }).click();
  await expect(page.getByTestId("sold-vehicle-view")).toBeVisible();
  await expect(
    page.getByText(
      "Carta de crédito: R$ 51.000,00 mediante carta de crédito de consórcio contemplada, administradora Porto Seguro Consórcios, liberação prevista em 24/12/2026",
    ),
  ).toBeVisible();

  // Reemissão pré-preenche os dados da carta de crédito e permite emitir nova versão.
  await page
    .getByRole("link", { name: "Gerar nova versão do contrato", exact: true })
    .click();
  const reissue = page.locator("details#contrato");
  await expect(reissue).toHaveAttribute("open", "");
  await expect(
    reissue.locator('input[name="legacyPaymentMethod"][value="carta_credito"]'),
  ).toBeChecked();
  await expect(reissue.getByLabel("Valor · Carta de crédito")).toHaveValue(
    "51.000,00",
  );
  await expect(
    reissue.getByLabel("Administradora da carta de crédito"),
  ).toHaveValue("Porto Seguro Consórcios");
  await expect(reissue.getByLabel("Data prevista de liberação")).toHaveValue(
    "2026-12-24",
  );
  await expect(reissue.getByLabel("Condições adicionais")).toHaveValue(
    "Saldo via carta de crédito contemplada em até 14 dias. Tapetes inclusos.",
  );

  await reissue.getByLabel("Data prevista de liberação").fill("2026-12-30");
  await reissue
    .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
    .click();
  await expect
    .poll(() =>
      db.commercialDocument.count({
        where: { vehicleId: saleData.vehicleId, kind: "contrato" },
      }),
    )
    .toBe(2);
  const latest = await db.commercialDocument.findFirstOrThrow({
    where: { vehicleId: saleData.vehicleId, kind: "contrato" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  expect(latest.snapshot).toMatchObject({
    payments: [
      { method: "pix", amount: 29000 },
      {
        method: "carta_credito",
        amount: 51000,
        administrator: "Porto Seguro Consórcios",
        expectedDate: "2026-12-30",
      },
    ],
  });
});

test("venda com Financiamento (banco, parcelas e valor da parcela), ficha do vendido e reemissão", async ({
  page,
  saleData,
}) => {
  test.setTimeout(120_000);
  await advance(page, "Pagamento");

  await page
    .getByRole("button", { name: "+ Financiamento", exact: true })
    .click();
  const finCard = page.locator('[data-sale-payment="financiamento"]');
  await finCard.getByLabel("Banco", { exact: true }).fill("BV Financeira");
  await finCard.getByLabel("Entrada adicional", { exact: true }).fill("10.000,00");
  await finCard.getByLabel("Entrada adicional", { exact: true }).blur();
  await finCard.getByRole("button", { name: /Usar o restante/ }).click();
  await expect(
    finCard.getByLabel("Valor financiado", { exact: true }),
  ).toHaveValue("70.000,00");
  await finCard.getByLabel("Número de parcelas", { exact: true }).fill("48");
  await finCard
    .getByLabel("Valor da parcela", { exact: true })
    .fill("1.890,50");
  await finCard.getByLabel("Valor da parcela", { exact: true }).blur();

  await advance(page, "Revisar e gerar contrato");
  await expect(page.getByText(/BV Financeira/)).toBeVisible();
  await expect(page.getByText(/48x de R\$\s*1\.890,50/)).toBeVisible();
  await expect(page.getByText("Sem condições adicionais")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Editar condições", exact: true }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Gerar contrato e registrar venda" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Venda registrada", exact: true }),
  ).toBeVisible();

  const contract = await db.commercialDocument.findFirstOrThrow({
    where: { vehicleId: saleData.vehicleId, kind: "contrato" },
  });
  expect(contract.snapshot).toMatchObject({
    total: 80000,
    payments: [
      {
        method: "financiamento",
        amount: 70000,
        downPayment: 10000,
        bank: "BV Financeira",
        installments: 48,
        installmentAmount: 1890.5,
      },
    ],
  });

  await page.getByRole("link", { name: "Ver carro vendido", exact: true }).click();
  await expect(page.getByTestId("sold-vehicle-view")).toBeVisible();
  await expect(
    page.getByText(/BV Financeira · 48x de R\$\s*1\.890,50/),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "Gerar nova versão do contrato", exact: true })
    .click();
  const reissue = page.locator("details#contrato");
  await expect(reissue).toHaveAttribute("open", "");
  await expect(
    reissue.locator('input[name="legacyPaymentMethod"][value="financiamento"]'),
  ).toBeChecked();
  await expect(reissue.getByLabel("Banco do financiamento")).toHaveValue(
    "BV Financeira",
  );
  await expect(reissue.getByLabel("Valor · Financiamento")).toHaveValue(
    "70.000,00",
  );
  await expect(reissue.getByLabel("Entrada do financiamento (R$)")).toHaveValue(
    "10.000,00",
  );
  await expect(reissue.getByLabel("Parcelas do financiamento")).toHaveValue(
    "48",
  );
  await expect(reissue.getByLabel("Valor da parcela (R$)")).toHaveValue(
    "1.890,50",
  );

  // Reemissão não permite apagar banco, número de parcelas nem valor da parcela quando o contrato anterior os tinha.
  await reissue.getByLabel("Banco do financiamento").fill("");
  await reissue
    .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
    .click();
  await expect(reissue.getByRole("status")).toContainText(/banco/i);
  expect(
    await db.commercialDocument.count({
      where: { vehicleId: saleData.vehicleId, kind: "contrato" },
    }),
  ).toBe(1);

  await reissue.getByLabel("Banco do financiamento").fill("BV Financeira");
  await reissue.getByLabel("Valor da parcela (R$)").fill("");
  await reissue
    .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
    .click();
  await expect(reissue.getByRole("status")).toContainText(/parcela/i);
  expect(
    await db.commercialDocument.count({
      where: { vehicleId: saleData.vehicleId, kind: "contrato" },
    }),
  ).toBe(1);

  await reissue.getByLabel("Valor da parcela (R$)").fill("1.920,00");
  await reissue.getByLabel("Parcelas do financiamento").fill("");
  await reissue
    .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
    .click();
  await expect(reissue.getByRole("status")).toContainText(/parcelas/i);
  expect(
    await db.commercialDocument.count({
      where: { vehicleId: saleData.vehicleId, kind: "contrato" },
    }),
  ).toBe(1);

  // Restaurando banco, parcelas e valor da parcela, a nova versão é emitida com sucesso.
  await reissue.getByLabel("Parcelas do financiamento").fill("48");
  await reissue
    .getByRole("button", { name: "Emitir nova versão do contrato", exact: true })
    .click();
  await expect
    .poll(() =>
      db.commercialDocument.count({
        where: { vehicleId: saleData.vehicleId, kind: "contrato" },
      }),
    )
    .toBe(2);
});

test("rascunho legado na Revisão volta para Pagamento com foco no campo pendente e Condições liga dica + contador no aria-describedby", async ({
  page,
  saleData,
}) => {
  test.setTimeout(90_000);
  await db.adminDraft.upsert({
    where: {
      adminId_key: {
        adminId: saleData.adminId,
        key: `sale:${saleData.vehicleId}:${saleData.customerId}`,
      },
    },
    create: {
      adminId: saleData.adminId,
      key: `sale:${saleData.vehicleId}:${saleData.customerId}`,
      expiresAt: new Date(Date.now() + 86_400_000),
      payload: {
        fields: {
          vehicleId: saleData.vehicleId,
          customerId: saleData.customerId,
          stage: 2,
          total: "80.000,00",
          seller: "",
          commission: "",
          signal: false,
          includeProposal: false,
          conditions: "",
          payments: [
            { method: "financiamento", amount: 80000, installments: 48 },
          ],
        },
      },
    },
    update: {
      expiresAt: new Date(Date.now() + 86_400_000),
      payload: {
        fields: {
          vehicleId: saleData.vehicleId,
          customerId: saleData.customerId,
          stage: 2,
          total: "80.000,00",
          seller: "",
          commission: "",
          signal: false,
          includeProposal: false,
          conditions: "",
          payments: [
            { method: "financiamento", amount: 80000, installments: 48 },
          ],
        },
      },
    },
  });

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Revisar e gerar contrato", exact: true }),
  ).toBeVisible();

  // Ao tentar gerar contrato na Revisão com rascunho legado sem banco/parcela, volta para Pagamento e foca Banco.
  await page
    .getByRole("button", { name: "Gerar contrato e registrar venda" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Pagamento", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: /banco/i }),
  ).toBeVisible();
  const finCard = page.locator('[data-sale-payment="financiamento"]');
  await expect(finCard.getByLabel("Banco", { exact: true })).toBeFocused();

  // Condições da negociação avisa para não digitar CPF/RG/telefone/endereço e vincula dica + contador em aria-describedby.
  const conditionsField = page.getByLabel("Condições da negociação", {
    exact: true,
  });
  const describedBy = await conditionsField.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const ids = (describedBy ?? "").trim().split(/\s+/);
  expect(ids.length).toBe(2);
  await expect(page.locator(`[id="${ids[0]}"]`)).toContainText(
    /Não digite CPF, RG, telefone ou endereço/i,
  );
  await expect(page.locator(`[id="${ids[1]}"]`)).toHaveText("0/3000");

  // Cartão sem parcelas na etapa Pagamento foca o campo Parcelas (document.activeElement).
  await page.getByRole("button", { name: "✓ Financiamento", exact: true }).click();
  await page.getByRole("button", { name: "+ Cartão", exact: true }).click();
  const cardSection = page.locator('[data-sale-payment="cartao"]');
  await cardSection.getByLabel("Valor", { exact: true }).fill("80.000,00");
  await cardSection.getByLabel("Valor", { exact: true }).blur();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /parcelas/i }),
  ).toBeVisible();
  const cardInstallments = cardSection.getByLabel("Parcelas", { exact: true });
  await expect(cardInstallments).toBeFocused();
  expect(
    await page.evaluate(() => {
      const el = document.activeElement;
      return {
        tag: el?.tagName ?? null,
        payment: el?.closest("[data-sale-payment]")?.getAttribute("data-sale-payment") ?? null,
        label: el?.closest("label")?.textContent?.trim() ?? null,
      };
    }),
  ).toEqual({ tag: "INPUT", payment: "cartao", label: "Parcelas" });
});

test("carta de crédito sem administradora voltando da Revisão foca Administradora em document.activeElement", async ({
  page,
  saleData,
}) => {
  test.setTimeout(90_000);
  await db.adminDraft.upsert({
    where: {
      adminId_key: {
        adminId: saleData.adminId,
        key: `sale:${saleData.vehicleId}:${saleData.customerId}`,
      },
    },
    create: {
      adminId: saleData.adminId,
      key: `sale:${saleData.vehicleId}:${saleData.customerId}`,
      expiresAt: new Date(Date.now() + 86_400_000),
      payload: {
        fields: {
          vehicleId: saleData.vehicleId,
          customerId: saleData.customerId,
          stage: 2,
          total: "80.000,00",
          seller: "",
          commission: "",
          signal: false,
          includeProposal: false,
          conditions: "",
          payments: [
            { method: "carta_credito", amount: 80000 },
          ],
        },
      },
    },
    update: {
      expiresAt: new Date(Date.now() + 86_400_000),
      payload: {
        fields: {
          vehicleId: saleData.vehicleId,
          customerId: saleData.customerId,
          stage: 2,
          total: "80.000,00",
          seller: "",
          commission: "",
          signal: false,
          includeProposal: false,
          conditions: "",
          payments: [
            { method: "carta_credito", amount: 80000 },
          ],
        },
      },
    },
  });

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Revisar e gerar contrato", exact: true }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Gerar contrato e registrar venda" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Pagamento", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: /administradora/i }),
  ).toBeVisible();
  const cartaCard = page.locator('[data-sale-payment="carta_credito"]');
  await expect(
    cartaCard.getByLabel("Administradora", { exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(() => {
      const el = document.activeElement;
      return {
        tag: el?.tagName ?? null,
        payment: el?.closest("[data-sale-payment]")?.getAttribute("data-sale-payment") ?? null,
        label: el?.closest("label")?.textContent?.trim() ?? null,
      };
    }),
  ).toEqual({
    tag: "INPUT",
    payment: "carta_credito",
    label: "Administradora",
  });
});
