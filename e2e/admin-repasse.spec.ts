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

function randomValidCpf(): string {
  const digits = Array.from({ length: 9 }, () => randomInt(0, 10));
  if (digits.every((d) => d === digits[0])) digits[8] = (digits[8] + 1) % 10;
  const calc = (base: number[]) => {
    const sum = base.reduce((acc, d, i) => acc + d * (base.length + 1 - i), 0);
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };
  const d1 = calc(digits);
  const d2 = calc([...digits, d1]);
  return [...digits, d1, d2].join("");
}

type RepasseFixture = {
  adminId: string;
  customerId: string;
  customerName: string;
  customerCpf: string;
  suffix: string;
  createdVehicleIds: string[];
  createdPromissoryIds: string[];
};

const test = base.extend<{ repasseData: RepasseFixture }>({
  repasseData: async ({ page, context, baseURL }, run) => {
    const suffix = randomUUID().slice(0, 8);
    const email = `repasse-e2e-${suffix}@local.test`;
    const password = "repasse-e2e-local-123";
    const admin = await db.admin.create({
      data: {
        name: "Teste Repasse Admin",
        email,
        passwordHash: await bcrypt.hash(password, 4),
      },
    });
    const customerName = `Comprador Repasse ${suffix}`;
    const customerCpf = randomValidCpf();
    const customer = await db.customer.create({
      data: {
        name: customerName,
        cpf: customerCpf,
        rg: "1234567 ES",
        phone: `279${randomInt(10000000, 99999999)}`,
        address: "Rua Fictícia de Repasse, 250, Linhares/ES",
      },
    });

    const createdVehicleIds: string[] = [];
    const createdPromissoryIds: string[] = [];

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
      expect(login.status(), "login do admin de teste falhou").toBe(200);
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

      await run({
        adminId: admin.id,
        customerId: customer.id,
        customerName,
        customerCpf,
        suffix,
        createdVehicleIds,
        createdPromissoryIds,
      });
    } finally {
      if (createdPromissoryIds.length > 0) {
        await db.promissoryNote.deleteMany({
          where: { id: { in: createdPromissoryIds } },
        });
      }
      const salesByCustomer = await db.sale.findMany({
        where: { customerId: customer.id },
        select: { id: true, vehicleId: true },
      });
      const allVehicleIds = [
        ...new Set([
          ...createdVehicleIds,
          ...salesByCustomer.map((s) => s.vehicleId),
        ]),
      ];
      if (allVehicleIds.length > 0) {
        await db.commercialDocument.deleteMany({
          where: { vehicleId: { in: allVehicleIds } },
        });
        await db.sale.deleteMany({
          where: { vehicleId: { in: allVehicleIds } },
        });
        await db.vehicle.deleteMany({
          where: { id: { in: allVehicleIds } },
        });
      }
      await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await db.customer.deleteMany({ where: { id: customer.id } });
      await db.admin.deleteMany({ where: { id: admin.id } });
    }
  },
});

