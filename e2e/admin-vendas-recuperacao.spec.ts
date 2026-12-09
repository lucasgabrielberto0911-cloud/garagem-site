import { test as base, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/");
const localDatabase = process.env.E2E_TEST === "1" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) &&
  ["/ci", "/garagem_e2e"].includes(database.pathname);
const db = new PrismaClient();
const test = base.extend<{ vehicle: { id: string; model: string } }>({
  vehicle: async ({ page, context, baseURL }, executar) => {
    const suffix = randomUUID();
    const email = `recuperacao-${suffix}@local.test`;
    const password = "recuperacao-local-123";
    const admin = await db.admin.create({ data: {
      name: "Teste de recuperação", email, passwordHash: await bcrypt.hash(password, 4),
    } });
    const vehicle = await db.vehicle.create({ data: {
      brand: "Volkswagen", model: `Recuperação ${suffix}`, year: 2022, yearModel: 2023,
      km: 20000, price: 80000, fuel: "Flex", transmission: "Automático", featured: true,
      costs: { create: { kind: "mecanica", amount: 250, description: "Revisão de teste" } },
    } });
    try {
      await page.setExtraHTTPHeaders({ "X-Forwarded-For": `198.18.${randomInt(256)}.${randomInt(1, 255)}` });
      const login = await page.request.post("/api/auth/login", { data: { email, password } });
      expect(login.ok()).toBeTruthy();
      const cookie = login.headers()["set-cookie"].split(";")[0];
      await context.addCookies([{ name: "session", value: cookie.slice("session=".length), url: baseURL!, httpOnly: true, sameSite: "Lax" }]);
      await executar(vehicle);
    } finally {
      const sale = await db.sale.findUnique({ where: { vehicleId: vehicle.id } });
      await db.sale.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.commercialDocument.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.vehicleReservation.deleteMany({ where: { vehicleId: vehicle.id } });
      await db.vehicle.delete({ where: { id: vehicle.id } });
      if (sale?.customerId) await db.customer.delete({ where: { id: sale.customerId } });
      await db.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await db.adminDraft.deleteMany({ where: { adminId: admin.id } });
      await db.admin.delete({ where: { id: admin.id } });
    }
  },
});
test.beforeEach(async ({ context }) => {
  await context.route("**/fotos/**", route => route.fulfill({ path: "public/branding/placeholder-car.png", contentType: "image/png" }));
  await context.route("**/_next/image?**", route => route.fulfill({ path: "public/branding/placeholder-car.png", contentType: "image/png" }));
  await context.route("**/*.supabase.co/storage/**", route => route.abort());
});

test.skip(!localDatabase, "Requer banco local dedicado e E2E_TEST=1.");
test.afterAll(async () => { await db.$disconnect(); });

async function openVehicleMenu(page: Page, vehicle: { model: string }) {
  await page.getByRole("button", { name: new RegExp(`^Mais ações:.*${vehicle.model}`) }).click();
}

async function openSimpleSale(page: Page, vehicle: { model: string }) {
  await page.goto(`/admin/veiculos?q=${encodeURIComponent(vehicle.model)}`);
  await openVehicleMenu(page, vehicle);
  await page.getByRole("button", { name: /^Marcar vendido sem contrato/ }).click();
  return page.getByRole("dialog", { name: "Marcar vendido sem contrato" });
}

async function advanceSale(page: Page, heading: string) {
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
}

async function expectSale(vehicleId: string, price: number) {
  const vehicle = await db.vehicle.findUniqueOrThrow({
    where: { id: vehicleId }, include: { sale: { include: { customer: true, afterSaleTasks: true } }, costs: true },
  });
  expect(vehicle.status).toBe("vendido");
  expect(vehicle.featured).toBe(false);
  expect(vehicle.sale?.salePrice).toBe(price);
  expect(vehicle.sale?.customer?.name).toBe("Comprador de teste");
  expect(vehicle.sale?.saleDate).toBeInstanceOf(Date);
  expect(vehicle.sale?.afterSaleTasks).toHaveLength(4);
  expect(vehicle.costs.map(cost => cost.amount)).toEqual([250]);
  return vehicle.sale!;
}

