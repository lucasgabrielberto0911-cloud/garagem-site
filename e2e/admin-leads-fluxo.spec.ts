import { test as base, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { readFile } from "node:fs/promises";
import { randomUUID, randomInt } from "node:crypto";
import { ORIGIN_LABELS } from "../src/lib/lead-origin";
import { weeklyLeadSummary } from "../src/lib/lead-funnel";
import { vehiclePath } from "../src/lib/vehicle-slug";
import { wantedStockMatch } from "../src/lib/wanted-stock-match";
import { readFileSync } from "node:fs";
import { accessoryGroup, parseLegend } from "../src/lib/legend-parser";
const fastbackLegend = readFileSync("src/lib/__fixtures__/legend-fastback.txt", "utf8");
import samples from "./public-samples.json";

// playwright.config.ts exige banco local dedicado e notificações desativadas.
const prisma = new PrismaClient();
const password = "senha-ficticia-e2e-123";
const test = base.extend<{ conta: { email: string; prefixo: string }; destinos: string[] }>({
  conta: async ({ page }, executar) => {
    const prefixo = `E2E-${randomUUID()}`;
    const email = `${prefixo}@local.test`.toLowerCase();
    const admin = await prisma.admin.create({ data: { name: prefixo, email, passwordHash: await bcrypt.hash(password, 4) } });
    await page.setExtraHTTPHeaders({ "X-Forwarded-For": `198.18.${randomInt(256)}.${randomInt(1, 255)}` });
    await page.addInitScript(() => localStorage.setItem("garagem_consent", "essential"));
    try { await executar({ email, prefixo }); }
    finally {
      await prisma.leadVenda.deleteMany({ where: { name: { startsWith: prefixo } } });
      const vehicles = await prisma.vehicle.findMany({ where: { model: { startsWith: prefixo } }, select: { id: true } });
      await prisma.sale.deleteMany({ where: { vehicleId: { in: vehicles.map(vehicle => vehicle.id) } } });
      await prisma.commercialDocument.deleteMany({ where: { vehicleId: { in: vehicles.map(vehicle => vehicle.id) } } });
      await prisma.vehicleReservation.deleteMany({ where: { vehicleId: { in: vehicles.map(vehicle => vehicle.id) } } });
      await prisma.vehicle.deleteMany({ where: { model: { startsWith: prefixo } } });
      await prisma.customer.deleteMany({ where: { name: { startsWith: prefixo } } });
      await prisma.adminAudit.deleteMany({ where: { adminId: admin.id } });
      await prisma.admin.delete({ where: { id: admin.id } });
    }
  },
  destinos: [async ({ context }, executar) => {
    const destinos: string[] = [];
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.hostname === "127.0.0.1") return route.continue();
      if (url.hostname === "wa.me") destinos.push(url.href);
      await route.fulfill({ status: 200, body: "Interceptado pelo teste local." });
    });
    await executar(destinos);
  }, { auto: true }],
});
test.afterAll(async () => { await prisma.$disconnect(); });

async function login(page: import("@playwright/test").Page, email: string) {
  expect((await page.request.post("/api/auth/login", { data: { email, password } })).status()).toBe(200);
  // APIRequestContext não envia cookie Secure em HTTP, mesmo no loopback.
  const cookie = (await page.context().cookies()).find(item => item.name === "session");
  expect(cookie).toBeTruthy();
  await page.context().addCookies([{ ...cookie!, secure: false }]);
}

async function avancarEtapa(page: import("@playwright/test").Page, etapa: number) {
  const nav = page.getByRole("navigation", { name: "Etapas do anúncio" });
  const titulo = page.locator("#wizard-title");
  await expect(titulo).toBeVisible();
  const atual = Number((await titulo.innerText()).match(/Etapa (\d) de 4/)![1]);
  for (let proxima = atual + 1; proxima <= etapa; proxima++) {
    await nav.getByRole("button", { name: "Próximo", exact: true }).click();
    await expect(titulo).toContainText(`Etapa ${proxima} de 4`);
  }
}

