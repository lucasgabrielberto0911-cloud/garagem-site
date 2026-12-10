import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";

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

/** Partes (ano, mês) do calendário do negócio em America/Sao_Paulo, sem reusar helpers sob teste. */
function businessYearMonthSP(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return { year, month };
}

function dateInBusinessCurrentMonth(day: number): Date {
  const { year, month } = businessYearMonthSP();
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return new Date(`${year}-${mm}-${dd}T12:00:00-03:00`);
}

function dateInBusinessPreviousMonth(day = 15): Date {
  const { year, month } = businessYearMonthSP();
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const mm = String(prevMonth).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return new Date(`${prevYear}-${mm}-${dd}T12:00:00-03:00`);
}

/** Placa Mercosul válida e única por execução/índice para suportar execuções paralelas. */
function uniqueMercosulPlate(seed: number, index: number): string {
  const letters = "ABCDEFGHJKLMNPRSTUVWXYZ";
  const l1 = letters[(seed + index) % letters.length];
  const l2 = letters[(Math.floor(seed / 23) + index) % letters.length];
  const l3 = letters[(Math.floor(seed / 529) + index) % letters.length];
  const l4 = letters[(seed + index * 3) % letters.length];
  const d1 = (seed + index) % 10;
  const d2 = String((seed + index * 7) % 100).padStart(2, "0");
  return `${l1}${l2}${l3}${d1}${l4}${d2}`;
}