test("listagem abre anúncio e operação sem erro", async ({ page, vehicle }) => {
  const list = await page.request.get(`/api/admin/veiculos?q=${encodeURIComponent(vehicle.model)}`);
  expect(list.status()).toBe(200);
  await page.goto(`/admin/veiculos?q=${encodeURIComponent(vehicle.model)}`);
  await page.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/veiculos/${vehicle.id}$`));
  await expect(page.getByRole("heading", { name: `Volkswagen ${vehicle.model}`, exact: true })).toBeVisible();
  await expect(page.locator('[name="model"]')).toHaveValue(vehicle.model);
  await page.getByRole("link", { name: /^Custos e docs/ }).click();
  await expect(page.getByText("Mecânica / revisão · Revisão de teste", { exact: true })).toBeVisible();
});

test("venda simples fecha modal, preserva custos e não gera faturamento", async ({ page, vehicle }) => {
  const dialog = await openSimpleSale(page, vehicle);
  const response = page.waitForResponse(response => response.url().endsWith(`/api/admin/vehicles/${vehicle.id}/sell`));
  await dialog.getByRole("button", { name: "Marcar vendido sem contrato", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(dialog).toBeHidden();
  const saved = await db.vehicle.findUniqueOrThrow({ where: { id: vehicle.id }, include: { sale: true, costs: true } });
  expect(saved.status).toBe("vendido");
  expect(saved.featured).toBe(false);
  expect(saved.sale).toBeNull();
  expect(saved.costs.map(cost => cost.amount)).toEqual([250]);
  expect(await db.commercialDocument.count({ where: { vehicleId: vehicle.id } })).toBe(0);
  expect(await db.adminAudit.count({ where: { entityId: vehicle.id, action: "vehicle.status" } })).toBe(1);
});

test("falha simples fecha confirmação, mantém veículo e permite tentar novamente", async ({ page, vehicle }) => {
  const endpoint = `**/api/admin/vehicles/${vehicle.id}/sell`;
  let attempts = 0;
  await page.route(endpoint, route => {
    attempts++;
    return route.fulfill({ status: 500, json: { ok: false, message: "Não foi possível marcar o veículo como vendido." } });
  }, { times: 1 });
  const dialog = await openSimpleSale(page, vehicle);
  await dialog.getByRole("button", { name: "Marcar vendido sem contrato", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Não foi possível marcar o veículo como vendido.", { exact: true })).toBeVisible();
  expect(attempts).toBe(1);
  expect((await db.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).status).toBe("disponivel");
  expect(await db.sale.count({ where: { vehicleId: vehicle.id } })).toBe(0);
  await openVehicleMenu(page, vehicle);
  await page.getByRole("button", { name: /^Marcar vendido sem contrato/ }).click();
  await dialog.getByRole("button", { name: "Marcar vendido sem contrato", exact: true }).click();
  await expect.poll(async () => (await db.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).status).toBe("vendido");
  await expect(dialog).toBeHidden();
});

test("API completa registra comprador, valor e pós-venda atomicamente", async ({ page, vehicle }) => {
  const response = await page.request.patch(`/api/admin/vehicles/${vehicle.id}/sell`, { data: {
    buyerName: "Comprador de teste", buyerPhone: "27988887777", salePrice: 78000, paymentMethod: "Pix",
  } });
  expect(response.status()).toBe(200);
  const sale = await expectSale(vehicle.id, 78000);
  expect((await response.json()).saleId).toBe(sale.id);
  expect((await page.request.patch(`/api/admin/vehicles/${vehicle.id}/sell`, { data: {} })).status()).toBe(409);
  expect(await db.sale.count({ where: { vehicleId: vehicle.id } })).toBe(1);
});

test("venda rápida reaproveita cliente de mesmo nome e telefone, sem duplicar", async ({ page, vehicle }) => {
  const phone = `279${randomInt(10_000_000, 99_999_999)}`;
  const existing = await db.customer.create({ data: { name: "Comprador de teste", phone } });
  const response = await page.request.patch(`/api/admin/vehicles/${vehicle.id}/sell`, { data: {
    buyerName: "Comprador de teste", buyerPhone: phone, salePrice: 78000, paymentMethod: "Pix",
  } });
  expect(response.status()).toBe(200);
  expect(await db.customer.count({ where: { phone } })).toBe(1);
  expect((await db.sale.findUniqueOrThrow({ where: { vehicleId: vehicle.id } })).customerId).toBe(existing.id);
});

test("venda rápida com telefone de outro nome é recusada e manda para o assistente", async ({ page, vehicle }) => {
  const phone = `279${randomInt(10_000_000, 99_999_999)}`;
  const other = await db.customer.create({ data: { name: "Outra pessoa de teste", phone } });
  try {
    const response = await page.request.patch(`/api/admin/vehicles/${vehicle.id}/sell`, { data: {
      buyerName: "Comprador de teste", buyerPhone: phone, salePrice: 78000, paymentMethod: "Pix",
    } });
    expect(response.status()).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, nextUrl: `/admin/vendas/nova?veiculo=${vehicle.id}` });
    expect(await db.sale.count({ where: { vehicleId: vehicle.id } })).toBe(0);
    expect((await db.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).status).toBe("disponivel");
  } finally {
    await db.customer.delete({ where: { id: other.id } });
  }
});

test("reserva com sinal na venda rápida manda para o assistente", async ({ page, vehicle }) => {
  const customer = await db.customer.create({ data: { name: "Reserva de teste", phone: `279${randomInt(10_000_000, 99_999_999)}` } });
  await db.vehicleReservation.create({ data: { vehicleId: vehicle.id, customerId: customer.id, deposit: 1000, expiresAt: new Date(Date.now() + 86_400_000) } });
  try {
    const response = await page.request.patch(`/api/admin/vehicles/${vehicle.id}/sell`, { data: {} });
    expect(response.status()).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, nextUrl: `/admin/vendas/nova?veiculo=${vehicle.id}` });
    expect(await db.sale.count({ where: { vehicleId: vehicle.id } })).toBe(0);
  } finally {
    await db.vehicleReservation.deleteMany({ where: { vehicleId: vehicle.id } });
    await db.customer.delete({ where: { id: customer.id } });
  }
});

test("fluxo completo valida cada etapa, preserva campos ao voltar, sem abrir venda simples, e grava contrato", async ({ page, vehicle }) => {
  test.setTimeout(90_000);
  await page.goto(`/admin/veiculos?q=${encodeURIComponent(vehicle.model)}`);
  await openVehicleMenu(page, vehicle);
  await page.getByRole("button", { name: /^Registrar venda completa/ }).click();
  await page.getByRole("dialog", { name: "Registrar venda completa" }).getByRole("button", { name: "Registrar venda completa", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/vendas/nova\\?veiculo=${vehicle.id}`));
  await expect(page.getByRole("dialog", { name: "Marcar vendido sem contrato" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Carro e comprador", exact: true })).toBeVisible();
  await page.getByLabel("Cadastrar cliente nesta venda").check();
  await page.getByLabel("Nome", { exact: true }).fill("Comprador de teste");
  await page.getByLabel("Telefone", { exact: true }).fill("123");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "telefone do comprador com DDD" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Carro e comprador", exact: true })).toBeVisible();
  await page.getByLabel("Telefone", { exact: true }).fill("27988887777");
  await expect(page.getByLabel("Telefone", { exact: true })).toHaveValue("(27) 98888-7777");
  await advanceSale(page, "Pagamento");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Escolha pelo menos uma forma de pagamento" })).toBeVisible();
  await page.getByLabel("Valor total negociado").fill("78.000,00");
  await page.getByRole("button", { name: /À vista\/PIX/ }).click();
  await page.getByRole("button", { name: /Usar o restante/ }).click();
  await advanceSale(page, "Revisar e gerar contrato");
  await expect(page.getByText(/No contrato vai sair em branco:/)).toBeVisible();
  await page.locator("summary", { hasText: "Vendedor (opcional)" }).click();
  await page.getByLabel("Responsável comercial").fill("Vendedor de teste");
  await page.getByLabel("Comissão (R$)").fill("0");
  expect(await db.sale.count({ where: { vehicleId: vehicle.id } })).toBe(0);
  for (const heading of ["Pagamento", "Carro e comprador"]) {
    await page.getByRole("button", { name: "Voltar", exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Comprador de teste");
  for (const heading of ["Pagamento", "Revisar e gerar contrato"]) await advanceSale(page, heading);
  await page.getByRole("button", { name: "Gerar contrato e registrar venda" }).click();
  await expect(page.getByRole("heading", { name: "Venda registrada", exact: true })).toBeVisible();
  const sale = await expectSale(vehicle.id, 78000);
  const contract = await db.commercialDocument.findFirstOrThrow({ where: { vehicleId: vehicle.id, kind: "contrato" } });
  expect(contract.snapshot).toMatchObject({ saleId: sale.id, total: 78000, customerId: sale.customerId });
  await expect(page.locator(`a[href="/api/admin/documentos/${contract.id}?inline"]`)).toBeVisible();
  await page.getByRole("link", { name: "Ver carro vendido", exact: true }).click();
  await expect(page.getByTestId("sold-vehicle-view")).toBeVisible();
  await expect(page.getByText("VENDIDO", { exact: true })).toBeVisible();
  await expect(page.getByText("Sugestão de preço por giro")).toHaveCount(0);
  await expect(page.getByText("Reserva com sinal e prazo")).toHaveCount(0);
  await expect(page.getByText("Checklist interno")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Iniciar venda" })).toHaveCount(0);
  await expect(page.locator("details#acervo")).not.toHaveAttribute("open", "");
  await expect(page.getByText("Mecânica / revisão · Revisão de teste", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Editar venda", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/vendas\\?venda=${sale.id}`));
});

test("vendido abre pela listagem de Vendas, exibe lucro, omite barra Reservar no mobile e bloqueia contrato com venda suja", async ({ page, vehicle }) => {
  test.setTimeout(90_000);
  const customer = await db.customer.create({
    data: { name: "Cliente Listagem Vendas", phone: `279${randomInt(10_000_000, 99_999_999)}` },
  });
  await db.vehicle.update({
    where: { id: vehicle.id },
    data: { status: "vendido", purchasePrice: 60000 },
  });
  const sale = await db.sale.create({
    data: {
      vehicleId: vehicle.id,
      customerId: customer.id,
      salePrice: 78000,
      paymentMethod: "À vista (Pix/dinheiro)",
      saleDate: new Date("2024-05-10T12:00:00Z"),
    },
  });

  await page.goto(`/admin/vendas?q=${encodeURIComponent(vehicle.model)}`);
  await page.getByRole("link", { name: new RegExp(`Volkswagen ${vehicle.model}`) }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/veiculos/${vehicle.id}\\?view=operacao`));
  await expect(page.getByTestId("sold-vehicle-view")).toBeVisible();
  await expect(page.getByText("VENDIDO", { exact: true })).toBeVisible();
  await expect(page.getByText("Lucro", { exact: true })).toBeVisible();
  await expect(page.getByText(/17\.750,00/)).toBeVisible();
  await expect(page.getByText("Mecânica / revisão · Revisão de teste", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Reservar", exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Ações rápidas" })).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/admin/vendas?period=30&q=termo-sem-correspondencia-xyz&venda=${sale.id}#contrato`);
  const contractDetails = page.locator("details#contrato");
  await expect(contractDetails).toHaveAttribute("open", "");
  const issueBtn = contractDetails.getByRole("button", { name: "Emitir contrato desta venda", exact: true });
  await expect(issueBtn).toBeEnabled();

  await page.locator('textarea[name="notes"]').fill("Alteração pendente antes de emitir");
  await expect(contractDetails.getByText(/Há alterações não salvas na venda acima/)).toBeVisible();
  await expect(issueBtn).toBeDisabled();
});

test("vendido sem Sale mostra aviso e atalho Abrir assistente de venda funciona no diálogo", async ({ page, vehicle }) => {
  const dialog = await openSimpleSale(page, vehicle);
  await dialog.getByRole("button", { name: "Abrir assistente de venda", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/vendas/nova\\?veiculo=${vehicle.id}`));

  await db.vehicle.update({ where: { id: vehicle.id }, data: { status: "vendido" } });
  await page.goto(`/admin/veiculos/${vehicle.id}?view=operacao`);
  await expect(page.getByTestId("sold-vehicle-view")).toBeVisible();
  await expect(page.getByText("Venda não registrada", { exact: true })).toBeVisible();
  await expect(
    page.locator(`a[href="/admin/vendas/nova?veiculo=${vehicle.id}"]`, { hasText: "Registrar dados da venda" }),
  ).toBeVisible();
});

test("rascunho do assistente restaura veículo, cliente e vendedor após recarregar a página", async ({ page, vehicle }) => {
  test.setTimeout(90_000);
  const customer = await db.customer.create({
    data: { name: `Cliente Rascunho ${randomUUID().slice(0, 8)}`, phone: `279${randomInt(10_000_000, 99_999_999)}` },
  });
  try {
    await page.goto("/admin/vendas/nova");
    await page.getByLabel("Buscar veículo").fill(vehicle.model);
    await page.getByRole("option", { name: new RegExp(vehicle.model) }).click();
    await page.getByLabel("Buscar cliente").fill(customer.name);
    await page.getByRole("option", { name: new RegExp(customer.name) }).click();
    await advanceSale(page, "Pagamento");
    await page.getByRole("button", { name: /À vista\/PIX/ }).click();
    await page.getByRole("button", { name: /Usar o restante/ }).click();
    await advanceSale(page, "Revisar e gerar contrato");
    await page.locator("summary", { hasText: "Vendedor (opcional)" }).click();
    await page.getByLabel("Responsável comercial").fill("Lucas Rascunho");
    await expect(page.getByRole("status").filter({ hasText: "Rascunho guardado" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("status").filter({ hasText: "Rascunho recuperado" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Revisar e gerar contrato", exact: true })).toBeVisible();
    await expect(page.getByText(new RegExp(`Volkswagen ${vehicle.model}`))).toBeVisible();
    await expect(page.getByText(new RegExp(customer.name))).toBeVisible();
    await expect(page.getByLabel("Responsável comercial")).toHaveValue("Lucas Rascunho");
  } finally {
    await db.customer.deleteMany({ where: { id: customer.id } });
  }
});
