# Auditoria WCAG 2.2 AA do site público

Pesquisa somente. Nenhum arquivo de tela, estilo, texto ou fluxo foi alterado. O desenho, a paleta e os textos da Garagem ficam como estão.

Data da leitura: 2026-12-02. Base: `main` em `cbe0be89`. Escopo: site público (home, estoque, ficha, páginas institucionais, chat, formulários de lead, 404). O painel admin fica de fora.

Pesquisas irmãs, já em draft, que esta auditoria não reescreve:

- **#598** (`docs/melhorias/2026-12-01/ficha-galeria-lightbox.md`) fecha o plano do lightbox: zoom no ponto, 2.5.7, teclado e foco do diálogo.
- **#602** (`docs/melhorias/2026-12-01/consistencia-visual.md`) fecha tokens, dialetos de anel e skeletons. Os dois docs concordam em não trocar o anel global `#e8181c`. O #602 cita 44 px como se fosse o 2.5.8; o AA é 24 px (2.5.8) e 44 px é o AAA (2.5.5). A distinção está na seção de alvos, abaixo.

## Como ler

- **Já está bom:** comportamento que atende o critério e deve ser preservado. Um PR futuro que “melhore” isso costuma piorar o site.
- **Lacuna:** o código não fecha o critério, ou a evidência ainda não existe (não houve varredura axe nem leitor de tela nesta pesquisa).
- **Vale a pena:** correção pequena, com ganho para quem usa teclado, toque ou leitor de tela, sem redesenhar a página em repouso.
- **Não vale:** mudança que mexe no DNA visual ou no fluxo para cumprir um critério que o código já cobre, ou que só atende AAA.

Prioridade aqui é impacto para a pessoa × risco de mudar a cara do site × conflito com PR aberto. Não é calendário.

## Escopo e método

