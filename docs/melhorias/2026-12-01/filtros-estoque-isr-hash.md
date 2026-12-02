# Filtros de `/estoque` (preço, carroceria, câmbio, ano)

Pesquisa apenas. **Nada disto muda o site agora.** Pedido do Lucas: não alterar visual, textos, layout nem fluxos; não mexer no DNA da lista ISR.

Área: estoque. Data: 2026-12-02 (pasta `2026-12-01` combinada na entrega). Estoque típico: dezenas de seminovos, não marketplace.

## Decisão

Manter `/estoque` como **uma URL canónica ISR**, lista completa no HTML, sem `searchParams` na page. Marca/modelo continuam nas landings `/marca/[slug]` e `/modelo/[slug]`.

Os quatro recortes pedidos (faixa de preço, carroceria, câmbio, ano) **já existem no backend** (`parseStockFilters`, `buildStockWhere`, `GET /api/estoque`). O que falta é uma UI pública — e ela foi **retirada de propósito**, com e2e a garantir que a página não volta a ser um SRP de query string.

Quando (e se) o Lucas autorizar implementação, o caminho que preserva ISR e SEO é **filtro no cliente + estado no hash + a API que já existe**. Não é reabrir o painel antigo de busca, não é `?minPrice=` indexável, não é `force-dynamic`.

PRs em paralelo: **#595** (chips de marca → landing ISR). Qualquer UI futura de filtro tem de **compor** com isso, não competir no mesmo HTML nem reintroduzir `?marca=`.

---

## 1. O que já está bom e é válido

### 1.1 ISR e canónico únicos

- `src/app/(catalog)/estoque/page.tsx` exporta `revalidate = 3600` e **não lê `searchParams`**. O HTML inicial traz a primeira leva de cards (`STOCK_PAGE_SIZE = 16`, prioridade LCP em `STOCK_PRIORITY_COUNT`).
- Comentário em `EstoqueBrowse.tsx`: `/estoque` é só a lista; query antiga de marca/modelo redireciona; o resto é ignorado e a página mostra o estoque todo.
- `stock-legacy-redirect.ts`: `?marca=` / `?brand=` / `?modelo=` / `?model=` → 308 para `/marca/...` ou `/modelo/...`. SEO de marca/modelo fica em URL de path, estável, revalidável.
- JSON-LD `ItemList` em `/estoque` descreve o catálogo inteiro. Filtrar no servidor por query faria o mesmo path (ou infinitas queries) mentir no schema.

