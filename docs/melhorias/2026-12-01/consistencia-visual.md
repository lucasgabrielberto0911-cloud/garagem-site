# Consistência visual — auditoria (sem mudança de código)

Auditoria da paleta, tipografia, espaçamento, hover/foco e skeletons do site da **Garagem** (`suagaragem.net`). **Nenhum arquivo de produto foi alterado.** O DNA visual (vermelho + asfalto + cream, Sora/Inter, WhatsApp verde, chips pequenos, depoimentos, ficha e fluxos) permanece como está até o Lucas autorizar um PR de implementação.

Escopo: site público e painel. Artes/promo (`PROMO_BRAND_RED = #F80000`) ficam de fora — já têm PR próprio previsto no `AGENTS.md`.

PRs abertos lidos antes desta pesquisa: **#577, #582–#595** e os mais novos da lista (`#541`, `#536`, `#535`, `#515`). Vários deles tocam `globals.css`, home, ficha, estoque, vender e admin wizard. Qualquer implementação futura **não pode** editar esses arquivos enquanto os Drafts estiverem abertos.

---

## 1. O que já está bom e é válido

O sistema visual já existe e está protegido por testes. Não precisa ser redesenhado.

### Paleta e marca

- Tokens Tailwind `asphalt` `#0D0D0F`, `cream` `#F7F5F2`, `ink` `#17171A`, `brand` `#D91519` / `dark` / `light`, `muted` `#B4B4BA` em `tailwind.config.ts`. CSS espelha isso em `:root` (`--background`, `--foreground`, `--brand`, `--cream`).
- Gradiente da marca é **só vermelho** (`#E8181C → #D91519 → #B31216`), usado como filete (`bg-brand-gradient` no `PageHeader`), não como fundo de botão. Teste em `src/lib/visual-pages-whatsapp.test.ts`.
- CTA de WhatsApp é verde oficial `#25D366` com texto `asphalt`, nunca vermelho nem dourado. E2E (`e2e/caminho-busca-ficha-whatsapp.spec.ts`) e testes de lib travam isso.
- Depoimentos usam `text-brand-light` nas estrelas (`Testimonials.tsx`), sem dourado. **Não remover.**
- Barlow Condensed só no kit de artes (`vehicle-promo-kit.ts`). Site: Sora (`font-display`) + Inter (`font-body`) no `src/app/layout.tsx`.

### Tipografia e espaçamento

- Kit público em `src/components/site/ui.tsx`: `Container` (px-4 / sm:px-6 / lg:px-8, larguras `text`–`header`), `Section` (`py-14 lg:py-24`, `tight`, `snug`), `PageHeader` e `SectionHeading` com eyebrow em `font-display`, título cream, filete `bg-brand`.
- Alvos de toque ≥ 44 px (`min-h-11` / `min-h-[48px]` / `min-h-[56px]` nos CTAs da home) alinhados a WCAG 2.5.8 Target Size (Minimum).
- Skip link no `(site)/layout.tsx` com `min-h-11`, cream sobre brand, e `scroll-padding` no `globals.css` (WCAG 2.4.11 Focus Not Obscured). Teste: `src/lib/a11y-focus-header.test.ts`.

### Foco, hover e movimento