Critério de conformidade pedido: [WCAG 2.2 nível AA](https://www.w3.org/TR/WCAG22/). A 2.2 inclui a 2.1 e a 2.0. O que entrou de novo no AA está em [What’s New in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/):

| Critério | Nome | O que pede |
| --- | --- | --- |
| 2.4.11 | Focus Not Obscured (Minimum) | O controle focado não pode ficar totalmente coberto por conteúdo do autor (header fixo, barra, banner). Cobertura parcial passa no AA. |
| 2.5.7 | Dragging Movements | O que se faz arrastando também se faz com um clique, sem arrastar, salvo se o arraste for essencial. |
| 2.5.8 | Target Size (Minimum) | Alvo de ponteiro de pelo menos 24×24 px CSS, com exceções (espaço, equivalente, inline, controle nativo, essencial). |
| 3.2.6 | Consistent Help | Ajuda repetida (chat, WhatsApp) na mesma ordem relativa entre páginas. |
| 3.3.7 | Redundant Entry | Não pedir de novo, no mesmo fluxo, um dado que a pessoa já informou. |
| 3.3.8 | Accessible Authentication (Minimum) | Login sem teste cognitivo. Não há login no site público. |

Fora do AA, de propósito: 2.4.13 Focus Appearance, 2.5.5 Target Size (Enhanced, 44×44 px) e 2.3.3 Animation from Interactions são AAA. 4.1.1 Parsing saiu na 2.2 e não deve ser perseguido.

A leitura foi do código e do contraste calculado pela luminância relativa da WCAG ([definição de contrast ratio](https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio)). Não houve axe no browser, nem VoiceOver/NVDA, nem abertura do site em produção. Fotos de produção e Storage não foram baixados. Onde a conclusão depende de pixel computado (banner por cima do foco, reflow a 320 px, borda real do input), o documento marca **conferir no browser** e não trata a suspeita como falha fechada.

Fórmula usada nos pares abaixo: branco `#FFFFFF`, creme `#F7F5F2`, asfalto `#0D0D0F`, ink `#17171A`, marca `#D91519`, `brand-light` `#FF4448`, foco global `#E8181C`, WhatsApp `#25D366`. Opacidade foi composta sobre o fundo antes da razão.

## O que já está bom e deve permanecer

### Idioma, título, 404 e desvio de bloco

- `<html lang="pt-BR">` em `src/app/layout.tsx`.
- A 404 pública tem título, descrição, `h1` “Página não encontrada” e links de saída (`src/app/not-found.tsx`, `src/components/site/NotFoundContent.tsx`). Não substituir por uma 404 genérica.
- Um único skip link “Pular para o conteúdo”, alvo `#conteudo`, `min-h-11` (44 px), acima do header (`z-[80]`), com contorno no foco (`src/app/(site)/layout.tsx`). O `main` recebe `tabIndex={-1}`. Isso cobre [2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html).
- O teste `src/lib/a11y-focus-header.test.ts` trava o skip link, o `scroll-padding` e o anel global. Não afrouxar esse teste para “limpar” CSS.

### Landmarks e nomes

- `header` do `SiteHeader` (banner), `main#conteudo`, `footer` e navs com nome: “Menu principal”, “Menu mobile”, “Navegação rápida”, “Navegação do rodapé”, “Cidades atendidas”, “Mais da Garagem”.
- `PageHeader` usa `<header>` **dentro** do `main`. Isso não cria um segundo banner. O [padrão de landmarks](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/) trata o header aninhado em `main` como cabeçalho de seção, não como `banner`.
- Formulários públicos de lead associam `label` + `id`, `aria-invalid`, `aria-describedby` e erro em `role="alert"` (`MissingModelForm`, `TradeForm`, `SellForm`).
- Nome e telefone já declaram o propósito do campo: `autoComplete="name"` e `autoComplete="tel"` em `MissingModelForm` e `SellForm`. Isso é o [1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html). Ano, km e modelo de carro não têm token autocomplete padrão; `autoComplete="off"` nesses campos está certo.
- Estrelas do depoimento: `role="img"` e `aria-label` “N de 5”, ícone com `aria-hidden` (`Testimonials.tsx`). O texto acessível não depende da cor da estrela. Não remover depoimentos e não trocar esse nome.

### Foco visível na maior parte da interface

O anel global é vermelho da marca, 2 px, offset 3 px (`src/app/globals.css`, regra `:focus-visible`). `#E8181C` sobre asfalto dá **4,23:1**. Sobre creme, **4,21:1**. Os dois passam os 3:1 de [1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) para o indicador de foco. O offset afasta o anel do miolo do botão, então o anel é julgado contra a página, não contra o preenchimento vermelho.

Botões que apagam o anel global e colocam outro no lugar, quando o substituto contrasta, também passam:

- WhatsApp sólido: `ring-white` + `ring-offset-2` + `ring-offset-asphalt` (`WhatsAppButton` em `src/components/site/ui.tsx`). Branco sobre verde é **1,98:1** e falharia; o offset joga o anel no asfalto. O padrão certo é esse, não um anel branco colado no verde.
- Envio de `/vender`: `ring-white` + offset no ink (`SellForm.tsx`).
- Envio da troca: `ring-brand-light` + offset no asfalto (`TradeForm.tsx`). `brand-light` sobre asfalto é **5,71:1**.
- Header, menu, lightbox, favorito e nav inferior usam `focus-visible:ring-*` com `outline-none` só no foco visível, não no clique.

Diálogos que importam prendem o Tab e devolvem o foco: lightbox, chat no celular, menu mobile (`src/lib/focus-trap.ts` e o teste ao lado). O chat no desktop **não** prende o Tab (`min-width: 1024px` sai do trap) e só marca `aria-modal` no celular. Isso evita armadilha de teclado numa janela que não cobre a página. É o comportamento certo do [diálogo modal da APG](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### Foco não totalmente escondido pelo header e pela barra

`scroll-padding-top` usa `--site-header-h`. No celular, `scroll-padding-bottom` usa a nav inferior e, na ficha, a barra do veículo (`src/app/globals.css` e `a11y-focus-header.test.ts`). Isso é a técnica que o W3C cita para [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html): o foco não pode sumir inteiro atrás de header ou rodapé fixos. O AA permite cobertura parcial. Não zerar esse padding.

### Contraste do texto da marca

Texto corrido no asfalto está folgado em relação aos 4,5:1 de [1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html):

| Par | Razão | AA texto normal (4,5:1) |
| --- | --- | --- |
| Creme `#F7F5F2` no asfalto | 17,84 | passa |
| `muted` `#B4B4BA` no asfalto | 9,41 | passa |
| `muted` no ink | 8,67 | passa |
| Creme a 80% no asfalto | 11,49 | passa |
| Creme a 50% no asfalto | 5,00 | passa, na margem |
| `brand-light` `#FF4448` no asfalto | 5,71 | passa |
| `brand-light` no ink | 5,26 | passa |
| Creme no vermelho `#D91519` | 4,74 | passa |
| Branco no vermelho `#D91519` | 5,16 | passa |
| Asfalto no verde `#25D366` | 9,79 | passa |
| Verde `#25D366` no asfalto | 9,79 | passa |

O texto “WhatsApp” da nav inferior (`text-[#25D366]`, 12 px) passa. O botão verde com texto asfalto passa. Erro em `text-brand-light` no asfalto passa. Não clarear o `muted`, não trocar o vermelho do botão e não escurecer o verde do WhatsApp em nome de contraste: os pares que a marca usa no texto já passam.

### Alvos de toque no patamar AA

[2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) pede **24×24 px CSS**, não 44. O W3C separou de propósito o mínimo AA (24) do AAA [2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) (44), porque 44 px em todo ponteiro (mouse inclusive) não foi o limiar escolhido para o AA.

O que o site já faz, e passa 24 px:

- Header, skip link, nav inferior (`h-14`, 56 px), favorito (`h-11 w-11`), formulários (`min-h-11` / `min-h-[48px]`), lightbox (fechar, zoom e setas `h-11` a `h-14`), float de WhatsApp (`h-14 w-14`).
- Controles da galeria na ficha: `h-7` (28 px) no celular, `sm:h-8` (32 px), `lg:h-10` (40 px), com nome acessível nas setas (`VehicleGallery.tsx`). 28 ≥ 24. Passa o AA. Fica abaixo do 44 px interno de outros botões, e abaixo do AAA. Subir para 44 px muda a faixa da foto. Não é correção de AA.
- Opções da troca (câmbio, estado): o rádio é `sr-only` e o alvo é o `label` inteiro (`min-h-[76px]`).
- Checkbox de consentimento do pedido de modelo (`h-5 w-5`, 20 px) e o da comparação (`h-4 w-4`, 16 px) estão dentro de `label` com `min-h-11`. O alvo do ponteiro é o rótulo, não o quadradinho. O documento `docs/acessibilidade/filtros-estoque/README.md` já registrou a mesma decisão no filtro “Com vistoria da loja”: o Chrome ignora padding de checkbox nativo, e aumentar o desenho muda o visual sem ser exigido pelo critério.
- Fechar do painel de visita no chat: caixa de 32 px com `before:-inset-1.5`, que estende a área de clique. Os botões do topo do chat são `h-10` (40 px) com extensão de 2 px.

### Movimento que já respeita a preferência do sistema

Vários blocos `@media (prefers-reduced-motion: reduce)` em `src/app/globals.css` desligam entrada de herói, splash, shimmer, chat (painel, digitação, cards), fade da foto, brilho do preço e o cursor do placeholder. O pulso do WhatsApp da ficha só existe em `prefers-reduced-motion: no-preference`. A comparação de favoritos já escolhe `behavior: "auto"` quando a pessoa pediu menos movimento (`FavoritesComparison.tsx`).

Isso segue a técnica [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39) (consulta `prefers-reduced-motion`). [2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (AA) vale para movimento automático que dura mais de 5 segundos. O pulso infinito da ficha já nasce desligado para quem pediu redução. [2.3.3 Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) é AAA: hover e `scrollTo` suave não são falha de AA.

### Ajuda no mesmo lugar

Chat (“Ajuda”) e WhatsApp do header existem no layout compartilhado. No celular, o WhatsApp da nav inferior some só na ficha, onde a barra do veículo repete o WhatsApp. A ordem relativa do que se repete (marca, menu, ajuda, WhatsApp) não muda de página para página. Isso atende [3.2.6 Consistent Help](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html). Não mover o chat para outro canto “para padronizar”.

### Gestos de um dedo

Trocar foto tem botão e seta de teclado, além do arraste. Zoom tem botão, além do pinça e do duplo clique (`PhotoLightbox.tsx`). Isso cobre [2.5.1 Pointer Gestures](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html) para navegar e ampliar. O buraco é outro: deslocar a foto **já ampliada** (ver lacuna 2.5.7).

### Fluxos que não pedem o mesmo dado duas vezes

A troca pede cada fato uma vez e a última etapa resume com “editar”, em vez de reabrir o campo (`TradeForm.tsx`). O pedido de modelo é um formulário só. Não há conta pública, então [3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) não se aplica aqui. Não criar login no site público por causa desse critério.

## Lacunas

### 1. O anel some no botão vermelho do pedido de modelo

`MissingModelForm` apaga o contorno global e usa `focus-visible:ring-brand` **sem** offset, em botão `bg-brand` (`src/components/site/MissingModelForm.tsx`, classe do botão “Enviar pedido”):

```tsx
className="... bg-brand ... focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ..."
```

`#D91519` sobre `#D91519` fica em torno de **1:1**. `#E8181C` sobre `#D91519` é **1,12:1**. O indicador de foco não chega nos 3:1. Falha de 1.4.11 no estado de foco e, na prática, de [2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html): quem navega por teclado não vê onde está o envio.

O envio de `/vender` e o da troca já resolvem o mesmo botão vermelho com anel claro e offset. Este é o caso que ficou para trás. O repouso do botão não muda se a correção for só a classe de foco.

Arquivo livre hoje (não está nos PRs abertos de 2026-12-02).

### 2. Arrastar a foto ampliada não tem clique equivalente

No lightbox, seta esquerda/direita troca a foto, `0` zera o zoom, e há botões de ampliar e de 1x (`PhotoLightbox.tsx`, por volta das linhas 148–172 e 388–424). Com `scale > 1`, mover o recorte é arraste (ponteiro ou toque). Não há botão nem clique único que desloque o recorte.

[2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) exige alternativa de **um ponteiro sem arrastar**. Setas de teclado fecham 2.1.1, mas não fecham 2.5.7. A foto inteira continua visível em 1x (`object-contain`), então a pessoa não perde o anúncio. Perde a função “ver este pedaço ampliado” se não consegue arrastar. Arrastar não é essencial aqui: um clique pode cumprir o mesmo efeito.

O plano fechado (clique para centrar, setas que passam a deslocar o recorte só com zoom, `+`/`-`, foco que não escapa) já está no **#598**. Esta auditoria confirma o diagnóstico e não propõe outro desenho. `VehicleGallery.tsx` continua no PR de código **#592**; o #598 é pesquisa, no mesmo espírito deste arquivo.

### 3. Banner de cookies e coach de instalar podem cobrir o foco

O W3C é explícito no 2.4.11: um banner fixo (cookies) **falha** se esconder por completo o componente focado. Passa se for modal (a pessoa precisa dispensar antes de seguir) ou se o `scroll-padding` impedir a sobreposição.

Hoje:

- `CookieConsent` é `role="dialog"` dentro do `main`, sem trap de foco (`src/components/CookieConsent.tsx`). Não é modal de verdade. O PR **#587** já troca esse dialog por uma região nomeada. Não abrir outro PR de cookie.
- O `scroll-padding` atual compensa header, nav inferior e barra da ficha. Não há evidência, neste repositório, de que a altura do banner de cookies entre nessa conta. Isso fica como **conferir no browser** com o banner visível, tabulando até o rodapé. Se o foco sumir inteiro, a correção é padding extra só enquanto `data-consent="pending"`, não um banner novo.
- `InstallPrompt` também é `role="dialog"` sem `aria-modal`, sem mover o foco e sem trap (`src/components/site/InstallPrompt.tsx`). Para leitor de tela, diálogo que não recebe foco é fácil de perder. O desenho pode ficar igual: o ajuste é papel e nome, não cor nem posição.

`globals.css` está nos PRs **#582** e **#515**. Não editar scroll-padding enquanto esses PRs estiverem abertos.

### 4. Borda de campo abaixo de 3:1

Borda branca translúcida composta no asfalto:

| Opacidade | Razão no asfalto | 3:1 (1.4.11) |
| --- | --- | --- |
| 10% | 1,27 | não |
| 15% | 1,50 | não |
| 20% | 1,80 | não |
| 25% | 2,18 | não |
| 34% | 3,06 | passa no asfalto, ainda curto no ink (2,82) |
| 36% | 3,29 | passa no asfalto e no ink (3,03) |
| 40% | 3,80 | passa nos dois |

Campos usam `border-white/10` (visita no chat), `/20` e `/25` (pedido de modelo, FAQ, filtros). O preenchimento do campo (`bg-asphalt` ou `bg-ink`) quase não se separa da página: ink sobre asfalto é **1,09:1**. Quem enxerga o campo depende da linha. Se a linha é o que identifica o controle, 1.4.11 pede 3:1. Divisória decorativa de card **não** entra nessa regra: o texto já identifica o bloco.

Isto muda a espessura percebida da linha. É a única lacuna desta auditoria que altera o repouso da tela. Por isso não é correção automática (ver “vale a pena” e “não vale”).

### 5. Não existe teste axe/Playwright do público

Há testes de fonte que travam skip link, scroll-padding, trap de foco, nome de card e grupos de filtro. Não há spec que rode [axe-core](https://github.com/dequelabs/axe-core) nas páginas públicas. Sem isso, as lacunas 1 e 2 não ficam presas, e um contraste que só aparece com CSS computado (opacidade, gradiente, banner) continua invisível no `npm test`.

O axe **não** fecha a WCAG 2.2 sozinho. Em novembro de 2026, a regra `target-size` (2.5.8) existe e vem **desligada** num `analyze()` sem tag; ela entra com a tag `wcag22aa` ([relato de CI](https://www.sitepoint.com/how-to-test-wcag-2-2-in-ci-what-axe-core-misses/), [regra 4.12](https://dequeuniversity.com/rules/axe/4.12/target-size)). `withRules()` e `withTags()` no `@axe-core/playwright` escrevem o mesmo campo e um apaga o outro: ligar `target-size` em `options.rules` e, em outra chamada, `withTags`. O axe não julga 2.4.11, 2.5.7, 3.2.6, 3.3.7 nem 3.3.8. Esses continuam manuais.

`@axe-core/playwright` não está no `package.json`. Incluir dependência pede ok do Lucas (arquivo compartilhado). Dá para um primeiro spec carregar o `axe-core` que já vem transitivo do `eslint-plugin-jsx-a11y`, mas isso quebra no dia em que o plugin deixar de depender dele. O caminho durável é a devDependency, num PR separado, quando o Lucas autorizar o `package.json`.

### 6. Rolagem suave que ignora a preferência

Não é falha de AA. É desvio da política que o próprio CSS já segue:

- `BackToTop` chama `window.scrollTo({ top: 0, behavior: "smooth" })` sempre.
- A troca faz `scrollIntoView({ behavior: "smooth" })` ao mudar de etapa (`TradeForm.tsx`).
- `<html data-scroll-behavior="smooth">` (`src/app/layout.tsx`) pede rolagem suave na navegação do Next. O CSS força `scroll-behavior: auto !important` sob `prefers-reduced-motion`, o que cobre rolagem CSS. Não cobre, por si, `scrollTo({ behavior: "smooth" })`.

Quem não pediu redução de movimento não vê diferença. A correção é a mesma linha que `FavoritesComparison` já usa.

### 7. O que esta pesquisa não mediu

Não afirmar como falha:

- Ordem real de Tab com banner, chat e coach abertos ao mesmo tempo.
- Reflow a 320 px CSS e zoom 200% ([1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)). O Playwright do repo já tem projeto `mobile-320`; falta uma passagem de teclado, não um layout novo.
- Espaçamento de texto ([1.4.12](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)) com o bookmarklet do W3C. Há `overflow: hidden` em card e título; só um teste no browser diz se o texto some.
- `content-visibility` do PR **#582**. Em browsers atuais o conteúdo segue na árvore de acessibilidade, mas o PR ainda não entrou. Quando entrar, rodar axe e um leitor de tela abaixo da dobra. Não antecipar CSS por cima desse PR.
- `legend` com `display: contents` na troca (`className="contents"`). Houve bug antigo de Safari que tirava esse elemento da árvore. Não marcar como quebrado sem Safari atual.

## O que vale a pena melhorar

Ordem sugerida para um PR futuro de acessibilidade, ainda sem mudar o repouso das telas. Um tema por PR, como o resto do repo.

### P1. Anel visível no envio do pedido de modelo

- **Ganho:** o CTA “Enviar pedido” passa a ser localizável por teclado. É o furo de contraste mais claro desta leitura, num fluxo de lead.
- **Risco:** nenhum no layout, na cor de repouso nem no texto. Só a classe de `:focus-visible`. Quem clica com mouse continua sem anel.
- **Conflito:** arquivo livre. Não é o `SellForm` do #541 nem o `globals.css`.
- **Fonte:** [2.4.7](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html), [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

Copiar o padrão que `/vender` já usa no botão vermelho (anel branco, offset na cor encostada no botão, não no vermelho):

```tsx
className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center bg-brand px-7 font-display text-sm font-semibold uppercase tracking-wide text-cream transition hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt disabled:opacity-70 sm:w-auto"
```

O offset tem de ser a cor **atrás** do botão. Se o bloco do formulário for ink, usar `ring-offset-ink`, como o envio de `/vender`. Não trocar o `bg-brand` nem o texto.

Teste de fonte, no estilo de `a11y-focus-header.test.ts`: o botão de envio desse form contém `ring-white` e `ring-offset-`, e não contém `ring-brand"` colado no `bg-brand` sem offset.

### P1. Spec axe no Playwright, com foto fixture

- **Ganho:** regressão de nome, contraste computado, label, `alt`, landmark e alvo de 24 px nas rotas públicas. É o que esta auditoria não pôde executar.
- **Risco:** `package.json` / lockfile pedem ok do Lucas. Falso positivo esperado no checkbox de 16 px dentro de label grande: documentar a exceção do 2.5.8 em vez de desenhar outro checkbox. Não apontar o teste para `suagaragem.net` nem para URL do Storage.
- **Fonte:** [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing), [regra target-size](https://dequeuniversity.com/rules/axe/4.12/target-size), [o que o axe não vê na 2.2](https://www.sitepoint.com/how-to-test-wcag-2-2-in-ci-what-axe-core-misses/).

Esboço (não aplicado). Interceptar foto como os e2e existentes (`public/branding/placeholder-car.png`):

```ts
import AxeBuilder from "@axe-core/playwright";

test("público sem violação axe AA, inclusive alvo de 24px", async ({ page }) => {
  await page.route("**/fotos/**", (route) =>
    route.fulfill({ path: "public/branding/placeholder-car.png", contentType: "image/png" }),
  );
  await page.goto("/estoque");
  const results = await new AxeBuilder({ page })
    .options({ rules: { "target-size": { enabled: true } } })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});
```

Rotas mínimas do primeiro lote: `/`, `/estoque`, uma ficha com seed local, `/troca`, `/faq`, `/contato` se existir rota, `/favoritos`, 404. Dispensar o banner de cookies no `beforeEach` (o #587 mexe nesse componente; o spec não deve depender do `role` antigo). Completar à mão, fora do axe: Tab com banner aberto (2.4.11), zoom do lightbox sem arrastar (2.5.7), e uma passada de leitor de tela no chat.

### P2. Lightbox: seguir o #598, não abrir outro plano

- **Ganho:** o 2.5.7 deixa de ser buraco. O #598 já escolheu o caminho com menos DNA: clique para centrar reusando o timer do duplo toque, e setas que deslocam o recorte só quando `scale > 1`.
- **Risco:** dois planos de lightbox brigam entre si. Implementar a partir do #598, não a partir de um esboço daqui. Não editar `VehicleGallery.tsx` enquanto o #592 estiver aberto.
- **Fonte:** [2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) e o próprio #598, que cita também a técnica [G219](https://www.w3.org/WAI/WCAG22/Techniques/general/G219.html).

### P2. Conferir 2.4.11 depois do #587, sem segundo PR de cookie

- **Ganho:** garantir que o banner não engula o foco por inteiro.
- **Risco:** alto se alguém editar `globals.css` ou `CookieConsent.tsx` agora (#582, #515, #587). Esperar esses PRs. A correção, se o browser mostrar cobertura total, é `scroll-padding-bottom` adicional só com consentimento pendente, ou tornar o banner modal de fato (foco preso até a escolha). Modal muda o fluxo (a pessoa não tabula a página antes de escolher). Padding não muda o desenho. Preferir padding, se for suficiente.
- **Fonte:** [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), nota sobre banner de cookies.

No mesmo PR, se o arquivo continuar livre: `InstallPrompt` deixa de ser `role="dialog"` sem foco. Vira `role="region"` com `aria-label` igual ao título visível. Sem mudar classe visual. Diálogo sem foco inicial contraria o [padrão de diálogo](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### P3. Borda dos campos, só com ok visual

- **Ganho:** o campo passa a ser identificável por quem tem baixa visão, no critério 1.4.11.
- **Risco:** a linha fica mais clara. É mudança de repouso. Não fazer varredura de `border-white/*` em card, divisor e nav. Só `input`, `textarea` e `select` cujo limite é a borda. No asfalto e no ink, branco a **36%** é o primeiro degrau que passa 3:1 nos dois fundos (3,29 e 3,03). 40% dá mais folga (3,80 / 3,50) e afasta menos dúvida de antialiasing.
- **Conflito:** `SellForm` está no #541, `EstoqueBrowse` no #595, chat no #584. Um PR de borda espera esses arquivos ou limita-se aos forms livres (`MissingModelForm`, `TradeForm`, `FaqExplorer`, `WantedVehicleCta`).
- **Fonte:** [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). A regra não exige borda em botão cujo texto já contrasta.

Antes de aplicar, mostrar ao Lucas um recorte do campo atual (`white/25`) ao lado de `white/40`, no asfalto, sem mudar mais nada. Se a linha mais clara for recusada, a lacuna fica registrada e o AA de borda segue aberto de propósito. Não inventar cinza novo nem dourado.

### P3. Rolagem suave só quando a pessoa não pediu redução

- **Ganho:** alinha `BackToTop` e a troca à política que o CSS e a comparação de favoritos já têm. Público: quem marcou `prefers-reduced-motion`.
- **Risco:** nenhum para o resto das pessoas. Não é AA; é AAA 2.3.3 mais consistência interna. Não vale um PR isolado se não estiver junto de outra correção de foco no mesmo tema. Não mexer em `src/app/layout.tsx` (arquivo compartilhado) só para tirar `data-scroll-behavior`, a menos que um teste mostre que o Next ignora o `scroll-behavior: auto !important`.
- **Fonte:** [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39), [2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) (AAA).

```ts
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
```

## O que não vale a pena

- **Trocar paleta, `muted`, vermelho do anel global ou verde do WhatsApp.** Os pares de texto medidos passam 4,5:1. O anel global passa 3:1 por causa do offset. Um anel creme duplo “mais seguro em qualquer fundo” brigaria com o teste que trava `#e8181c` e mudaria o foco de todo o site, inclusive de botão que já está correto.
- **Subir todo alvo de 28–40 px para 44 px.** A galeria da ficha (28 px no celular), o coach e vários ícones dentro de caixa maior já passam 2.5.8. 44 px é AAA e é o padrão interno de header e form, não a régua do AA. Forçar 44 px na faixa da foto, no chat e nos chips muda layout. O próprio W3C diz que o AA foi fixado em 24 px depois de olhar sites reais, e que 44 px fica no critério ampliado.
- **Redesenhar checkbox de 16 px.** O alvo é o `label` de 44–48 px. Já está escrito em `docs/acessibilidade/filtros-estoque/README.md`. O axe pode marcar o `input`; a resposta é exceção documentada, não um controle desenhado de novo.
- **Reescrever landmarks, skip link, 404, depoimentos, nomes de formulário ou autocomplete de nome/telefone.** Estão feitos. “Padronizar” de novo é regressão.
- **Mover chat ou WhatsApp** para cumprir 3.2.6. A ajuda já está estável entre as páginas.
- **Novo fluxo de login acessível no site público.** 3.3.8 não se aplica. O login do admin está no PR #589 e fora deste escopo.
- **Reabrir etapas da troca ou do vender** por causa de 3.3.7. Os fluxos não repetem o dado.
- **Varredura de borda em card, hairline e divisor.** 1.4.11 não pede isso quando o texto identifica o bloco. Uma varredura clareia o site inteiro.
- **Desligar toda transição de hover.** 2.3.3 é AAA. O site já corta animação contínua para quem pediu. Tirar hover de todo mundo muda a sensação da interface sem ser AA.
- **Segundo PR de cookie, de galeria ou de `globals.css` enquanto #587, #592, #582 e #515 estiverem abertos.**
- **Serviço pago, biblioteca de UI nova, ou auditoria visual no site em produção.** Egress de foto continua proibido. O teste usa a fixture `public/branding/placeholder-car.png`.

## Plano de implementação (quando for para código)

Não executar junto com esta pesquisa. Um PR, rascunho, área livre.

1. `bash scripts/agentes-conflitos.sh` de novo. Se `MissingModelForm.tsx`, `PhotoLightbox.tsx`, `BackToTop.tsx`, `TradeForm.tsx` ou `InstallPrompt.tsx` entrarem noutro PR, parar.
2. P1 do anel no `MissingModelForm`, com teste de fonte. `npm test`, `npm run lint`, `npx tsc --noEmit`. Não precisa de build para essa classe, mas o CI de tela pede build se o PR mexer em componente.
3. Spec Playwright com axe, tags AA e `target-size` ligado, rotas públicas, foto interceptada, banner dispensado. Só depois do ok para a devDependency. Não marcar label `preview` até o spec estar verde localmente.
4. Lightbox fica no plano do **#598** (clique para centrar, teclado com zoom, foco do diálogo). Não duplicar esse trabalho neste tema. O teste de regressão continua sendo fixture `placeholder-car.png`, nunca foto de produção.
5. P3 de borda só com o recorte aprovado. Não incluir no mesmo PR do anel: é outro tipo de mudança (repouso versus foco).
6. Rolagem reduzida pode ir no PR do anel se couber no mesmo tema “foco e movimento”, porque não altera quem não pediu redução. Se inchou, deixar para o lote seguinte.
7. Depois do merge de #587, #582 e #515: uma sessão de teclado (banner aberto, ficha, estoque a 320 e 1440) para 2.4.11 e reflow. Anotar o que o axe não vê. Aí sim, se preciso, o padding do banner.

## PRs abertos que esta frente não deve cruzar

Lidos em 2026-12-02. Lista viva: rodar `gh pr list` de novo antes de codar.

| PR | Por que importa |
| --- | --- |
| #587 | Cookie: dialog vira região nomeada. Não repetir. |
| #582 e #515 | `globals.css` (e home, FAQ, ficha, rodapé). Scroll-padding e movimento global esperam. |
| #592 | `VehicleGallery.tsx`. Não “corrigir” a altura de 28 px por cima desse PR. |
| #598 | Pesquisa do lightbox (zoom, 2.5.7, teclado). O plano de implementação é o de lá. |
| #602 | Pesquisa de consistência visual (anel global, tokens). Não trocar o `#e8181c` que os dois docs preservam. |
| #584 | Header, chat, nav inferior, floats de WhatsApp. |
| #595 | `EstoqueBrowse.tsx`. Filtros já tiveram passe de foco em `docs/acessibilidade/filtros-estoque/`. |
| #541 | `/vender` e `SellForm`. O anel desse envio já está certo; não refatorar. |
| #583, #594 | Ficha (barra, confiança). |
| #585, #586, #588 | Páginas institucionais e SEO. Fora do tema. |
| #589 | Login admin. Fora do escopo público. |

## Fontes

- [WCAG 2.2, recomendação W3C](https://www.w3.org/TR/WCAG22/)
- [What’s New in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)
- [Understanding 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- [Understanding 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- [Understanding 2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html)
- [Understanding 2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)
- [Understanding 2.4.11 Focus Not Obscured (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
- [Understanding 2.5.1 Pointer Gestures](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html)
- [Understanding 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
- [Understanding 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum)
- [Understanding 2.5.5 Target Size (Enhanced), AAA, 44 px](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)
- [Understanding 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)
- [Understanding 2.3.3 Animation from Interactions, AAA](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html)
- [Understanding 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html)
- [Understanding 3.2.6 Consistent Help](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html)
- [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html)
- [Technique C39, prefers-reduced-motion](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)
- [APG, diálogo modal](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- [APG, landmarks](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/)
- [Playwright, testes de acessibilidade](https://playwright.dev/docs/accessibility-testing)
- [axe-core 4.12, regra target-size](https://dequeuniversity.com/rules/axe/4.12/target-size)
- [SitePoint, 16 de novembro de 2026: o que o axe não pega na WCAG 2.2, e o fato de `target-size` vir desligada](https://www.sitepoint.com/how-to-test-wcag-2-2-in-ci-what-axe-core-misses/)
- Registro interno já feito nos filtros: `docs/acessibilidade/filtros-estoque/README.md`
