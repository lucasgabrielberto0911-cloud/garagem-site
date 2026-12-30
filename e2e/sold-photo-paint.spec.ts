import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
import samples from "./public-samples.json";
import {vehiclePath,vehicleSlug} from "../src/lib/vehicle-slug";

const available=samples[0];
const sold={...available,id:"ce2esold000000000000000001"};

test("ficha vendida: WhatsApp convida para similares sem o preço antigo",async({page,request})=>{
  await page.addInitScript(()=>localStorage.setItem("garagem_consent","essential"));
  await page.route("**/fotos/**",route=>route.fulfill({contentType:"image/png",body:readFileSync("public/branding/placeholder-car.png")}));
  const response=await request.get(vehiclePath(sold));
  expect(response.status()).toBe(200);
  await page.goto(vehiclePath(sold));
  await expect(page).toHaveTitle(/\(vendido\)/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content",/noindex.*follow/);
  const nav=page.getByRole("navigation",{name:"Continuar procurando"});
  await expect(nav.getByRole("link",{name:"Ver entregas e histórico da loja"})).toHaveAttribute("href","/vendidos");
  await expect(nav.getByRole("link",{name:/^Outros .+ disponíveis$/})).toHaveAttribute("href",/^\/estoque\?brand=/);
  await expect(nav.getByRole("link",{name:/disponíveis$/})).toHaveCount(2);
  expect(await nav.textContent()).not.toMatch(/R\$|74[.,]?900/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const similar=page.locator('[data-similar-vehicles]').getByRole("link",{name:"Pedir outros nesta faixa",exact:true});
  await expect(similar).toHaveAttribute("href",/^https:\/\/wa\.me\/5527996330706\?/);
  const links=await page.locator('a[href^="https://wa.me/"]').evaluateAll(elements=>elements.map(element=>(element as HTMLAnchorElement).href));
  const messages=links.map(href=>new URL(href)).filter(url=>url.searchParams.get("utm_content")===vehicleSlug(sold));
  expect(messages.length).toBeGreaterThan(0);
  for(const url of messages){
    expect(url.pathname).toBe("/5527996330706");
    expect(url.searchParams.get("text")).not.toMatch(/R\$|74[.,]?900|simular|vídeo/);
  }
  expect(new URL((await similar.getAttribute("href"))!).searchParams.get("text")).toMatch(/opções parecidas no estoque/);
  // A ficha vendida oferece a ajuda no cabeçalho mobile; no desktop, só WhatsApp.
  if(page.viewportSize()!.width<1024){
    await page.getByRole("button",{name:"Ajuda para escolher",exact:true}).first().click();
    const chat=page.getByRole("dialog",{name:"Garagem",exact:true});
    const chatContact=chat.locator("[data-chat-quick-actions]").getByRole("link",{name:"Falar no WhatsApp",exact:true});
    const chatMessage=new URL((await chatContact.getAttribute("href"))!).searchParams.get("text");
    expect(chatMessage).toMatch(/já foi vendido.*opções parecidas no estoque/);
    expect(chatMessage).not.toMatch(/R\$|74[.,]?900/);
    await chat.getByRole("button",{name:"Fechar chat",exact:true}).click();
  }
  await page.goto(vehiclePath(available));
  const interest=page.locator('[data-ficha-page] aside').getByRole("link",{name:"Falar no WhatsApp",exact:true,includeHidden:true});
  expect(new URL((await interest.getAttribute("href"))!).searchParams.get("text")).toMatch(/por R\$\s*74\.900/);
});

test("home e estoque entregam fotos visíveis mesmo com JavaScript desligado",async({browser,page,baseURL})=>{
  const context=await browser.newContext({javaScriptEnabled:false,viewport:page.viewportSize()!,baseURL:baseURL||String(test.info().project.use.baseURL)});
  try{
    await context.route("**/fotos/**",route=>route.fulfill({contentType:"image/png",body:readFileSync("public/branding/placeholder-car.png")}));
    const staticPage=await context.newPage();
    for(const path of ["/","/estoque"]){
      await staticPage.goto(path);
      const photo=staticPage.locator("article.listing-card img").first();
      await expect(photo).toBeVisible();
      await expect(staticPage.locator("article.listing-card")).toHaveCount(3);
    }
  }finally{await context.close();}
});

test("capas visíveis antes de baixar o JavaScript e sem mudar de tamanho na hidratação",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("garagem_consent","essential"));
  await page.route("**/fotos/**",route=>route.fulfill({contentType:"image/png",body:readFileSync("public/branding/placeholder-car.png")}));
  for(const path of ["/","/estoque",vehiclePath(available)]){
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    const pattern="**/_next/static/**/*.js";
    await page.route(pattern,async route=>{await gate;await route.continue().catch(()=>{});});
    try{
      await page.goto(path,{waitUntil:"commit"});
      const photo=page.locator(path===vehiclePath(available)?".gallery-frame img":"article.listing-card img").first();
      await expect(photo).toBeVisible();
      await expect.poll(()=>photo.evaluate(image=>(image as HTMLImageElement).complete&&(image as HTMLImageElement).naturalWidth>0)).toBe(true);
      const before=await photo.boundingBox();
      const initialPhoto=await photo.elementHandle();
      expect(before!.width).toBeGreaterThan(100);expect(before!.height).toBeGreaterThan(100);
      release();
      await page.waitForLoadState("load");
      await expect.poll(()=>initialPhoto!.evaluate(image=>image.isConnected)).toBe(true);
      await expect.poll(async()=>{
        const after=await photo.boundingBox();
        return after?Math.abs(after.height-before!.height):Infinity;
      }).toBeLessThan(2);
    }finally{release();await page.unroute(pattern);}
  }
});

test("ficha: carros na mesma faixa mostra no máximo 3 cards, numa linha só no desktop",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("garagem_consent","essential"));
  await page.route("**/fotos/**",route=>route.fulfill({contentType:"image/png",body:readFileSync("public/branding/placeholder-car.png")}));
  await page.goto(vehiclePath(available));
  const section=page.locator("[data-similar-vehicles]");
  if(await section.count()===0) return;
  const items=section.locator(".listing-card-item");
  expect(await items.count()).toBeLessThanOrEqual(3);
  if(page.viewportSize()!.width>=1024){
    const tops=await items.evaluateAll(els=>els.map(el=>Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBeLessThanOrEqual(1);
  }
});