test("página /admin/vendas: meta=placar independentes, chips, detalhes, editar sem comissão fantasma, teclado e mobile", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000);
  const isDesktop = testInfo.project.name === "desktop";
  const suffix = randomUUID().slice(0, 6);
  const plateSeed = randomInt(1000, 999_999);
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

    // Esperados independentes calculados à mão a partir destas fixtures (mês atual):
    // - Corolla: R$ 118.900, vendedor sellerCurrent, comissão explícita R$ 1.800
    // - HB20: R$ 58.500, sem vendedor, sem comissão (= R$ 0)
    // - Onix Baixo: R$ 850, sem vendedor, sem comissão (= R$ 0)
    // - TCross Antigo (mês anterior, dia 15): R$ 96.500, sellerPrevious, comissão R$ 1.450 -> FORA da meta/placar!
    // Totais esperados do mês atual: 3 de 10 (30%), faturamento R$ 178.250,00, comissões R$ 1.800,00,
    // Sem vendedor: 2 venda(s) · R$ 59.350,00.
    const fixtures = [
      {
        brand: "Toyota",
        model: `Corolla VP ${suffix}`,
        plate: uniqueMercosulPlate(plateSeed, 1),
        salePrice: 118_900,
        purchasePrice: 100_000,
        saleDate: dateInBusinessCurrentMonth(10),
        paymentMethod:
          "Troca Honda Biz 125 25/26 (R$ 12.000,00) + Financiamento Banco Pan 60x de R$ 1.490,00 entrada R$ 18.000,00 (R$ 68.900,00) + Promissória (R$ 18.000,00) + À vista/PIX (R$ 20.000,00)",
        notes: `Revisado antes da entrega [vendedor: ${sellerCurrent} | comissao: 1800]`,
        withContract: true,
      },
      {
        brand: "Hyundai",
        model: `HB20 VP ${suffix}`,
        plate: uniqueMercosulPlate(plateSeed, 2),
        salePrice: 58_500,
        purchasePrice: 50_000,
        saleDate: dateInBusinessCurrentMonth(9),
        paymentMethod: "Carta de crédito (R$ 45.000,00) + À vista/PIX (R$ 13.500,00)",
        notes: "Sem vendedor nesta venda",
        withContract: true,
      },
      {
        brand: "Chevrolet",
        model: `Onix Baixo VP ${suffix}`,
        plate: uniqueMercosulPlate(plateSeed, 3),
        salePrice: 850,
        purchasePrice: null,
        saleDate: dateInBusinessCurrentMonth(8),
        paymentMethod: "À vista (Pix/dinheiro)",
        notes: null,
        withContract: false,
      },
      {
        brand: "Volkswagen",
        model: `TCross Antigo VP ${suffix}`,
        plate: uniqueMercosulPlate(plateSeed, 4),
        salePrice: 96_500,
        purchasePrice: 84_000,
        saleDate: dateInBusinessPreviousMonth(15),
        paymentMethod: "Financiamento",
        notes: `Venda do mês anterior [vendedor: ${sellerPrevious} | comissao: 1450]`,
        withContract: true,
      },
    ];

    let hb20SaleId = "";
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

      const createdSale = await db.sale.create({
        data: {
          vehicleId: v.id,
          customerId: customer.id,
          salePrice: f.salePrice,
          paymentMethod: f.paymentMethod,
          saleDate: f.saleDate,
          notes: f.notes,
        },
      });
      if (f.model.startsWith("HB20 VP")) {
        hb20SaleId = createdSale.id;
      }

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

    // 2. Meta & Placar coerentes com os esperados calculados à mão a partir das fixtures
    const scoreboard = page.getByTestId("sales-scoreboard");
    await expect(scoreboard).toBeVisible();
    await expect(scoreboard.getByTestId("sales-goal-units")).toContainText(
      "3 de 10 (30%)",
    );
    await expect(scoreboard.getByTestId("sales-goal-revenue")).toContainText(
      "R$ 178.250 (36%)",
    );
    await expect(scoreboard.getByTestId("sales-total-commission")).toContainText(
      "R$ 1.800",
    );

    if (!isDesktop) {
      await scoreboard.getByRole("button", { name: /Placar do mês/i }).click();
    }

    await expect(scoreboard).toContainText(sellerCurrent);
    await expect(scoreboard).not.toContainText(sellerPrevious);
    await expect(scoreboard.getByText(/^Geral$/)).toHaveCount(0);
    await expect(scoreboard.getByTestId("sales-unassigned-summary")).toContainText(
      "2 venda(s)",
    );
    await expect(scoreboard.getByTestId("sales-unassigned-summary")).toContainText(
      "R$ 59.350",
    );

    // 3. Aviso discreto (< R$ 1.000) com role="status" e botão "Iniciar venda" destacado
    await expect(page.getByTestId("sales-low-price-notice")).toHaveAttribute(
      "role",
      "status",
    );
    const iniciarBtn = page.getByRole("link", { name: "Iniciar venda" });
    await expect(iniciarBtn).toBeVisible();
    await expect(iniciarBtn).toHaveAttribute("href", "/admin/vendas/nova");

    // 4. Chips de pagamento curtos (máx 3 + "+1") e disclosure única sem aria-controls órfão
    const corollaRow = page
      .locator("table tbody tr[data-sale-row]")
      .filter({ hasText: `Corolla VP ${suffix}` });
    await expect(corollaRow).toBeVisible();
    await expect(corollaRow.locator('[data-payment-chip="true"]')).toHaveCount(3);
    await expect(
      corollaRow.locator('[data-payment-chip-overflow="true"]'),
    ).toHaveText("+1");
    const firstChipText = await corollaRow
      .locator('[data-payment-chip="true"]')
      .first()
      .innerText();
    expect(firstChipText).not.toEqual(firstChipText.toUpperCase());

    const detailsBtn = corollaRow.getByRole("button", { name: "Detalhes" });
    await expect(detailsBtn).toHaveAttribute("aria-expanded", "false");
    const detailsPanelId = await detailsBtn.getAttribute("aria-controls");
    expect(detailsPanelId).toBeTruthy();
    // Painel já existe no DOM (oculto) mesmo antes de expandir -> aria-controls nunca é órfão
    const detailsPanel = page.locator(`#${detailsPanelId}`);
    await expect(detailsPanel).toHaveCount(1);
    await expect(detailsPanel).toBeHidden();

    await detailsBtn.click();
    await expect(detailsBtn).toHaveAttribute("aria-expanded", "true");
    await expect(detailsPanel).toBeVisible();
    await expect(detailsPanel).toContainText("Banco Pan 60x");
    await expect(detailsPanel).toContainText("Revisado antes da entrega");
    await expect(detailsPanel).not.toContainText("[vendedor:");

    // 5. Ações da linha: WhatsApp, Editar (salvar e reabrir provando ausência de comissão fantasma) e Desfazer
    await expect(
      corollaRow.getByRole("link", { name: "WhatsApp do cliente" }),
    ).toHaveAttribute("href", /^https:\/\/wa\.me\/55/);

    const hb20Row = page
      .locator("table tbody tr[data-sale-row]")
      .filter({ hasText: `HB20 VP ${suffix}` });
    await hb20Row.getByRole("button", { name: "Editar venda" }).click();
    await expect(page.locator('input[name="commission"]')).toHaveValue("");
    await expect(page.locator('input[name="sellerName"]')).toHaveValue("");
    await page
      .locator('textarea[name="notes"]')
      .fill("Sem vendedor nesta venda - conferido");
    await page.getByRole("button", { name: "Salvar alterações" }).click();
    const saveConfirmDialog = page.getByRole("dialog", { name: "Salvar venda?" });
    await expect(saveConfirmDialog).toBeVisible();
    await saveConfirmDialog.getByRole("button", { name: "Salvar venda" }).click();
    await expect(saveConfirmDialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 2, name: "Editar venda" })).toBeHidden();
    await expect(hb20Row).toBeVisible();

    // Reabre Editar e confirma no DOM e no banco que nenhuma comissão fantasma foi salva
    await hb20Row.getByRole("button", { name: "Editar venda" }).click();
    await expect(page.locator('input[name="commission"]')).toHaveValue("");
    await expect(page.locator('input[name="sellerName"]')).toHaveValue("");
    await page.getByRole("button", { name: "Cancelar" }).click();

    const savedHb20 = await db.sale.findUnique({
      where: { id: hb20SaleId },
      select: { notes: true },
    });
    expect(savedHb20?.notes ?? "").toContain("conferido");
    expect(savedHb20?.notes ?? "").not.toContain("[comissao:");
    expect(savedHb20?.notes ?? "").not.toContain("[vendedor:");

    // Desfazer venda abre diálogo cancelável e preserva a venda ao cancelar
    await hb20Row.getByRole("button", { name: "Desfazer venda" }).click();
    const confirmDialog = page.getByRole("dialog", { name: "Desfazer venda" });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(hb20Row).toBeVisible();

    // 6. Filtros server-side + chip da busca preserva período + alvo >= 44px no mobile + único "Limpar filtros"
    if (!isDesktop) {
      await page.getByRole("button", { name: /^Filtros/ }).click();
    }
    await page.getByLabel("Filtrar por período").selectOption("month");
    await expect(page).toHaveURL(/period=month/);
    await page.locator("#sales-search").fill(`HB20 VP ${suffix}`);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page).toHaveURL(/period=month/);
    await expect(page).toHaveURL(/q=/);
    await expect(hb20Row).toBeVisible();
    await expect(corollaRow).toHaveCount(0);

    // Chip de filtro ativo no mobile tem alvo >= 44px
    const queryChip = page.getByRole("button", { name: /Busca:/ });
    await expect(queryChip).toBeVisible();
    if (!isDesktop) {
      const chipBox = await queryChip.boundingBox();
      expect(chipBox!.height).toBeGreaterThanOrEqual(44);
    }

    // Remover o chip da busca limpa só q e preserva period=month!
    await queryChip.click();
    await expect(page).toHaveURL(/period=month/);
    await expect(page).not.toHaveURL(/[?&]q=/);
    await expect(corollaRow).toBeVisible();
    await expect(hb20Row).toBeVisible();

    // Estado vazio filtrado deve ter EXATAMENTE 1 botão "Limpar filtros"
    await page.locator("#sales-search").fill(`inexistente-${suffix}`);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page.getByText("Nenhuma venda neste filtro")).toBeVisible();
    await expect(page.getByRole("button", { name: "Limpar filtros" })).toHaveCount(1);
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(corollaRow).toBeVisible();

    // Atalho do aviso "< R$ 1.000" filtra no servidor e limpa
    await page.getByRole("button", { name: "Ver abaixo de R$ 1.000" }).click();
    await expect(page).toHaveURL(/lowPrice=1/);
    await expect(
      page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Onix Baixo VP ${suffix}` }),
    ).toBeVisible();
    await expect(corollaRow).toHaveCount(0);
    await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(corollaRow).toBeVisible();

    // 7. Teclado no desktop: Tab, ArrowUp no menu (foca último item), Tab fecha com foco coerente e portal sem recorte
    if (isDesktop) {
      const tableOverflow = await page.evaluate(() => {
        const wrapper = document.querySelector("table")?.parentElement;
        return wrapper ? wrapper.scrollWidth - wrapper.clientWidth : 0;
      });
      expect(tableOverflow).toBeLessThanOrEqual(0);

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

      // ArrowUp abre o menu focando o ÚLTIMO item ("Desfazer venda")
      await page.keyboard.press("ArrowUp");
      const menu = page.getByRole("menu", { name: "Ações da venda" });
      await expect(menu).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Desfazer venda" }),
      ).toBeFocused();
      // Menu não duplica "Detalhes"
      await expect(
        menu.getByRole("menuitem", { name: /detalhes/i }),
      ).toHaveCount(0);

      // Escape fecha e devolve foco ao gatilho
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      await expect(moreBtn).toBeFocused();

      // Abre com ArrowDown e pressiona Tab: fecha e avança o foco para elemento coerente (não body)
      await page.keyboard.press("ArrowDown");
      await expect(menu).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(menu).toBeHidden();
      const focusedTagAfterTab = await page.evaluate(
        () => document.activeElement?.tagName ?? "",
      );
      expect(["A", "BUTTON"]).toContain(focusedTagAfterTab);

      // Menu da última linha renderiza em portal totalmente dentro do viewport (sem corte)
      const lastRow = page.locator("table tbody tr[data-sale-row]").last();
      await lastRow.scrollIntoViewIfNeeded();
      await lastRow.getByRole("button", { name: "Mais ações da venda" }).click();
      await expect(menu).toBeVisible();
      const menuBox = await menu.boundingBox();
      const vp = page.viewportSize()!;
      expect(menuBox!.y).toBeGreaterThanOrEqual(0);
      expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(vp.height);
      await page.keyboard.press("Escape");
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

test("filtros server-side alcançam a 2ª página e CSV respeita todos os filtros com autorização", async ({
  page,
  context,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(90_000);
  const isDesktop = testInfo.project.name === "desktop";
  const suffix = randomUUID().slice(0, 6);
  const plateSeed = randomInt(1000, 999_999);
  const email = `vendas-srv-${suffix}@local.test`;
  const password = "vendas-srv-local-123";
  const page2Seller = `Vendedor Pag2 ${suffix}`;

  const admin = await db.admin.create({
    data: {
      name: "Admin Filtros Server",
      email,
      passwordHash: await bcrypt.hash(password, 4),
    },
  });

  const createdVehicleIds: string[] = [];
  const createdCustomerIds: string[] = [];

  try {
    const customer = await db.customer.create({
      data: {
        name: `Cliente Pag2 ${suffix}`,
        phone: `279${randomInt(10_000_000, 99_999_999)}`,
      },
    });
    createdCustomerIds.push(customer.id);

    // 22 vendas recentes na 1ª página (Financiamento, sem vendedor)
    const baseTime = dateInBusinessPreviousMonth(25).getTime();
    for (let i = 0; i < 22; i++) {
      const v = await db.vehicle.create({
        data: {
          brand: "Fiat",
          model: `Argo Lote ${suffix} ${i}`,
          year: 2021,
          yearModel: 2021,
          plate: uniqueMercosulPlate(plateSeed, i + 1),
          km: 30000,
          price: 55_000 + i * 100,
          status: "vendido",
          fuel: "Flex",
          transmission: "Manual",
        },
      });
      createdVehicleIds.push(v.id);
      await db.sale.create({
        data: {
          vehicleId: v.id,
          customerId: customer.id,
          salePrice: 55_000 + i * 100,
          paymentMethod: "Financiamento",
          saleDate: new Date(baseTime - i * 60_000),
          notes: null,
        },
      });
    }

    // 23ª venda (mais antiga -> estaria na 2ª página!) com vendedor exclusivo e pagamento combinado
    const targetVehicle = await db.vehicle.create({
      data: {
        brand: "Honda",
        model: `Civic Pag2 ${suffix}`,
        year: 2022,
        yearModel: 2022,
        plate: uniqueMercosulPlate(plateSeed, 99),
        km: 18000,
        price: 112_000,
        status: "vendido",
        fuel: "Flex",
        transmission: "Automático",
      },
    });
    createdVehicleIds.push(targetVehicle.id);
    await db.sale.create({
      data: {
        vehicleId: targetVehicle.id,
        customerId: customer.id,
        salePrice: 112_000,
        paymentMethod:
          "Troca Moto 160 (R$ 12.000,00) + Carta de crédito (R$ 100.000,00)",
        saleDate: new Date(baseTime - 25 * 24 * 60 * 60 * 1000),
        notes: `Negócio da 2a página [vendedor: ${page2Seller} | comissao: 1680]`,
      },
    });

    await page.setExtraHTTPHeaders({
      "X-Forwarded-For": `198.19.${randomInt(256)}.${randomInt(1, 255)}`,
    });

    // CSV sem sessão deve retornar 401
    const unauthCsv = await request.get(
      `${baseURL}/api/admin/export?type=sales&seller=${encodeURIComponent(page2Seller)}`,
    );
    expect(unauthCsv.status()).toBe(401);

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
    await expect(page.getByTestId("sales-result-count")).toContainText("23 venda(s)");
    // Venda da 2ª página ainda não está no DOM da página 1
    const targetRow = page
      .locator("table tbody tr[data-sale-row]")
      .filter({ hasText: `Civic Pag2 ${suffix}` });
    await expect(targetRow).toHaveCount(0);

    if (!isDesktop) {
      await page.getByRole("button", { name: /^Filtros/ }).click();
    }

    // Select de vendedor já traz o vendedor da 2ª página vindo do servidor
    const sellerSelect = page.getByLabel("Filtrar por vendedor");
    await sellerSelect.selectOption(page2Seller);
    await expect(page).toHaveURL(/seller=/);
    await expect(targetRow).toBeVisible();
    await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

    // Limpa e filtra por forma de pagamento combinada ("Carta de crédito") -> acha o item da 2ª página
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(page.getByTestId("sales-result-count")).toContainText("23 venda(s)");
    if (!isDesktop) {
      await page.getByRole("button", { name: /^Filtros/ }).click();
    }
    await page
      .getByLabel("Filtrar por forma de pagamento")
      .selectOption("Carta de crédito");
    await expect(page).toHaveURL(/payment=/);
    await expect(targetRow).toBeVisible();
    await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

    // CSV autenticado respeita seller e payment
    const csvBySeller = await page.request.get(
      `/api/admin/export?type=sales&seller=${encodeURIComponent(page2Seller)}`,
    );
    expect(csvBySeller.status()).toBe(200);
    expect(csvBySeller.headers()["x-record-count"]).toBe("1");
    const csvSellerBody = await csvBySeller.text();
    expect(csvSellerBody).toContain(`Civic Pag2 ${suffix}`);
    expect(csvSellerBody).not.toContain(`Argo Lote ${suffix}`);

    const csvByPayment = await page.request.get(
      `/api/admin/export?type=sales&payment=${encodeURIComponent("Carta de crédito")}`,
    );
    expect(csvByPayment.status()).toBe(200);
    expect(csvByPayment.headers()["x-record-count"]).toBe("1");
    expect(await csvByPayment.text()).toContain(`Civic Pag2 ${suffix}`);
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
