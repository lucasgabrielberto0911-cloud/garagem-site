# Primeira dobra da home (celular e desktop)

Pesquisa de 2 de dezembro de 2026. Nenhum arquivo de tela, estilo ou fluxo foi alterado. A marca visível continua **Garagem**. O domínio é `suagaragem.net`.

A pergunta era se a primeira dobra (hero, chamada, busca, destaque do estoque e confiança) fica aquém de Carvana, CarMax, Webmotors e das lojas premium brasileiras, e o que valeria mudar. A resposta curta: o desenho atual já é o certo para uma loja só, com pátio pequeno e WhatsApp como fechamento. Copiar o hero de um classificado nacional pioraria a dobra. O único ponto que merece medida, e só depois código, é se a **foto** do primeiro destaque ainda aparece acima da barra inferior nos celulares baixos.

## Como esta leitura foi feita

- Código em `main` depois de `git fetch origin main` (ponta `cbe0be89`).
- PRs abertos lidos antes de escrever: #577, #582 a #595, e os de pesquisa que chegaram em seguida (#596, #598 a #608). Nenhum deles redesenha o hero. Três encostam neste tema e estão citados abaixo: #582 (não marcar a 1ª dobra com `content-visibility`), #595 (atalho de marca no estoque, não na home) e #600 (`docs/melhorias/2026-12-01/filtros-estoque-isr-hash.md`, busca e filtro). A paleta e o alvo de toque já estão em #602; esta nota não repete isso.
- A altura da dobra abaixo é **conta a partir do CSS**, não medição num navegador. Não houve captura do site em produção e nenhuma foto de anúncio foi baixada.
- As homes da Carvana, da CarMax, da Webmotors, da Localiza Seminovos e da Kavak foram lidas pelo texto público disponível em 2 de dezembro de 2026 (artigos das próprias empresas e trechos indexados das homes). Não é auditoria visual pixel a pixel: essas páginas mudam com cidade, cookie e teste A/B.

## O que a primeira dobra é hoje

Ordem no HTML de `src/app/(catalog)/page.tsx`:

1. Hero (`section[data-home-page].hero-red-black`): um H1, quatro provas e três botões de 56 px.
2. Seção `#destaques`: título «Veículos em destaque» e a grade real (`VehicleGrid`), até 8 carros (`MAX_HOME_FEATURED` em `src/lib/featured.ts`).
3. Só então, ainda no bloco de destaques, «Ver todos os veículos», troca e o pedido de quem não achou o modelo. No celular esses links descem (`max-sm:order-4` e `order-5`). Não são a dobra.

O H1 é fixo: «Seminovos com procedência. Atendemos Linhares, Aracruz e Grande Vitória.» As quatro provas são «Garantia de 3 meses motor e câmbio», «Vistoria da loja», «Aceitamos seu carro na troca» e «Financiamos em até 60x». Os botões são «Falar no WhatsApp», «Ver estoque» e «Pergunte ao assistente».

Chrome que come a dobra:

| Peça | Medida no código |
| --- | --- |
| Header no celular | `h-[72px]`; na home o `padding-top` é `4.5rem + 1px` para o hero encostar no menu (`src/app/globals.css`, bloco `body:has([data-home-page])`) |
| Header no desktop | `lg:h-[76px]` e `4.75rem + 1px` na home |
| Barra inferior | `h-14` (56 px), `lg:hidden` (`MobileBottomNav.tsx`) |
| Hero | `py-5` no celular, `sm:py-7`, `lg:py-8` |
| Botões do hero | três, `min-h-[56px]`; coluna no celular, uma linha a partir de `lg` |
| Foto do card | `aspect-[4/3]`, `object-cover`, e um fundo `blur-md` feito da própria foto quando há LQIP (`VehicleCard.tsx`) |
| Grade | 2 colunas até `lg`, 4 no desktop (`VehicleGrid.tsx`) |

Conta da área útil, sem notch e sem teclado:

- **390×844** (o viewport do e2e `home-barra-standalone`): sobram cerca de 715 px entre o fim do header e o topo da barra. O hero, com H1 em 2 ou 3 linhas e as provas em 3 ou 4 faixas, fica em torno de **400 a 450 px**. Sobra espaço para o título da vitrine e para a foto 4:3 da primeira linha (cerca de 130 px de altura em duas colunas). O preço e o WhatsApp **do card** tendem a ficar na rolagem. A foto do carro, não.
- **320×640** (celular baixo): a área útil cai para perto de 510 px e o H1 e as provas quebram mais. Aí o título «Veículos em destaque» chega no limite da barra, e a foto pode ficar escondida. Isto é o caso fraco. Não está medido.
- **1280×800** e **1440×900**: o hero vira uma faixa (H1 numa linha, provas numa linha, três botões lado a lado, cerca de 220 a 260 px mais os 76 px do header). A primeira fileira de quatro fotos entra inteira. Em 1440 o texto do card também começa a aparecer.

O aviso de cookies no celular é `position: static` e fica depois do conteúdo (`CookieConsent` dentro de `(site)/layout.tsx`, regra em `globals.css` até 1023 px). Ele não empurra o hero. No desktop ele é fixo, e o e2e já exige que não cubra o «Salvar» do card.

## O que já está bom e é válido

Isto não é enfeite. Cada item abaixo é uma decisão que as referências grandes também tomam, adaptada ao tamanho da Garagem. Mexer «para ficar mais parecido com a Webmotors» apaga peça que já funciona.