async function escolherCidade(page: import("@playwright/test").Page) {
  // A cidade fica sempre visível na etapa 3 (Preço e anúncio).
  await page.locator("#vehicle-form").getByRole("button", { name: "Linhares ES", exact: true }).click();
}

async function adicionarFotos(page: import("@playwright/test").Page) {
  const fotos = samples.flatMap(sample => sample.photos).slice(0, 2)
    .map(({ url, thumbnailUrl }) => ({ url, thumbnailUrl }));
  let count = 0;
  await page.route("**/api/upload/master/sign", route => route.fulfill({ status: 503, json: {} }));
  await page.route("**/api/upload", async route => {
    const photo = fotos[count++ % fotos.length];
    await route.fulfill({ json: { url: photo.url, thumbnailUrl: photo.thumbnailUrl } });
  });
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 800; canvas.height = 600;
    canvas.getContext("2d")!.fillRect(0, 0, 800, 600);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const input = page.locator('#secao-fotos input[type="file"]');
  await expect(input).toBeEnabled();
  await input.setInputFiles([1, 2].map(index => ({
    name: `foto-${index}.png`, mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  })));
  await expect.poll(async () => JSON.parse(await page.locator('#vehicle-form [name="photoUrls"]').inputValue()))
    .toEqual(expect.arrayContaining(fotos.map(foto => ({ id: expect.any(String), ...foto }))));
  return fotos;
}

