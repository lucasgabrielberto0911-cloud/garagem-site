# Landings de cidade e `/marca/[slug]`: conteúdo, schema e Core Web Vitals

Pesquisa-somente (pedido do Lucas, 2026-12-02): **não altera o padrão nem o DNA do site**. Visual, textos, layout e fluxos ficam como estão. Este documento descreve o que já é válido, as lacunas reais, o que valeria melhorar depois (com prioridade, ganho, risco e fontes) e o que **não** vale a pena.

Áreas: `seo` (cidade + marca/modelo). Código inspecionado em `main` (dezembro/2026), sem patch neste PR.

## Método

- Leitura das rotas e helpers: `src/app/(site)/seminovos/[cidade]/page.tsx`, `src/app/(catalog)/marca/[slug]/page.tsx`, `src/app/(catalog)/modelo/[slug]/page.tsx`, `src/components/site/StockLanding.tsx`, `src/lib/service-cities.ts`, `src/lib/city-local-content.ts`, `src/lib/stock-landings.ts`, `src/lib/stock-landing-metadata.ts`, `src/lib/seo.ts`.
- Contratos de teste: `src/lib/service-cities.test.ts`, `src/lib/seo-guides.test.ts`, `src/lib/city-showcase.test.ts`, `e2e/seo-modelos-funil.spec.ts`, `e2e/performance-seo-regional.spec.ts`.
- PRs abertos no momento da pesquisa: #577, #582–#595 (e os mais novos da mesma leva). Sobreposição relevante: **#588** (ContactPoint + OG das cidades), **#585** (LQIP 1ª dobra em páginas restantes), **#582** (`content-visibility` na home/ficha/FAQ), **#595** (atalhos de marca no estoque, toca `stock-landings.ts`).
- Boas práticas atuais da web (fontes no final): conteúdo people-first, doorway/spam de localização, FAQPage sem rich result, Vehicle listing encerrado no Search, LCP/INP/`content-visibility`.

Critério de qualidade usado aqui: **página útil para quem chegou pela busca ou pelo estoque**, com informação que só a Garagem tem (estoque real, atendimento, região), sem texto-molde e sem truque de SERP.

---

## O que já está bom e é válido

### Hierarquia e anti-doorway (cidades)

As 13 praças em `SERVICE_CITIES` não são um find-replace do nome da cidade. Cada uma tem `lead`, dois parágrafos, bullets e FAQs próprios; testes travam abertura/fechamento únicos, marcas locais (bairro, rodovia) e proíbem loja física inventada, consignado, CV e parcela (`src/lib/service-cities.test.ts`).

A vitrine **não filtra o carro pela cidade do veículo** (regra de negócio). `cityPageStockCopy` e `getCityShowcaseVehicles` deixam explícito: é o estoque da loja, atendimento na praça (`src/lib/city-showcase.ts`, `src/lib/city-showcase.test.ts`). Isso evita a mentira “estoque em Serra” e o spam de páginas-clone com o mesmo grid.

Índice humano em `/cidades` + canonical por slug + `canonicalSlugRedirect` para maiúsculas. Sitemap inclui `/seminovos/{slug}`. E2E confere São Mateus e Sooretama com `WebPage.about` = cidade e `AutoDealer.address` só em Linhares (`e2e/performance-seo-regional.spec.ts`).

### Camada extra nas praças prioritárias

`getCityLocalContent` cobre **Linhares, Aracruz, Vitória, Grande Vitória, Serra, Vila Velha e Colatina**: title/description/heading/parágrafos/FAQs diferentes da camada `SERVICE_CITIES`, description ≤ 170 caracteres, FAQ sem repetir a pergunta da camada base (`src/lib/seo-guides.test.ts`). Links internos para estoque, vender e os três guias SEO já existem nessa seção.

Linhares ainda tem `steps` reais de atendimento (site → vídeo → visita/entrega → troca/financiamento), e o FAQ local cita financiamento **em até 60x** e cartão em até 18x, **sem valor de parcela**.

### Schema de cidade (o que já descreve a página)

Na landing de cidade hoje:

