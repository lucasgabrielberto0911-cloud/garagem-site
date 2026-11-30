import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config as proxyConfig, proxy } from "../proxy";
import { resolveStockLegacyRedirect } from "./stock-legacy-redirect";
import { stockLandingLinks, vehicleModelLandingPath } from "./stock-landings";

function resolve(url: string) {
  const parsed = new URL(url, "https://www.suagaragem.net");
  return resolveStockLegacyRedirect(parsed.pathname, parsed.searchParams);
}

test("redireciona ?marca= e ?brand= em /estoque para /marca/{slug} com o mesmo critério das landings", () => {
  assert.equal(resolve("/estoque?marca=Honda"), "/marca/honda");
  assert.equal(resolve("/estoque?brand=Honda"), "/marca/honda");
  assert.equal(resolve("/estoque?BRAND=fiat"), "/marca/fiat");
  assert.equal(resolve("/estoque?marca=VW"), "/marca/volkswagen");
  assert.equal(resolve("/estoque?brand=Citro%C3%ABn"), "/marca/citroen");
  assert.equal(resolve("/estoque?brand=Land+Rover"), "/marca/land-rover");
  assert.equal(resolve("/estoque?brand=landrover"), "/marca/land-rover");
  assert.equal(resolve("/estoque?marca=Mercedes+Benz"), "/marca/mercedes-benz");
  assert.equal(resolve("/estoque?marca=Caoa+Chery"), "/marca/caoa-chery");
  assert.equal(resolve("/estoque?brand=Honda&sort=menor-preco&page=2"), "/marca/honda");
  assert.equal(resolve("/estoque?marca=&brand=Toyota"), "/marca/toyota");
});

test("prefere landing de modelo quando há marca+modelo ou ?brand=marca+modelo", () => {
  assert.equal(resolve("/estoque?marca=Honda&modelo=Civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?brand=Honda&model=Civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?brand=honda+civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?marca=Honda+HR-V"), "/modelo/honda-hr-v");
  assert.equal(resolve("/estoque?brand=VW&model=T-Cross"), "/modelo/volkswagen-t-cross");
  assert.equal(resolve("/estoque?brand=vw+gol"), "/modelo/volkswagen-gol");
  assert.equal(resolve("/estoque?brand=Citro%C3%ABn+C4+Cactus"), "/modelo/citroen-c4-cactus");
  assert.equal(resolve("/estoque?brand=Caoa+Chery+Tiggo+5x"), "/modelo/caoa-chery-tiggo-5x");
  assert.equal(resolve("/estoque?brand=Land+Rover+Evoque"), "/modelo/land-rover-evoque");
  assert.equal(resolve("/estoque?marca=Peugeot&modelo=208"), "/modelo/peugeot-208");

  // Evita duplicar a marca quando o parâmetro modelo já vem com a marca na frente.
  assert.equal(resolve("/estoque?marca=Honda&modelo=Honda+Civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?brand=VW&model=Volkswagen+Gol"), "/modelo/volkswagen-gol");

  // Deve bater exatamente com o caminho gerado por vehicleModelLandingPath e stockLandingLinks.
  const expected = vehicleModelLandingPath({ brand: "Honda", model: "Civic" });
  const links = stockLandingLinks([{ brand: "Honda", model: "Civic" }]);
  assert.equal(resolve("/estoque?brand=honda+civic"), expected);
  assert.ok(links.some((link) => link.path === resolve("/estoque?marca=Honda&modelo=Civic")));
});

test("redireciona ?modelo= / ?model= quando traz marca+modelo válidos e não inventa marca", () => {
  assert.equal(resolve("/estoque?modelo=Honda+Civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?model=honda-civic"), "/modelo/honda-civic");
  assert.equal(resolve("/estoque?modelo=Toyota+Corolla+Cross"), "/modelo/toyota-corolla-cross");
  assert.equal(resolve("/estoque?marca=---&modelo=Honda+HR-V"), "/modelo/honda-hr-v");

  // Sem marca informada, não inventa marca nem envia para /modelo/civic inexistente.
  assert.equal(resolve("/estoque?modelo=Civic"), null);
  assert.equal(resolve("/estoque?model=Corolla"), null);
  assert.equal(resolve("/estoque?modelo=Honda"), null);
});