Isto está alinhado com o guia da Vercel para retalho: **categoria indexada em ISR; combinações de filtro em CSR** ([Rendering strategies for retail](https://vercel.com/kb/guide/ssr-vs-ssg-vs-isr-vs-csr-for-ecommerce)).

### 1.2 Motor de filtro já no servidor (API, não a page)

`StockFilters` / `parseStockFilters` em `src/lib/stock-query.ts` já entendem:

| Recorte pedido | Chave na API | Como o banco resolve |
|---|---|---|
| Preço | `minPrice`, `maxPrice` | `price.gte` / `lte` em `buildStockWhere` |
| Carroceria | `body` = `suv` \| `sedan` \| `hatch` \| `pickup` | Inferida do modelo/versão (`mapCatalogBodyStyle`); **não há coluna** |
| Câmbio | `transmission` | `transmissionWhere`: automático inclui CVT/automatizado/semi |
| Ano | `minYear`, `maxYear` | `yearModel` |

Também existem (e **não** devem voltar à UI pública sem decisão nova): `q`, `category`, `brand`, `model`, `fuel`, `color`, `accessories`, `maxKm`, `laudo`, `sort`. Cidade (`city`) é parseada e **esvaziada** por `stockCityFilter` — regra de negócio (PR #219).

`GET /api/estoque` já pagina com esses filtros e `Cache-Control: public, s-maxage=120`. `getStockFacets()` já projeta anos, câmbios, marcas, modelos do estoque disponível (`stock-facets-v9`).

A qualidade da regra de carroceria já está testada: sem modelo daquele tipo no estoque, a lista fica **vazia**, não “tudo” (`stock-facets.test.ts`).

### 1.3 Landings no lugar de facetas indexáveis

Marca e modelo — os dois filtros mais usados em SRP de concessionária (DealerOn, 440 milhões de buscas em 2024: modelo/versão, **depois** marca, ano, carroceria, preço) — já têm URL própria ISR. Copiar o marketplace (Webmotors/AutoTrader) e indexar cada combinação preço×ano×câmbio **não** é o mesmo problema: o volume da Garagem não gera milhares de SRPs úteis.

### 1.4 Contrato de teste que protege o DNA

- `e2e/estoque-abertura.spec.ts`: sem JS, **não há** `[data-stock-filters]`, nem searchbox; com JS, **não há** botão `Filtros` nem combobox; `?q=` / `?maxPrice=` **não** esvaziam a lista.
- `e2e/home-barra-standalone.spec.ts`: o mesmo recorte na home/estoque.
- `src/lib/public-journey.test.ts`: `estoque/page.tsx` não menciona `StockFilters`.
- Empty state, WhatsApp, pedido (“Não encontrou o modelo?”) e depoimentos estão fora desta frente e **não devem ser tocados**.

Esse contrato existe porque um painel antigo de filtros (ainda citado em auditoria `docs/pesquisas/2026-11-02-auditoria-p2-p3.md` como `StockFilters.tsx`) foi removido da página pública. Recolocar a mesma superfície seria regressão de produto, não “melhoria”.

### 1.5 Regras de negócio já corretas no motor

- Vendido não entra na listagem pública; preço não aparece em vendido.
- Cidade do veículo não é filtro público.
- Financiamento no site é “em até 60x”; **não há** filtro por parcela (e não deve haver — ver secção 4).
- Texto livre de formulário não deve ir para Meta/GA4; filtros de chip/select não são lead.

---

## 2. Lacunas (o motor existe; o visitante não vê)

### 2.1 `/estoque` não oferece os quatro recortes

No celular, a pessoa só rola cards. DealerOn (abr/2025) pede filtros **poucos e óbvios**, não um laboratório. Space Auto / leitura Carvana: 3–5 filtros essenciais, menus colapsáveis no mobile. Hoje a Garagem tem **zero** recorte visível na lista (marca só entra se #595 mergear, e mesmo assim via landing, não via faceta in-page).

### 2.2 Links internos com `?` estão mortos

A page **ignora** query que não seja marca/modelo. Continuam a ser gerados:

- `priceBandHref()` → `/estoque?minPrice=&maxPrice=` (`related-vehicles.ts`, usado na ficha).
- Chat → `/estoque?maxPrice=…&category=…` (`chat-cards.ts`).
- Outros: `paginas-apoio`, `sold-ficha-nav`, `site-links`, `SearchAction` `?q={search_term_string}` no JSON-LD.

Efeito: o visitante (e o assistente) acreditam que o estoque foi recortado; veem **tudo**. Isso é pior do que não ter filtro: quebra a promessa.

Não é motivo para indexar query. É motivo, **quando houver UI**, para o cliente **migrar** esses parâmetros para hash e limpar a search string (`history.replaceState`), e para os geradores de href passarem a emitir fragmento.

### 2.3 `StockInfiniteList` assume query estável

A lista guarda `query` num ref e só usa na página 2+. **Não reinicia** nem busca a página 1 quando o recorte muda. `total` vem só das props ISR. Qualquer UI futura **precisa** disto: senão o filtro mente (mistura a primeira leva sem filtro com páginas filtradas, ou mostra “3 veículos” com 1 card).

O e2e `estoque-carga-infinita.spec.ts` está `test.fixme` exatamente porque `?brand=` deixou de isolar o lote.

### 2.4 Empty state “Estoque sendo montado”

`StockEmptyState` trata lista vazia como estoque a montar. Combinação de filtros sem resultado precisa de copy **outra** (“nenhum veículo nessa combinação”) e CTA de espera que **já existe** (`stockEmptyWhatsAppCta({ filtered: true })`). Sem isso, um filtro honesto parece loja vazia.

### 2.5 Facetas calculadas e não usadas na page

`getStockFacets()` já devolve anos e câmbios reais do estoque. A UI antiga some; a API de faceta ficou. Reusar isto evita inventar anos/câmbios que não há no pátio.

### 2.6 Carroceria é inferência, não facto

Não há coluna `body`. SUV/sedan/hatch/picape vêm de regras de modelo (`CATALOG_BODY_RULES`). Qualidade alta implica **não** oferecer “perua/conversível” se o catálogo não classifica; e aceitar que um modelo mal nomeado caia no saco errado. Corrigir nomenclatura é dado de anúncio, não de filtro.

---

## 3. O que vale a pena melhorar (quando o Lucas autorizar código)

Nada disto é para este PR. Ordem pensada para **ganho × risco × respeito ao DNA**.

### P1 — Recorte in-page sem query indexável e sem mudar o HTML ISR

| | |
|---|---|
| **O quê** | Barra **só depois do JS** (não aparece no HTML sem JS, o e2e atual continua válido). Quatro grupos em chips pequenos: preço em faixas, carroceria (`STOCK_BODY_OPTIONS`), câmbio (Automático / Manual, CVT no automático), ano min–máx a partir de `getStockFacets().years`. Estado em **hash** (`#preco=40000-80000&carroceria=suv&cambio=automatico&ano=2018-2024`). Fetch em `/api/estoque` com as chaves que já existem. |
| **Ganho** | Visitante recorta sem sair da lista; deep link partilhável; Google **não indexa** fragmento; a page ISR e o `ItemList` permanecem o catálogo. |
| **Risco** | Flash: HTML mostra tudo, JS recorta. Em estoque pequeno é aceitável. Conflito de merge com **#595** nos mesmos ficheiros (`EstoqueBrowse.tsx`, `estoque/page.tsx`). UI mal desenhada parece o painel antigo (searchbox, “Filtros”, comboboxes, overlay que trava o `body`). |
| **Fontes** | [Google: faceted navigation — usar fragments se não quiser crawl](https://developers.google.com/crawling/docs/faceted-navigation); [Google: URL structure — fragments não indexam conteúdo](https://developers.google.com/search/docs/crawling-indexing/url-structure); [Vercel: listing ISR, filtros CSR](https://vercel.com/kb/guide/ssr-vs-ssg-vs-isr-vs-csr-for-ecommerce); DealerOn [merchandising 2025](https://www.dealeron.com/blog/optimizing-inventory-merchandising-to-boost-engagement-and-sales/) e [Year in Review 2024](https://www.dealeron.com/blog/2024-year-in-review/) (filtros de topo: modelo, marca, ano, body, preço — **não** câmbio como filtro principal; câmbio pode viver na ficha). |
| **DNA** | Chips no tom dos cards (pequenos, `border-white/20`, `min-h-11`, tokens `asphalt`/`cream`/`brand`). Sem searchbox. Sem dourado. Sem parcela. Sem cidade. Sem lock de scroll. Marca continua sendo landing (#595), não chip de query. |

Esboço de contrato (não é código a colar no site agora):

```ts
// Hash → API já existente. Page.tsx continua sem searchParams.
parse("#preco=ate-60000&carroceria=suv") → { maxPrice: 60000, body: "suv" }
GET /api/estoque?body=suv&maxPrice=60000&page=1
```

Google recomenda fragmento precisamente quando **não** se quer o crawl das facetas. Marketplace (Carvana path `/cars/suv`, AutoTrader `?maxPrice=` + path SEO) indexa recortes porque tem milhares de URLs com intenção de busca. A Garagem **não**.

### P1b — Fazer os links mortos cumprirem a promessa (mesmo PR da UI)

| | |
|---|---|
| **O quê** | No cliente, se a search tiver só recortes de estoque, `replaceState` para o hash equivalente e tira `minPrice`/`body`/etc. da query. Depois, `priceBandHref` e o chat passam a emitir `#preco=…`. |
| **Ganho** | Ficha “mesma faixa de preço” e o assistente deixam de mentir. `SearchAction` com `?q=` continua a cair na lista completa — correcto, porque `q` na page foi desligado de propósito. |
| **Risco** | Chat e ficha são **outras áreas**. Só mudar hrefs no mesmo tema de estoque; não reabrir copy do chat. PRs #583/#594 mexem na ficha: `priceBandHref` está em `related-vehicles.ts` (ficheiro livre hoje). |
| **Fontes** | Mesmo documento Google de facetas (canonical + não criar espaço infinito de URLs). |

### P2 — Lista infinita consciente do recorte

| | |
|---|---|
| **O quê** | Quando a query da API muda: abortar pedido, voltar à página 1, usar `total` da resposta, skeleton em vez de empty, empty filtrado com `stockEmptyWhatsAppCta({ filtered: true })`. |
| **Ganho** | Sem isto a P1 é encenação. Reativa, no futuro, o e2e de carga infinita **com hash**, não com `?brand=`. |
| **Risco** | Restauração de scroll (`stock-return`) tem de usar o mesmo recorte; senão o “voltar da ficha” mistura posições. |
| **Fontes** | Comportamento actual de `StockInfiniteList.tsx` (query só na página 2+). |

### P3 — Contagem viva e empty honesto

| | |
|---|---|
| **O quê** | O `role="status"` passa de “N veículos no estoque” para “N nesta combinação” só com filtro activo. Empty deixa de dizer “estoque sendo montado”. |
| **Ganho** | Confiança. DealerOn: shopper precisa de saber se o recorte tem oferta. |
| **Risco** | Copy nova precisa de tom Garagem; não inventar “Sua Garagem”. WhatsApp de espera já tem campanha `filtro` — não mandar o texto dos filtros para pixel/GA4. |

### P4 — (só se P1 existir) chips de ano reais + faixas de preço em reais

Faixas tipo Webmotors/lojas BR (até 40 / 40–60 / 60–80 / 80–100 / 100–150 / acima de 150 mil) batem com seminovo de interior. Ano: opções **só** dos `years` das facetas, não 1980–2026 vazio. Personalizar min/max com `inputmode=numeric` e botão Aplicar (não URL a cada tecla, não `role=searchbox`).

---

## 4. O que **não** vale a pena — e por quê

| Ideia | Por que recusar |
|---|---|
| Voltar o painel antigo (`StockFilters`, searchbox, “Filtros”, `#painel-filtros`, marca/modelo/km na mesma página) | Foi removido de propósito. O e2e e o `public-journey` travam o DNA. Marca/modelo já têm landing ISR. |
| `searchParams` na `page.tsx` / ISR por combinação | Cada `?preco=` vira documento. Next trata a rota como dinâmica ou explode o cache. Hobby: ISR por combinação é caro. Google: [espaço infinito de facetas](https://developers.google.com/crawling/docs/faceted-navigation). |
| `dynamic = "force-dynamic"` em `/estoque` | Anti-padrão do repo. Mata o HTML na origem e o LCP. |
| Landings ISR `/estoque/suv`, `/ate-60-mil`, etc. | Carvana/AutoTrader fazem isto com catálogo nacional. Aqui o pátio muda a toda a hora; URLs órfãs, crawl e revalidate por slug. Marca/modelo já cobrem a intenção de busca que o Google traz. |
| Copiar a grelha Webmotors (km, cor, combustível, opcionais, final de placa, cidade, blindagem, “IPVA pago”) | [Lista Webmotors](https://www.webmotors.com.br/wm1/carros/quais-sao-filtros-disponiveis-webmotors) é de **400 mil** anúncios. Cidade do veículo é **proibida** no público. Final de placa/LGPD. Combustível/km/cor incham UI no mobile (71% do tráfego dealer é telemóvel, DealerOn 2024). |
| Filtro por parcela / “cabe no bolso” | Regra fixa: **não mostrar valor de parcela**. Financiamento é sempre “em até 60x”. DealerOn até sugere monthly payment — **não se aplica**. |
| Slider tipo Carvana (preço × prestação) | Catálogo pequeno: chips de faixa acertam mais rápido, sem JS pesado nem acessibilidade partida no 320 px. |
| Filtrar só os 16 cards do HTML, sem API | Mentira quando o estoque crescer; `getStockPage` já pagina. |
| Indexar `?q=` (SearchAction já aponta para isso) | Query livre é espaço infinito. Manter canonical `/estoque` e ignorar `q` na page está certo. |
| Overlay/modal que faz `overflow: hidden` no `body` | `public-journey.test.ts` proíbe isso em `[data-stock-page]`; some a bottom nav. |
| Mandar recorte (ainda que número) para Meta/GA4 como `search_string` | Frente de leads (#593) e regra: texto de formulário não vai para pixel. Chips podem ter evento interno sem conteúdo digitado. |
| Segundo serviço pago (Algolia, etc.) | Proibido na frente; o Postgres + `unstable_cache` já filtram. |
| Trabalhar a UI **agora**, em paralelo ao #595 | Mesma área `estoque`, mesmos ficheiros. Coordenador: 1 PR por área. Este documento é o placeholder. |
| Mexer em depoimentos, 404, ficha “Encontre seu próximo seminovo”, fotos, tokens, copy “Sua Garagem” | Fora do tema e contra as regras fixas. |

Sobre Carvana/AutoTrader como referência de **URL**, não de **layout**:

- Carvana: path SEO para marca/modelo/ano/estilo (`/cars/toyota-camry`, `/cars?style=SUV`) — equivalente Garagem: `/marca`, `/modelo`, **não** clonar o chrome deles.
- AutoTrader US: `?maxPrice=&startYear=` **e** paths `cars-under-25000` — feito para indexar milhares de SRPs. No Hobby + pátio curto, isso é crawl waste.

---

## 5. Plano de implementação (só depois de autorização)

Não executar neste PR. Ordem para quem for implementar **sem** redesenhar o site:

1. Esperar merge ou rebase consciente do **#595** (`EstoqueBrowse`, `estoque/page.tsx`). Não editar `stock-landings.ts` à toa.
2. Módulo puro `stock-hash-filters` (parse/serialize hash PT, recusar faixa invertida, **nunca** `city`, teste de “page.tsx ainda sem searchParams”).
3. `StockInfiniteList`: reset + `total` da API + skeleton; `key` estável do recorte.
4. Ilha cliente montada **depois** de `useEffect` (HTML sem JS = lista pura, e2e actual verde). Chips, não searchbox. Abaixo dos atalhos de marca do #595, acima da contagem.
5. Migrar query residual → hash no `replaceState` (ficha/chat passam a funcionar sem indexar).
6. Empty filtrado + waitlist `filtered: true` sem pixel de texto.
7. Ajustar e2e: *sem JS* continua sem filtros; *com JS* cobre um chip de carroceria e um hash `#preco=ate-1` a esvaziar com empty honesto; `?maxPrice=1` **ainda** não esvazia até o JS migrar — ou o teste documenta o flash. Query `?q=` continua ignorada.
8. `npm test`, `lint`, `tsc`; build pode falhar só por `DATABASE_URL` local. Sem label `preview` até o teste final.
9. Medir no preview (quando houver): LCP da lista não pode piorar; chips `min-h-11`; 320/390/430/1440.

### Ficheiros prováveis (futuro)

- Novos: `src/lib/stock-hash-filters.ts` + teste; componente cliente da barra.
- Tocar com cuidado: `EstoqueBrowse.tsx`, `StockInfiniteList.tsx`, `StockEmptyState.tsx`, `StockCatalogGate.tsx` (hoje esconde catálogo SEO se houver query; hash também deve contar).
- Href: `related-vehicles.ts` (`priceBandHref`), eventualmente `chat-cards.ts` (área chat — PR **separado**).
- **Não** tocar: `estoque/page.tsx` `revalidate`, `generateMetadata`, JSON-LD, `stock-legacy-redirect` (308 de marca), cards, depoimentos, ficha, `globals.css` de marca.

---

## 6. Fontes

1. Google Search Central — [Managing crawling of faceted navigation URLs](https://developers.google.com/crawling/docs/faceted-navigation) (robots, **fragments**, canonical).
2. Google Search Central — [URL structure](https://developers.google.com/search/docs/crawling-indexing/url-structure) (não usar fragmento para conteúdo que se quer indexar; parâmetros `key=value`).
3. Google Search Central — [Ecommerce URL structure](https://developers.google.com/search/docs/specialty/ecommerce/designing-a-url-structure-for-ecommerce-sites).
4. Vercel — [SSR vs SSG vs ISR vs CSR for ecommerce](https://vercel.com/kb/guide/ssr-vs-ssg-vs-isr-vs-csr-for-ecommerce).
5. Carvana `llms.txt` — paths `/cars/[make]-[model]`, `?style=` / `/cars/suv`.
6. AutoTrader — SRPs com path SEO + `maxPrice`/`startYear` (catálogo nacional).
7. Webmotors — [filtros disponíveis](https://www.webmotors.com.br/wm1/carros/quais-sao-filtros-disponiveis-webmotors) (jan/2025): o que um **marketplace** oferece, não uma loja.
8. DealerOn — [Optimizing inventory merchandising](https://www.dealeron.com/blog/optimizing-inventory-merchandising-to-boost-engagement-and-sales/) (abr/2025): poucos filtros; body/MPG/condition; câmbio pode ficar na ficha.
9. DealerOn — [2024 Year in Review](https://www.dealeron.com/blog/2024-year-in-review/): 71% mobile; filtros mais usados = modelo, marca, ano, carroceria, preço.
10. Código actual: `estoque/page.tsx`, `EstoqueBrowse.tsx`, `stock-query.ts`, `vehicles.ts` (`buildStockWhere`, `getStockFacets`), `api/estoque/route.ts`, `stock-legacy-redirect.ts`, e2e `estoque-abertura` / `home-barra-standalone`, PR #595.

---

## 7. Conclusão para o coordenador

- **Agora:** não implementar. O DNA da lista (HTML completo, ISR, sem searchbox, query ignorada) está correcto para SEO, Hobby e o tamanho do pátio.
- **A lacuna real** não é falta de motor: é UI + hrefs `?` que prometem recorte e não recortam.
- **Quando autorizar:** um PR só disto, **depois** do #595, hash + API existente, chips, sem parcela, sem cidade, sem query indexável, sem redesenhar o estoque.
