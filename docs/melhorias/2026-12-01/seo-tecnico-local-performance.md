# SEO técnico, SEO local e performance

Pesquisa apenas. **Nada disto muda o site agora.** Pedido do Lucas: não alterar visual, textos, layout nem fluxos; não mexer no DNA da Garagem.

Área: seo (com leitura de performance da home, do estoque e da ficha). Data da leitura: 2026-12-02 (pasta `2026-12-01` combinada na entrega). Base: `main` em `cbe0be89`. Não houve Lighthouse novo nesta rodada e não houve acesso a produção, Search Console, CrUX nem download de foto.

PRs de código já abertos na mesma frente, que esta pesquisa **não repete**:

| PR | O que já está em curso |
|---|---|
| #582 | `content-visibility` abaixo da primeira dobra |
| #584 | preconnect do WhatsApp só no clique do CTA |
| #585 | LQIP só na primeira dobra das páginas que ainda faltavam |
| #586 | JSON-LD `Article` nos guias e `HowTo` em `/como-funciona` |
| #588 | `ContactPoint` no `AutoDealer` e capa real no Open Graph das cidades |

Pesquisas paralelas que esta nota não invade: galeria/lightbox (#598), pipeline de fotos no admin (#596), filtros de `/estoque` (#600), formulários de lead (#601), vídeos (#599), consistência visual (#602).

---

## Decisão

O miolo de SEO técnico e local **já está certo** e não deve ser reescrito para “completar schema”. O que ainda move ponteiro é medir Core Web Vitals de campo e deixar os PRs #582, #584 e #585 fecharem o LCP da primeira carga. Título com cidade em páginas institucionais é ganho real de busca local, mas **é texto público**: fica para quando o Lucas autorizar copy. O resto desta lista ou é higiene de site pequeno, ou é marca que o Google já aposentou.

---

## 1. O que já está bom e é válido

### 1.1 Metadados, canonical e compartilhamento

- `metadataBase` é `https://www.suagaragem.net`. Apex `suagaragem.net` redireciona para `www` em `next.config.mjs` (`permanent: true`).
- `buildPageMetadata` (`src/lib/seo.ts`) emite title, description, canonical relativo, `robots` index/follow (ou `noindex, follow` quando pedido), Open Graph `pt_BR` 1200×630 e Twitter `summary_large_image`.
- Ficha (`src/lib/vehicle-seo.ts`): canonical pelo slug, título cortado em 60 caracteres sem perder marca e `Linhares/ES`, vendido com “(vendido)” e `noindex, follow`, sem preço. Open Graph usa a capa em HTTPS. Isso está coberto por `e2e/seo-fichas.spec.ts`.
- `/estoque` não lê `searchParams`. O canonical permanece `/estoque` mesmo com `?q=` ou UTM. A pesquisa de filtros (#600) descreve por que isso deve continuar.
- Home e estoque usam títulos centralizados em `src/lib/seo-local.ts`: “Garagem | Seminovos em Linhares, Aracruz e Grande Vitória” (cabe em 60) e “Carros e motos seminovos em Linhares/ES | Garagem”.
- `favoritos` e `offline` são `noindex`. Admin e `/atalho` levam `X-Robots-Tag: noindex, nofollow` e estão no `disallow` do `robots.txt`.

### 1.2 Sitemap, robots e fotos rastreáveis

- `src/app/sitemap.ts`: `revalidate = 300`, `lastmod` de estoque nas URLs que dependem dele, landings só com carro disponível, fichas `disponivel` e `reservado`. Vendido e `historical` ficam de fora, coerente com o `noindex` da ficha vendida.
- Cada ficha no sitemap leva as imagens em URL absoluta via `publicVehiclePhotoSrc` (`/fotos/v1/...`), não a URL crua do Storage. O `robots.txt` bloqueia `/api` e **não** bloqueia `/fotos`.
- Agentes da Meta têm `allow` explícito de `/api/meta/catalog.csv$` e `/api/catalog-jpg/`. GPTBot, OAI-SearchBot, PerplexityBot, ClaudeBot, Google-Extended e Applebot-Extended seguem a regra pública (não estão bloqueados). Isso não deve ser “limpado” sem o Lucas: a regra está documentada em `docs/areas/seo.md`.

### 1.3 Schema de loja e de veículo

`localBusinessJsonLd` publica `AutoDealer` com `@id` `https://www.suagaragem.net/#loja`, telefone em E.164, `areaServed` (estado + `SERVICE_CITIES`), horário, `sameAs` só com Instagram e Maps **quando a URL existe**, `makesOffered` a partir de marcas reais do estoque, `priceRange: "$$"`. Endereço físico, `geo` e CEP **não entram** se o texto for “combinamos pelo WhatsApp” ou placeholder. O teste `seo.test.ts` trava isso: “nunca inventa geo, CEP ou rua”.

`vehicleJsonLd` já cobre o que a página mostra e o que dá para afirmar sem mentir:

- `Car` ou `Motorcycle`, `brand`, `model`, `vehicleModelDate`, `mileageFromOdometer` em `KMT`, `fuelType`, câmbio normalizado (`Manual` / `Automático` / `CVT` / `Xtronic`), cor, portas, motor saneado, fotos HTTPS.
- `Offer` em BRL, `UsedCondition`, `InStock` só para disponível. Vendido e preço não publicável **não levam** `price`, `priceCurrency` nem `priceValidUntil` (o prazo de 30 dias foi removido porque não havia validade comercial).
- Descrição e nome passam por limpeza de placa, chassi, RENAVAM, CPF, telefone e linguagem de parcela.

`WebSite` + `SearchAction` aponta para `/estoque?q=`. `BreadcrumbList` e `FAQPage` existem nas rotas que têm o conteúdo visível. Depoimentos reais (id que não começa com `seed-`) viram `Review` / `AggregateRating` na home. A cidade do veículo não aparece em card, ficha, JSON-LD público nem assistente.

### 1.4 SEO local sem fingir endereço

Há landings `/seminovos` e `/seminovos/[cidade]` para a área atendida, mais `/cidades`. O texto fala da região da loja, não da cidade em que o carro está cadastrado. `serviceCityJsonLd` é `WebPage` + `about: City` + `provider` apontando para `/#loja`, sem inventar rua.

Isso está alinhado com a orientação do Google para negócio local: marcar o que é verdade e não completar endereço para “passar no validador” ([local business structured data](https://developers.google.com/search/docs/appearance/structured-data/local-business)).

### 1.5 Performance que já protege LCP e CLS

Não é um site cru. O que já está no `main`:

- Fotos públicas em `/fotos`, WebP, `srcset`/`sizes` medidos no grid real (`CARD_SIZES`, `GALLERY_HERO_SIZES`). Celular não pede o 960 da capa (`coverMobileSrcSet`).
- `fetchpriority="high"` e `loading="eager"` só no plano da primeira dobra (`cardImageLoadingPlan`). O restante é `lazy` + `fetchpriority="low"`.
- Preload da capa via `react-dom` `preload`, com `media` separado para mobile e desktop (`VehicleImage`).
- Fontes Sora e Inter com `display: "swap"`, `adjustFontFallback: true` e **`preload: false`**, de propósito, para a capa não disputar com o woff2 (`src/app/layout.tsx`).
- `next/image` está `unoptimized: true` porque a cota Hobby de Image Optimization responde 402 e derruba foto. Não é desleixo.
- Preconnect da origem R2 no layout do site (`preconnect(publicPhotoR2Origin())`), que é de onde a foto de estoque sai.
- GA4 em `lazyOnload` e só depois do consentimento. Pixel da Meta sobe no aceite ou no clique de anúncio, não no HTML anônimo.
- Prefetch da ficha só nos cards da primeira dobra (`shouldPrefetchCardLink`). O restante é `prefetch={false}` para não baixar a lista inteira.
- ISR 3600 em home, estoque e ficha. Sem `force-dynamic` nessas páginas.
- Vender manda ao Meta só `content_name: "Vender/Trocar"` e `content_ids: []` (`SellForm`). O texto do formulário não entra no evento.

A última medição **de laboratório** registrada no repo (não refeita aqui) está em `docs/pesquisas/2026-10-19-seo-fichas.md`: Lighthouse mobile, ficha Civic 2015, Postgres local. SEO 100, CLS 0,0024, LCP 3,70 s, TBT 252 ms. CLS já está folgado do limite 0,1. LCP de laboratório estava acima de 2,5 s. INP de campo não foi medido; TBT não substitui INP ([Core Web Vitals](https://web.dev/articles/vitals)).

### 1.6 Regras de negócio que o SEO não pode “otimizar” para fora

- Vendido sem preço em HTML, card, JSON-LD, WhatsApp e assistente.
- Financiamento comunicado como “em até 60x”, sem valor de parcela no schema (o saneador `JSONLD_FORBIDDEN_LINE` remove parcela, placa e “loja digital”).
- Depoimentos permanecem. 404 própria permanece.
- Foto de lista/ficha preenche o quadro. A galeria usa `object-contain` com fundo desfocado **porque `cover` cortava teto e chão** (comentário em `VehicleGallery.tsx`, caso Uno 2013). Mexer nisso é mudança visual, e a pesquisa da galeria é a #598.

---

## 2. Lacunas

São fatos do código, não uma lista de implementação.

### 2.1 LCP de laboratório acima da meta, sem número de campo

A meta do `AGENTS.md` é LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 no celular. CLS de laboratório cumpre. LCP daquela rodada de outubro não cumpre. Não há, neste repositório, um CrUX ou um export do Search Console desta semana. Sem isso, a próxima otimização de byte é chute: a causa pode ser TTFB da função, peso da capa, ou a ordem de descoberta. Os PRs #582, #584 e #585 atacam descoberta e trabalho abaixo da dobra; ainda não há medição “depois”.

### 2.2 Dois `AutoDealer` na home

O layout `(site)/layout.tsx` (a home reexporta esse layout) emite `localBusinessJsonLd` **sem** reviews. A home, se houver depoimento que não seja seed, emite **outro** `localBusinessJsonLd` com `aggregateRating` e até cinco `Review`, no mesmo `@id` `/#loja`. O Google pede entidade estável e um negócio por página ([structured data guidelines](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [local business](https://developers.google.com/search/docs/appearance/structured-data/local-business)). Dois nós com o mesmo `@id` em geral se fundem; o nó sem nota pode não apagar o que tem nota, mas também não é o desenho que o validador mostra limpo. Não quebra a página. É a lacuna de schema mais concreta que sobrou fora do #588.

### 2.3 Títulos institucionais sem a cidade que a home já usa

| Página | Title hoje | Cidade no title |
|---|---|---|
| `/sobre` | `Sobre a Garagem` | não |
| `/contato` | `Contato \| Garagem` | não (a description usa `site.region`) |
| `/vender` | `Vender ou trocar seu veículo \| Garagem` | não (a description cita a região) |
| `/troca` | `Avaliação de troca pelo WhatsApp \| Garagem` | não (a description cita Linhares, Aracruz e Grande Vitória) |
| `/pedido` | `Peça o carro que você procura \| Garagem` | não; a description também não cita cidade |

Home, estoque, ficha, financiamento e `/seminovos/[cidade]` já carregam o lugar. O guia de title link do Google pede título descritivo e único, e o lugar faz parte da consulta local ([Influenciar title links](https://developers.google.com/search/docs/appearance/title-link)). Trocar esses titles **é mudar texto indexável**. Por isso não entra em código nesta entrega.

### 2.4 Open Graph institucional é a marca, não um carro

`buildPageMetadata` cai em `/og.png` 1200×630. Estoque e ficha já trocam pela capa HTTPS (`stock-page-metadata.ts`, `vehicle-seo.ts`). O #588 faz o mesmo nas cidades. Sobre, contato, vender, troca e pedido continuam na arte genérica. Não é erro: é menos clique quando o link dessas URLs circula no WhatsApp.

### 2.5 Foto do fundador em `/sobre` sem prioridade alta

`FounderSection` pede `loading="eager"` e `quality={90}`, sem `fetchPriority="high"`. No celular o retrato 4:5 entra cedo no viewport e disputa com o texto do topo. O teste de contato aceita URL de Storage/R2/branding; não há, no componente, o mesmo teto de largura da capa de estoque. Ganho limitado a uma página que não é a de compra. O aviso do Next sobre `images.qualities` (90 fora de `[75]`) só importa se um dia `unoptimized` voltar a ser falso.

### 2.6 Orçamento de rastreio de URL com UTM

`robots.ts` não lista `utm_*`, `fbclid`, `gclid`, `gbraid`, `wbraid`, `msclkid`. O canonical aponta para a URL limpa, então o Google tende a consolidar. Enquanto isso, o rastreador ainda pode gastar ida em `?utm_source=`. Para um estoque de dezenas de URLs, isso é folga, não incêndio ([crawl budget](https://developers.google.com/search/docs/crawling-indexing/large-site-managing-crawl-budget): a maior parte dos sites com poucos milhares de URLs não precisa gerir orçamento).

---

## 3. O que vale a pena melhorar

Ordem = o que eu faria quando o Lucas autorizar código. Nada abaixo é para fazer neste PR.

### 3.1 Medir campo e o “depois” dos PRs de velocidade — prioridade alta

- **Ganho esperado:** saber se o LCP que importa (75º percentil, celular, origem) está acima de 2,5 s e se a causa é imagem, TTFB ou JS. Evita o próximo PR de performance no arquivo errado.
- **Risco:** nenhum no site. Não baixar foto de produção para “conferir”. Preview da Vercel ou build local com fixture, como `e2e/sold-photo-paint.spec.ts`.
- **Onde olhar:** Search Console (Experiência / Core Web Vitals) e, no preview, o painel Performance do Chrome na home, em `/estoque` e numa ficha, 4G lenta. Métrica de laboratório: LCP element, TTFB, bytes da capa. INP só vale com interação real ou dado de campo ([otimizar LCP](https://web.dev/articles/optimize-lcp), [CWV](https://web.dev/articles/vitals)).
- **Condição:** fazer **depois** que #582, #584 e #585 estiverem na `main`, senão a medição nasce velha.

### 3.2 Um só `AutoDealer` na home, com as reviews — prioridade média, ganho pequeno e risco médio

- **Ganho esperado:** um nó `/#loja` com `aggregateRating` quando houver depoimento real, em vez de um par duplicado. Ajuda o validador e reduz a chance de o Google ignorar a nota. Não cria endereço novo e não mexe em estrela visível.
- **Risco:** médio. O layout hoje garante AutoDealer em todas as páginas públicas; a home acrescenta o segundo. Tirar o do layout só na home, ou passar as reviews para o do layout, mexe em `layout.tsx` (arquivo compartilhado: precisa de ok explícito) e em testes de JSON-LD. Não inventar nota se a lista filtrada (sem seed) vier vazia: aí o nó sem `aggregateRating` está certo.
- **Fontes:** [políticas de dados estruturados](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [local business](https://developers.google.com/search/docs/appearance/structured-data/local-business).
- **Não colidir** com #588, que edita `src/lib/seo.ts` e o teste de `ContactPoint`.

### 3.3 Títulos (e a description de `/pedido`) com Linhares/ES — prioridade média, só com ok de copy

- **Ganho esperado:** consultas “vender carro Linhares”, “troca seminovo Aracruz”, “contato Garagem Linhares” passam a encontrar o lugar no title, como home e estoque já fazem. O Google troca o title se achar outro texto melhor na página ([title links](https://developers.google.com/search/docs/appearance/title-link)); ainda assim o title é o candidato principal.
- **Risco:** baixo de ranking, alto de produto. Muda o texto que o Google mostra. Tem de caber em ~60 caracteres, citar Linhares/ES uma vez, não introduzir “Sua Garagem”, parcela, nem “loja digital”. A description de `/pedido` hoje não cita a região; as de vender/troca/contato já citam.
- **Sugestão de teto (não aplicar agora):** “Sobre a Garagem em Linhares/ES”; “Contato da Garagem em Linhares/ES”; “Vender seu carro em Linhares/ES | Garagem”; “Troca de usado em Linhares/ES | Garagem”; “Peça um seminovo em Linhares/ES | Garagem”. H1 visível pode ficar como está: title e H1 não precisam ser a mesma frase.
- **Fora disto:** não reescrever descrições que já estão regionais só para “variar keyword”.

### 3.4 Se a medição mostrar que a capa ainda é o LCP — prioridade condicional

Só depois da 3.1, e sem trocar enquadramento:

- A capa da ficha já tem `priority`, `sizes` e preload. Se o byte ainda for grande, o corte é variante (800 na estreita, 1280 na larga), não um formato novo. Comentário em `stock-query.ts`: transformação ao vivo do Storage atrasou a capa em 1–2 s; o caminho `/fotos/v1/` existe para não repetir isso.
- `fetchpriority="high"` no retrato de `/sobre` é o ajuste de uma página só, se o trace disser que aquele `<img>` é o LCP ([fetch priority](https://web.dev/articles/fetch-priority)). Não promover essa foto a preload global.
- **Risco:** alto se alguém religar `images.unoptimized = false` ou somar AVIF. O `next.config.mjs` explica o 402 da cota e por que avif+webp duplicava transformação. Manter WebP único e `unoptimized`.

### 3.5 Capa real no Open Graph de vender/troca/contato — prioridade baixa

- **Ganho esperado:** preview de WhatsApp/Facebook com carro em vez de `/og.png` nessas URLs. Estoque já faz isso.
- **Risco:** baixo se reutilizar `vehicleOpenGraphImage` com a primeira capa HTTPS válida, como `buildStockPageMetadata`. Não apontar OG para `/api/catalog-jpg`: essa rota é dinâmica, existe para o feed da Meta, e cada hit de crawler vira função. A foto pública em `/fotos` já tem cache longo.
- **Fonte:** dimensões e `og:image:alt` que o próprio `vehicle-seo.ts` já documenta; WhatsApp/Facebook leem a imagem declarada no HTML, não um JPEG gerado na hora.

---

## 4. O que não vale a pena, e por quê

### 4.1 Perseguir o rich result de “vehicle listing”

Em 12 de junho de 2025 o Google anunciou a simplificação dos resultados. Em 9 de setembro de 2025 removeu a documentação de vehicle listing, o relatório no Search Console e o teste de rich result dessa aparência ([changelog / vehicle listings](https://developers.google.com/search/updates), [Vehicle listings](https://developers.google.com/vehicle-listings)). `bodyType`, VIN obrigatório e `driveWheelConfiguration` **não destravam** mais um carrossel de estoque no Google.

O `Car` continua útil como descrição da página (e como subtipo de `Product`). O que a ficha já emite cobre nome, imagem, oferta com preço quando há preço, condição e quilometragem. Completar VIN seria publicar identificador que o restante do schema **remove de propósito** (placa, chassi, RENAVAM). Não fazer.

### 4.2 Inventar geo, CEP, rua ou `sameAs`

O feed da Meta (`catalog-feed.ts`) tem latitude e CEP de catálogo, com fallback de ambiente. Isso não é endereço público verificado. Colocar o mesmo número no JSON-LD da loja contradiz `seo.test.ts` e a política de dados estruturados (informação que não é a do negócio). Maps só entra com URL configurada. Sem link real de Facebook/YouTube institucional, não criar `sameAs`.

### 4.3 `priceValidUntil`, frete, política de devolução

Produto físico com `Offer` de merchant listing pede campos que um seminovo com retirada combinada no WhatsApp não tem. Preço de vendido foi omitido de caso pensado. Recolocar validade de 30 dias ou `shippingDetails` fictício é dado falso. O snippet de produto do Google exige preço na oferta ([product snippet](https://developers.google.com/search/docs/appearance/structured-data/product-snippet)); por isso vendido fica `noindex` e sem preço, em vez de um Offer “válido” mentiroso.

### 4.4 `ContactPage` solto, `llms.txt`, meta keywords, hreflang

- `ContactPage` não gera rich result. O sinal local que falta no schema da loja, se #588 mergear, é `ContactPoint` dentro do `AutoDealer` que já existe. Um segundo tipo na página de contato não substitui isso.
- `llms.txt` não é fator de ranqueamento do Google. Os bots de IA já estão liberados no `robots.txt`. Um arquivo a mais não corrige title nem LCP.
- A meta `keywords` do root layout é ignorada pelo Google há anos. Apagá-la mexe em `layout.tsx` por vaidade. Não vale PR.
- Um idioma só (`pt-BR`). `hreflang` para uma língua não muda descoberta ([localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions)).

### 4.5 SearchAction e bloqueio cego de `?` no estoque

A caixa de sitelinks de busca foi descontinuada pelo Google (comunicação de 2024; o `SearchAction` deixou de produzir aquele rich result). Mantê-lo não atrapalha: o alvo é a mesma URL canônica. Remover é diff sem ganho.

Bloquear `/estoque?` inteiro no robots impediria o Google de ver também `?q=` e qualquer link interno com faixa de preço (a pesquisa #600 lista esses hrefs). O canonical já junta duplicata. Não usar `Disallow` amplo no lugar de canonical.

Bloquear só UTM/fbclid/gclid é higiene correta e de **ganho pequeno** neste tamanho de site (secção 2.6). Se for feito um dia, é uma lista curta com `*` no padrão do Googlebot, sem alcançar `/fotos` nem `/api/meta/catalog.csv`. Não é o próximo PR.

### 4.6 Speculation Rules “eager” na grade, ou prerender como conserto do LCP

Prerender no Chrome ([documentação](https://developer.chrome.com/docs/web-platform/prerender-pages)) adianta a **próxima** navegação. Não reduz o LCP da primeira pintura, que é o número de 3,70 s.

- `eagerness: "eager"` ou `"immediate"` na grade baixa várias fichas e as capas delas enquanto a home ainda pinta. Isso compete com o LCP atual. O prefetch do Next já está limitado à primeira dobra por esse motivo.
- `moderate` (hover ~200 ms, ou pointerdown no celular) dá dezenas a poucas centenas de milissegundos no toque. Perto de um LCP de segundos, é ruído. E o pixel/GA, se montarem durante `document.prerendering`, contam visita que a pessoa não viu. Dá para esperar `prerenderingchange`, mas o ganho não paga o cuidado nesta fase.
- Safari ignora o cabeçalho. O tráfego que importa é o celular.

Não implementar speculation até a primeira carga estar dentro da meta e sobrar um problema medido de navegação seguinte.

### 4.7 Trocar formato, religar otimizador da Vercel, ou “consertar” a galeria no SEO

- AVIF + WebP no `next/image` dobrava transformação na cota. Com `unoptimized`, o formato é o do arquivo em `/fotos`. Novo encode é pipeline de foto (pesquisa #596), não um ajuste de meta tag.
- Religar Image Optimization estoura 402 e a vitrine fica sem foto. O comentário no `next.config.mjs` é a decisão vigente.
- Passar a galeria de `object-contain` + desfoque para `object-cover` recria o corte do Uno e fere a regra “a foto preenche o visor; faixa preta só no lightbox”. Fora de escopo. Dono: #598.
- `content-visibility`, LQIP e preconnect do WhatsApp já têm dono (#582, #585, #584). Abrir PR paralelo nesses arquivos é conflito, não ganho extra.

### 4.8 O que não se mexe mesmo que “ajude SEO”

Texto de formulário para Meta ou GA4. Valor de parcela. Dourado no lugar do vermelho. Apagar depoimento. Trocar a 404. Cidade do veículo em title, card ou JSON-LD. `noindex` em carro disponível. `revalidatePath("/estoque/[id]", "page")`. Merge deste documento: ele é rascunho de pesquisa.