test("se modelo for vazio ou lixo mas a marca for válida, cai na landing da marca", () => {
  assert.equal(resolve("/estoque?marca=Honda&modelo="), "/marca/honda");
  assert.equal(resolve("/estoque?marca=Honda&modelo=---"), "/marca/honda");
  assert.equal(resolve("/estoque?marca=Honda&modelo=todos"), "/marca/honda");
  assert.equal(resolve("/estoque?marca=Honda&modelo=Honda"), "/marca/honda");
});

test("query vazia, lixo ou parâmetros irrelevantes não redirecionam", () => {
  for (const url of [
    "/estoque",
    "/estoque?",
    "/estoque?page=2",
    "/estoque?sort=menor-preco",
    "/estoque?q=civic",
    "/estoque?utm_source=instagram&utm_campaign=teste",
    "/estoque?body=suv&maxPrice=90000",
    "/estoque?marca=",
    "/estoque?brand=+++",
    "/estoque?marca=---",
    "/estoque?marca=!!!",
    "/estoque?marca=12345",
    "/estoque?marca=a",
    "/estoque?marca=todas",
    "/estoque?brand=all",
    "/estoque?marca=undefined",
    "/estoque?brand=null",
    "/estoque?marca=../../etc/passwd",
    "/estoque?brand=https://evil.com",
    "/estoque?marca=%3Cscript%3Ealert(1)%3C/script%3E",
    `/estoque?marca=${"a".repeat(65)}`,
    "/estoque?marca=um+texto+muito+longo+que+nao+e+marca+de+veiculo",
  ]) {
    assert.equal(resolve(url), null, `esperava null para ${url}`);
  }
});

test("não afeta fichas /estoque/[slug] nem outras rotas", () => {
  assert.equal(resolve("/estoque/honda-civic-2020-cmubrhzwf0000l304geveibp1"), null);
  assert.equal(resolve("/estoque/honda-civic-2020-cmubrhzwf0000l304geveibp1?marca=Honda"), null);
  assert.equal(
    resolve("/estoque/honda-cg-160-start-160-start-2023-cmu4r55kv0000kz04se25nrgg?brand=Honda"),
    null,
  );
  assert.equal(resolve("/?marca=Honda"), null);
  assert.equal(resolve("/marca/honda?marca=Fiat"), null);
  assert.equal(resolve("/admin?marca=Honda"), null);
});

test("proxy responde 308 limpo para /estoque com marca/modelo, mantém /estoque livre de auth e preserva redirect 301 da CG", async () => {
  assert.ok(proxyConfig.matcher.includes("/estoque"));
  assert.ok(proxyConfig.matcher.includes("/estoque/:path*"));

  const brandRes = await proxy(
    new NextRequest("https://www.suagaragem.net/estoque?marca=Honda&sort=menor-preco"),
  );
  assert.equal(brandRes.status, 308);
  assert.equal(brandRes.headers.get("location"), "https://www.suagaragem.net/marca/honda");

  const modelRes = await proxy(
    new NextRequest("https://www.suagaragem.net/estoque?brand=honda+civic"),
  );
  assert.equal(modelRes.status, 308);
  assert.equal(modelRes.headers.get("location"), "https://www.suagaragem.net/modelo/honda-civic");

  const passthroughRes = await proxy(
    new NextRequest("https://www.suagaragem.net/estoque?page=2"),
  );
  assert.equal(passthroughRes.status, 200);
  assert.equal(passthroughRes.headers.get("location"), null);

  const fichaRes = await proxy(
    new NextRequest("https://www.suagaragem.net/estoque/honda-civic-2020-cmubrhzwf0000l304geveibp1?marca=Honda"),
  );
  assert.equal(fichaRes.status, 200);
  assert.equal(fichaRes.headers.get("location"), null);

  const cgRes = await proxy(
    new NextRequest("https://www.suagaragem.net/estoque/honda-cg-160-start-160-start-2023-cmu4r55kv0000kz04se25nrgg"),
  );
  assert.equal(cgRes.status, 301);
  assert.equal(
    cgRes.headers.get("location"),
    "https://www.suagaragem.net/estoque/honda-cg-160-start-2023-cmu4r55kv0000kz04se25nrgg",
  );
});
