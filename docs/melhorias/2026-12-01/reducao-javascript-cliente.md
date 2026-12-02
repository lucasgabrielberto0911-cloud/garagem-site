# Redução do JavaScript enviado ao cliente

Pesquisa de 2 de dezembro de 2026. Nenhum arquivo de tela, estilo ou fluxo foi alterado. O objetivo é tirar do navegador o que a página não executa, sem mudar o que a pessoa vê, lê ou faz.

## Resumo

O site já separa bem o que é interação do que é HTML. O chat, o lightbox, o sonner, o HEIC, a telemetria da Vercel e o painel pesado do admin não entram na primeira pintura. O maior desperdício que sobrou está no miolo de toda página pública: o header e o botão de WhatsApp importam `getServiceCity()`, e essa função lê o array `SERVICE_CITIES`. Junto com o nome da cidade vai o texto longo de 13 landings (meta, lead, parágrafos, FAQ e, em algumas, o passo a passo).

Na medição desta pesquisa, só esse módulo coloca **25.924 bytes minificados** no grafo inicial. Empacotado sozinho, o arquivo fecha em **29.925 bytes crus e 6.951 bytes gzip**. Um índice com slug e nome das mesmas 13 cidades fecha em **498 bytes crus e 274 bytes gzip**. A frase do WhatsApp usa apenas o nome.

O segundo alvo é o chunk do assistente, que hoje já é adiado: `chat-prompt.ts` mistura o prompt do modelo com parsers que o navegador importa, e `chat-cards.ts` importa funções de `chat-stock.ts`, arquivo que abre com `import { prisma }`. Isso não está no HTML inicial da home. Entra quando a pessoa abre a ajuda, se o empacotador não conseguir cortar o que sobrou no mesmo arquivo.

Não há número oficial de `First Load JS` deste commit. A `DATABASE_URL` deste ambiente aponta para o pooler de produção do Supabase (`aws-0-sa-east-1.pooler.supabase.com`). `next build` e `next analyze` prerenderizam home, estoque e ficha e consultariam esse banco. Não foram executados.

## Como a medição foi feita

Ferramenta: esbuild 0.28.1, já presente em `node_modules`, com `bundle`, `minify`, `treeShaking`, `splitting` e `packages: 'external'`. React, Next, Prisma e o restante de `node_modules` ficam de fora. O alias `@/` aponta para `src/`. Arquivos `"use server"` viram stubs vazios, porque o Next troca server action por uma referência curta e não envia a implementação.

Entrada da home: os componentes cliente que o layout raiz, o layout do site e a home realmente montam (`SiteHeader`, `MobileBottomNav`, `CookieConsent`, `MarketingScripts`, `DeferredMarketing`, `DeferredSiteChat`, `DeferredPwa`, `AppToaster`, `OfflineLeadFlush`, `FavoritesProvider`, `WhatsAppOrigin`, `HomeAssistantButton`, `ChatOpenButton`, `RecentlyViewedVehicles`, `WantedVehicleCta`, `TrackedWhatsAppLink`, `VehicleCardWhatsApp`, `FavoriteButton`, `SiteLeadHit`). Estoque acrescenta `StockInfiniteList`, `StockCatalogGate` e `StockEmptyState`. Ficha acrescenta galeria, barra móvel, âncoras, compartilhar, voltar, lead da ficha, formulário de modelo, `ListedAgo` e os lembretes de visita.

O que entra no total "inicial" é o que o `entry.js` importa de forma estática, mais os chunks estáticos desses arquivos. `import()` dinâmico fica de fora desse total. Gzip é nível 9, calculado no arquivo já minificado, não é o tamanho na rede da Vercel.

Limites desta medição, para não misturar com o número do CI:

- Não inclui o runtime do React nem do Next, que dominam o "First Load JS" da tabela do `next build`.
- Não inclui `fbevents.js` nem `gtag/js`. Eles só entram depois do consentimento.
- O esbuild pode reter mais código do que o Turbopack do Next 16.4.3 quando há ciclo de import. Onde o uso é direto (a função lê o array), o corte é impossível nos dois. Onde o uso é indireto (prompt do chat), o documento pede confirmação no build do CI.
- A medição de outubro de 2026 em `docs/pesquisas/2026-10-12-backend-performance-publica.md` (home 704.597 bytes crus / 224.514 gzip, com o runtime) descreve outro commit. Serve de ordem de grandeza, não de "antes" deste diff.

Conferência que não depende do metafile: no chunk estático `chunk-ZFRAIS3I.js`, referenciado por `import` direto do `entry.js` da home, está a frase "Seminovos em Aracruz, no litoral norte do ES". A frase "Você é o assistente virtual da Garagem" não está nesse conjunto inicial. Ela aparece no empacotamento em que `SiteChat` é a entrada.

## Números

| Grafo | Cru minificado | Gzip |
| --- | ---: | ---: |
| Home, código da aplicação, carga inicial | 84.673 | 29.928 |
| Estoque, mesma base mais a lista infinita | 98.198 | 34.438 |
| Ficha, mesma base mais a galeria e os controles da página | 92.147 | 32.799 |
| `getServiceCity` isolado | 29.925 | 6.951 |
| Índice só com slug e nome (13 cidades) | 498 | 274 |
| Lightbox da ficha, chunk adiado | 12.863 | 4.703 |
| `heic2any` se fosse parar no pacote | 1.353.239 | 339.470 |

Maiores módulos no grafo inicial da home (bytes já minificados, dentro do output):

| Módulo | Bytes |
| --- | ---: |
| `src/lib/service-cities.ts` | 25.924 |
| `src/lib/site.ts` | 10.192 |
| `src/lib/funnel-events.ts` | 7.060 |
| `src/lib/vehicle-display.ts` | 5.402 |
| `src/lib/hot-lead.ts` | 3.426 |
| `src/components/site/icons.tsx` | 2.578 |
| `src/lib/offline-queue.ts` | 2.445 |
| `src/lib/public-photo-url.ts` | 2.228 |
| `src/lib/stock-query.ts` | 1.992 |

O orçamento que o próprio repositório já cobra está em `e2e/seo-modelos-funil.spec.ts` e `e2e/paginas-apoio.spec.ts`: no máximo **220 KiB** (225.280 bytes) transferidos até o `load`, com terceiros bloqueados. 6 KB gzip a menos no miolo aliviam esse teto em todas as rotas que compartilham o layout. Não dá para afirmar que o site está acima ou abaixo do teto hoje: isso só o Playwright contra um `next start` com banco local mede.

## O que já está bom

Vale manter. Mexer aqui para "limpar" trocaria um corte que já funciona por risco de regressão.