**A chamada diz o que a loja é, para quem, e onde.** O H1 junta procedência e as cidades de atendimento. A Nielsen Norman Group trata a home como o elevator pitch: se a pessoa não entende o que o site faz no primeiro olhar, ela sai ([Homepage Design: 5 Fundamental Principles](https://www.nngroup.com/articles/homepage-design-principles/), 15 de março de 2024, princípios 1 e 2). «Seminovos com procedência» mais a região cumpre isso sem slogan vazio. O teste `src/lib/home-favorites.test.ts` trava essa frase e proíbe trocar pela região solta de `publicSite.region`.

**A confiança está na dobra, com promessa verificável, sem parcela.** Garantia de 3 meses de motor e câmbio, vistoria, troca e «em até 60x» ficam entre o H1 e os botões, em texto de 16 px, sem card, borda ou sombra. O mesmo teste proíbe `TrustBadges`, simulador, «parcela», dourado e os hex `#ffc72c` / `#ffd700`. Isso é mais honesto do que a Kavak, cujo próprio texto de ajuda descreve parcela estimada em 60 vezes com entrada de 60% no catálogo ([Como a Kavak funciona](https://www.kavak.com/br/blog/como-a-kavak-funciona)). A regra da Garagem é não mostrar valor de parcela. A CarMax comunica garantia e devolução como diferença da loja, não como número de prestação ([How Does CarMax Work?](https://www.carmax.com/articles/carmax-questions-answered), 29 de abril de 2026). O bloco «Por que a Garagem» repete a história com mais frase, já abaixo da dobra. Os depoimentos continuam na página, também abaixo. Não competem com o carro.

**Os três botões são os três caminhos, não três anúncios.** O Baymard pede que a home deixe óbvios os três jeitos de achar produto: navegação por categoria, busca e um caminho curado (novidade, wizard, seleção) ([The Current State of Homepage UX](https://baymard.com/research-articles/ecommerce-homepage-ux), 13 de julho de 2021; a página de benchmark repete os três caminhos em [Homepage examples](https://baymard.com/homepage-and-category-usability/benchmark/page-types/homepage)). Na Garagem, com dezenas de carros e não dezenas de milhares:

- o caminho curado é a grade de destaques no HTML inicial;
- a categoria é «Ver estoque» (e o item Estoque da barra);
- quem não sabe o modelo tem «Pergunte ao assistente», que abre o chat. Não há campo de texto na dobra. O teste proíbe `<input`, `HeroSearch`, `StatsBar` e `HomeAssistantAsk` no hero.

O WhatsApp permanece o botão principal (verde, `trackingLabel="home-hero"`, dentro de `SiteLeadHit`). Os eventos de lead não saem desta pesquisa. Os três alvos têm 56 px, acima do mínimo AA de 24×24 px da WCAG 2.2, critério 2.5.8 ([Understanding Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)). O comentário no hero ainda cita 44 pt (Apple) e 48 dp (Material) como piso interno. Encolher o botão para «caber mais carro» piora o toque para ganhar poucos pixels.

**O carro de verdade aparece cedo, e a foto não mente.** A NN/g (princípio 3, mesma página de 15 de março de 2024) diz que a dobra tem de mostrar exemplo do que se vende, não só categoria. A home faz isso: até 8 destaques no HTML, 2 colunas no celular, chips pequenos, preço no card, vendido sem preço (regra global, não desta dobra). A foto preenche o visor com `object-cover` e, quando há LQIP, o fundo é a própria foto desfocada. Não há faixa preta nem cor chapada no card. O hero em si não usa foto de banco: é gradiente e duas manchas vermelhas estáticas (`globals.css`, comentário «sem imagem pesada e sem JS por frame»). No celular o `blur` largo das manchas está desligado, de propósito, para não pesar o scroll.

**A performance da dobra já foi desenhada.** `HOME_PRIORITY_COUNT` é 4 (`src/lib/stock-query.ts`): só a primeira capa recebe preload, as duas primeiras sobem com prioridade alta, e o comentário aponta para [web.dev/articles/fetch-priority](https://web.dev/articles/fetch-priority). O guia de LCP pede que o recurso da maior pintura esteja no HTML inicial, sem `loading="lazy"`, e que `fetchpriority="high"` não seja espalhado em várias imagens ([Optimize LCP](https://web.dev/articles/optimize-lcp)). Um hero fotográfico novo competiria com a capa do primeiro carro, que é o candidato natural a LCP. O PR #582 (`reserva/content-visibility-abaixo-da-dobra`) marca `content-visibility` só abaixo da dobra e o teste exige que o hero e `#destaques` **não** recebam `belowFold`. Aplicar isso na vitrine quebraria o subgrid dos cards e poderia atrasar a foto que a pessoa precisa ver.

**O hero cola no header.** O e2e `e2e/home-barra-standalone.spec.ts` mede folga de no máximo 1 px entre a base do banner e o topo do hero, nos dois modos (normal e standalone). A faixa preta entre menu e hero já foi eliminada. Não reabrir.

## Lacunas, com o tamanho certo

**1. Em celular baixo, a foto pode não entrar na dobra.** É a única lacuna visual que esta leitura sustenta, e mesmo assim como hipótese. Em 390×844 a conta do CSS diz que a foto da primeira linha cabe. Em 320×640, não dá para afirmar. Sem medida, qualquer «melhoria» do hero é chute. A NN/g é clara: o que está acima da dobra decide se a pessoa rola. Se a primeira coisa depois dos botões for só o título «Veículos em destaque», a dobra falha o princípio 3 mesmo com o H1 certo.

**2. Não há campo de busca na home.** Isso é verdade, e é de propósito. `home-favorites.test.ts` e o e2e proíbem input e `.hero-search`. `/estoque` não lê `searchParams`: `EstoqueBrowse` documenta que a rota é a lista inteira, e o e2e em `home-barra-standalone.spec.ts` abre `/estoque?body=suv&maxPrice=1&q=xyz` e exige a **mesma** quantidade de cards. Marca e modelo não se buscam com `?q=`. O proxy manda `?marca=` e `?modelo=` para `/marca/[slug]` e `/modelo/[slug]` (`src/lib/stock-legacy-redirect.ts`). O motor de busca ainda existe em `stock-query.ts` / `vehicles.ts` (`stockSearchWhere`), mas a página pública não liga nele.

Para a Webmotors, a busca **é** a home: o artigo da própria empresa (20 de janeiro de 2025) descreve o campo aberto, últimas buscas, lojas oficiais e categorias logo no primeiro ecrã ([Como usar os campos de busca da Home da Webmotors](https://www.webmotors.com.br/wm1/institucional/como-usar-campos-busca-home-webmotors)). O trecho público da home em dezembro de 2026 continua com «Encontre o carro que você precisa», lojas oficiais e recortes («Primeiro carro», «Carros para família», «Carros para Uber e 99»). A Localiza Seminovos abre com «Encontre o carro que mais combina com você!» e recortes de uso (econômico, aplicativo, espaçoso) ([seminovos.localiza.com](https://seminovos.localiza.com/)). A Carvana, no texto público da home, abre com «Right Car. Right Price.» e estilos e coleções (SUV, sedã, carros abaixo de US$ 20 mil, ofertas), e guarda a busca facetada em `/cars` ([carvana.com](https://www.carvana.com/) e o mapa de URLs em [carvana.com/llms.txt](https://www.carvana.com/llms.txt)). A CarMax ainda é descrita, em fontes de loja e em relatos mais antigos, como busca por marca, modelo ou palavra no topo ([carmax.com](https://www.carmax.com/); [Consumer Guide, 2021](https://blog.consumerguide.com/buy-car-carmax/)). O extrato público de dezembro de 2026 que esta pesquisa conseguiu é mais fino: a promessa «We make it easy to buy and sell your car» e tipos de carroceria. Não dá para cravar o pixel atual da CarMax.

Esses sites têm catálogo de portal ou de rede. A Garagem não. A pesquisa vizinha, no PR #600, já conclui que indexar `?q=` e reabrir o painel antigo de filtros é o caminho errado, e que marca/modelo em URL própria cobrem a intenção que o Google traz. Repetir um campo «Ex.: Civic» na dobra, apontando para `/estoque?q=`, mostraria a lista inteira. Isso é pior do que não ter busca.

**3. O `SearchAction` do JSON-LD descreve uma busca que a página não faz.** `websiteJsonLd()` em `src/lib/seo.ts` aponta `urlTemplate` para `/estoque?q={search_term_string}`. Desde 21 de novembro de 2024 o Google não mostra mais a sitelinks search box, em nenhum país ([Farewell, Sitelinks Search Box](https://developers.google.com/search/blog/2024/10/sitelinks-search-box), John Mueller, 21 de outubro de 2024). O markup não gera erro e também não gera caixa. O PR #600 já trata esse ponto: deixar o `?q=` cair na lista completa é coerente com a página ter desligado o filtro. Não é tarefa da dobra visual.

**4. «Ver estoque» repete outros atalhos.** No celular a pessoa já tem o item Estoque na barra, os cards na frente e, logo abaixo, «Ver todos os veículos». O botão de 56 px custa uma faixa inteira. Não é lacuna de compreensão: o rótulo é claro e o teste exige os três botões empilhados no celular e alinhados no desktop. É custo de altura, a decidir só se a medida do item 1 falhar.

## O que vale a pena

Prioridade aqui é ganho para quem abre a home no celular, não semelhança com portal.

| Prioridade | O quê | Ganho esperado | Risco | Quando |
| --- | --- | --- | --- | --- |
| 1 | Medir a dobra de verdade, sem mudar pixel | Saber se a foto do primeiro destaque fica acima da barra em 320, 390 e 430 px de largura, e se a fileira de 4 cabe em 1280×800 e 1440×900. Se couber, o assunto fecha. | Baixo, se o teste só observar. Zero mudança de marca, texto ou fluxo. | Um PR futuro, só de e2e, **depois** que o #582 sair de `page.tsx`. Não editar o hero enquanto aquele Draft estiver aberto. |
| 2 | Se, e só se, a foto ficar sob a barra: apertar o ritmo, sem apagar peça | Algo como 20 a 40 px (menos `py` do hero no celular e menos vão entre os três botões), mantendo 56 px de altura, as quatro frases e os três rótulos. Pode ser o bastante para a foto entrar em 390 px com H1 de três linhas. | Médio. `home-barra-standalone.spec.ts` mede a pilha dos três botões e a ordem H1 → provas → botões. `home-favorites.test.ts` trava classe, texto e ausência de input. Um px a menos no `py` não quebra o teste de texto; quebra se a ordem ou os 56 px mudarem. | Só com a medida do item 1 em vermelho, num PR de home, com os Drafts #582 e #584 (header / preconnect) já fora do caminho. |
| 3 | Nada de busca nova na dobra | Evita uma busca que mente. O ganho de um campo de portal, neste pátio, é pequeno: a pessoa vê os carros. O [artigo da Space Auto de 25 de fevereiro de 2025](https://space.auto/blog/building-the-best-dealership-website-lessons-from-carvana-digital-strategies) repete o dado de terceiros de que 43% das pessoas vão à busca e convertem mais. Esse número não foi medido na Garagem e descreve catálogo em que a pessoa não consegue varrer a lista. A Carvana, no [caso FullStory](https://downloads.ctfassets.net/dkgr2j75jrom/7J5u7kwOyY5eL2rUkm0BGx/1c268f833c7a2fd3b1cf995ec2a61397/fs-carvana-customer-story.pdf), ganhou cerca de 5% em reservas **iterando a busca que já era o produto**, sem sacrificar Core Web Vitals. Não é o nosso produto. | Alto se alguém ligar um `<form action="/estoque">` com `name="q"`. O e2e prova que a lista não filtra. Também alto se o texto digitado for para a Meta, para o GA4 (PR #593) ou para o assistente: placa, CPF, telefone, chassi e RENAVAM não podem ir para IA. | Não fazer neste ciclo. Se o Lucas quiser busca um dia, o desenho é o do PR #600 (recorte no cliente, estado no hash, API que já existe) ou um atalho para `/marca` e `/modelo` com marcas que estão no estoque. Fora da primeira dobra, para não empurrar a foto. |

### Como medir (proposta, não aplicada)

O e2e já intercepta foto com a fixture `public/branding/placeholder-car.png` (`e2e/stub-fotos.ts`). A medida nova usaria o mesmo stub. Não baixar `/api/fotos` nem Storage.

Critério de aceite, em CSS pixels, com `document.fonts.ready` e o ponteiro fora dos botões (o spec atual já faz isso para não medir hover):

- Larguras 320, 390 e 430. Alturas 640, 740 e 844, não só a largura.
- O topo de `article.listing-card [data-vehicle-photo]` do primeiro card fica **acima** do topo de `[data-mobile-bottom-nav]`.
- Em 1280×800 e 1440×900, o topo desse mesmo elemento fica acima de 70% da altura da janela (a foto não pode depender de rolagem para existir).
- O H1, as quatro provas e os três botões continuam visíveis sem rolagem. A medida não autoriza esconder confiança para mostrar carro.
- Consentimento gravado como essencial, como o spec atual, para o aviso não entrar no meio da conta. Um caso extra, sem esse gravado, confere que no celular o aviso estático não sobe para antes do hero.

Esboço do assert, para o próximo PR de teste. Não está no repositório.

```ts
const photo = page.locator("article.listing-card [data-vehicle-photo]").first();
const nav = page.locator("[data-mobile-bottom-nav]");
await expect(photo).toBeVisible();
const photoTop = (await photo.boundingBox())!.y;
if (page.viewportSize()!.width < 1024) {
  const navTop = (await nav.boundingBox())!.y;
  expect(photoTop).toBeLessThan(navTop);
} else {
  expect(photoTop).toBeLessThan(page.viewportSize()!.height * 0.7);
}
```

Se esse assert passar em 320×640, não há o que implementar na dobra. Se falhar só em 320×640 e passar em 390×844, o ganho de apertar o hero é pequeno: 320 px de largura com 640 px de altura é o caso extremo, e a barra de 56 px mais os três botões de 56 px são DNA. Aí a decisão é do Lucas, não um ajuste automático.

### Se a medida falhar, o que o código poderia apertar

Só como mapa, também não aplicado. Preserva texto, ordem, 56 px e a ausência de input:

- No celular, `py-5` do container do hero (20 px em cima e embaixo) pode ir para algo como `py-3` (12 px). São 16 px.
- `gap-3` (12 px) entre os três botões pode ir para `gap-2` (8 px). São 8 px. A altura de cada botão fica 56.
- Não colocar as quatro provas num carrossel horizontal. Em 320 px a frase da garantia ocupa a linha inteira; um scroll mostraria uma prova e esconderia as outras três. Confiança incompleta é pior do que 40 px a mais.
- Não marcar `#destaques` com `belowFold`. O teste do #582 existe para impedir isso.
- Não alterar `Section` em `src/components/site/ui.tsx` enquanto o #582 não fechar: aquele PR muda a assinatura do componente.

## O que não vale a pena, e por quê

- **Hero no formato Webmotors ou CarMax (campo grande, «ver ofertas», últimas buscas).** O destino público não filtra `?q=`. Um campo que devolve a lista inteira quebra a confiança mais do que a falta do campo. Portal com centenas de milhares de anúncios não é o mesmo problema de uma loja em Linhares. Detalhe e alternativa ficam no PR #600.
- **Busca com IA em linguagem natural**, como a Webmotors anunciou em 19 de janeiro de 2026 ([Buscador da Webmotors conta com tecnologia de IA](https://www.webmotors.com.br/wm1/tecnologia-e-mobilidade/tecnologia-automotiva/webmotors-buscador-ia-carros)). Texto livre na dobra iria para um modelo. Placa, CPF, telefone, chassi e RENAVAM não podem. Também seria serviço novo em cima de IA, fora do que esta loja pediu.
- **Parcela, «a partir de R$ … /mês», ou simulador na dobra.** A Kavak mostra estimativa de prestação. A regra daqui é financiamento sempre «em até 60x», sem valor de parcela. O hero já diz a frase certa.
- **Cidade do carro no card da home.** A Kavak mostra São Paulo no card. Aqui a cidade do veículo fica só no admin. A região da loja já está no H1.
- **Foto genérica, vídeo ou carro «de estúdio» no hero.** O LCP passaria a ser uma imagem que não é anúncio, descoberta tarde se vier de CSS sem preload ([Optimize LCP](https://web.dev/articles/optimize-lcp)). O hero atual é de propósito sem imagem pesada. Vídeo na home é outro tema (PR #599) e não entra na dobra.
- **Carrossel de destaques.** O Baymard lista carrossel agressivo como falha clássica de home (pitfall 3 do artigo de 13 de julho de 2021). A grade de dois por linha mostra dois carros ao mesmo tempo. Um slider mostraria um e esconderia o resto.
- **Faixa de números (anos de loja, clientes, nota) no hero.** `StatsBar` foi retirado de propósito (`home-favorites.test.ts`). Número que o banco não sustenta é promessa inventada.
- **Segundo wordmark no hero.** O header já tem `SiteWordmark`. O teste proíbe `<SiteWordmark` e `hero-brand` dentro do hero. Duplicar logo empurra o carro e não explica a loja melhor do que o H1.
- **Gradiente vermelho-laranja-amarelo como fundo do hero, ou dourado.** O gradiente é detalhe (filete do item ativo no menu). Fundo grande de gradiente está em `docs/ANTI-PATTERNS.md`. Dourado está fora da paleta. Recolorir `brand.orange` também não é desta frente: o PR #602 já marcou isso como DNA.
- **Tirar ou encolher os depoimentos para «limpar» a página.** Eles não estão na primeira dobra. Ficam.
- **Atalho de marca na home.** O PR #595 coloca atalho de marca no topo do estoque no celular. Repetir na home, em cima dos destaques, empurra a foto e duplica trabalho. O teste da home ainda proíbe o bloco `MARCAS` dentro de `#destaques`.
- **`content-visibility` no hero ou na grade.** Adianta a pintura de baixo e pode atrasar a de cima, que é a que importa. O #582 já separa as duas zonas.
- **Reescrever o H1 para ficar «mais premium».** A frase atual é específica e local. Trocar por uma linha genérica de portal («Encontre o carro que você precisa») apaga Linhares, Aracruz e Grande Vitória, que são o diferencial diante da Webmotors.
- **Mandar o texto de um futuro formulário da dobra para a Meta ou para o GA4.** Proibido, e já é o tema do PR #593. Esta dobra não tem formulário. O próximo desenho também não deve ter, salvo o caminho do PR #600, que não é pixel da home.

## Conflitos se alguém for implementar depois

Não abrir PR de código da home enquanto estes Drafts estiverem abertos:

| PR | Por quê |
| --- | --- |
| #582 | Edita `src/app/(catalog)/page.tsx` abaixo da dobra, `globals.css` no final e `Section` em `ui.tsx`. O teste desse PR exige hero e `#destaques` sem `belowFold`. |
| #584 | Edita `SiteHeader.tsx` (preconnect do WhatsApp no primeiro clique). A dobra não precisa de busca no header. |
| #595 | Atalho de marca em `EstoqueBrowse`. Não copiar para a home. |
| #600 | Pesquisa de filtro, hash e `?q=`. Qualquer busca futura nasce dali, não de um input no hero. |
| #602 | Tokens, foco, `brand.orange`, alvo de toque. Não recolorir a dobra nesta frente. |
| #593 | Texto de formulário fora da Meta e do GA4. |

`bash scripts/agentes-conflitos.sh` acusa a pasta `docs/melhorias` porque vários Drafts criam arquivos diferentes em `2026-12-01/`. Este arquivo é só `home-primeira-dobra.md`. Não altera os outros.

## Fontes

- Nielsen Norman Group, Huei-Hsin Wang, [Homepage Design: 5 Fundamental Principles](https://www.nngroup.com/articles/homepage-design-principles/), 15 de março de 2024. Chamada clara, exemplo do produto na dobra, a dobra como porteiro da rolagem.
- Baymard Institute, Sally Collins, [The Current State of Homepage UX](https://baymard.com/research-articles/ecommerce-homepage-ux), 13 de julho de 2021. Três caminhos (categoria, busca, curadoria), carrossel e anúncio que tapam o produto. A página de benchmark repete o mesmo critério: [Homepage](https://baymard.com/homepage-and-category-usability/benchmark/page-types/homepage). O artigo não é o mais novo do Baymard; o critério dos três caminhos continua na página de benchmark consultada em 2 de dezembro de 2026.
- web.dev, [Optimize Largest Contentful Paint](https://web.dev/articles/optimize-lcp) e [fetchpriority](https://web.dev/articles/fetch-priority). LCP no HTML inicial, sem lazy na imagem principal, `high` em poucas imagens.
- W3C, [WCAG 2.2, critério 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum). Piso AA de 24×24 px. O hero usa 56 px.
- Google Search Central, John Mueller, [Farewell, Sitelinks Search Box](https://developers.google.com/search/blog/2024/10/sitelinks-search-box), 21 de outubro de 2024. A caixa deixou de ser exibida em 21 de novembro de 2024.
- Webmotors, [Como usar os campos de busca da Home](https://www.webmotors.com.br/wm1/institucional/como-usar-campos-busca-home-webmotors), 20 de janeiro de 2025, e [buscador com IA](https://www.webmotors.com.br/wm1/tecnologia-e-mobilidade/tecnologia-automotiva/webmotors-buscador-ia-carros), 19 de janeiro de 2026. Referência do que **não** copiar para uma loja só.
- Carvana, [home](https://www.carvana.com/) e [llms.txt](https://www.carvana.com/llms.txt), consultados em 2 de dezembro de 2026. Home por estilos e coleções; busca facetada em `/cars`. Caso [FullStory](https://downloads.ctfassets.net/dkgr2j75jrom/7J5u7kwOyY5eL2rUkm0BGx/1c268f833c7a2fd3b1cf995ec2a61397/fs-carvana-customer-story.pdf): iteração da busca existente, cerca de 5% a mais de reservas, sem perder performance.
- CarMax, [home](https://www.carmax.com/) e [How Does CarMax Work?](https://www.carmax.com/articles/carmax-questions-answered), 29 de abril de 2026. Garantia como diferença da loja. O relato visual antigo da busca no topo está em [Consumer Guide, 7 de maio de 2021](https://blog.consumerguide.com/buy-car-carmax/).
- Localiza Seminovos, [home](https://seminovos.localiza.com/), trecho público de 2 de dezembro de 2026. Chamada mais recortes de uso, em escala de rede.
- Kavak, [catálogo](https://www.kavak.com/br/seminovos) e [como funciona](https://www.kavak.com/br/blog/como-a-kavak-funciona). Contraste: cidade no card e estimativa de parcela. A Garagem não faz nenhum dos dois.
- Space Auto, [Building The Best Dealership Website in 2025](https://space.auto/blog/building-the-best-dealership-website-lessons-from-carvana-digital-strategies), 25 de fevereiro de 2025. Útil como lista de práticas de portal. O «43% vão à busca» é dado de terceiros citado por eles, não medida desta loja.
- Pesquisa irmã neste repo: PR #600, `docs/melhorias/2026-12-01/filtros-estoque-isr-hash.md`.
