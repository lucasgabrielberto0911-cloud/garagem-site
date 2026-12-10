import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";
import {
  businessNextMonthStart,
  businessPeriodStart,
} from "../src/lib/admin-date";
import { computeMonthlyGoalAndLeaderboard } from "../src/lib/sales-goals";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
const localDatabase =
  process.env.E2E_TEST === "1" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) &&
  ["/ci", "/garagem_e2e"].includes(database.pathname);

const db = new PrismaClient();

test.skip(!localDatabase, "Requer banco local dedicado e E2E_TEST=1.");
test.afterAll(async () => {
  await db.$disconnect();
});

function dateInCurrentMonth(dayOffsetFromStart: number): Date {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const maxDay = Math.max(1, Math.min(now.getUTCDate(), 1 + dayOffsetFromStart));
  const mm = String(m + 1).padStart(2, "0");
  const dd = String(maxDay).padStart(2, "0");
  return new Date(`${y}-${mm}-${dd}T12:00:00-03:00`);
}

function dateInPreviousMonth(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 15, 0, 0),
  );
}

test("página /admin/vendas: meta=placar coerentes, chips de pagamento, barra de ações, teclado e mobile sem overflow", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const isDesktop = testInfo.project.name === "desktop";
  const suffix = randomUUID().slice(0, 6);
  const email = `vendas-pagina-${suffix}@local.test`;
  const password = "vendas-pagina-local-123";
  const sellerCurrent = `Vendedor Mes ${suffix}`;
  const sellerPrevious = `Vendedor Passado ${suffix}`;

  const admin = await db.admin.create({
    data: {
      name: "Admin Vendas Página",
      email,
      passwordHash: await bcrypt.hash(password, 4),
    },
  });

  const createdVehicleIds: string[] = [];
  const createdCustomerIds: string[] = [];

  try {
    const customer = await db.customer.create({
      data: {
        name: `Comprador Pagina ${suffix}`,
        phone: `279${randomInt(10_000_000, 99_999_999)}`,
        address: "Av. Exemplo, 123, Linhares/ES",
      },
    });
    createdCustomerIds.push(customer.id);

    const fixtures = [
      // Mês atual: 1 com vendedor e pagamento combinado de 4 formas (3 chips + "+1")
      {
        brand: "Toyota",
        model: `Corolla VP ${suffix}`,
        plate: "VPG1A01",
        salePrice: 118_900,
        purchasePrice: 100_000,
        saleDate: dateInCurrentMonth(2),
        paymentMethod:
          "Troca Honda Biz 125 25/26 (R$ 12.000,00) + Financiamento Banco Pan 60x de R$ 1.490,00 entrada R$ 18.000,00 (R$ 68.900,00) + Promissória (R$ 18.000,00) + À vista/PIX (R$ 20.000,00)",
        notes: `Revisado antes da entrega [vendedor: ${sellerCurrent} | comissao: 1800]`,
        withContract: true,
      },
      // Mês atual: sem vendedor (entra na meta e em "Sem vendedor", comissão R$ 0)
      {
        brand: "Hyundai",
        model: `HB20 VP ${suffix}`,
        plate: "VPG1A02",
        salePrice: 58_500,
        purchasePrice: 50_000,
        saleDate: dateInCurrentMonth(1),
        paymentMethod: "Carta de crédito (R$ 45.000,00) + À vista/PIX (R$ 13.500,00)",
        notes: "Sem vendedor nesta venda",
        withContract: true,
      },
      // Mês atual: abaixo de R$ 1.000 e sem contrato
      {
        brand: "Chevrolet",
        model: `Onix Baixo VP ${suffix}`,
        plate: "VPG1A03",
        salePrice: 850,
        purchasePrice: null,
        saleDate: dateInCurrentMonth(0),
        paymentMethod: "À vista (Pix/dinheiro)",
        notes: null,
        withContract: false,
      },
      // Mês anterior: com vendedor e comissão — NÃO pode entrar na meta nem no placar do mês atual!
      {
        brand: "Volkswagen",
        model: `TCross Antigo VP ${suffix}`,
        plate: "VPG1A04",
        salePrice: 96_500,
        purchasePrice: 84_000,
        saleDate: dateInPreviousMonth(),
        paymentMethod: "Financiamento",
        notes: `Venda do mês anterior [vendedor: ${sellerPrevious} | comissao: 1450]`,
        withContract: true,
      },
    ];

    for (const f of fixtures) {
      const v = await db.vehicle.create({
        data: {
          brand: f.brand,
          model: f.model,
          year: 2022,
          yearModel: 2022,
          plate: f.plate,
          km: 25000,
          price: f.salePrice,
          purchasePrice: f.purchasePrice,
          status: "vendido",
          fuel: "Flex",
          transmission: "Automático",
        },
      });
      createdVehicleIds.push(v.id);

      await db.sale.create({
        data: {
          vehicleId: v.id,
          customerId: customer.id,
          salePrice: f.salePrice,
          paymentMethod: f.paymentMethod,
          saleDate: f.saleDate,
          notes: f.notes,
        },
      });

      if (f.withContract) {
        await db.commercialDocument.create({
          data: {
            kind: "contrato",
            vehicleId: v.id,
            snapshot: { total: f.salePrice },
          },
        });
      }
    }

    // Calcula o esperado diretamente do banco local na mesma janela do mês atual
    const now = new Date();
    const monthSalesInDb = await db.sale.findMany({
      where: {
        saleDate: {
          gte: businessPeriodStart("month", now),
          lt: businessNextMonthStart(now),
        },
      },
      select: { id: true, salePrice: true, saleDate: true, notes: true },
    });
    const expected = computeMonthlyGoalAndLeaderboard(monthSalesInDb, { now });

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

    await page.goto("/admin/vendas");
    await expect(page.getByRole("heading", { level: 1, name: "Vendas" })).toBeVisible();

    // 1. Zero overflow horizontal em todos os viewports (320, 390, 430 e 1440)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // 2. Meta & Placar coerentes com o mês atual (mesma base, sem "Geral", sem mês anterior)
    const scoreboard = page.getByTestId("sales-scoreboard");
    await expect(scoreboard).toBeVisible();
    await expect(scoreboard.getByTestId("sales-goal-units")).toContainText(
      `${expected.salesGoal.monthCount} de ${expected.salesGoal.goalUnits}`,
    );

    if (!isDesktop) {
      // No mobile o placar abre via botão disclosure
      await scoreboard.getByRole("button", { name: /Placar do mês/i }).click();
    }

    await expect(scoreboard).toContainText(sellerCurrent);
    await expect(scoreboard).not.toContainText(sellerPrevious);
    await expect(scoreboard.getByText(/^Geral$/)).toHaveCount(0);
    await expect(scoreboard.getByTestId("sales-unassigned-summary")).toContainText(
      `${expected.leaderboard.unassigned.count} venda(s)`,
    );

    // 3. Aviso discreto (< R$ 1.000) com role="status" e botão "Iniciar venda" destacado
    await expect(page.getByTestId("sales-low-price-notice")).toHaveAttribute(
      "role",
      "status",
    );
    const iniciarBtn = page.getByRole("link", { name: "Iniciar venda" });
    await expect(iniciarBtn).toBeVisible();
    await expect(iniciarBtn).toHaveAttribute("href", "/admin/vendas/nova");

    // 4. Chips de pagamento curtos (máx 3 + "+1") e painel expansível "Detalhes"
    const corollaRow = page
      .locator("table tbody tr[data-sale-row]")
      .filter({ hasText: `Corolla VP ${suffix}` });
    await expect(corollaRow).toBeVisible();
    await expect(corollaRow.locator('[data-payment-chip="true"]')).toHaveCount(3);
    await expect(
      corollaRow.locator('[data-payment-chip-overflow="true"]'),
    ).toHaveText("+1");
    // Nenhum chip em caixa alta gigante
    const firstChipText = await corollaRow
      .locator('[data-payment-chip="true"]')
      .first()
      .innerText();
    expect(firstChipText).not.toEqual(firstChipText.toUpperCase());

    const detailsBtn = corollaRow.getByRole("button", { name: "Detalhes" });
    await expect(detailsBtn).toHaveAttribute("aria-expanded", "false");
    await detailsBtn.click();
    await expect(detailsBtn).toHaveAttribute("aria-expanded", "true");
    const detailsPanelId = await detailsBtn.getAttribute("aria-controls");
    const detailsPanel = page.locator(`#${detailsPanelId}`);
    await expect(detailsPanel).toBeVisible();
    await expect(detailsPanel).toContainText("Banco Pan 60x");
    await expect(detailsPanel).toContainText("Revisado antes da entrega");
    // Tag interna não vaza nas observações
    await expect(detailsPanel).not.toContainText("[vendedor:");

    // 5. Ações da linha: WhatsApp, Editar (sem comissão fantasma) e Desfazer com confirmação cancelável
    await expect(
      corollaRow.getByRole("link", { name: "WhatsApp do cliente" }),
    ).toHaveAttribute("href", /^https:\/\/wa\.me\/55/);

    // Editar venda SEM vendedor não injeta comissão fantasma
    const hb20Row = page
      .locator("table tbody tr[data-sale-row]")
      .filter({ hasText: `HB20 VP ${suffix}` });
    await hb20Row.getByRole("button", { name: "Editar venda" }).click();
    await expect(page.locator('input[name="commission"]')).toHaveValue("");
    await page.getByRole("button", { name: "Cancelar" }).click();

    // Desfazer venda abre diálogo cancelável e preserva a venda ao cancelar
    await hb20Row.getByRole("button", { name: "Desfazer venda" }).click();
    const confirmDialog = page.getByRole("dialog", { name: "Desfazer venda" });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(hb20Row).toBeVisible();

    // 6. Filtros funcionam (inclusive pagamento combinado e "Limpar filtros")
    if (!isDesktop) {
      await page.getByRole("button", { name: /^Filtros/ }).click();
    }
    await page.getByLabel("Filtrar por forma de pagamento").selectOption("Carta de crédito");
    await expect(hb20Row).toBeVisible();
    await expect(corollaRow).toHaveCount(0);

    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(corollaRow).toBeVisible();
    await expect(hb20Row).toBeVisible();

    // Atalho do aviso "< R$ 1.000" filtra e limpa
    await page.getByRole("button", { name: "Ver abaixo de R$ 1.000" }).click();
    await expect(
      page.locator("table tbody tr[data-sale-row]").filter({ hasText: `Onix Baixo VP ${suffix}` }),
    ).toBeVisible();
    await expect(corollaRow).toHaveCount(0);
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(corollaRow).toBeVisible();

    // 7. Teclado no desktop: Tab nas ações, tabela sem scroll interno e Menu "Mais ações" fecha com Esc devolvendo foco
    if (isDesktop) {
      const tableOverflow = await page.evaluate(() => {
        const wrapper = document.querySelector("table")?.parentElement;
        return wrapper ? wrapper.scrollWidth - wrapper.clientWidth : 0;
      });
      expect(tableOverflow).toBeLessThanOrEqual(0);

      // Tab navega sequencialmente pelas ações da linha (WhatsApp -> Documentos -> Editar -> Desfazer -> Mais ações)
      const waLink = corollaRow.getByRole("link", { name: "WhatsApp do cliente" });
      await waLink.focus();
      await expect(waLink).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        corollaRow.getByRole("button", { name: "Ver venda/documentos" }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        corollaRow.getByRole("button", { name: "Editar venda" }),
      ).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        corollaRow.getByRole("button", { name: "Desfazer venda" }),
      ).toBeFocused();
      await page.keyboard.press("Tab");

      const moreBtn = corollaRow.getByRole("button", {
        name: "Mais ações da venda",
      });
      await expect(moreBtn).toBeFocused();
      await page.keyboard.press("Enter");
      const menu = corollaRow.getByRole("menu", { name: "Ações da venda" });
      await expect(menu).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(moreBtn).toBeFocused();
    }

    // 8. Revalida zero overflow após interações
    const finalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(finalOverflow).toBeLessThanOrEqual(0);
  } finally {
    await db.commercialDocument.deleteMany({
      where: { vehicleId: { in: createdVehicleIds } },
    });
    await db.sale.deleteMany({
      where: { vehicleId: { in: createdVehicleIds } },
    });
    await db.vehicle.deleteMany({ where: { id: { in: createdVehicleIds } } });
    await db.customer.deleteMany({ where: { id: { in: createdCustomerIds } } });
    await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
    await db.admin.delete({ where: { id: admin.id } });
  }
});