- **A página pública é Server Component.** `src/app/(site)/layout.tsx`, a home, `/estoque` e a ficha buscam dados no servidor. O `FavoritesProvider` recebe `children` criados no servidor. Filho passado assim não vira código cliente. A documentação do Next descreve esse recorte como a forma de reduzir o pacote: `"use client"` só no que reage a estado e evento.
- **O card da home continua no servidor.** `VehicleGrid` e `VehicleCard` não têm `"use client"`. No cliente entram `FavoriteButton` e `VehicleCardWhatsApp`. O HTML do card (foto, preço, chips) não precisa ser recriado pelo JS da home.
- **FAQ da home usa `<details>`.** `FaqAccordion` não é cliente. O navegador abre e fecha sozinho.
- **O assistente não vem na primeira pintura.** `DeferredSiteChat` faz `import("@/components/site/SiteChat")` só quando a pessoa pede a ajuda. O botão (`SiteSupportFloat` e `ChatNudge`) fica no HTML.
- **Telemetria da Vercel espera o `load` e um tempo ocioso.** `DeferredMarketing` importa `@vercel/analytics/next` e `@vercel/speed-insights/next` depois disso, e nem isso em localhost. Não conta no orçamento "até o load".
- **sonner fica fora da primeira pintura.** `AppToaster` só baixa `SonnerToaster` no primeiro aviso. No admin, baixa junto com a página, que é o lugar onde o toast é rotina.
- **PWA adiado.** `DeferredPwa` importa o registro do service worker no idle, depois do load.
- **Lightbox adiado.** `VehicleGallery` usa `next/dynamic` com `ssr: false` para `PhotoLightbox`. Nesta medição o chunk fica em 4,7 KB gzip, fora da carga inicial.
- **"Vistos recentemente" adiado.** `RecentlyViewedVehicles` usa `lazy()` para o painel. No grafo da home o card desse painel cai num chunk dinâmico de 15.645 bytes crus, não no inicial.
- **HEIC no celular só quando o arquivo é HEIC.** `prepare-image-upload.ts` faz `import("heic2any")` dentro da função. O pacote em disco tem 2,7 MB; empacotado, 1,35 MB crus e 339 KB gzip. Ele não aparece no grafo inicial da home. O servidor continua com `heic-convert`, listado em `serverExternalPackages` no `next.config.mjs`.
- **sharp fora das Functions leves.** `outputFileTracingExcludes` tira sharp e heic-convert de chat, estoque, meta, health e auth. Isso é tamanho de Function na Vercel, não de JS do visitante, e já está tratado em `docs/ops.md`.
- **CSS do admin não bloqueia a home.** A decisão `docs/decisions/0003-css-admin-separado.md` continua válida.
- **Admin pesado já é fatiado.** `VehicleTabsLoader` carrega formulário, operação e verificado com `next/dynamic`. `VehiclePhotoManager` faz o mesmo com desfoque de placa, rotação, capa e guia. `AdminSearch` abre o diálogo com `dynamic(..., { ssr: false })`.
- **Pixel e GA4 não baixam a biblioteca de terceiro sem consentimento.** `MarketingScripts` só monta `MetaPixel` e `GoogleAnalytics` depois da escolha. O `fbevents.js` é `afterInteractive` e o gtag é `lazyOnload`. O código React desses dois componentes, pequeno, ainda está no import estático. Ver prioridade 4.
- **Eventos de catálogo continuam no módulo certo.** `AddToCart` e `Lead` com `content_ids` no id do veículo estão em `funnel-events.ts`. Qualquer corte precisa preservar isso. O PR #593 já mexe nesse arquivo para não mandar texto de formulário à Meta nem ao GA4.
- **Há orçamento automático.** Os e2e citados acima quebram se o JS até o `load` passar de 220 KiB. O PR que implementar o corte deve continuar dentro desse teto.

## Lacunas

