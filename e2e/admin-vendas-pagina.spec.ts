import { test, expect, type Page } from "@playwright/test";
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

function parseFirstInt(text: string): number {
  const match = text.match(/(\d+)/);
  if (!match) throw new Error(`Número não encontrado em: ${JSON.stringify(text)}`);
  return Number(match[1]);
}

function parseBRL(text: string): number {
  const match = text.match(/R\$\s*([\d.]+(?:,\d{2})?)/);
  if (!match) throw new Error(`Valor BRL não encontrado em: ${JSON.stringify(text)}`);
  return Number(match[1].replace(/\./g, "").replace(",", "."));
}

function parseUnitsGoal(text: string): { count: number; goal: number; pct: number } {
  const match = text.match(/(\d+)\s+de\s+(\d+)\s*\((\d+)%\)/);
  if (!match) {
    throw new Error(`Formato de meta em unidades inesperado: ${JSON.stringify(text)}`);
  }
  return {
    count: Number(match[1]),
    goal: Number(match[2]),
    pct: Number(match[3]),
  };
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

type ScoreboardSnapshot = {
  units: number;
  goalUnits: number;
  unitsPct: number;
  revenue: number;
  commission: number;
  unassignedCount: number;
  unassignedRevenue: number;
  totalSales: number;
  lowPriceCount: number;
};

/** Lê agregados renderizados pela UI antes/depois de semear, sem usar funções de produção como oráculo. */
async function readScoreboardSnapshot(
  page: Page,
  isDesktop: boolean,
): Promise<ScoreboardSnapshot> {
  const scoreboard = page.getByTestId("sales-scoreboard");
  await expect(scoreboard).toBeVisible();

  const unitsText = await scoreboard.getByTestId("sales-goal-units").innerText();
  const { count: units, goal: goalUnits, pct: unitsPct } = parseUnitsGoal(unitsText);

  const revenueText = await scoreboard.getByTestId("sales-goal-revenue").innerText();
  const revenue = parseBRL(revenueText);

  const commText = await scoreboard.getByTestId("sales-total-commission").innerText();
  const commission = parseBRL(commText);

  if (!isDesktop) {
    const toggle = scoreboard.getByRole("button", { name: /Placar do mês/i });
    const expanded = await toggle.getAttribute("aria-expanded");
    if (expanded !== "true") {
      await toggle.click();
    }
  }

  let unassignedCount = 0;
  let unassignedRevenue = 0;
  const unassignedBox = scoreboard.getByTestId("sales-unassigned-summary");
  if ((await unassignedBox.count()) > 0) {
    const text = await unassignedBox.innerText();
    unassignedCount = parseFirstInt(text);
    unassignedRevenue = parseBRL(text);
  }

  const totalText = await page.getByTestId("sales-result-count").innerText();
  const totalSales = parseFirstInt(totalText);

  let lowPriceCount = 0;
  const lowPriceNotice = page.getByTestId("sales-low-price-notice");
  if ((await lowPriceNotice.count()) > 0) {
    lowPriceCount = parseFirstInt(await lowPriceNotice.innerText());
  }

  return {
    units,
    goalUnits,
    unitsPct,
    revenue,
    commission,
    unassignedCount,
    unassignedRevenue,
    totalSales,
    lowPriceCount,
  };
}

test.describe("página /admin/vendas", () => {
  // Serializa para que medições de delta sobre agregados do mês/total não disputem o mesmo banco.
  test.describe.configure({ mode: "serial" });

  test("meta=placar por delta, chips, detalhes, editar sem comissão fantasma, foco nos filtros, menu portal e CSV lowPrice", async ({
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

      // Lê baseline antes de semear: os esperados abaixo validam deltas exatos
      // independentes de registros pré-existentes no banco.
      await page.goto("/admin/vendas");
      await expect(page.getByRole("heading", { level: 1, name: "Vendas" })).toBeVisible();
      const baseline = await readScoreboardSnapshot(page, isDesktop);

      const customer = await db.customer.create({
        data: {
          name: `Comprador Pagina ${suffix}`,
          phone: `279${randomInt(10_000_000, 99_999_999)}`,
          address: "Av. Exemplo, 123, Linhares/ES",
        },
      });
      createdCustomerIds.push(customer.id);

      // Deltas calculados à mão a partir destas fixtures (mês atual):
      // - Corolla: R$ 118.900, vendedor sellerCurrent, comissão explícita R$ 1.800
      // - HB20: R$ 58.500, sem vendedor, sem comissão (= R$ 0)
      // - Onix Baixo: R$ 850 (< R$ 1.000), sem vendedor (notes: null), sem comissão (= R$ 0)
      // - TCross Antigo (mês anterior, dia 15): R$ 96.500, sellerPrevious, comissão R$ 1.450 -> FORA da meta/placar!
      // Deltas esperados: +3 unidades, +R$ 178.250 faturamento, +R$ 1.800 comissões,
      // +2 sem vendedor (+R$ 59.350), +1 alerta < R$ 1.000, +4 vendas no total geral.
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

      await page.goto("/admin/vendas");
      await expect(page.getByRole("heading", { level: 1, name: "Vendas" })).toBeVisible();

      // 1. Zero overflow horizontal em todos os viewports (320, 390, 430 e 1440)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);

      // 2. Meta & Placar coerentes via delta exato em relação ao baseline
      const after = await readScoreboardSnapshot(page, isDesktop);
      const expectedUnits = baseline.units + 3;
      const expectedUnitsPct = Math.min(
        100,
        Math.round((expectedUnits / baseline.goalUnits) * 100),
      );
      expect(after.units).toBe(expectedUnits);
      expect(after.unitsPct).toBe(expectedUnitsPct);
      expect(roundCents(after.revenue - baseline.revenue)).toBe(178_250);
      expect(roundCents(after.commission - baseline.commission)).toBe(1_800);
      expect(after.unassignedCount - baseline.unassignedCount).toBe(2);
      expect(roundCents(after.unassignedRevenue - baseline.unassignedRevenue)).toBe(
        59_350,
      );
      expect(after.lowPriceCount - baseline.lowPriceCount).toBe(1);
      expect(after.totalSales - baseline.totalSales).toBe(4);

      const scoreboard = page.getByTestId("sales-scoreboard");
      await expect(scoreboard).toContainText(sellerCurrent);
      await expect(scoreboard).not.toContainText(sellerPrevious);
      await expect(scoreboard.getByText(/^Geral$/)).toHaveCount(0);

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
      const detailsPanel = page.locator(`#${detailsPanelId}`);
      await expect(detailsPanel).toHaveCount(1);
      await expect(detailsPanel).toBeHidden();

      await detailsBtn.click();
      await expect(detailsBtn).toHaveAttribute("aria-expanded", "true");
      await expect(detailsPanel).toBeVisible();
      await expect(detailsPanel).toContainText("Banco Pan 60x");
      await expect(detailsPanel).toContainText("Revisado antes da entrega");
      await expect(detailsPanel).not.toContainText("[vendedor:");

      // 5. Ações da linha: WhatsApp, Editar (sem comissão fantasma) e Desfazer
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

      // 6. Filtros server-side preservam foco (sem remount) e mantêm painel aberto no mobile
      if (!isDesktop) {
        await page.getByRole("button", { name: /^Filtros/ }).click();
      }
      const periodSelect = page.getByLabel("Filtrar por período");
      await periodSelect.focus();
      await periodSelect.selectOption("month");
      await expect(page).toHaveURL(/period=month/);
      await expect(corollaRow).toBeVisible();
      // Foco permanece no select de período e painel mobile permanece aberto!
      await expect(periodSelect).toBeVisible();
      await expect(periodSelect).toBeFocused();

      // Busca via Enter preserva foco no input #sales-search
      const searchInput = page.locator("#sales-search");
      await searchInput.focus();
      await searchInput.fill(`HB20 VP ${suffix}`);
      await searchInput.press("Enter");
      await expect(page).toHaveURL(/period=month/);
      await expect(page).toHaveURL(/q=/);
      await expect(hb20Row).toBeVisible();
      await expect(corollaRow).toHaveCount(0);
      await expect(searchInput).toBeFocused();

      // Chip de filtro ativo no mobile tem alvo >= 44px
      const queryChip = page.getByRole("button", { name: /Busca:/ });
      await expect(queryChip).toBeVisible();
      if (!isDesktop) {
        const chipBox = await queryChip.boundingBox();
        expect(chipBox!.height).toBeGreaterThanOrEqual(44);
      }

      // Remover o chip da busca limpa só q, preserva period=month e devolve foco a #sales-search
      await queryChip.click();
      await expect(page).toHaveURL(/period=month/);
      await expect(page).not.toHaveURL(/[?&]q=/);
      await expect(corollaRow).toBeVisible();
      await expect(hb20Row).toBeVisible();
      await expect(searchInput).toBeFocused();

      // Estado vazio filtrado deve ter EXATAMENTE 1 botão "Limpar filtros"
      await searchInput.fill(`inexistente-${suffix}`);
      await searchInput.press("Enter");
      await expect(page.getByText("Nenhuma venda neste filtro")).toBeVisible();
      await expect(page.getByRole("button", { name: "Limpar filtros" })).toHaveCount(1);
      await page.getByRole("button", { name: "Limpar filtros" }).click();
      await expect(corollaRow).toBeVisible();

      // Atalho do aviso "< R$ 1.000" filtra no servidor (delta relativo ao baseline) e CSV com lowPrice=1
      const lowPriceBtn = page.getByRole("button", { name: "Ver abaixo de R$ 1.000" });
      await lowPriceBtn.click();
      await expect(page).toHaveURL(/lowPrice=1/);
      await expect(
        page
          .locator("table tbody tr[data-sale-row]")
          .filter({ hasText: `Onix Baixo VP ${suffix}` }),
      ).toBeVisible();
      await expect(corollaRow).toHaveCount(0);
      expect(
        parseFirstInt(await page.getByTestId("sales-result-count").innerText()),
      ).toBe(baseline.lowPriceCount + 1);

      const csvLowPrice = await page.request.get(
        `/api/admin/export?type=sales&lowPrice=1&q=${encodeURIComponent(suffix)}`,
      );
      expect(csvLowPrice.status()).toBe(200);
      expect(csvLowPrice.headers()["x-record-count"]).toBe("1");
      const csvLowPriceBody = await csvLowPrice.text();
      expect(csvLowPriceBody).toContain(`Onix Baixo VP ${suffix}`);
      expect(csvLowPriceBody).not.toContain(`Corolla VP ${suffix}`);
      expect(csvLowPriceBody).not.toContain(`HB20 VP ${suffix}`);

      await page.getByRole("button", { name: "Limpar filtros" }).click();
      await expect(corollaRow).toBeVisible();

      // 7. Teclado no desktop + menu portal (max-height/overflow-y-auto e foco devolvido ao fechar por scroll)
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
        await expect(
          menu.getByRole("menuitem", { name: /detalhes/i }),
        ).toHaveCount(0);

        // Menu possui max-height e overflow-y-auto para viewports baixas
        const menuOverflowStyle = await menu.evaluate((el) => {
          const style = window.getComputedStyle(el);
          return { overflowY: style.overflowY, maxHeight: style.maxHeight };
        });
        expect(menuOverflowStyle.overflowY).toBe("auto");
        expect(parseFloat(menuOverflowStyle.maxHeight)).toBeGreaterThan(0);
        expect(parseFloat(menuOverflowStyle.maxHeight)).toBeLessThanOrEqual(
          page.viewportSize()!.height,
        );

        // Escape fecha e devolve foco ao gatilho
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(moreBtn).toBeFocused();

        // Abre com ArrowDown e rola para fora da tela: fecha e devolve foco ao gatilho
        await page.keyboard.press("ArrowDown");
        await expect(menu).toBeVisible();
        await page.evaluate(() => {
          const spacer = document.createElement("div");
          spacer.id = "e2e-scroll-spacer";
          spacer.style.height = "2500px";
          document.body.appendChild(spacer);
          window.scrollTo(0, 2200);
        });
        await expect(menu).toBeHidden();
        await expect(moreBtn).toBeFocused();
        await page.evaluate(() => {
          document.getElementById("e2e-scroll-spacer")?.remove();
          window.scrollTo(0, 0);
        });

        // Abre com ArrowDown e pressiona Tab: fecha e avança o foco para elemento coerente (não body)
        await moreBtn.focus();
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

  test("filtros server-side: 2ª página, foco preservado, Sem vendedor, colisão de prefixo, %/_, tags legadas, acentos e CSV", async ({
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
    const prefixBaseSeller = `Lucas ${suffix}`;
    const prefixLongSeller = `Lucas ${suffix} Gabriel`;
    const specialSeller = `Ana_100% ${suffix}`;
    const specialDecoySeller = `AnaX1000 ${suffix}`;
    const legacyNoSpaceSeller = `LegadoCompacto ${suffix}`;
    const legacySpacesSeller = `Legado Espaco ${suffix}`;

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

      // Lê contagem baseline antes de semear
      await page.goto("/admin/vendas");
      const baselineTotal = parseFirstInt(
        await page.getByTestId("sales-result-count").innerText(),
      );

      const customer = await db.customer.create({
        data: {
          name: `Cliente Pag2 ${suffix}`,
          phone: `279${randomInt(10_000_000, 99_999_999)}`,
        },
      });
      createdCustomerIds.push(customer.id);

      const baseTime = dateInBusinessPreviousMonth(25).getTime();

      const createSaleFixture = async (opts: {
        index: number;
        brand: string;
        model: string;
        price: number;
        paymentMethod: string;
        saleDate: Date;
        notes: string | null;
      }) => {
        const v = await db.vehicle.create({
          data: {
            brand: opts.brand,
            model: opts.model,
            year: 2022,
            yearModel: 2022,
            plate: uniqueMercosulPlate(plateSeed, opts.index),
            km: 25000,
            price: opts.price,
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
            salePrice: opts.price,
            paymentMethod: opts.paymentMethod,
            saleDate: opts.saleDate,
            notes: opts.notes,
          },
        });
      };

      // 20 vendas recentes (notes: null) que empurram as mais antigas para a 2ª página
      for (let i = 0; i < 20; i++) {
        await createSaleFixture({
          index: i + 1,
          brand: "Fiat",
          model: `Argo Lote ${suffix} ${i}`,
          price: 55_000 + i * 100,
          paymentMethod: "Financiamento",
          saleDate: new Date(baseTime - i * 60_000),
          notes: null,
        });
      }

      // 8 vendas extras cobrindo todas as bordas de integração (total semeado = 28)
      const oldBase = baseTime - 30 * 24 * 60 * 60 * 1000;

      // 21: Venda da 2ª página com vendedor exclusivo e pagamento combinado
      await createSaleFixture({
        index: 50,
        brand: "Honda",
        model: `Civic Pag2 ${suffix}`,
        price: 112_000,
        paymentMethod:
          "Troca Moto 160 (R$ 12.000,00) + Carta de crédito (R$ 100.000,00)",
        saleDate: new Date(oldBase - 1 * 60_000),
        notes: `Negócio da 2a página [vendedor: ${page2Seller} | comissao: 1680]`,
      });

      // 22 e 23: Colisão de prefixo ("Lucas <suffix>" vs "Lucas <suffix> Gabriel")
      await createSaleFixture({
        index: 51,
        brand: "Volkswagen",
        model: `Polo Lucas ${suffix}`,
        price: 68_000,
        paymentMethod: "À vista (Pix/dinheiro)",
        saleDate: new Date(oldBase - 2 * 60_000),
        notes: `Venda prefixo curto [vendedor: ${prefixBaseSeller} | comissao: 500]`,
      });
      await createSaleFixture({
        index: 52,
        brand: "Volkswagen",
        model: `Virtus LucasGabriel ${suffix}`,
        price: 79_000,
        paymentMethod: "À vista (Pix/dinheiro)",
        saleDate: new Date(oldBase - 3 * 60_000),
        notes: `Venda prefixo longo [vendedor: ${prefixLongSeller} | comissao: 600]`,
      });

      // 24 e 25: Vendedor com % e _ vs isca + pagamentos sem/com acento (Consorcio / Cartão + Promissória)
      await createSaleFixture({
        index: 53,
        brand: "Nissan",
        model: `Kicks Especial ${suffix}`,
        price: 72_000,
        paymentMethod: "Consorcio (R$ 72.000,00)",
        saleDate: new Date(oldBase - 4 * 60_000),
        notes: `Caracteres especiais [vendedor: ${specialSeller}]`,
      });
      await createSaleFixture({
        index: 54,
        brand: "Nissan",
        model: `Kicks Isca ${suffix}`,
        price: 50_000,
        paymentMethod: "Cartão 12x (R$ 30.000,00) + Promissória (R$ 20.000,00)",
        saleDate: new Date(oldBase - 5 * 60_000),
        notes: `Isca wildcard [vendedor: ${specialDecoySeller}]`,
      });

      // 26 e 27: Tags legadas com espaçamento variado ([vendedor:Nome] e [vendedor:  Nome  | comissao: 900])
      await createSaleFixture({
        index: 55,
        brand: "Fiat",
        model: `Pulse Legado1 ${suffix}`,
        price: 84_000,
        paymentMethod: "Financiamento",
        saleDate: new Date(oldBase - 6 * 60_000),
        notes: `Tag sem espaço [vendedor:${legacyNoSpaceSeller}]`,
      });
      await createSaleFixture({
        index: 56,
        brand: "Fiat",
        model: `Fastback Legado2 ${suffix}`,
        price: 95_000,
        paymentMethod: "Financiamento",
        saleDate: new Date(oldBase - 7 * 60_000),
        notes: `Tag com espaços [vendedor:  ${legacySpacesSeller}  | comissao: 900]`,
      });

      // 28: Tag malformada vazia -> deve entrar em "Sem vendedor" (total sem vendedor com suffix = 21)
      await createSaleFixture({
        index: 57,
        brand: "Fiat",
        model: `Mobi TagVazia ${suffix}`,
        price: 42_000,
        paymentMethod: "Histórico",
        saleDate: new Date(baseTime + 60_000),
        notes: "Tag legada vazia [vendedor:   ]",
      });

      await page.goto("/admin/vendas");
      expect(
        parseFirstInt(await page.getByTestId("sales-result-count").innerText()),
      ).toBe(baselineTotal + 28);

      // Venda da 2ª página ainda não está no DOM da página 1
      const targetRow = page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Civic Pag2 ${suffix}` });
      await expect(targetRow).toHaveCount(0);

      if (!isDesktop) {
        await page.getByRole("button", { name: /^Filtros/ }).click();
      }

      // 1. Vendedor da 2ª página: encontra no servidor, preserva foco e mantém painel mobile aberto
      const sellerSelect = page.getByLabel("Filtrar por vendedor");
      await expect(sellerSelect).toBeVisible();
      await sellerSelect.focus();
      await sellerSelect.selectOption(page2Seller);
      await expect(page).toHaveURL(/seller=/);
      await expect(targetRow).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
      await expect(sellerSelect).toBeVisible();
      await expect(sellerSelect).toBeFocused();

      // 2. Colisão de prefixo ("Lucas <suffix>" NÃO pode trazer "Lucas <suffix> Gabriel")
      await sellerSelect.selectOption(prefixBaseSeller);
      const poloRow = page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Polo Lucas ${suffix}` });
      const virtusRow = page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Virtus LucasGabriel ${suffix}` });
      await expect(poloRow).toBeVisible();
      await expect(virtusRow).toHaveCount(0);
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
      await expect(sellerSelect).toBeFocused();

      // 3. Vendedor com % e _ não casa isca wildcard ("AnaX1000")
      await sellerSelect.selectOption(specialSeller);
      const kicksSpecialRow = page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Kicks Especial ${suffix}` });
      const kicksDecoyRow = page
        .locator("table tbody tr[data-sale-row]")
        .filter({ hasText: `Kicks Isca ${suffix}` });
      await expect(kicksSpecialRow).toBeVisible();
      await expect(kicksDecoyRow).toHaveCount(0);
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

      // 4. Tags legadas com espaçamento variado aparecem nas opções e retornam a venda correta
      await sellerSelect.selectOption(legacyNoSpaceSeller);
      await expect(
        page
          .locator("table tbody tr[data-sale-row]")
          .filter({ hasText: `Pulse Legado1 ${suffix}` }),
      ).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

      await sellerSelect.selectOption(legacySpacesSeller);
      await expect(
        page
          .locator("table tbody tr[data-sale-row]")
          .filter({ hasText: `Fastback Legado2 ${suffix}` }),
      ).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

      // 5. "Sem vendedor" cobre notes=null e tag vazia [vendedor:   ] (escopado por q=suffix)
      const searchInput = page.locator("#sales-search");
      await searchInput.focus();
      await searchInput.fill(suffix);
      await searchInput.press("Enter");
      await expect(page).toHaveURL(new RegExp(`q=${suffix}`));
      await expect(searchInput).toBeFocused();

      await sellerSelect.focus();
      await sellerSelect.selectOption("__sem_vendedor__");
      await expect(page).toHaveURL(/seller=__sem_vendedor__/);
      await expect(page.getByTestId("sales-result-count")).toContainText("21 venda(s)");
      await expect(
        page
          .locator("table tbody tr[data-sale-row]")
          .filter({ hasText: `Mobi TagVazia ${suffix}` }),
      ).toBeVisible();
      await expect(
        page
          .locator("table tbody tr[data-sale-row]")
          .filter({ hasText: `Argo Lote ${suffix} 0` }),
      ).toBeVisible();
      await expect(poloRow).toHaveCount(0);
      await expect(sellerSelect).toBeFocused();

      // 6. Pagamento combinado e variantes acentuadas/sem acento (mantendo foco no select)
      await sellerSelect.selectOption("");
      await expect(page.getByTestId("sales-result-count")).toContainText("28 venda(s)");

      const paymentSelect = page.getByLabel("Filtrar por forma de pagamento");
      await paymentSelect.focus();
      await paymentSelect.selectOption("Carta de crédito");
      await expect(page).toHaveURL(/payment=/);
      await expect(targetRow).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
      await expect(paymentSelect).toBeFocused();

      // Filtro "Consórcio" (acentuado) encontra registro salvo sem acento ("Consorcio")
      await paymentSelect.selectOption("Consórcio");
      await expect(kicksSpecialRow).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
      await expect(paymentSelect).toBeFocused();

      // Filtros "Cartão" e "Promissória" (acentuados) encontram o pagamento combinado
      await paymentSelect.selectOption("Cartão");
      await expect(kicksDecoyRow).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");

      await paymentSelect.selectOption("Promissória");
      await expect(kicksDecoyRow).toBeVisible();
      await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
      await expect(paymentSelect).toBeFocused();

      // 6b. Navegação lenta (RSC atrasado): restaura foco se caiu no body e não rouba se usuário mudou de controle
      await paymentSelect.selectOption("");
      await expect(page.getByTestId("sales-result-count")).toContainText("28 venda(s)");
      const slowRscHandler = async (route: import("@playwright/test").Route) => {
        if (route.request().headers()["rsc"]) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        await route.continue();
      };
      await page.route("**/admin/vendas?*", slowRscHandler);
      try {
        await sellerSelect.focus();
        await sellerSelect.selectOption(page2Seller);
        // Simula perda de foco para o body enquanto o RSC lento está em voo
        await page.evaluate(() => {
          (document.activeElement as HTMLElement | null)?.blur();
        });
        await expect(page).toHaveURL(/seller=/);
        await expect(targetRow).toBeVisible();
        await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
        await expect(sellerSelect).toBeFocused();

        // Se o usuário mover o foco para outro campo durante o RSC lento, não rouba o foco
        await sellerSelect.selectOption(prefixBaseSeller);
        await searchInput.focus();
        await expect(poloRow).toBeVisible();
        await expect(page.getByTestId("sales-result-count")).toContainText("1 venda(s)");
        await expect(searchInput).toBeFocused();
      } finally {
        await page.unroute("**/admin/vendas?*", slowRscHandler);
      }

      // 7. CSV autenticado respeita vendedor (inclusive legado e Sem vendedor) e pagamento
      const csvBySeller = await page.request.get(
        `/api/admin/export?type=sales&seller=${encodeURIComponent(page2Seller)}`,
      );
      expect(csvBySeller.status()).toBe(200);
      expect(csvBySeller.headers()["x-record-count"]).toBe("1");
      const csvSellerBody = await csvBySeller.text();
      expect(csvSellerBody).toContain(`Civic Pag2 ${suffix}`);
      expect(csvSellerBody).not.toContain(`Argo Lote ${suffix}`);

      const csvLegacySeller = await page.request.get(
        `/api/admin/export?type=sales&seller=${encodeURIComponent(legacySpacesSeller)}`,
      );
      expect(csvLegacySeller.status()).toBe(200);
      expect(csvLegacySeller.headers()["x-record-count"]).toBe("1");
      expect(await csvLegacySeller.text()).toContain(`Fastback Legado2 ${suffix}`);

      const csvUnassigned = await page.request.get(
        `/api/admin/export?type=sales&seller=__sem_vendedor__&q=${encodeURIComponent(suffix)}`,
      );
      expect(csvUnassigned.status()).toBe(200);
      expect(csvUnassigned.headers()["x-record-count"]).toBe("21");
      const csvUnassignedBody = await csvUnassigned.text();
      expect(csvUnassignedBody).toContain(`Mobi TagVazia ${suffix}`);
      expect(csvUnassignedBody).toContain(`Argo Lote ${suffix} 0`);
      expect(csvUnassignedBody).not.toContain(`Civic Pag2 ${suffix}`);

      const csvByPayment = await page.request.get(
        `/api/admin/export?type=sales&payment=${encodeURIComponent("Carta de crédito")}&q=${encodeURIComponent(suffix)}`,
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
});