- Anel global `:focus-visible { outline: 2px solid #e8181c; outline-offset: 3px; }` no site e no `admin.css`. Espessura 2 px atende o piso de [WCAG 2.4.13 Focus Appearance](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance) e [2.4.7 Focus Visible](https://www.w3.org/TR/WCAG22/).
- Vários CTAs já usam anel de duas cores na prática (creme + offset asfalto), que é a [técnica W3C C40](https://www.w3.org/WAI/WCAG22/Techniques/css/C40) (faixa clara + faixa escura, contraste ≥ 9:1 entre si).
- `:focus:not(:focus-visible) { outline: none }` evita anel no toque.
- `prefers-reduced-motion: reduce` no `globals.css` já desliga `.skeleton`, hero, splash e pulso do WhatsApp ([MDN — media queries de acessibilidade](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Using_for_accessibility); [WCAG 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide) / 2.3.3).

### Skeletons

- Classe `.skeleton` única (shimmer 1,4 s) compartilhada por estoque e painel.
- `AdminLoading` / `AdminFormLoading` já anunciam estado: `role="status"`, `aria-live="polite"`, `aria-busy="true"`, texto `sr-only` e ossos `aria-hidden`. Padrão alinhado a [Dialtone Skeleton](https://dialtone.dialpad.com/components/skeleton.html) e [UI Anatomy](https://uianatomy.dev/components/skeleton).
- Home e estoque **não** têm `loading.tsx` de propósito: `(catalog)/layout.tsx` documenta HTML inicial com fotos, sem splash. Trocar isso pioraria LCP. Correto.

### Guardas de regressão

- Sem dourado/amarelo nos tokens públicos: `visual-pages-whatsapp.test.ts`.
- Sem `#FF8A00` nas artes: `vehicle-promo-kit.test.ts`.
- Foco global travado em `#e8181c` + offset 3 px: `a11y-focus-header.test.ts`.

---

## 2. Lacunas (o DNA continua o mesmo; isto é dívida interna)

Nada abaixo pede um visual novo. São desalinhamentos **dentro** do sistema atual.

### 2.1 Vários vermelhos para o mesmo papel

| Onde | Hex | Papel hoje |
| --- | --- | --- |
| `siteBrandColors.DEFAULT` / `--brand` | `#D91519` | Botões, links, fill Tailwind |
| Outline de foco e filete do gradiente | `#E8181C` | `:focus-visible`, `brand-gradient` |
| `accent-brand` e `accentColor.brand` | `#ed1018` | `accent-brand` em checkboxes/range |
| `AGENTS.md` (texto) | `#E8181C` como “token de hoje”; `#F80000` como meta de marca | Documentação vs código |
| Kit de artes | `#F80000` | Logo/promo, PR próprio |

Quem lê o código não sabe qual vermelho é a fonte da verdade. Quem olha o site quase não percebe (são vermelhos vizinhos). **Não unificar agora** — o `AGENTS.md` reserva `#F80000` para PR dedicado, e o teste de foco **exige** `#e8181c` no `globals.css`.

### 2.2 Laranja e amarelo ainda no sistema

- Público: `brand.orange = #FF8A00` em `tailwind.config.ts`. Usado no hover da home (`hover:text-brand-orange` em `(catalog)/page.tsx`), no aviso e no selo da ficha (`bg-brand-orange` em `(vehicle)/estoque/[id]/page.tsx`) e em `SiteErrorNotice`.
- O teste de tokens públicos **proíbe** `#ff8a00` em `globals.css`, mas **não** no `tailwind.config.ts` (só no `brand-gradient`). O laranja passou pelo guarda.
- Admin: `brand.yellow = #EAB308` em `tailwind.admin.config.ts` (estrelas, status `visitou`/`avaliado`, timeline `anterior`). É o amarelo Tailwind, não o dourado `#FFC72C` das artes, mas foge da regra “vermelho, nunca dourado” se aplicada ao painel.
- `ficha-cta.test.ts` já recusa `hover:text-brand-orange` nos similares — a home ainda usa o mesmo hover.

Trocar `#FF8A00` → outro vermelho **muda a cara** da home, da ficha e dos avisos. Isso é DNA, não “só token”. Fora desta pesquisa.

### 2.3 Token de hover que não existe

`hover:bg-brand-hover` em `EditLayout.tsx` (wizard, PR **#536**). Não há `brand.hover` no tema. O hover do salvar **não pinta**. Corrigir o token (`hover` = `dark`) é bugfix sem novo visual — mas o arquivo está em PR aberto.

### 2.4 Foco: três dialetos no mesmo site

Depois do outline global, muitos componentes desligam o outline e colocam `ring`:

- `ring-cream` + `ring-offset-asphalt` (header, WhatsApp, offline) — melhor C40.
- `ring-brand` (cards, links institucionais).
- `ring-white` (assistente da home, alguns forms).
- `outline` cream no skip link; `outline-none` sem ring em `ButtonLink` e nos botões de `(catalog)/error.tsx` / `(site)/error.tsx` (ficam só com o global, se o `outline-none` da classe não ganhar).
- Chat: regras próprias em `.site-chat-panel :focus-visible`.

O global 2 px vermelho já passa no teste. Os `ring` extras são reforço, não um segundo design system — mas o teclado vê anéis diferentes conforme a tela.

### 2.5 `text-white` vs `text-cream` no vermelho

Mesmo botão `bg-brand`: uns `text-cream` (header, ChatOpenButton, páginas de erro), outros `text-white` (HomeAssistantButton — **teste exige** `text-white`; LinksHub; Submit de `/vender`; vários botões do admin). Contraste dos dois no `#D91519` passa WCAG AA. É ruído de implementação, não falha de marca.

### 2.6 Hex soltos e `text-red-400`

- Verde WhatsApp em hex é **correto** (marca do app, testes).
- Skeleton do card: faixa inferior `bg-[#14231b]` em vez do verde do CTA (`VehicleCardSkeleton.tsx`). Imita o rodapé, mas o token não existe.
- Admin: dezenas de `text-red-400` (Tailwind default, mais claro/rosa que `brand-light`). `ANTI-PATTERNS.md` pede tokens, não `red-*`.
- Checkboxes: `accent-brand` (`#ed1018`) ≠ `brand` (`#D91519`).

### 2.7 Skeletons do catálogo vs painel

`VehicleCardSkeletonGrid` **não** tem `role="status"`, `aria-busy` nem `sr-only`. Ossos podem ser lidos como “gráficos vazios”. O shimmer, com `prefers-reduced-motion`, vira degradê congelado (posição 100%) em vez de bloco estático — [UI Anatomy](https://uianatomy.dev/components/skeleton) pede fundo sólido nesse caso. `AdminLoading` já resolve a parte de ARIA.

`largePhoto` no grid é prop morta.

`(site)/loading.tsx` usa `BrandSplash`; o catálogo não usa loading de rota. Coerente com LCP, não é bug.

### 2.8 Espaçamento e tipo fora do kit

Páginas institucionais misturam `py-12`, `py-20`, `mt-8` soltos com `Section`. Títulos `text-xl` vs `text-3xl` vs `text-4xl`. Isso já é o ritmo do site; padronizar à força deixaria `/contato` igual à home. **Não é lacuna de qualidade perceptível.**

---

## 3. O que vale a pena melhorar (quando houver PR de implementação)

Prioridade = impacto na consistência × esforço × risco de mudar o que o cliente já reconhece. **Nenhuma linha desta tabela entra neste PR.**

### P1 — Quando os Drafts da área fecharem

| Item | Ganho esperado | Risco | Como (só depois) | Fontes |
| --- | --- | --- | --- | --- |
| Documentar a escala vermelha num comentário único (`DEFAULT` / foco `#E8181C` / promo `#F80000`) **sem trocar hex visível** | Agentes param de “alinhar” o token no escuro; menos PR conflitante | Quase zero (só comentário + teste de documentação) | `tailwind.config.ts` + trecho no `AGENTS.md` se o Lucas quiser | Este doc; `AGENTS.md` já reserva `#F80000` |
| Criar `brand.hover` **igual a `brand.dark`** | O Salvar do wizard passa a ter hover de verdade | Baixo; muda só um botão que hoje não reage. Arquivo no **#536** | Um alias no tema, sem nova cor | Hover não precisa de 3:1 contra o estado base ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast) trata hover como suplementar) |
| ARIA no `VehicleCardSkeletonGrid` (espelhar `AdminLoading`) + fundo sólido do `.skeleton` em `prefers-reduced-motion` | Leitores de tela e vestibular; zero mudança de layout | Baixo se não alterar medidas/grade. CSS do skeleton está no `globals.css` (**#582** / **#515**) | `role="status"` + `sr-only`; no media query, `background: rgba(247,245,242,.08)` em vez de degradê parado | [UI Anatomy Skeleton](https://uianatomy.dev/components/skeleton), [Dialtone](https://dialtone.dialpad.com/components/skeleton.html), [MDN reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Using_for_accessibility), [WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide) |
| Estender o teste de tokens para **proibir `#ff8a00` e `#eab308` também no Tailwind** *depois* de decidir o destino do laranja/amarelo | O guarda fica igual à regra da marca | Alto se o teste entrar **antes** da decisão visual: quebra a build com o código atual | Só junto com a decisão do item P2 | `visual-pages-whatsapp.test.ts` hoje é assimétrico |

### P2 — Decisão de produto (não é “só CSS”)

| Item | Ganho esperado | Risco | Por que não fazer no automático |
| --- | --- | --- | --- |
| Recolorar `brand.orange` `#FF8A00` para um vermelho (`light` / `#FF6B6E`) | Home, ficha e avisos ficam 100% na família vermelha | **Alto:** muda hover da home, selo da ficha, `SiteErrorNotice`. É DNA. PRs **#595** (estoque) e ficha (**#594, #592, #583, #515**) ocupam as páginas | Esperar Lucas. Se for, um PR só de paleta, com captura 320/390/430/1440 |
| Recolorar `brand.yellow` `#EAB308` no admin | Painel sem amarelo | Médio: estrela de destaque e funil de leads perdem o amarelo “clássico” de status. Operação interna | Combinar com quem usa o painel; status precisa continuar distinguível (hoje laranja ≠ amarelo ≠ vermelho) |
| Unificar `text-white` → `text-cream` em `bg-brand` | Um único texto sobre vermelho | Médio: testes **exigem** `text-white` no assistente e no LinksHub (`home-favorites.test.ts`, `visual-pages-whatsapp.test.ts`). Contraste quase idêntico; o usuário não ganha | Só se o Lucas quiser hygiene de código; não é melhoria de conversão |
| Anel de foco C40 único (`ring-cream` + offset `asphalt`) em todo CTA | Teclado previsível em fundo vermelho, verde e asfalto | Médio: hoje o global é outline `#e8181c` e o teste o congela. Trocar o global mexe em **todo** o site e no `a11y-focus-header.test.ts`. `globals.css` está no **#582/#515** | Incremental: novos componentes copiam o anel do header; não reescrever o global |

### P3 — Higiene, quando ninguém estiver na área

- Trocar `text-red-400` do admin por `text-brand-light` nas mensagens de erro (muitos arquivos; **#536** no wizard).
- `accent-brand` apontar para `siteBrandColors.DEFAULT` (checkboxes 1 hex mais próximos do botão). Quase invisível.
- Remover prop morta `largePhoto` do skeleton.
- `ButtonLink` / páginas `error.tsx`: `focus-visible` explícito igual ao `WhatsAppButton`, para não depender só do global quando a classe traz `outline-none`.

Plano de implementação (para um PR futuro, **não deste**): um PR de **higiene sem troca de hex visível** (P1: comentário de tokens, `brand.hover`, ARIA do skeleton, fundo estático em reduced-motion) **separado** de um PR de **paleta** (P2: laranja/amarelo), com screenshots. Nunca juntar os dois: o segundo precisa de ok explícito do Lucas porque altera o que o cliente vê.

---

## 4. O que não vale a pena (e por quê)

| Tentação | Por que não |
| --- | --- |
| Trocar `brand` DEFAULT para `#F80000` agora | `AGENTS.md` manda PR próprio. Muda todos os botões, sombras `shadow-brand`, JSON de tema. Artes já usam `#F80000`; o site `#D91519` é o DNA atual. |
| Introduzir design tokens CSS `--color-action` / tema claro | O site é asfalto de ponta a ponta. Segundo tema é produto novo, não consistência. |
| `loading.tsx` no grupo `(catalog)` com grade de skeletons | O layout **escolheu** HTML inicial com foto. Skeleton de rota atrasaria a primeira pintura (LCP). Skeletons já existem no infinite scroll / favoritos. |
| Unificar todo `py-*` institucional no `Section` `default` | Ritmo da home (`snug`) ≠ `/privacidade`. Forçar um só espaçamento é simplificar o layout. |
| Anel de foco arco-íris / 4 px em tudo | O global 2 px vermelho já está testado. Inflar o anel compete com o CTA e quebra cards `overflow-hidden` (o teste atual já trata offset negativo nos listing cards). |
| Paleta semântica completa (`success`/`warning`/`info` no público) | Público só precisa de vermelho, cream, asfalto e verde WhatsApp. `emerald` no admin (venda fechada) funciona e não vaza para o catálogo. |
| Remover `#25D366` em favor de `brand` | Quebra a campanha e os e2e. Verde = conversa; vermelho = marca/assistente. Essa distinção é qualidade. |
| Recolorer Instagram no rodapé da home | O radial amarelo→rosa→azul **é** o ícone do Instagram, não a marca Garagem. |
| Componente `Button` único que reescreve header, ficha e WhatsApp | Alto risco, PRs abertos nessas superfícies, ganho só de DRY. O kit `ButtonLink` / `WhatsAppButton` já é o botão do site. |
| Skeleton “bonito” com pulse Tailwind (`animate-pulse`) paralelo à classe `.skeleton` | Dois sistemas de loading. Manter um. |
| Gold/amber “só no admin, o cliente não vê” como padrão novo | O painel é da mesma marca. Amarelo `#EAB308` já existe; **não espalhar**. Decisão de recolorir é P2, não default. |
| Medir Lighthouse só para esta auditoria | Nada mudou na tela. Medir no preview de um PR futuro de implementação, como pede o `AGENTS.md`. |

---

## 5. Coordenação

Áreas que **não** devem receber PR de visual enquanto estes Drafts existirem:

- `globals.css`, ficha, footer/ui: **#582**, **#515**, **#583**, **#594**, **#592**
- estoque: **#595**
- vender: **#541**
- admin wizard / preview: **#536**, **#535**
- WhatsApp/header/nav: **#584**
- cookie banner: **#587**

Este documento não toca nesses arquivos.

---

## 6. Fontes

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) — 1.4.11 Non-text Contrast, 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured, 2.4.13 Focus Appearance, 2.2.2 Pause, Stop, Hide, 2.5.8 Target Size.
- [Understanding 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast) — hover é suplementar; o componente não pode perder contraste.
- [Understanding 2.4.13](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance) — perímetro ≥ 2 CSS px e mudança de contraste 3:1.
- [Técnica C40](https://www.w3.org/WAI/WCAG22/Techniques/css/C40) — indicador de foco em duas cores (claro + escuro).
- [MDN: media queries for accessibility](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Using_for_accessibility) — `prefers-reduced-motion: reduce`.
- [UI Anatomy — Skeleton](https://uianatomy.dev/components/skeleton) — `aria-busy`, ossos `aria-hidden`, shimmer só com `no-preference`.
- [Dialtone — Skeleton](https://dialtone.dialpad.com/components/skeleton.html) — `role="status"` + anúncio de carregamento.
- Regras internas: `AGENTS.md` (marca, tokens, `#F80000` em PR próprio), `docs/ANTI-PATTERNS.md` (hex solto, `red-*`, Barlow), `docs/areas/home.md` (não trocar paleta “para modernizar”).

---

## 7. Conclusão

O site **já tem** um sistema visual válido: asfalto, cream, vermelho, WhatsApp verde, foco 2 px, reduced-motion, kit `Container`/`Section`/`PageHeader`, skeletons no painel com ARIA. As lacunas reais são **vários vermelhos no código**, **laranja/amarelo ainda nos tokens**, **hover fantasma `brand-hover`**, **três jeitos de foco** e **skeleton do card sem status acessível**.

Nada disso justifica redesenhar. O próximo passo, se o Lucas quiser código, é um PR estreito de higiene (P1) **depois** dos Drafts da área — e um PR separado, só com ok explícito, se a paleta pública deixar de usar `#FF8A00`.