test.describe("Aba Repasse no admin e isolamento público total", () => {
  test.skip(!localDatabase, "Requer banco local de e2e (E2E_TEST=1).");

  test("cadastra repasse com pagamento dividido, gera contrato/recibo, reemite versão e bloqueia todas as rotas públicas", async ({
    page,
    repasseData,
  }) => {
    const modelName = `GolRepasse${repasseData.suffix}`;
    const plate = "RPV4E56";

    // 1. Acessa /admin e abre a aba Repasse pelo menu
    await page.goto("/admin/repasse");
    await expect(page.getByRole("heading", { name: "Repasse", exact: true })).toBeVisible();
    await expect(page.getByText(/sem garantia \(garantia zero\)/i)).toBeVisible();

    // 2. Abre o formulário de novo repasse e valida trava de CNPJ para lojista
    await page.getByTestId("new-repasse-btn").click();
    const form = page.getByTestId("repasse-form");
    await expect(form).toBeVisible();
    await expect(form).toContainText(/Garantia zero: sem garantia de nenhuma natureza/i);
    await expect(form).not.toContainText(/garantia legal|garantia contratual|irrenunci/i);

    // Preenche veículo de repasse
    await form.locator('input[name="repasseBrand"]').fill("Volkswagen");
    await form.locator('input[name="repasseModel"]').fill(modelName);
    await form.locator('input[name="repasseVersion"]').fill("1.6 MSI Repasse");
    await form.locator('input[name="repasseYear"]').fill("2017");
    await form.locator('input[name="repasseYearModel"]').fill("2018");
    await form.locator('input[name="repasseColor"]').fill("Prata");
    await form.locator('input[name="repasseKm"]').fill("134200");
    await form.locator('input[name="repassePlate"]').fill(plate);
    await form.locator('input[name="repasseRenavam"]').fill("01234567890");
    await form.locator('input[name="repasseChassis"]').fill("9BWAA05U5JT000456");
    await form
      .locator('textarea[name="repasseConditionNotes"]')
      .fill(
        "Para-choque traseiro com risco leve, pneus dianteiros meia-vida e revisão periódica por conta do comprador.",
      );

    // Seleciona cliente cadastrado existente (desmarca "Cadastrar cliente novo")
    await form.getByLabel("Cadastrar cliente novo neste repasse").uncheck();
    const customerSearch = form.getByPlaceholder("Digite nome, telefone ou CPF/CNPJ");
    await customerSearch.click();
    await customerSearch.fill(repasseData.customerName);
    await page.getByRole("option", { name: new RegExp(repasseData.customerName) }).click();

    // Valor e pagamento dividido: Sinal (3.000) + PIX (15.000) + Cartão 4x (7.000) = 25.000
    await form.locator('input[name="repasseTotal"]').fill("25000,00");

    // Ativa Sinal e Cartão no SalePaymentEditor (PIX já vem selecionado)
    const paymentEditor = form.getByTestId("sale-payment-editor");
    await paymentEditor.getByRole("button", { name: "Houve sinal" }).click();
    await paymentEditor.getByRole("button", { name: "Cartão" }).click();

    await paymentEditor.getByLabel("Valor do sinal").fill("3000,00");

    const pixCard = paymentEditor.locator('[data-sale-payment="pix"]');
    await pixCard.getByLabel("Valor").fill("15000,00");

    const cartaoCard = paymentEditor.locator('[data-sale-payment="cartao"]');
    await cartaoCard.getByLabel("Valor").fill("7000,00");
    await cartaoCard.getByLabel("Parcelas").fill("4");

    await form
      .locator('textarea[name="repasseConditions"]')
      .fill("Retirada combinada no pátio após confirmação do PIX.");

    // Verifica que selecionar "Empresa / revendedor (lojista)" com CPF bloqueia finalização
    await form.getByText("Empresa / revendedor (lojista)").click();
    await form
      .getByRole("button", { name: "Registrar repasse e gerar contrato" })
      .click();
    await expect(form.getByRole("alert")).toContainText(/CNPJ/i);

    // Volta para Consumidor final (padrão seguro com CPF válido) e conclui
    await form.getByText("Consumidor final (pessoa física)").click();
    await form
      .getByRole("button", { name: "Registrar repasse e gerar contrato" })
      .click();

    // 3. Verifica banner de sucesso e baixa PDFs de contrato e recibo
    const banner = page.getByTestId("repasse-success-banner");
    await expect(banner).toBeVisible({ timeout: 15_000 });

    const contractHref = await banner
      .getByRole("link", { name: "Abrir contrato (PDF)" })
      .getAttribute("href");
    const receiptHref = await banner
      .getByRole("link", { name: "Abrir recibo de sinal (PDF)" })
      .getAttribute("href");
    expect(contractHref).toBeTruthy();
    expect(receiptHref).toBeTruthy();

    const [contractRes, receiptRes] = await Promise.all([
      page.request.get(contractHref!),
      page.request.get(receiptHref!),
    ]);
    expect(contractRes.status()).toBe(200);
    expect(contractRes.headers()["content-type"]).toContain("application/pdf");
    const contractPdf = await PDFDocument.load(await contractRes.body());
    expect(contractPdf.getPageCount()).toBeGreaterThanOrEqual(2);

    expect(receiptRes.status()).toBe(200);
    expect(receiptRes.headers()["content-type"]).toContain("application/pdf");
    const receiptPdf = await PDFDocument.load(await receiptRes.body());
    expect(receiptPdf.getPageCount()).toBeGreaterThanOrEqual(1);

    // 4. Confirma na lista da aba Repasse e reemite nova versão do contrato
    const repasseList = page.getByTestId("repasse-list");
    await expect(repasseList).toContainText(modelName);
    await expect(repasseList).toContainText(repasseData.customerName);

    const card = repasseList.locator("article").filter({ hasText: modelName }).first();
    await card.getByRole("button", { name: "Reemitir contrato" }).click();

    const reissueForm = page.getByTestId("repasse-form");
    await expect(reissueForm).toBeVisible();
    await reissueForm
      .locator('textarea[name="repasseConditions"]')
      .fill("Retirada combinada no pátio — 2ª versão conferida.");
    await reissueForm
      .getByRole("button", { name: "Reemitir contrato (nova versão)" })
      .click();

    await expect(banner).toContainText("Nova versão do contrato de repasse emitida", {
      timeout: 15_000,
    });
    await expect(card).toContainText("2 versões de contrato");

    // 5. Confirma que NÃO aparece em /admin/vendas (nem no placar) nem em /admin/veiculos
    await page.goto(`/admin/vendas?q=${encodeURIComponent(modelName)}`);
    await expect(page.getByText("0 venda(s) encontrada(s)")).toBeVisible();
    await expect(page.getByText("Nenhuma venda neste filtro")).toBeVisible();

    await page.goto(`/admin/veiculos?q=${encodeURIComponent(modelName)}`);
    await expect(page.locator("table tbody tr, article").filter({ hasText: modelName })).toHaveCount(0);

    // 6. Busca o ID real no banco local e confirma 404/ausência em TODAS as rotas públicas
    const vehicle = await db.vehicle.findFirst({
      where: { model: modelName },
      select: { id: true, status: true, historical: true },
    });
    expect(vehicle).toBeTruthy();
    expect(vehicle!.status).toBe("repasse");
    expect(vehicle!.historical).toBe(true);
    repasseData.createdVehicleIds.push(vehicle!.id);

    const [detailRes, sitemapRes, catalogRes, apiStockRes, apiVehiclesRes, vendidosRes] =
      await Promise.all([
        page.request.get(`/estoque/${vehicle!.id}`),
        page.request.get("/sitemap.xml"),
        page.request.get("/api/meta/catalog.csv"),
        page.request.get(`/api/estoque?q=${encodeURIComponent(modelName)}`),
        page.request.get(`/api/veiculos?ids=${encodeURIComponent(vehicle!.id)}`),
        page.request.get("/vendidos"),
      ]);

    expect(detailRes.status(), "ficha pública de repasse deve retornar 404").toBe(404);
    expect(await sitemapRes.text()).not.toContain(vehicle!.id);
    expect(await catalogRes.text()).not.toContain(vehicle!.id);
    expect(await catalogRes.text()).not.toContain(modelName);
    expect(await apiStockRes.text()).not.toContain(vehicle!.id);
    expect(await apiVehiclesRes.text()).not.toContain(vehicle!.id);
    expect(await vendidosRes.text()).not.toContain(modelName);

    // 7. Confirma bloqueio nas rotas admin genéricas de veículo (fotos, gastos, venda rápida e /admin/vendas/nova)
    const [adminFotosRes, adminGastosRes, adminSellRes] = await Promise.all([
      page.request.get(`/api/admin/veiculos/${vehicle!.id}/fotos`),
      page.request.get(`/api/admin/veiculos/${vehicle!.id}/gastos`),
      page.request.patch(`/api/admin/vehicles/${vehicle!.id}/sell`, {
        data: {},
      }),
    ]);
    expect(adminFotosRes.status()).toBe(409);
    expect(await adminFotosRes.text()).toContain("Use a aba Repasse");
    expect(adminGastosRes.status()).toBe(409);
    expect(await adminGastosRes.text()).toContain("Use a aba Repasse");
    expect(adminSellRes.status()).toBe(409);
    expect(await adminSellRes.text()).toContain("Use a aba Repasse");

    await page.goto(`/admin/vendas/nova?veiculo=${vehicle!.id}`);
    await expect(page).toHaveURL(/\/admin\/repasse$/);

    // 8. Testa exclusão de repasse com promissória cancelada vinculada à venda (FK real do Postgres)
    const saleRecord = await db.sale.findUnique({
      where: { vehicleId: vehicle!.id },
      select: { id: true },
    });
    expect(saleRecord).toBeTruthy();
    const canceledNote = await db.promissoryNote.create({
      data: {
        customerId: repasseData.customerId,
        issuerName: repasseData.customerName,
        issuerCpf: repasseData.customerCpf,
        issuerBirthDate: new Date("1985-05-10T00:00:00Z"),
        issuerPhone: "27999990001",
        issuerAddress: "Rua Fictícia de Repasse, 250, Linhares/ES",
        amount: 1000,
        dueDate: new Date("2027-02-10T00:00:00Z"),
        issuedAt: new Date("2026-12-12T00:00:00Z"),
        issuePlace: "Linhares/ES",
        paymentPlace: "Linhares/ES",
        saleId: saleRecord!.id,
        status: "cancelada",
      },
      select: { id: true },
    });
    repasseData.createdPromissoryIds.push(canceledNote.id);

    await page.goto(`/admin/repasse?q=${encodeURIComponent(modelName)}`);
    const targetCard = page.getByTestId("repasse-list").locator("article").filter({ hasText: modelName }).first();
    await targetCard.getByRole("button", { name: "Detalhes e versões" }).click();
    await targetCard.getByRole("button", { name: "Excluir repasse" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Excluir repasse" }).click();

    await expect(page.getByText("Nenhum repasse encontrado")).toBeVisible({ timeout: 15_000 });
    const noteAfterDelete = await db.promissoryNote.findUnique({
      where: { id: canceledNote.id },
      select: { saleId: true, status: true },
    });
    expect(noteAfterDelete).toEqual({ saleId: null, status: "cancelada" });
  });
});