1. **Texto de landing no JS de toda página.** `usePageWhatsAppHref` (header e float) chama `pageWhatsAppHref` em `src/lib/whatsapp-cta.ts`. Para `/seminovos/[cidade]`, `cityPageMessage` chama `getServiceCity(slug)` e usa só `city.name`. `getServiceCity` faz `SERVICE_CITIES.find`. O array, em `src/lib/service-cities.ts`, guarda meta description, lead, dois parágrafos, FAQ e, em parte das cidades, os passos. São 13 slugs: Aracruz, Vitória, Grande Vitória, Linhares, Serra, Vila Velha, Guarapari, Cachoeiro de Itapemirim, Colatina, Cariacica, Viana, São Mateus e Sooretama. O tree-shaking não remove o texto porque a função percorre o array. Na página da cidade o mesmo texto já sai no HTML do servidor. Na home, no estoque e na ficha ele só existe dentro do JS.
2. **Prompt do modelo e Prisma no mesmo grafo do chat no navegador.** `SiteChat` importa `CHAT_FALLBACK_REPLY` de `chat-prompt.ts`. Nesse arquivo também está `CHAT_SYSTEM_PROMPT` (a frase "Você é o assistente virtual da Garagem"), usado por `formatChatSystemPrompt` e `buildChatSystemPrompt`. `SiteChat` importa `polishChatReplyWithCards` de `chat-cards.ts`, que importa funções de filtro de `chat-stock.ts`. `chat-stock.ts` começa com `import { prisma } from "@/lib/prisma"`. `loadChatStock` é servidor. Os filtros que o cartão do chat usa são puros, mas moram no mesmo módulo. No esbuild em que `SiteChat` é a entrada, a frase do prompt aparece no chunk. No grafo inicial da home, não aparece. O Turbopack pode cortar melhor por causa do ciclo `chat-stock` ↔ `chat-prompt`. Enquanto os dois papéis dividirem arquivo, o corte fica frágil: uma função a mais importada no cliente puxa o prompt e o cliente do Prisma para quem abre a ajuda.
3. **No estoque, o card inteiro vira módulo cliente.** `StockInfiniteList` tem `"use client"` e importa `VehicleGrid`. Tudo que o grid importa passa para o pacote de `/estoque`, inclusive `VehicleCard`, `RecoverableVehicleImage` e `NativeRemoteFillImage`. A home não paga esse custo na carga inicial (o card de "vistos recentemente" é lazy). A diferença medida foi **13.525 bytes crus e 4.510 bytes gzip** a mais que a home. A primeira leva já vem no HTML do servidor; o JS do card hoje também hidrata essa leva porque a lista infinita redesenha os `initialVehicles`.
4. **Fila offline no clique de todo WhatsApp.** `TrackedWhatsAppLink` importa `queueWhatsAppIfOffline` de forma estática. `offline-queue.ts` contribui **2.445 bytes** minificados na home, mesmo com rede. O caso offline é real e deve continuar funcionando. Ele não precisa estar parseado em toda visita online.
5. **Não existe retrato atual do `next build`.** Sem banco local, a tabela "First Load JS" e o `next analyze` do Next 16 ficam para o CI. Tratar os 224 KB gzip de outubro como número de hoje seria falso.

## O que vale a pena

Ordem por ganho no visitante, risco e dependência de PR aberto. Ganho é o desta medição, não uma promessa de LCP.

### 1. Índice de nomes das cidades, separado do texto longo

