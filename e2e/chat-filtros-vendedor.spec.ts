import { test, expect } from "@playwright/test";
import { runChatTurn } from "../src/lib/chat-turn";
import type { ChatVehicleRecord } from "../src/lib/chat-stock";
import { toChatVehicleCard } from "../src/lib/chat-cards";

test.beforeEach(async ({ page }) => {
  await page.route("**/fotos/**", route => route.fulfill({ path: "public/branding/placeholder-car.png" }));
  await page.route("https://**.supabase.co/**", route => route.abort());
});

const car = (id: string, model: string, price: number, transmission = "Manual"): ChatVehicleRecord => ({
  id, brand: "Fiat", model, price, transmission, yearModel: 2016, version: "1.0", engine: "1.0",
  km: 50000, category: "carro", color: "Branco", fuel: "Flex",
});
const stock = [
  car("weekend", "Palio Weekend", 47900), car("palio", "Palio", 24900), car("gol", "Gol", 32900),
  car("hb", "HB20", 49900, "Automático"), car("fox", "Fox", 45900, "Automático"),
  car("duster", "Duster", 54900, "Automático"), car("lancer", "Lancer", 62900, "Automático"),
  car("city", "City", 69900, "Automático"), car("civic", "Civic", 74900, "Automático"),
  { ...car("cg", "CG 160", 17000), brand: "Honda", category: "moto", engine: "160cc" },
];

async function openChat(page: import("@playwright/test").Page) {
  if (page.viewportSize()!.width >= 1024) {
    await page.locator(".site-chat-launcher").click();
  } else {
    await page.getByRole("button", { name: "Ajuda para escolher", exact: true }).first().click();
  }
}

test("contato principal do WhatsApp leva contexto e links dos carros sem duplicar botões", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("garagem_consent", "essential"));
  const vehicles = stock.filter(vehicle => ["hb", "fox"].includes(vehicle.id)).map(toChatVehicleCard);
  await page.route("**/api/chat", route => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ reply: "Estas opções atendem ao que você procura.", vehicles }),
  }));
  await page.goto("/estoque");
  await openChat(page);
  const dialog = page.getByRole("dialog", { name: "Garagem", exact: true });
  await dialog.locator("textarea").fill("automático até 70 mil");
  await dialog.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(dialog).toHaveAttribute("aria-busy", "false");
  const answer = dialog.locator('[data-chat-latest="1"]');
  // Sem WhatsApp repetido em cada card ou no cabeçalho.
  await expect(dialog.locator('[data-chat-vehicle] a[href*="wa.me"]')).toHaveCount(0);
  await expect(dialog.locator('header a[href*="wa.me"]')).toHaveCount(0);
  await expect(answer.getByRole("link", { name: /Chamar consultor/ })).toHaveCount(0);
  const mainButton = dialog.locator("[data-chat-quick-actions]").getByRole("link", { name: "Falar no WhatsApp" });
  await expect(mainButton).toBeVisible();
  const href = (await mainButton.getAttribute("href"))!;
  expect(href).toMatch(/^https:\/\/wa\.me\/5527996330706\?/);
  const finalMessage = new URL(href).searchParams.get("text")!;
  for (const vehicle of vehicles) {
    expect(finalMessage).toContain(`${vehicle.brand} ${vehicle.model}`);
    expect(finalMessage).toContain(String(vehicle.year));
    expect(finalMessage).toContain(`https://www.suagaragem.net${vehicle.href}`);
  }
  expect(finalMessage).toMatch(/automáticos até R\$\s*70\.000/);
  await expect(mainButton).toHaveCSS("font-family", /Sora/);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("vendedor mantém filtros, lembra todos os IDs e oferece continuidade sem repetir", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("garagem_consent", "essential"));
  const payloads: Array<{ shownVehicleIds: string[]; previousVehicleIds: string[]; historico: unknown[]; searchHistory: Array<{ content: string }> }> = [];
  // Usa a regra real de seleção com estoque fixo; o navegador envia o histórico real.
  await page.route("**/api/chat", async route => {
    const body = route.request().postDataJSON();
    payloads.push(body);
    const result = await runChatTurn({ ...body, stock, generate: async () => { throw new Error("Busca determinística"); } });
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(result) });
  });
  await page.goto("/estoque");
  await openChat(page);
  const dialog = page.getByRole("dialog", { name: "Garagem", exact: true });
  const send = async (question: string) => {
    await dialog.locator("textarea").fill(question);
    await dialog.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(dialog).toHaveAttribute("aria-busy", "false");
    return dialog.locator('[data-chat-latest="1"]');
  };

  let answer = await send("Manual de 45 a 50 mil");
  await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(1);
  await expect(answer.getByRole("link", { name: /Fiat Palio Weekend.*2016/ })).toBeVisible();
  answer = await send("outro");
  await expect(answer).toContainText("Manual nessa faixa é só esse");
  await expect(answer).toContainText("Mas tenho automáticos nessa faixa");
  await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(2);
  await expect(answer).not.toContainText(/Palio Weekend|Gol|CG 160/);
  answer = await send("outros");
  await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(0);
  await expect(answer).toContainText("Não tenho outras opções próximas sem repetir");
  await expect(answer).toContainText("Quer considerar outro câmbio ou ampliar");
  expect(new Set(payloads[2].shownVehicleIds)).toEqual(new Set(["weekend", "hb", "fox"]));
  expect(new Set(payloads[2].previousVehicleIds)).toEqual(new Set(["hb", "fox"]));

  // A primeira pergunta sai tanto das 12 mensagens da API quanto das 24 salvas na tela.
  for (let index = 0; index < 10; index++) {
    answer = await send("tem mais?");
    await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(0);
    await expect(answer).not.toContainText(/Gol|CG 160|HB20|Fox/);
  }
  expect(payloads.at(-1)?.historico).toHaveLength(12);
  expect(payloads.at(-1)?.searchHistory[0].content).toBe("Manual de 45 a 50 mil");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("garagem_site_chat_history_v3")?.includes("searchContext"))).toBe(true);
  await page.reload();
  await openChat(page);
  answer = await send("outros");
  await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(0);
  expect(payloads.at(-1)?.searchHistory[0].content).toBe("Manual de 45 a 50 mil");
  expect(new Set(payloads.at(-1)?.shownVehicleIds)).toEqual(new Set(["weekend", "hb", "fox"]));

  await dialog.getByRole("button", { name: "Nova conversa", exact: true }).click();
  answer = await send("automático até 70 mil");
  const firstIds = await answer.locator("[data-chat-vehicle]").evaluateAll(elements => elements.map(element => element.getAttribute("data-chat-vehicle")));
  expect(payloads.at(-1)?.shownVehicleIds).toEqual([]);
  answer = await send("mais");
  await expect(answer.locator("[data-chat-vehicle]")).toHaveCount(2);
  const nextIds = await answer.locator("[data-chat-vehicle]").evaluateAll(elements => elements.map(element => element.getAttribute("data-chat-vehicle")));
  expect(nextIds.every(id => !firstIds.includes(id))).toBe(true);
  await expect(answer).not.toContainText(/Civic|CG 160/);

  await dialog.getByRole("button", { name: "Nova conversa", exact: true }).click();
  answer = await send("tem moto?");
  await expect(answer.locator('[data-chat-vehicle="cg"]')).toHaveCount(1);
  await expect(answer).toContainText("Honda CG 160");
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});