| Bloco | Tipo | Papel |
|---|---|---|
| Breadcrumb | `BreadcrumbList` | Início → Seminovos → cidade |
| Página | `WebPage` + `about: City` + `provider: AutoDealer` | Amarra a URL à praça **sem inventar endereço** (`serviceCityJsonLd`) |
| FAQ visível | `FAQPage` | Espelha as `<details>` da página |
| Vitrine | `ItemList` (até 6, com Offer só se preço publicável) | Mesmo helper das outras listagens; vendido sem preço |

Isso está alinhado com “descrever o que a página é”, não com caçar rich result de veículo (encerrado no Search em 2025).

### Landings `/marca/[slug]` e `/modelo/[slug]`

- Geradas **só** de anúncios públicos (disponível + histórico vendido), sem página órfã: sem linha no histórico → `notFound()`; sem disponível → `noindex, follow` (`buildStockLandingMetadata`).
- Copy de lead usa contagem real, modelos reais (marca) ou anos reais (modelo), e **não inclui vendido na lista de modelos** (`stockLandingCopy`).
- OG/Twitter usa **capa HTTPS do disponível**, nunca foto de vendido.
- Grade = `VehicleGrid` público (chips pequenos, 2 colunas no celular, LCP da 1ª capa com `fetchpriority` via `HOME_PRIORITY_COUNT`).
- LQIP de primeira pintura (`enrichFirstPaintVehiclesWithLqip` + timeout curto), contrato em `src/lib/photo-lqip.test.ts`.
- Sem estoque: `WantedVehicleCta` + 3 alternativas em destaque, sem inventar anúncio da marca.
- Histórico vendido: identificação + ano + “vendido”, **sem preço** (E2E `e2e/seo-modelos-funil.spec.ts`).
- ISR `revalidate = 3600`; invalidação no painel via `revalidatePublicStock()` (a landing está na lista de caminhos).
- Redirect legado `?marca=` / `?brand=` → `/marca/{slug}` (a lista de `/estoque` permanece ISR). O PR **#595** (draft) só acrescenta chips de marca **no estoque**, reusando essas URLs — não compete com este tema se ninguém reescrever `stock-landings.ts` de novo.

### Core Web Vitals já cuidados nestas URLs

- HTML inicial com cards (não SPA vazia).
- Prioridade de imagem da 1ª dobra padronizada (`cardImageLoadingPlan`).
- Sem `next/image` pago; fotos públicas no pipeline `/api/fotos` (cota Hobby).
- Medição anterior (pesquisa `docs/pesquisas/2026-10-19-seo-modelos-medicao.md`): bundle estável; LCP de laboratório em `/estoque` ainda acima de 2,5 s — **o gargalo não era texto de landing**. CLS já baixo.

### Regras de negócio respeitadas

Marca visível **Garagem**. Cidade do veículo só no admin. Vendido sem preço em card, lista e JSON-LD. Sem parcela nas landings (exceto o “em até 60x” / “18x” já existentes em Linhares). Depoimentos não passam por estas páginas. 404 personalizada e `noindex` de marca vazia continuam.

---

## Lacunas (o que falta, sem mudar o DNA agora)

### 1. Seis cidades sem a camada `CITY_LOCAL_CONTENT`

`SERVICE_CITIES` tem 13 slugs. A camada editorial extra (três parágrafos + FAQs + bloco de links) **não existe** para Guarapari, Cachoeiro de Itapemirim, Cariacica, Viana, São Mateus e Sooretama.

Essas seis ainda têm texto **único** na camada base (passam no teste de consultor). A lacuna é de **profundidade**, não de doorway: quem busca “seminovos em São Mateus” recebe menos contexto local, menos links internos e nenhum H2 editorial além do estoque/FAQ genérico da cidade.

Não é “conteúdo raso copiado”. É **assimetria**: as sete praças prioritárias ganharam um segundo bloco; as outras seis não.

### 2. `/marca/[slug]` é catálogo com lead curto, não uma página de escolha

O `PageHeader` usa `copy.introduction` (contagem + lista de modelos **ou** anos). O FAQ “Como encontrar X na Garagem?” **repete o mesmo parágrafo** (`StockLanding.tsx`). Não há:

- parágrafo útil que não seja o meta description;
- links para `/modelo/{slug}` daquela marca (a cidade faz isso com `stockLandingLinks(featured)` filtrado em `/modelo/`; a marca **não**);
- link contextual para a landing da marca quando se está no modelo;
- guia de financiamento / troca (só CTAs de pedido, estoque, WhatsApp, vender);
- recorte de cidades: a marca lista **as 13 praças em chips iguais**, o que parece navegação e ao mesmo tempo **padrão de interlinking em massa** (ver doorway: páginas que existem para empurrar o visitante a outro destino, [Spam policies — doorway abuse](https://developers.google.com/search/docs/essentials/spam-policies)).

O valor original da Garagem nesta URL seria: “quais Honda estão no pátio digital hoje, como comparar fichas, o que o histórico vendido significa”. Isso já está nos **dados**; quase não está no **texto**.

### 3. Schema da marca/modelo é incompleto para o tipo da página

Há Breadcrumb + FAQPage (com resposta duplicada) + ItemList. Falta um nó de **coleção**: `CollectionPage` com `about: Brand` (marca) ou `ProductGroup`+`Brand` (modelo), `provider: AutoDealer` (`@id` da loja) e `mainEntity` apontando para o `@id` da ItemList.

Não é para rich result de Vehicle listing (Google encerrou o recurso no Search; [anúncio 12/06/2025](https://developers.google.com/search/blog/2025/06/simplifying-search-results), docs removidas em 09/09/2025). É para **descrever** a URL para crawlers e motores de resposta, no mesmo espírito do `WebPage` das cidades.

FAQPage: o rich result de FAQ **deixou de aparecer no Search** (changelog Google, maio/2026, [FAQPage](https://developers.google.com/search/docs/appearance/structured-data/faqpage)). Manter o JSON-LD que espelha FAQ **visível e útil** ainda é honesto; inflar FAQ só para schema **não** gera snippet e piora a página.

### 4. CWV: assimetria de LQIP e DOM do histórico

- Cidade chama `enrichVehiclesWithLqip(list, { limit: 6 })` **sem** `FIRST_PAINT_LQIP_TIMEOUT_MS`. Home/estoque/marca usam o caminho curto. Em cache frio de miniatura, a cidade pode segurar TTFB até 1,5 s por card (comentário em `src/lib/photo-lqip.ts`). O PR **#585** já ataca LQIP em financiamento/guias/seminovos índice/`not-found` da ficha — **não** inclui `[cidade]` nem `StockLanding`.
- Histórico vendido em `/marca/*` renderiza **todos** os vendidos da marca em `<li>` full-width. Com catálogo crescente, isso aumenta HTML, trabalho de estilo e INP ao abrir `<details>` (recomendação web.dev de limitar trabalho abaixo da dobra: [optimize INP](https://web.dev/articles/optimize-inp), [defer-rendering-heavy-content](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content)).
- `content-visibility: auto` nas seções abaixo da 1ª dobra é o tema do **#582** (home, ficha, FAQ, `globals.css`). Aplicar o mesmo nas landings **depois** desse PR, não em paralelo no CSS global.

### 5. OG das cidades

Hoje `generateMetadata` da cidade usa `buildPageMetadata` (fallback `/og.png`). O draft **#588** troca para capa real da vitrine via `buildStockPageMetadata`, sem atribuir o carro à cidade. **Não duplicar** neste tema.

### 6. Medição de campo

Não há, neste repo, CrUX/RUM específico de `/marca/*` vs `/seminovos/*`. A pesquisa de 2026-10-19 mediu `/estoque` e bundle de `/seminovos/linhares`. Qualquer afirmação de “LCP da landing de marca” hoje seria chute.

---

## O que vale a pena melhorar (quando o Lucas autorizar texto/schema)

Ordem: impacto × esforço, **sem** troca de qualidade por atalho. Nenhuma linha abaixo é para este PR.

### P1 — Completar `CITY_LOCAL_CONTENT` das seis praças que só têm a camada base

| | |
|---|---|
| **Ganho** | Fecha a assimetria editorial. São Mateus e Sooretama já estão no sitemap e no E2E regional; um bloco próprio (bairros/eixos reais, troca, WhatsApp 8h–23h, links para Linhares e entre si) deixa a página tão completa quanto Serra/Colatina. Reduz risco de o Google tratar o conjunto como “o mesmo artigo com outro topônimo” ([helpful content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content), [doorway pages](https://developers.google.com/search/blog/2015/03/an-update-on-doorway-pages)). |
| **Risco** | Médio se o texto for molde. Baixo se seguir o contrato já testado: `você`, marcas locais, “Atendemos Linhares, Aracruz e Grande Vitória”, “combinamos o atendimento pelo WhatsApp”, description ≤ 170, **sem** `\d+x` nessa camada, sem loja física, sem parcela, sem cidade do veículo. |
| **Arquivos** | Só `src/lib/city-local-content.ts` + ampliar a lista em `src/lib/seo-guides.test.ts`. A página já renderiza `{local ? …}`. **Não precisa** mudar layout. |
| **Não fazer junto** | Não editar `src/lib/seo.ts` (#588). Não encher de FAQs repetidas. |

Esboço de âncoras locais (a escrever com o mesmo tom de consultor das sete praças, não com copy de turismo):

- **Guarapari:** temporada / ES-060 / Praia do Morro — já na base; o extra deve falar de **quando** pedir vídeo e troca do usado, não repetir a orla.
- **Cachoeiro:** distância real até a Grande Vitória / BR-101; vídeo **antes** da viagem.
- **Cariacica:** Campo Grande, porto, fim de expediente até 23h.
- **Viana:** BR-262 como eixo, não como slogan.
- **São Mateus:** norte do ES + “esta vitrine **não** é estoque exclusivo da cidade” (a base já tem FAQ nessa linha — o extra aprofunda troca/documentação).
- **Sooretama:** vizinha de Linhares; visita/retirada combinada; mesmo estoque.

### P1 — Texto e links da marca/modelo **gerados do estoque**, sem enciclopédia da marca

| | |
|---|---|
| **Ganho** | A URL deixa de ser lead+grid+FAQ clone. Quem cai de “Honda seminovo Linhares” vê modelos **linkados**, como comparar fichas, 60x sem parcela, histórico sem preço. É o único conteúdo que o Google pede (“original information… beyond the obvious”) **e** que a loja realmente tem. |
| **Risco** | Alto se inventar “Honda é confiável” / CV / consumo. Médio se o FAQ continuar sendo o `introduction`. Baixo se os parágrafos forem função pura de `rows` (contagem, modelos, faixa de ano, qtd. vendidos) e os testes proibirem `R$`, parcela, `Sua Garagem`, cidade do veículo. |
| **Arquivos futuros** | Preferir **arquivo novo** (`stock-landing-copy.ts` / jsonld) para **não** colidir com #595 em `stock-landings.ts`. UI em `StockLanding.tsx` no mesmo tom/componentes atuais (`PageHeader`, `details`, `ButtonLink`). |
| **DNA** | Não redesenhar a página. Acrescentar parágrafos e um `nav` de modelos **no estilo já usado na cidade** (links sublinhados, não chips grandes). |

Esboço (ilustrativo, não aplicar agora):

```ts
// Texto só com o que o estoque confirma.
if (available.length) {
  paragraphs.push(
    `Há ${n} anúncios de ${label} disponíveis agora${anos}. ` +
      `Modelos com ficha: ${modelos.join(", ")}.`,
  );
}
faqs.push({
  question: `Dá para financiar ${label} seminovo?`,
  answer:
    "Sim. O financiamento é em até 60x. A condição vale para o veículo escolhido e sai no WhatsApp. Esta página não mostra valor de parcela.",
});
```

### P2 — `CollectionPage` + `Brand` / `ProductGroup` na marca/modelo

| | |
|---|---|
| **Ganho** | Schema alinhado ao tipo da página (coleção, não um Car). Ajuda crawler/IA a não tratar `/marca/honda` como ficha. ItemList já existe; basta `@id` estável e `mainEntity`. |
| **Risco** | Baixo se **não** marcar a grade como `Car` e **não** reintroduzir Vehicle listing. Não mexer em `itemListJsonLd` compartilhado sem teste de preço/vendido (`src/lib/seo.ts` — #588 já está nesse arquivo). |
| **Fontes** | [schema.org CollectionPage](https://schema.org/CollectionPage); [simplifying Search / Vehicle listing](https://developers.google.com/search/blog/2025/06/simplifying-search-results); merchant listing só na **ficha** se um dia fizer sentido Product+Car, não na coleção. |

### P2 — CWV cirúrgico, sem CSS global

| | |
|---|---|
| **Cidade: LQIP de 1ª dobra** | Trocar `enrichVehiclesWithLqip(..., { limit: 6 })` por `enrichFirstPaintVehiclesWithLqip(..., HOME_PRIORITY_COUNT)` (4 cards no orçamento curto; os 2 restantes da vitrine de 6 continuam no HTML, sem gerar LQIP na hora). Ganho: TTFB em cache frio. Risco: baixo; testes de cidade não travam o helper atual. **Esperar #585 mergear** para não duplicar a mesma tese em três PRs. |
| **Marca: teto no histórico vendido** | Ex.: 8 linhas + “mais N no estoque/histórico”, mesmo visual de lista. Ganho: HTML/INP. Risco: médio no E2E se o Civic vendido de fixture sair do slice — manter os mais recentes e garantir a fixture no preview. |
| **`content-visibility`** | Só depois do #582, nas seções **abaixo** da grade, com `contain-intrinsic-size` para não pular scrollbar ([guia Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content)). **Não** na 1ª dobra (LCP). |

### P3 — Links internos da marca sem spam de 13 chips

Trocar o `nav` de todas as `SERVICE_CITIES` em `/marca/*` por: Linhares + `/cidades` + marca/modelo irmão + guias já usados na cidade. Ganho: menos padrão doorway, mais hierarquia ([perguntas do post de 2015](https://developers.google.com/search/blog/2015/03/an-update-on-doorway-pages): a página é ilha? os links existem só para o crawler?). Risco: **muda o layout da marca** — só com ok explícito do Lucas; neste ciclo está fora.

### P3 — Medir LCP/INP no preview (não no chute)

Quando houver label `preview`: DevTools/Lighthouse mobile em `/marca/honda` e `/seminovos/linhares` vs `/seminovos/sao-mateus`. Meta do AGENTS.md: LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1. Sem download de fotos de produção (fixture/`page.route`).

---

## O que **não** vale a pena (e por quê)

| Ideia | Por que recusar |
|---|---|
| Enciclopédia por marca (“Honda Civic é o sedã confiável…”) | Conteúdo genérico, fácil de achar em qualquer site; viola people-first e o anti-padrão “IA não fabrica ficha”. Zero dado da Garagem. |
| Página por bairro (Interlagos, Praia da Costa, Civit…) | Doorway clássico: mesma vitrine, palavra-chave local. A cidade já cita o bairro **dentro** de uma URL com propósito de atendimento. |
| Vehicle listing / `Car` na grade da marca | Google **não mostra mais** esse rich result (jun–set/2025). Markup de coleção como Car é mentira estruturada. |
| Inflar FAQPage para snippet | FAQ rich result **saiu do Search** (maio/2026). FAQ que copia o H1/lead é spam visível. |
| `FAQPage` novo em cima do que já existe nas cidades | As cidades já têm FAQ visível + schema. Duplicar perguntas entre `SERVICE_CITIES` e `CITY_LOCAL_CONTENT` é o que o teste atual **já proíbe**. |
| HowTo rico / speakable / `AggregateRating` na landing | HowTo rich result também foi embora; speakable quase sem suporte; rating só com depoimento **real** na loja (`seo.ts`), não inventado na cidade. |
| Filtro público por cidade do veículo | Proibido no AGENTS.md; a landing mentiria o estoque. |
| Parcela, simulador, “a partir de R$ X/mês” | Regra fixa: financiamento = “em até 60x”; valor só na ficha/WhatsApp. |
| `next/image` / serviço pago de otimização | Cota Hobby + `docs/ops.md`. Medir LCP no preview **antes** de qualquer pipeline novo. |
| `content-visibility` no CSS global neste tema | Já é o #582. Conflito e risco de CLS. |
| Reescrever `stock-landings.ts` agora | #595 acrescenta `stockBrandShortcutLinks` no mesmo arquivo. |
| Mexer em `generateMetadata` da cidade / `ContactPoint` | #588. |
| Baixar fotos de produção para “ver LCP de verdade” | Egress Supabase; usar fixture. |
| noindex das seis cidades “menores” | São Mateus/Sooretama já são URL públicas de atendimento, com schema e E2E. Escondê-las piora a hierarquia, não o spam. |
| Trocar visual, tipografia, chips, CTA ou fluxo WhatsApp | Pedido explícito do Lucas: DNA permanece. Qualquer P1/P2 futuro entra **no componente e tom atuais**. |
| Serviço de SEO pago / ferramenta nova | Proibido no briefing. |

---

## Plano de implementação (para um PR futuro, não este)

1. **Esperar** merge ou desistência de #588, #585, #582, #595 se o patch tocar os mesmos arquivos.
2. **Um PR por tema**, o mais limpo: (A) só `city-local-content` das seis praças; (B) só copy+links+schema da marca em arquivos **novos** + `StockLanding.tsx`; (C) só LQIP da cidade. Não juntar A+B+C com visual.
3. Testes a estender: unicidade dos novos parágrafos; FAQ da marca **≠** `introduction`; `doesNotMatch` parcela/`Sua Garagem`/cidade do veículo; CollectionPage com `Brand`; E2E `seo-modelos-funil` e `performance-seo-regional` ainda verdes; Civic vendido continua visível se o teto de histórico for adotado.
4. `npm test`, `npm run lint`, `npx tsc --noEmit`; build pode falhar neste agente por `DATABASE_URL` — o CI decide.
5. Draft PR, **sem** label `preview` até o teste final. Sem merge.

---

## Fontes

### Google Search

- [Creating helpful, reliable, people-first content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content) — originalidade, profundidade, página feita para pessoa.
- [Spam policies: doorway abuse](https://developers.google.com/search/docs/essentials/spam-policies) — páginas substancialmente iguais por cidade/consulta.
- [An update on doorway pages (2015, ainda a definição vigente)](https://developers.google.com/search/blog/2015/03/an-update-on-doorway-pages).
- [FAQPage structured data](https://developers.google.com/search/docs/appearance/structured-data/faqpage) — rich result encerrado (changelog maio/2026); não justifica FAQ de enchimento.
- [Simplifying the search results page (12/06/2025)](https://developers.google.com/search/blog/2025/06/simplifying-search-results) — Vehicle listing fora do Search; [docs removidas 09/09/2025](https://developers.google.com/search/updates).
- [Vehicle listings on Google](https://developers.google.com/vehicle-listings) — programa orgânico/feed encerrado; distinto de Vehicle ads.

### Performance

- [web.dev: Optimize LCP](https://web.dev/articles/optimize-lcp) (atualizado 31/03/2025) — TTFB + recurso LCP cedo; 1ª dobra no HTML.
- [web.dev: Optimize INP](https://web.dev/articles/optimize-inp) (02/09/2025) — menos trabalho no carregamento e no clique; `content-visibility` só off-screen.
- [Chrome: defer rendering heavy content](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content) — **não** usar `content-visibility` acima da dobra.

### Schema

- [schema.org/CollectionPage](https://schema.org/CollectionPage), [Brand](https://schema.org/Brand), [ProductGroup](https://schema.org/ProductGroup), [ItemList](https://schema.org/ItemList).
- ItemList+Offer na vitrine já respeita vendido sem preço (`itemListJsonLd`).

### Repo

- `docs/pesquisas/2026-10-19-seo-modelos-medicao.md` — landings geradas do estoque; LCP de laboratório.
- `docs/areas/seo.md`, `docs/areas/estoque.md`, `AGENTS.md` (marca Garagem, cidade do veículo, ISR, fotos).

---

## Conclusão

O site **já tem** landings de cidade bem acima do molde típico de revenda (texto por praça, estoque unificado, schema de `WebPage`+cidade, sem mentir endereço). A marca/modelo **já tem** a parte difícil certa: origem no estoque real, noindex vazio, vendido sem preço, LCP da grade.

A lacuna de qualidade não é “fazer páginas novas”. É **completar a profundidade onde o dado já existe** (seis cidades sem bloco extra; marca sem texto/links de modelo) e **descrever a coleção no JSON-LD**, sem perseguir rich results mortos e sem redesenhar o DNA.

Este PR **não implementa** nada disso.