- **Prioridade:** fazer primeiro. Ajuda home, estoque, ficha e as páginas de apoio, porque todas usam o mesmo layout.
- **Ganho esperado:** sair de 25.924 bytes minificados de `service-cities.ts` no grafo inicial. O substituto medido pesa 274 bytes gzip. O arquivo atual, isolado, pesa 6.951 bytes gzip. Na prática o `site.ts` já está no shell por outros imports (10.192 bytes minificados), então a economia única é o texto longo, na casa de **6 KB gzip** em cada página. É cerca de um quinto do JS de aplicação medido na home (29.928 gzip) e uma folga de cerca de 3% no teto de 220 KiB, se o runtime de hoje estiver perto da medição de outubro.
- **Risco:** baixo, se o texto do WhatsApp permanecer idêntico. O teste `página de cidade leva o nome da cidade e a campanha cidade` em `src/lib/whatsapp-cta.test.ts` exige "seminovos em Aracruz" e `utm_campaign=cidade`. Nenhum PR aberto, na lista conferida em 2 de dezembro, edita `service-cities.ts` nem `whatsapp-cta.ts`.
- **O que não muda:** copy das landings, HTML, FAQ, visual, fluxo do WhatsApp.
- **Fontes:** [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) (o módulo importado por um Client Component vai para o navegador, com a cadeia dele). [Reduce JavaScript payloads with code splitting](https://web.dev/articles/reduce-javascript-payloads-with-code-splitting) e [Optimize long tasks](https://web.dev/articles/optimize-long-tasks) (byte que não executa na visita ainda custa parse e compilação, e isso aparece no INP em celular).

### 2. Partir o chat em módulo de navegador e módulo de servidor

- **Prioridade:** segunda. Não reduz a primeira pintura. Reduz o que baixa quando a pessoa abre a ajuda, e tira a chance de o prompt e o Prisma escorregarem para o cliente.
- **Ganho esperado:** o prompt e `loadChatStock` deixam de depender de tree-shaking. O tamanho exato do chunk do `SiteChat` no Turbopack fica para o `next analyze` no CI. No esbuild, a frase do prompt já está nesse chunk.
- **Risco:** médio. O comportamento do assistente, os cartões e o fallback de rede têm muitos testes em `src/lib/chat-*.test.ts`. O PR #584 (`reserva/whatsapp-preconnect-clique`) edita `SiteChat.tsx`. Esperar esse PR ou limitar o diff do componente a um caminho de import, combinado com quem abriu o #584.
- **Fontes:** a mesma página de Server e Client Components; [Package bundling](https://nextjs.org/docs/app/guides/package-bundling); [Lazy loading](https://nextjs.org/docs/app/guides/lazy-loading) (`import()` dentro de Client Component cria chunk separado, e um módulo compartilhado com a página inicial volta para o chunk inicial).

### 3. Primeira leva do estoque desenhada no servidor

- **Prioridade:** terceira. Ganho menor que o das cidades e só em `/estoque` e listas que usam `StockInfiniteList`.
- **Ganho esperado:** cerca de **4,5 KB gzip** na carga de `/estoque`, mais menos hidratação nos cards da primeira leva. Favorito e WhatsApp do card continuam ilhas cliente, como na home.
- **Risco:** médio. A lista restaura rolagem, posição e a busca da página seguinte. O visual e a rolagem infinita precisam continuar iguais. O PR #595 edita `EstoqueBrowse.tsx` e `src/app/(catalog)/estoque/page.tsx`. Esperar esse PR.
- **Fontes:** [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) (trecho estático como filho do Client Component, vindo do servidor). [INP](https://web.dev/articles/inp) (menos JS para hidratar na lista reduz trabalho na thread principal quando a pessoa rola e toca).

### 4. Fila offline e wrappers de marketing só no momento do uso

- **Prioridade:** quarta, no mesmo PR do índice de cidades se o diff continuar pequeno, ou logo depois.
- **Ganho esperado:** `offline-queue.ts` são 2.445 bytes minificados na home. O wrapper de `MetaPixel` e `GoogleAnalytics` é pequeno; o ganho real deles já aconteceu ao não carregar `fbevents.js` e `gtag/js` sem consentimento. Passar o import para dentro do `if` só tira o wrapper do parse inicial.
- **Risco:** baixo no offline, se o `import()` ocorrer no clique quando `navigator.onLine` é falso, antes de perder a URL. Médio se alguém mudar a ordem e o clique online passar a esperar rede. `TrackedWhatsAppLink.tsx` está no PR #584. `CookieConsent.tsx` está no PR #587. Não editar esses arquivos enquanto os PRs estiverem abertos. `MarketingScripts.tsx` não apareceu na lista de conflito.
- **Fontes:** [Lazy loading](https://nextjs.org/docs/app/guides/lazy-loading).

### 5. Confirmar no CI e só então fatiar `funnel-events.ts`

- **Prioridade:** depois do #593, e só se o `next analyze` mostrar o módulo inteiro no chunk inicial.
- **Ganho esperado:** hoje o esbuild já deixou **7.060 bytes** minificados de um arquivo de 24.462 bytes. O que a home usa (`SiteLeadHit`, `trackLead`, `trackWhatsAppClick`, `trackCatalogWhatsAppClick`, `trackPwaEvent`, `trackAddToWishlist`) precisa continuar no shell, porque o clique de WhatsApp não pode esperar um chunk. O que sobraria para o chat (`classifyChatIntent`, mapa de eventos do chat) é uma fração disso.
- **Risco:** alto se for feito no escuro. O #593 altera o mesmo arquivo. `AddToCart` e `Lead` são otimização de campanha e não podem mudar de formato.
- **Fontes:** [Package bundling](https://nextjs.org/docs/app/guides/package-bundling). Regra do repositório em `AGENTS.md` e `docs/ANTI-PATTERNS.md`.

## O que não vale a pena

- **Apagar `heic2any`.** Sem a conversão no aparelho, um HEIC grande de iPhone pode estourar o limite de corpo da Function antes de o `heic-convert` do servidor rodar. O pacote já é dinâmico e pesa 339 KB gzip se alguém o colocar no chunk inicial. Tirá-lo piora o `/vender` para ganhar zero na home.
- **Trocar o sonner.** Já está atrás de um `import()` no primeiro toast. Trocar de biblioteca mexe em dezenas de telas do admin por poucos kilobytes.
- **Tirar `pdf-lib`, `@pdf-lib/fontkit` ou `sharp` por causa do navegador.** Nenhum Client Component importa esses pacotes. `pdf-lib` no disco tem 24 MB e serve a PDF do admin no servidor. `sharp` já está em `serverExternalPackages` e fora das Functions leves. Isso é tema de tamanho de Function, já descrito em `docs/ops.md`, não de JS do visitante.
- **Remover Analytics ou Speed Insights.** Já nascem depois do `load`. Entram na conta de "JS ao longo da visita", não na primeira pintura nem no orçamento de 220 KiB até o `load`.
- **`optimizePackageImports` e um pacote novo de analyzer.** O Next 16 documenta que o Turbopack não precisa de `optimizePackageImports` para o caso geral. O peso aqui é módulo nosso (`service-cities`, `chat-prompt`), não barrel de `lucide` ou `lodash`. `next analyze` já existe no CLI do Next 16. Adicionar `@next/bundle-analyzer` mexe em `package.json`, arquivo que só muda com ok do Lucas.
- **Desligar `reactCompiler: true`.** Pode mudar o tamanho do componente cliente para os dois lados. Sem um `next build` antes e depois, desligar é chute.
- **Reescrever o header como Server Component com `headers()` ou `cookies()`.** O menu precisa de `usePathname`, foco preso e histórico do botão voltar. Ler o caminho por header dinâmico tira a página do ISR (`revalidate = 3600`). O ganho seria a marcação dos links, bem menor que os 25 KB do texto das cidades, com risco de acessibilidade no menu.
- **Refazer a galeria da ficha neste tema.** O lightbox já é dinâmico. A faixa em si precisa de estado (foto ativa, snap, teclado). O PR #592 edita `VehicleGallery.tsx` e `stock-query.ts` por causa da capa de 800 px. O PR #598 é outra pesquisa sobre a mesma galeria. Esperar os dois.
- **Fatiar ícone por ícone, o `FavoritesProvider`, ou cada botão com `next/dynamic`.** `icons.tsx` contribui 2.578 bytes minificados para vários ícones usados de verdade. Um `import()` por botão cria uma ida à rede no toque e piora o INP, o contrário do que [a página de lazy loading](https://nextjs.org/docs/app/guides/lazy-loading) recomenda para controle que está na primeira dobra.
- **Trocar foto para `next/image` ou mexer no pipeline de imagem para "aliviar JS".** O `unoptimized: true` existe por causa da cota de Image Optimization. Não é alavanca de JavaScript.
- **Mudar visual, copy, depoimentos, financiamento "em até 60x" ou a ficha** para acompanhar um corte de bundle. Fora do pedido e sem efeito no tamanho do JS.

## Plano de implementação

Um PR de código, depois que este documento for aceito. Tema único: o que o navegador baixa. Sem mudança de layout. Sem `prisma db push`. Sem preview até o e2e de orçamento passar no CI. Banco só local.

### Passo 1. Índice de cidades

Novo arquivo `src/lib/service-city-names.ts`. Os 13 slugs e nomes saem de `SERVICE_CITIES`. Nada de parágrafo.

```ts
export const SERVICE_CITY_NAMES = [
  { slug: "aracruz", name: "Aracruz" },
  { slug: "linhares", name: "Linhares" },
  // os outros 11, na mesma grafia de service-cities.ts
] as const;

export function serviceCityName(slug: string): string | null {
  return SERVICE_CITY_NAMES.find((city) => city.slug === slug)?.name ?? null;
}
```

Em `src/lib/whatsapp-cta.ts`, `cityPageMessage` deixa de importar `getServiceCity`. A frase permanece a mesma:

```ts
const name = slug ? serviceCityName(slug) : null;
return name
  ? `Oi! Vi a página de seminovos em ${name} no site da Garagem e quero ver opções no estoque.`
  : null;
```

`getServiceCity` e `SERVICE_CITIES` continuam sendo a fonte das páginas `/seminovos/[cidade]`, do JSON-LD e dos testes de SEO. Elas são Server Components e não puxam esse módulo para o cliente, desde que nenhum arquivo `"use client"` importe `service-cities.ts`.

Teste novo ao lado de `service-cities.test.ts`: para cada item de `SERVICE_CITIES`, `serviceCityName(slug)` devolve o mesmo `name`, e não existe slug só de um lado. O teste já existente de Aracruz em `whatsapp-cta.test.ts` fica como trava da frase e da campanha `cidade`.

Critério de aceite no CI, com `DATABASE_URL` em `127.0.0.1`:

1. `npm test`, `npm run lint`, `npx tsc --noEmit`.
2. `npm run build`. Na tabela do Next, anotar o First Load JS de `/`, `/estoque` e de uma ficha, antes e depois, no mesmo banco de fixture.
3. Procurar nos chunks referenciados pelo HTML da home a frase "No Centro, no Coqueiral". Não deve aparecer. "Aracruz" ainda pode aparecer em outro texto curto.
4. `npm run test:e2e:one -- e2e/seo-modelos-funil.spec.ts` e o teste de orçamento de `e2e/paginas-apoio.spec.ts`. O teto continua 220 KiB.

`npx next analyze --output` (Next 16, não gera deploy) serve para ver a cadeia de import até `service-cities.ts` sumir do filtro client da home. Também exige banco local, pelo prerender.

### Passo 2. Chat, sem Prisma e sem prompt no navegador

Extrair para `src/lib/chat-intent.ts` as funções puras que o cliente já usa: `formatChatPrice`, `parsePriceLimit`, `parseCheapIntent`, `parseBodyStyleFilter`, `chatRankMode`, `rankChatVehicles`, `isChatSelectionQuery` e o que `chat-text.ts` e `chat-cards.ts` importarem de fato. Esse arquivo não importa `chat-stock`, `prisma`, `catalog-feed` nem declara `CHAT_SYSTEM_PROMPT`.

Extrair os filtros puros que `chat-cards.ts` importa de `chat-stock.ts` para um módulo sem `prisma`. `loadChatStock` permanece em `chat-stock.ts`, só importado por código de servidor (`chat-http.ts`, `chat-stock-cache.ts`).

`CHAT_FALLBACK_REPLY` pode morar em `chat-replies.ts`, que já guarda `EMPTY_STOCK_REPLIES`. `SiteChat` passa a importar de lá. `buildChatSystemPrompt` continua exclusivo do servidor.

Teste de fronteira, estático, sem subir o Next: a partir de `SiteChat.tsx`, seguir `import` estático e exigir que a cadeia não alcance `prisma.ts`, `chat-stock.ts` nem a exportação `CHAT_SYSTEM_PROMPT`. O `import()` de `SiteChat` feito por `DeferredSiteChat` continua sendo o único caminho do assistente.

Não alterar texto de abertura, sugestões, cartões nem o contrato do `POST /api/chat`.

### Passo 3. Estoque, primeira leva como filho do servidor

`EstoqueBrowse` já é servidor. Ele passa a renderizar a primeira `VehicleGrid` como `children` de `StockInfiniteList`. A lista cliente cuida do sentinel, da página 2 em diante, do skeleton e da restauração de rolagem. O módulo `VehicleGrid` para as páginas seguintes entra com `import()` quando o sentinel disparar, não no JS inicial.

A primeira leva não pode piscar nem mudar ordem, chip, preço ou foto. Vendido continua sem preço. Cidade do veículo continua fora do card.

### Passo 4. Offline

Dentro do clique de `TrackedWhatsAppLink`, se `navigator.onLine` for falso:

```ts
const { queueWhatsAppIfOffline } = await import("@/lib/offline-queue-client");
await queueWhatsAppIfOffline({ url: resolvedHref, label: trackingLabel, vehicleId });
```

O módulo novo reexporta só o que o clique offline precisa, para não arrastar o restante da fila de venda. O flush de venda em `OfflineLeadFlush` pode usar o mesmo `import()` no evento `online`, em vez de carregar a fila no parse da home. Só fazer este passo quando o #584 não estiver mais em `TrackedWhatsAppLink.tsx`.

### O que medir no PR de código e colar na descrição

| Rota | First Load JS antes | First Load JS depois | JS gzip até o load (e2e) |
| --- | --- | --- | --- |
| `/` | | | |
| `/estoque` | | | |
| ficha de fixture | | | |

"Antes" é o `main` no mesmo banco local, não a tabela de outubro.

## PRs abertos que este corte não deve atropelar

Conferido com `gh pr list` em 2 de dezembro de 2026. O passo 1 não pisa em nenhum deles.

| PR | Por que esperar, se o passo for além do índice de cidades |
| --- | --- |
| #584 | `SiteHeader`, `SiteChat`, `TrackedWhatsAppLink`, `MobileBottomNav`, `VehicleCardWhatsApp`, `VehicleMobileBar` |
| #593 | `funnel-events.ts` |
| #592 | `VehicleGallery.tsx`, `stock-query.ts` |
| #595 | `EstoqueBrowse.tsx`, `estoque/page.tsx` |
| #582 | home, ficha, `SiteFooter`, `ui.tsx`, `globals.css` |
| #587 | `CookieConsent.tsx` |
| #541 | `SellForm.tsx`, `SellPhotoUpload.tsx` |
| #598 | pesquisa da mesma galeria, ainda sem código neste `main` |

## Fontes

- Next.js, Server and Client Components: https://nextjs.org/docs/app/getting-started/server-and-client-components
- Next.js, Lazy loading (`next/dynamic` e `import()`): https://nextjs.org/docs/app/guides/lazy-loading
- Next.js, Package bundling: https://nextjs.org/docs/app/guides/package-bundling
- Next.js, `optimizePackageImports` (Turbopack não exige a lista no caso geral): https://nextjs.org/docs/app/api-reference/config/next-config-js/optimizePackageImports
- Next.js, `next analyze`: https://nextjs.org/docs/app/api-reference/cli/next
- web.dev, Reduce JavaScript payloads with code splitting: https://web.dev/articles/reduce-javascript-payloads-with-code-splitting
- web.dev, Optimize long tasks: https://web.dev/articles/optimize-long-tasks
- web.dev, INP: https://web.dev/articles/inp
- Medição anterior do repositório, outro commit: `docs/pesquisas/2026-10-12-backend-performance-publica.md`
- Orçamento vigente: `e2e/seo-modelos-funil.spec.ts`, `e2e/paginas-apoio.spec.ts`
