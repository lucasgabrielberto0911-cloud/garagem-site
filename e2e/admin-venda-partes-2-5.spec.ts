import { test as base, expect } from "@playwright/test";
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

/** Calcula data civil (AAAA-MM-DD) deslocada em dias em relação a hoje em America/Sao_Paulo. */
function spCivilDateOffset(daysOffset: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")!.value);
  const m = Number(parts.find((p) => p.type === "month")!.value);
  const d = Number(parts.find((p) => p.type === "day")!.value);
  const shifted = new Date(Date.UTC(y, m - 1, d + daysOffset));
  return shifted.toISOString().slice(0, 10);
}

type Fixture = {
  adminId: string;
  customerId: string;
  vehicleId: string;
  vehicleModel: string;
};

const test = base.extend<{ fx: Fixture }>({
  fx: async ({ page, context, baseURL }, run) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `venda-p25-${suffix}@local.test`;
    const password = "venda-p25-local-123";
    const admin = await db.admin.create({
      data: {
        name: "Teste Partes 2-5",
        email,
        passwordHash: await bcrypt.hash(password, 4),
      },
    });
    const customer = await db.customer.create({
      data: {
        name: `Cliente Ficticio ${suffix}`,
        cpf: "52998224725",
        rg: "12345678",
        phone: `279${randomInt(10000000, 99999999)}`,
        address: "Rua Exemplo, 100, Linhares/ES",
      },
    });
    const vehicleModel = `HR-V Exemplo ${suffix}`;
    const vehicle = await db.vehicle.create({
      data: {
        brand: "Honda",
        model: vehicleModel,
        version: "EXL 1.8",
        year: 2021,
        yearModel: 2021,
        km: 48500,
        price: 67000,
        fuel: "Flex",
        transmission: "Automático",
        color: "Prata",
        plate: "ABC1D23",
      },
    });

    await page.route("**/*.supabase.co/storage/**", (route) => route.abort());
    await page.setExtraHTTPHeaders({
      "X-Forwarded-For": `198.18.${randomInt(256)}.${randomInt(1, 255)}`,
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

    try {
      await run({
        adminId: admin.id,
        customerId: customer.id,
        vehicleId: vehicle.id,
        vehicleModel,
      });
    } finally {
      await db.commercialDocument.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.afterSaleTask.deleteMany({ where: { sale: { vehicleId: vehicle.id } } });
      await db.sale.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.vehicleReservation.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.vehicle.deleteMany({ where: { id: vehicle.id } });
      await db.customer.deleteMany({ where: { id: customer.id } });
      await db.adminDraft.deleteMany({ where: { adminId: admin.id } });
      await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await db.admin.deleteMany({ where: { id: admin.id } });
    }
  },
});

test.afterAll(async () => {
  await db.$disconnect();
});

test.describe("partes 2-5: criação com data/observações/liberação antecipada e edição completa", () => {
  test.skip(!localDatabase, "Exige banco local de e2e (E2E_TEST=1).");

  test("cria venda com data passada, observações, carta total + liberação antecipada e edita pagamento dividido mantendo histórico", async ({
    page,
    fx,
  }, testInfo) => {
    test.setTimeout(90_000);
    const pastSaleDate = spCivilDateOffset(-3);
    const futureSaleDate = spCivilDateOffset(30);
    const expectedLetterDate = spCivilDateOffset(5);

    // 1. Criação da venda (/admin/vendas/nova) com veículo e cliente pré-selecionados
    await page.goto(
      `/admin/vendas/nova?veiculo=${fx.vehicleId}&cliente=${fx.customerId}`,
    );
    await expect(
      page.getByRole("heading", { level: 2, name: "Carro e comprador" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Continuar" }).click();

    // Etapa 2: Pagamento dividido (PIX 29.000 + Carta de crédito 38.000 de carta total 70.000) + liberação antecipada + observações
    await expect(
      page.getByRole("heading", { level: 2, name: "Pagamento" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "+ À vista/PIX" }).click();
    const pixBox = page.locator('[data-sale-payment="pix"]');
    await pixBox.getByLabel("Valor").fill("29000");

    await page.getByRole("button", { name: "+ Carta de crédito" }).click();
    const cartaBox = page.locator('[data-sale-payment="carta_credito"]');
    await cartaBox.getByLabel("Valor", { exact: true }).fill("38000");
    await cartaBox.getByLabel("Valor total da carta (opcional)").fill("70000");
    await cartaBox.getByLabel("Administradora").fill("Banco Exemplo");
    await cartaBox.getByLabel("Data prevista de liberação").fill(expectedLetterDate);

    await expect(page.getByText(/fechou/i)).toBeVisible();

    // Liberação antecipada do veículo
    const earlyBox = page.locator('[data-sale-section="early-release"]');
    await earlyBox.locator('[data-sale-field="earlyReleaseEnabled"]').check();
    await earlyBox.locator('[data-sale-field="earlyReleaseDate"]').fill(pastSaleDate);
    await expect(earlyBox.getByTestId("early-release-remaining")).toContainText("38.000,00");
    await earlyBox.locator('[data-sale-field="earlyReleaseFallbackDays"]').fill("5");

    // Observações da negociação
    await page
      .locator('[data-sale-field="conditions"]')
      .fill("Veículo entregue com manual e chave reserva.");

    await page.getByRole("button", { name: "Continuar" }).click();

    // Etapa 3: Revisão — bloqueia data futura e aceita data passada relativa a hoje
    await expect(
      page.getByRole("heading", { level: 2, name: "Revisar e gerar contrato" }),
    ).toBeVisible();

    const saleDateInput = page.locator('[data-sale-field="saleDate"]');
    await saleDateInput.fill(futureSaleDate);
    await page
      .getByRole("button", { name: "Gerar contrato e registrar venda" })
      .click();
    await expect(page.locator('p[role="alert"]')).toContainText(/não pode ser futura/i);

    await saleDateInput.fill(pastSaleDate);
    await page.locator("[data-sale-seller-details] summary").click();
    await page.getByLabel("Responsável comercial").fill("Vendedor Ficticio");
    await page.getByLabel("Comissão (R$)").fill("1200");

    await page
      .getByRole("button", { name: "Gerar contrato e registrar venda" })
      .click();

    await expect(
      page.getByRole("heading", { level: 1, name: "Venda registrada" }),
    ).toBeVisible({ timeout: 20_000 });

    // Confere banco e PDF do contrato v1
    const createdSale = await db.sale.findUnique({
      where: { vehicleId: fx.vehicleId },
    });
    expect(createdSale).not.toBeNull();
    expect(createdSale!.saleDate.toISOString().slice(0, 10)).toBe(pastSaleDate);
    expect(createdSale!.notes ?? "").toContain("Veículo entregue com manual e chave reserva.");
    expect(createdSale!.notes ?? "").toContain("[vendedor: Vendedor Ficticio | comissao: 1200]");

    const contractsV1 = await db.commercialDocument.findMany({
      where: { vehicleId: fx.vehicleId, kind: "contrato" },
      orderBy: { createdAt: "asc" },
    });
    expect(contractsV1).toHaveLength(1);
    const snapV1 = contractsV1[0].snapshot as Record<string, unknown>;
    expect(snapV1.conditions).toBe("Veículo entregue com manual e chave reserva.");
    expect(String(snapV1.date)).toContain(pastSaleDate);
    expect(snapV1.earlyRelease).toMatchObject({
      releaseDate: pastSaleDate,
      paidAmount: 29000,
      remainingAmount: 38000,
      retainCrvUntilSettlement: true,
      fallbackDays: 5,
    });

    const pdfResp = await page.request.get(`/api/admin/documentos/${contractsV1[0].id}`);
    expect(pdfResp.status()).toBe(200);
    const pdfDoc = await PDFDocument.load(await pdfResp.body());
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(pdfDoc.getPageCount()).toBeLessThanOrEqual(4);

    // 2. Edição completa da venda (/admin/vendas)
    await page.goto(`/admin/vendas?venda=${createdSale!.id}`);
    await expect(
      page.getByRole("heading", { level: 2, name: "Editar venda" }),
    ).toBeVisible();

    const editor = page.getByTestId("sale-payment-editor");
    await expect(editor).toBeVisible();
    await expect(editor.locator('[data-sale-payment="pix"]')).toBeVisible();
    await expect(editor.locator('[data-sale-payment="carta_credito"]')).toBeVisible();
    await expect(editor.getByText(/fechou/i)).toBeVisible();

    // Observações unificadas sem duplicação e sem tag de vendedor
    const notesTextarea = page.locator('textarea[name="notes"]');
    await expect(notesTextarea).toHaveValue("Veículo entregue com manual e chave reserva.");

    // Captura print da tela "Editar venda" apenas quando solicitado via env (padrão em test-results)
    if (
      (process.env.CAPTURE_EDIT_SCREENSHOT === "1" || process.env.EDIT_SCREENSHOT_PATH) &&
      testInfo.project.name === "desktop"
    ) {
      await page.screenshot({
        path: process.env.EDIT_SCREENSHOT_PATH || testInfo.outputPath("editar-venda.png"),
        fullPage: true,
      });
    }

    // Edita pagamento dividido (PIX 30.000 + Carta 37.000) e observações
    await editor.locator('[data-sale-payment="pix"]').getByLabel("Valor").fill("30000");
    await editor
      .locator('[data-sale-payment="carta_credito"]')
      .getByLabel("Valor", { exact: true })
      .fill("37000");
    await editor
      .locator('[data-sale-payment="carta_credito"]')
      .getByLabel("Valor", { exact: true })
      .blur();
    await page
      .locator('[data-sale-section="early-release"] [data-sale-field="earlyReleasePaid"]')
      .fill("30000");
    await notesTextarea.fill("Revisão concluída e tapetes novos inclusos.");

    await page.getByRole("button", { name: "Salvar alterações" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Salvar venda?" });
    await expect(saveDialog).toBeVisible();
    await saveDialog.getByRole("button", { name: "Salvar venda" }).click();
    await expect(saveDialog).toBeHidden();
    await expect(
      page.getByRole("heading", { level: 2, name: "Editar venda" }),
    ).toBeHidden({ timeout: 15_000 });

    // Confirma que uma 2ª versão do contrato foi criada preservando a 1ª intacta
    const contractsV2 = await db.commercialDocument.findMany({
      where: { vehicleId: fx.vehicleId, kind: "contrato" },
      orderBy: { createdAt: "asc" },
    });
    expect(contractsV2).toHaveLength(2);
    expect((contractsV2[0].snapshot as Record<string, unknown>).conditions).toBe(
      "Veículo entregue com manual e chave reserva.",
    );
    const snapV2 = contractsV2[1].snapshot as Record<string, unknown>;
    expect(snapV2.conditions).toBe("Revisão concluída e tapetes novos inclusos.");
    expect(snapV2.payment).toContain("30.000,00");
    expect(snapV2.payment).toContain("37.000,00");
  });
});