test("login: formulário, senha inválida, sessão protegida e logout", async ({ page, conta }) => {
  await page.goto("/admin/leads");
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("E-mail", { exact: true }).fill(conta.email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-incorreta");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByText("Credenciais inválidas.")).toBeVisible();
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const cookie = (await page.context().cookies()).find(item => item.name === "session");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  expect((await page.request.post("/api/auth/logout")).ok()).toBe(true);
  expect((await page.request.get("/api/admin/leads/veiculos")).status()).toBe(401);
});

test("login: rejeita corpo inválido, origem externa, cookie falso e excesso de tentativas", async ({ page, conta }) => {
  for (const body of ["null", "{", "[]", '{"email":{},"password":[]}',
    JSON.stringify({ email: conta.email }),
    JSON.stringify({ email: "a".repeat(255), password }),
    JSON.stringify({ email: conta.email, password: "a".repeat(257) }),
  ]) {
    const response = await page.request.post("/api/auth/login", { data: body, headers: { "Content-Type": "application/json" } });
    expect(response.status(), body).toBe(400);
    expect(response.headers()["set-cookie"]).toBeUndefined();
  }
  expect((await page.request.post("/api/auth/login", {
    data: "formulário inválido", headers: { "Content-Type": "multipart/form-data" },
  })).status()).toBe(400);
  expect((await page.request.post("/api/auth/login", { data: { email: conta.email, password }, headers: { Origin: "https://externo.test" } })).status()).toBe(403);
  expect((await page.request.get("/api/admin/leads/veiculos", { headers: { Cookie: "session=falso" } })).status()).toBe(401);
  for (let i = 0; i < 8; i++) expect((await page.request.post("/api/auth/login", { data: { email: conta.email, password: "incorreta" } })).status()).toBe(401);
  expect((await page.request.post("/api/auth/login", { data: { email: conta.email, password } })).status()).toBe(429);
});

test("login: trocar a senha invalida a sessão anterior", async ({ page, conta }) => {
  await login(page, conta.email);
  await prisma.admin.update({ where: { email: conta.email }, data: { passwordHash: await bcrypt.hash("nova-senha-ficticia", 4) } });
  expect((await page.request.get("/api/admin/leads/veiculos")).status()).toBe(401);
  await page.goto("/admin/leads");
  await expect(page).toHaveURL(/\/admin\/login/);
});

async function conferirZip(page: import("@playwright/test").Page) {
  const fotos: { url: string }[] = JSON.parse(await page.locator('#vehicle-form [name="photoUrls"]').inputValue());
  const baixadas: string[] = [];
  await page.route("**/api/admin/fotos/jpg?**", async route => {
    baixadas.push(new URL(route.request().url()).searchParams.get("url")!);
    await route.fulfill({ contentType: "image/jpeg", body: Buffer.from(`foto-${baixadas.length}`) });
  });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Baixar todas as fotos em ordem (ZIP)", exact: true }).click();
  const arquivo = await download;
  expect(arquivo.suggestedFilename()).toMatch(/\.zip$/);
  const bytes = await readFile((await arquivo.path())!);
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(baixadas).toEqual(fotos.map(foto => foto.url));
  const texto = bytes.toString();
  expect(texto.indexOf("foto-1")).toBeLessThan(texto.indexOf("foto-2"));
  await page.unroute("**/api/admin/fotos/jpg?**");
}

async function expandirOpcionais(page: import("@playwright/test").Page) {
  // No celular a ficha mostra os primeiros opcionais; "Ver todos" expande.
  const verTodos = page.getByRole("button", { name: /^Ver todos os \d+ opcionais$/ });
  if (await verTodos.count()) await verTodos.click();
}

test("veículo: legenda inteira do Fastback publica 15 opcionais agrupados e permite edição", async ({ page, conta }) => {
  await login(page, conta.email);
  await page.goto("/admin/veiculos/novo");
  const form = page.locator("#vehicle-form");
  await form.locator('[name="brand"]').fill("Honda");
  await form.locator('[name="model"]').fill(conta.prefixo);
  await form.locator('[name="color"]').fill("Branco");
  // Etapa 1 exige os dados obrigatórios; a legenda na etapa 3 sinaliza divergências.
  await form.locator('[name="year"]').fill("2023");
  await form.locator('[name="yearModel"]').fill("2024");
  await form.locator('[name="kmDisplay"]').fill("24.000");
  await form.locator('[name="fuel"]').selectOption({ label: "Flex" });
  await form.locator('[name="transmission"]').selectOption({ label: "Automático" });
  await avancarEtapa(page, 2);
  await adicionarFotos(page);
  await expect(form.getByRole("button", { name: "Baixar todas as fotos em ordem (ZIP)", exact: true })).toBeVisible();
  await conferirZip(page);
  await avancarEtapa(page, 3);
  await form.getByLabel("Colar legenda", { exact: true }).fill(fastbackLegend);
  const parsed = parseLegend(fastbackLegend);
  const aplicados: string[] = JSON.parse(await form.locator('[name="accessories"]').inputValue());
  expect(aplicados).toEqual(parsed.accessories);
  const preview = form.getByLabel("Prévia da legenda", { exact: true });
  await expect(preview.getByLabel("Conforto", { exact: true }).locator("li")).toHaveCount(8);
  await expect(preview.getByLabel("Segurança", { exact: true }).locator("li")).toHaveCount(7);
  await expect(preview.getByLabel("Facilidades", { exact: true }).locator("li")).toHaveCount(2);
  const colorConflict = preview.getByRole("status").filter({ hasText: "Divergência em Cor" });
  await expect(colorConflict).toContainText("Campo mantido: Branco");
  await colorConflict.getByRole("button", { name: "Usar valor da legenda", exact: true }).click();
  await expect(form.locator('[name="color"]')).toHaveValue("Prata");
  // Digitação posterior atualiza dados preenchidos pela própria legenda.
  await form.getByLabel("Colar legenda", { exact: true }).fill(fastbackLegend.replace("106.900", "107.900"));
  await expect(form.locator('[name="priceDisplay"]')).toHaveValue("107.900");
  await form.getByLabel("Colar legenda", { exact: true }).fill(`${fastbackLegend}\nConforto:\n✅ ${"Equipamento ".repeat(15)}`);
  await form.getByRole("button", { name: "Próximo", exact: true }).click();
  await expect(page.locator("#wizard-title")).toContainText("Etapa 3 de 4");
  await expect(form.getByRole("alert")).toContainText("100 caracteres");
  await form.getByLabel("Colar legenda", { exact: true }).fill(fastbackLegend);
  await expect(form.locator('[name="description"]')).toHaveValue(parsed.description);
  await expect(form.locator('[name="priceDisplay"]')).toHaveValue("106.900");
  await avancarEtapa(page, 3);
  await escolherCidade(page);
  await avancarEtapa(page, 4);
  await page.getByRole("button", { name: "Cadastrar veículo", exact: true }).click();
  await expect.poll(() => prisma.vehicle.count({ where: { model: conta.prefixo } })).toBe(1);
  const vehicle = await prisma.vehicle.findFirstOrThrow({ where: { model: conta.prefixo } });
  expect(vehicle.status).toBe("disponivel");
  expect(vehicle.accessories).toEqual(aplicados);
  await expect(page).toHaveURL(`/admin/veiculos/${vehicle.id}`);
  await page.getByRole("navigation", { name: "Etapas do anúncio" }).getByRole("button", { name: /^2\./ }).click();
  await expect(form.getByRole("button", { name: "Baixar todas as fotos em ordem (ZIP)", exact: true })).toBeVisible();
  await conferirZip(page);
  await page.goto(vehiclePath(vehicle));
  expect(vehicle.description).toBe(parsed.description);
  expect(vehicle.price).toBe(106900);
  expect(vehicle.km).toBe(24000);
  expect(vehicle.year).toBe(2023);
  expect(vehicle.yearModel).toBe(2024);
  expect(vehicle.engine).toBe("1.0 Turbo 200, até 130 cv");
  expect(vehicle.transmission).toBe("Automático");
  await expandirOpcionais(page);
  const equipamentos = page.locator("[data-accessory-chips]:visible");
  await expect(equipamentos.locator("[data-accessory-chip]")).toHaveCount(15);
  for (const [group, count] of [["Conforto", 8], ["Segurança", 7], ["Facilidades", 2]] as const) {
    const section = equipamentos.getByRole("region", { name: group, exact: true });
    await expect(section.getByRole("heading", { name: group, exact: true })).toBeVisible();
    await expect(section.locator("li")).toHaveCount(count);
  }
  for (const item of aplicados) await expect(equipamentos.getByText(accessoryGroup(item).text, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  // Edição abre direto na etapa 3 (Preço e anúncio) com a legenda à vista.
  await page.goto(`/admin/veiculos/${vehicle.id}`);
  await expect(page.locator("#wizard-title")).toContainText("Etapa 3 de 4");
  await form.getByLabel("Colar legenda", { exact: true }).fill(fastbackLegend);
  await form.getByRole("button", { name: "Remover ISOFIX", exact: true }).click();
  await expect(form.getByLabel("Colar legenda", { exact: true })).not.toHaveValue(/✅ ISOFIX/);
  const remainingLegend = await form.getByLabel("Colar legenda", { exact: true }).inputValue();
  await form.getByLabel("Colar legenda", { exact: true }).fill(`${remainingLegend}\n`);
  await expect(preview.getByLabel("Segurança", { exact: true }).locator("li")).toHaveCount(6);
  await avancarEtapa(page, 4);
  await form.getByRole("button", { name: "Salvar alterações", exact: true }).click();
  await expect.poll(async () => (await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).accessories).toEqual(aplicados.filter(item => accessoryGroup(item).text !== "ISOFIX"));
  await expect(form.getByRole("button", { name: "Salvar alterações", exact: true })).toBeEnabled();
  await expect(page.getByText("Anúncio salvo com sucesso.", { exact: true })).toBeVisible();
  await page.goto(vehiclePath(vehicle));
  await expandirOpcionais(page);
  await expect(page.locator("[data-accessory-chips]:visible [data-accessory-chip]")).toHaveCount(14);

});

test("veículo: cadastrar, editar, marcar vendido e manter ficha sem preço", async ({ page, conta }) => {
  await login(page, conta.email);
  await page.goto("/admin/veiculos/novo");
  const form = page.locator("#vehicle-form");
  await form.locator('[name="brand"]').fill("Honda");
  await form.locator('[name="model"]').fill(conta.prefixo);
  await form.locator('[name="color"]').fill("Prata");
  await form.locator('[name="year"]').fill(" 2020 ");
  await form.locator('[name="yearModel"]').fill("2021");
  await form.locator('[name="kmDisplay"]').fill("-42000");
  await form.locator('[name="fuel"]').selectOption({ label: "Flex" });
  await form.locator('[name="transmission"]').selectOption({ label: "Manual" });
  await form.getByRole("button", { name: "Próximo", exact: true }).click();
  await expect(form.getByText("Informe KM inteiro entre 0 e 999.999.", { exact: true })).toBeVisible();
  await form.locator('[name="kmDisplay"]').fill("42.000 km");
  await expect(form.getByText("Informe KM inteiro entre 0 e 999.999.", { exact: true })).toHaveCount(0);
  await form.getByRole("button", { name: "Próximo", exact: true }).click();
  await expect(page.locator("#wizard-title")).toContainText("Etapa 2 de 4");
  const fotosEnviadas = await adicionarFotos(page);
  await form.getByRole("button", { name: "Próximo", exact: true }).click();
  await expect(page.locator("#wizard-title")).toContainText("Etapa 3 de 4");
  await form.locator('[name="priceDisplay"]').fill(" R$ 87.654,00 ");
  await form.getByLabel("Colar legenda", { exact: true }).fill("Veículo revisado e bem cuidado.");
  await escolherCidade(page);
  await avancarEtapa(page, 4);
  await form.getByRole("button", { name: "Voltar", exact: true }).click();
  await expect(page.locator("#wizard-title")).toContainText("Etapa 3 de 4");
  await page.getByRole("navigation", { name: "Etapas do anúncio" }).getByRole("button", { name: /^1\./ }).click();
  await expect(page.locator("#wizard-title")).toContainText("Etapa 1 de 4");
  await form.locator('[name="plate"]').fill("abc-1234");
  await expect(form.locator('[name="plate"]')).toHaveAttribute("autocorrect", "off");
  await avancarEtapa(page, 4);
  await page.getByRole("button", { name: "Cadastrar veículo", exact: true }).click();
  await expect.poll(() => prisma.vehicle.count({ where: { model: conta.prefixo } })).toBe(1);
  const vehicle = await prisma.vehicle.findFirstOrThrow({ where: { model: conta.prefixo } });
  expect(vehicle.price).toBe(87654);
  expect(vehicle.km).toBe(42000);
  expect(vehicle.plate).toBe("ABC1234");
  expect(vehicle.doors).toBeNull();
  expect(vehicle.purchasePrice).toBeNull();
  await expect(page).toHaveURL(`/admin/veiculos/${vehicle.id}`);
  const fotosSalvas = await prisma.photo.findMany({
    where: { vehicleId: vehicle.id }, orderBy: { order: "asc" },
    select: { id: true, url: true, thumbnailUrl: true },
  });
  expect(fotosSalvas).toHaveLength(fotosEnviadas.length);
  expect(fotosSalvas.map(({ url, thumbnailUrl }) => ({ url, thumbnailUrl })))
    .toEqual(expect.arrayContaining(fotosEnviadas));
  const tabsNav = page.getByRole("navigation", { name: "Abas da ficha do veículo" });
  for (const label of ["Anúncio", "Iniciar venda", "Custos e docs", "Verificado"]) {
    await expect(tabsNav.getByRole("link", { name: new RegExp(`^${label}`) })).toBeVisible();
  }
  await expect(tabsNav.locator('a[data-vehicle-tab="fotos"]')).toHaveCount(0);
  // Edição abre na etapa 3 (Preço e anúncio).
  await expect(page.locator("#wizard-title")).toHaveText("Etapa 3 de 4: Preço e anúncio");
  await expect(form.locator('[name="photoUrls"]')).toHaveValue(JSON.stringify(fotosSalvas));
  await form.locator('[name="priceDisplay"]').fill("86543.50");
  await page.getByRole("navigation", { name: "Etapas do anúncio" }).getByRole("button", { name: /^2\./ }).click();
  await expect(page.locator("#wizard-title")).toHaveText("Etapa 2 de 4: Fotos e vídeo");
  await expect(form.getByText("Já temos vídeo deste veículo", { exact: true })).toBeVisible();
  await expect(form.locator('[name="priceDisplay"]')).toHaveValue("86.543,50");
  await expect(form.locator('[name="photoUrls"]')).toHaveValue(JSON.stringify(fotosSalvas));
  await page.getByRole("navigation", { name: "Etapas do anúncio" }).getByRole("button", { name: /^3\./ }).click();
  await expect(form.locator('[name="priceDisplay"]')).toBeVisible();
  await expect(form.locator('[name="photoUrls"]')).toHaveValue(JSON.stringify(fotosSalvas));
  await avancarEtapa(page, 4);
  await page.getByRole("button", { name: "Salvar alterações", exact: true }).click();
  await expect.poll(async () => (await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).price).toBe(86543.5);
  await expect(page.getByRole("button", { name: "Salvar alterações", exact: true })).toBeEnabled();
  // Uma falha no servidor após salvar não pode perder a versão usada no próximo save.
  const fotosValidas = await form.locator('[name="photoUrls"]').inputValue();
  await form.locator('[name="photoUrls"]').evaluate((input: HTMLInputElement) => { input.value = "{"; });
  await page.getByRole("button", { name: "Salvar alterações", exact: true }).click();
  await expect(page.getByText("Fotos inválidas.", { exact: true })).toBeVisible();
  await form.locator('[name="photoUrls"]').evaluate((input: HTMLInputElement, fotos) => { input.value = fotos; }, fotosValidas);
  await form.getByRole("button", { name: "Voltar", exact: true }).click();
  await expect(page.locator("#wizard-title")).toHaveText("Etapa 3 de 4: Preço e anúncio");
  await form.locator('[name="priceDisplay"]').fill("85.900");
  await avancarEtapa(page, 4);
  await page.getByRole("button", { name: "Salvar alterações", exact: true }).click();
  await expect.poll(async () => (await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).price).toBe(85900);
  await expect(page.getByRole("button", { name: "Salvar alterações", exact: true })).toBeEnabled();
  expect(await prisma.photo.findMany({
    where: { vehicleId: vehicle.id }, orderBy: { order: "asc" },
    select: { id: true, url: true, thumbnailUrl: true },
  })).toEqual(fotosSalvas);
  const customer = await prisma.customer.create({ data: { name: conta.prefixo, phone: "27988887777" } });
  await tabsNav.getByRole("link", { name: "Iniciar venda", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/vendas/nova\\?veiculo=${vehicle.id}`));
  // A venda abre por navegação do App Router; o estado global de rede não indica prontidão da tela.
  await expect(page.getByPlaceholder("Buscar veículo", { exact: true }))
    .toHaveValue(`${vehicle.brand} ${vehicle.model} ${vehicle.yearModel}`);
  await page.getByPlaceholder("Buscar cliente", { exact: true }).click();
  await page.getByRole("option", { name: new RegExp(conta.prefixo) }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Pagamento", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /À vista\/PIX/ }).click();
  await page.getByLabel("Valor total negociado").fill("85.900,00");
  await page.getByLabel("Valor", { exact: true }).fill("85.900,00");
  await page.getByLabel("Valor", { exact: true }).blur();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisar e gerar contrato", exact: true })).toBeVisible();
  await page.locator("summary", { hasText: "Vendedor (opcional)" }).click();
  await page.getByLabel("Responsável comercial").fill(conta.prefixo);
  await page.getByLabel("Comissão (R$)").fill("0");
  await page.getByRole("button", { name: "Gerar contrato e registrar venda" }).click();
  await expect(page.getByRole("heading", { name: "Venda registrada" })).toBeVisible();
  expect((await prisma.sale.findUniqueOrThrow({ where: { vehicleId: vehicle.id } })).customerId).toBe(customer.id);
  await expect.poll(async () => (await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).status).toBe("vendido");
  await page.goto(vehiclePath(vehicle));
  await expect(page.locator("main")).toContainText(/vendido/i);
  await expect(page.locator("main")).not.toContainText(/86\.543|87\.654/);
  const structured = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(structured.join(" ")).not.toMatch(/"price"\s*:/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("funil: registrar origens, filtrar e persistir etapas e encerramento", async ({ page, conta }) => {
  await login(page, conta.email);
  await page.goto("/admin/leads");
  const details = page.locator("details").filter({ has: page.locator("summary", { hasText: "+ Registrar conversa do WhatsApp" }) });
  await details.locator("summary").click();
  const form = details.locator("form");
  for (const origin of Object.keys(ORIGIN_LABELS)) {
    await form.locator('[name="name"]').fill(`${conta.prefixo}-${origin}`);
    await form.locator('[name="phone"]').fill("27988887766");
    await form.locator('[name="origin"]').selectOption(origin);
    await form.locator('[name="nextAction"]').fill("Confirmar visita");
    await form.locator('[name="date"]').fill("2026-12-01");
    await form.getByRole("button", { name: /Registrar/ }).click();
    await expect.poll(() => prisma.leadVenda.count({ where: { name: `${conta.prefixo}-${origin}`, source: `whatsapp:${origin}` } })).toBe(1);
    await expect(form.getByRole("button", { name: /Registrar/ })).toBeEnabled();
  }
  const lead = await prisma.leadVenda.findFirstOrThrow({ where: { name: `${conta.prefixo}-google` } });
  await page.getByLabel("Filtrar origem").selectOption("whatsapp:google");
  await expect(page).toHaveURL(/origem=whatsapp%3Agoogle/);
  await expect(page.locator(`#lead-${lead.id}`)).toBeVisible();
  await expect(page.locator("li[id^='lead-']")).not.toContainText(`${conta.prefixo}-instagram`);
  await page.goto(`/admin/leads?lead=${lead.id}`);
  const card = page.locator(`#lead-${lead.id}`);
  for (const status of ["visita-marcada", "visitou", "fechado"]) {
    await card.getByLabel("Status do lead").selectOption(status);
    await expect.poll(async () => (await prisma.leadVenda.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe(status);
    await expect(card.getByLabel("Status do lead")).toBeEnabled();
  }
  const saved = await prisma.leadVenda.findUniqueOrThrow({ where: { id: lead.id }, include: { activities: true } });
  expect(saved.nextAction).toBeNull();
  expect(saved.nextActionAt).toBeNull();
  expect(weeklyLeadSummary([saved]).sources[0]).toMatchObject({ label: "Google", conversas: 1, marcadas: 1, visitas: 1, vendas: 1 });
  await page.reload();
  await expect(page.locator(`#status-${lead.id}`)).toHaveValue("fechado");
});

test("alerta desejado: consentimento, gravação, correspondência e encerramento", async ({ page, conta }) => {
  await login(page, conta.email);
  const initialNotices = await page.request.get("/api/admin/avisos");
  expect(initialNotices.status()).toBe(200);
  expect((await initialNotices.json()).kind).toBe("vendas");
  await page.request.post("/api/auth/logout");
  await page.goto("/pedido?q=Honda%20Civic");
  const form = page.locator("[data-missing-model-form] form");
  await form.locator('[name="phone"]').fill("27988887766");
  await form.locator('[name="name"]').fill(conta.prefixo);
  await form.getByRole("button", { name: "Enviar pedido", exact: true }).click();
  expect(await prisma.leadVenda.count({ where: { name: conta.prefixo } })).toBe(0);
  await form.getByRole("checkbox", { name: /Autorizo/ }).check();
  await form.getByRole("button", { name: "Enviar pedido", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pedido recebido" })).toBeVisible();
  const lead = await prisma.leadVenda.findFirstOrThrow({ where: { name: conta.prefixo } });
  expect(lead.source).toBe("nao-encontrou");
  const vehicles = await prisma.vehicle.findMany({
    where: { status: "disponivel", historical: false },
    select: { id: true, brand: true, model: true, version: true, yearModel: true, price: true, km: true, transmission: true, status: true, historical: true },
  });
  expect(vehicles.some((vehicle) => Boolean(wantedStockMatch(lead, vehicle)))).toBe(true);
  await login(page, conta.email);
  const notices = await page.request.get("/api/admin/avisos");
  expect(notices.status()).toBe(200);
  expect((await notices.json()).items.some((item: { id: string }) => item.id.startsWith(`${lead.id}:`))).toBe(false);
  await page.goto(`/admin/leads?lead=${lead.id}`);
  await page.locator(`#status-${lead.id}`).selectOption("perdido");
  await expect.poll(async () => (await prisma.leadVenda.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("perdido");
  const closedLead = await prisma.leadVenda.findUniqueOrThrow({ where: { id: lead.id } });
  expect(vehicles.some((vehicle) => Boolean(wantedStockMatch(closedLead, vehicle)))).toBe(false);
});

test("avaliação: formulário salva lead com origem e mostra recibo", async ({ page, conta }) => {
  await login(page, conta.email);
  const beforeResponse = await page.request.get("/api/admin/badge");
  expect(beforeResponse.status()).toBe(200);
  const badgeBefore = await beforeResponse.json();
  expect(badgeBefore).not.toHaveProperty("count");
  expect(badgeBefore).not.toHaveProperty("carWarnings");
  await page.request.post("/api/auth/logout");
  await page.goto(`/vender?interesse=${samples[0].id}`);
  const form = page.locator("#conteudo form").filter({ has: page.locator('[name="plate"]') });
  await form.getByText("Complementar com placa, km ou fotos (opcional)", { exact: true }).click();
  for (const [field, value] of Object.entries({ name: conta.prefixo, phone: "27988887766", brand: "Honda", model: "Civic", year: "2020", plate: "ABC1D23", km: "42000", notes: "Avaliação fictícia" })) {
    await form.locator(`[name="${field}"]`).fill(value);
  }
  await form.getByRole("button", { name: "Solicitar avaliação", exact: true }).click();
  await expect.poll(() => prisma.leadVenda.count({ where: { name: conta.prefixo } })).toBe(1);
  const lead = await prisma.leadVenda.findFirstOrThrow({ where: { name: conta.prefixo } });
  expect(lead).toMatchObject({ source: "vender", status: "novo", plate: "ABC1D23", km: 42000, interestVehicleId: samples[0].id });
  await expect(page.locator("#sell-form-receipt-heading")).toBeVisible();
  await login(page, conta.email);
  const badge = await (await page.request.get("/api/admin/badge")).json();
  expect(badge).toEqual({
    costWarnings: expect.any(Number),
    notifications: badge.costWarnings,
  });
  expect(badge.notifications).toBe(badgeBefore.notifications);
});

test("WhatsApp: clique interceptado conserva veículo, origem e eventos do catálogo", async ({ page, destinos }) => {
  await page.addInitScript(() => {
    localStorage.setItem("garagem_consent", "accepted");
    (window as unknown as { fbq: unknown }).fbq = (...args: unknown[]) => {
      const target = window as unknown as { eventosE2E: unknown[][] };
      (target.eventosE2E ??= []).push(args);
    };
  });
  await page.goto(`${vehiclePath(samples[0])}?utm_source=instagram`);
  const link = page.viewportSize()!.width < 1024
    ? page.getByRole("link", { name: /^Chamar no WhatsApp/ })
    : page.locator('[data-ficha-page] aside').getByRole("link", { name: "Falar no WhatsApp", exact: true });
  await link.click();
  await expect.poll(() => destinos.length).toBe(1);
  const message = new URL(destinos[0]).searchParams.get("text");
  expect(message).toContain(samples[0].model);
  expect(message).toContain("Vim pelo Instagram.");
  const events = await page.evaluate(() => (window as unknown as { eventosE2E: unknown[][] }).eventosE2E);
  for (const name of ["AddToCart", "Lead"]) {
    expect(events).toContainEqual([
      "track",
      name,
      expect.objectContaining({ content_ids: [samples[0].id], content_type: "vehicle" }),
      expect.objectContaining({ eventID: expect.stringMatching(/\S+/) }),
    ]);
  }
});
