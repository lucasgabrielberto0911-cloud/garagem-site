# Galeria e lightbox da ficha — pesquisa (sem mudança de DNA)

**Data:** 2026-12-01 (entrega 2026-12-02)  
**Área:** ficha  
**Escopo autorizado:** só pesquisa. Visual, textos, layout e fluxos da ficha **não** mudam neste PR.  
**Loja:** Garagem (domínio suagaragem.net).  
**Pedido original:** qualidade de zoom, gesto de arrastar, teclado, foco, contador e pré-carregamento inteligente, respeitando as regras de foto.

Este documento descreve o que o código **já faz bem**, onde há **lacuna real**, o que **vale** melhorar depois (com prioridade, ganho, risco e fontes) e o que **não vale**. Não há patch no site.

PRs abertos que encostam na mesma área e **não** devem ser duplicados:

| PR | Por quê importa aqui |
|---|---|
| #592 `cursor/ficha-lcp-preview-800-4940` | Mexe em `VehicleGallery.tsx` e `RecoverableVehicleImage.tsx` (capa mobile / LCP). Qualquer mudança da galeria in-page espera este PR. |
| #594, #583, #515, #582 | Ficha, mas não a galeria/lightbox. |

Arquivos atuais (leitura, sem edição): `src/components/site/PhotoLightbox.tsx`, `src/components/site/VehicleGallery.tsx`, `src/components/site/ZoomDetailImage.tsx`, `src/lib/photo-zoom.ts`, `src/lib/focus-trap.ts`, `src/lib/galeria-rapida.test.ts`, `e2e/galeria-rapida.spec.ts`, `src/lib/safari-public.test.ts`, `src/lib/ficha-cta.test.ts`, `src/lib/ficha-jump.test.ts`.

---

## 1. O que já está bom e é válido

O lightbox e a galeria da ficha **não estão vazios**. Várias decisões já batem com o padrão de visualizador de mídia (PhotoSwipe / Google Photos) e com WCAG, e estão **travadas por teste**. Qualquer implementação futura precisa preservar isso — não “simplificar” nem trocar o palco.

### 1.1 Palco da galeria (4:3), não o lightbox

- Foto **inteira** com `object-contain`. Cover foi rejeitado de propósito: cortava teto e chão em fotos fora de 4:3 (comentário em `VehicleGallery.tsx`; Uno 2013).
- Sobra preenchida por **LQIP desfocado** na capa ou **preview/foto em `object-cover` + `blur-2xl`** nos outros slides montados — não por faixa preta chapada no conteúdo da foto.
- Controles (`Ver as N fotos` / `Ampliar foto`, setas, contador `1/N` com `aria-live`) **fora** do `.gallery-frame`, para não cobrir o LCP.
- Só a 1ª foto tem `fetchPriority="high"` / `decoding="sync"`. 2ª e 3ª vêm `eager` sem lazy. Slides distantes **não montam `<img>`** até chegar perto (`shouldLoadGallerySlide`: vizinho ±1).
- Sem `next/image` pago; URLs via `galleryPreviewSrc` / `galleryLcpSrc` / `galleryThumbSrc`, sem `photo.url` cru e sem `format=avif` na ficha.
- Abrir o zoom: clique no palco **ou** no botão; `PhotoLightbox` entra com `dynamic()` só quando `zoomOpen`.

Isso já atende a regra de foto da ficha (“preencher o visor com cover **ou** fundo da própria foto desfocada”) **na galeria in-page**. O letterbox preto que ainda aparece é sobretudo no **lightbox** (abaixo).

### 1.2 Lightbox: modelo de visualizador, não de página

- Portal em `document.body`: não fica preso em sticky/overflow da ficha.
- `role="dialog"` + `aria-modal="true"` + `aria-labelledby` no título do anúncio.
- Fundo do diálogo pode ser preto (`bg-asphalt/80` no overlay) — a regra do site **permite** preto só no lightbox.
- Zoom: pinça, roda do mouse, duplo toque, duplo clique, botões Ampliar/1x. Teto `MAX_SCALE = 4`, passo `2.4`.
- Arraste com zoom: pan limitado por `clampPhotoOffset` (`src/lib/photo-zoom.ts`) — **não expõe vazio além da foto**. Testes cobrem celular horizontal, foto vertical, redução de zoom e troca de orientação.
- Sem zoom: swipe horizontal (> 55 px e maior que o vertical) troca a foto; zoom reseta ao trocar.
- Teclado: `Escape` fecha, setas trocam foto, `0` reseta zoom. Tab preso em `handleFocusTrap`.
- Foco: trava `overflow` do `body`, compensa scrollbar, foca o fechar, **devolve o foco** ao gatilho ao sair.
- Contador visível `{índice} / {total}` no header; miniaturas com `aria-current` e `aria-label="Ver foto N"`.
- Faixa de miniaturas usa `strip.scrollTo`, **não** `scrollIntoView` (Safari/iOS empurrava a página; `safari-public.test.ts`).
- Pré-carga das vizinhas ±1 com `new Image()`, `decoding = "async"` e `img.decode()` — alinhado ao MDN (`HTMLImageElement.decode()` espera download+decode antes de pintar).
- Troca de foto: camada anterior permanece visível até a nova estar pronta (`keepPreviousLayer` / `data-lightbox-current`). E2E `e2e/galeria-rapida.spec.ts` exige isso na foto 7 ainda não baixada.
- Detalhe HD (`ZoomDetailImage`) só depois do zoom, rota `/api/fotos/{id}/zoom`, timeout 12 s e “Tentar novamente”. Não compete com o LCP.
- Sem “Baixar esta foto”, sem JPG público, sem as frases proibidas pelos testes (`toque duas vezes para ampliar`, `Deslize ou use as setas`).
- Alvos de toque dos botões: 44–56 px (WCAG 2.5.8 / alvo de toque).

### 1.3 O que os testes já protegem (DNA)

Qualquer PR futuro que “melhore” a galeria quebrando isto está errado, mesmo que o código novo seja “mais simples”:

- `src/lib/galeria-rapida.test.ts` — eager 1ª–3ª, sem lazy, sem baixar todas, contain, LQIP, controles fora do palco, lightbox pelo botão.
- `e2e/galeria-rapida.spec.ts` — mesma política de download + camada visível no lightbox.
- `src/lib/photo-zoom.test.ts` — pan não solta a foto.
- `src/lib/ficha-cta.test.ts` / `ficha-jump.test.ts` — copy, `galleryPreviewSrc`, sem AVIF, sem download.
- `src/lib/safari-public.test.ts` — sem `scrollIntoView` no lightbox.

---

## 2. Lacunas (comportamento, não “cara nova”)

O DNA visual (layout 4:3, contain, botões atuais, textos atuais, fluxo abrir/fechar/miniaturas) deve permanecer. As lacunas abaixo são de **fidelidade do gesto**, **teclado**, **foco**, **contador para leitor de tela** e **pré-carga**. Nenhuma exige redesenhar a ficha.

### 2.1 Zoom não é focal

Roda e pinça escalam em torno do **centro do visor**. Visualizadores de mídia (Google Photos, Lightroom, PhotoSwipe, OpenSeadragon) fazem zoom **em direção ao cursor / ao ponto médio dos dedos**. Sem isso, o detalhe que o cliente quer (farol, lataria, painel) foge do dedo. O `clampPhotoOffset` já existe; falta só o `zoomTowardPoint` na hora de mudar a escala.

Fonte: ramka, “Pinch to zoom and accessibility” (modelo media-viewer vs canvas).

### 2.2 Arraste: swipe seco, sem leitura da borda

- Em 1x o swipe só decide **no `touchend`/`pointerup`**. Não há deslocamento ao vivo da foto (o transform só mexe com `scale > 1`). O gesto parece “morto” até soltar.
- Com zoom, o pan **nunca** passa para a foto seguinte, mesmo na borda. Apps de galeria só avançam se o pan **já começou** no limite e o dedo continua naquela direção — um segundo gesto, não o mesmo que levou à borda.

### 2.3 WCAG 2.5.7 (arrastar) sem alternativa de ponteiro

Pan é drag. WCAG 2.2 SC 2.5.7 pede alternativa de **um ponteiro sem arrastar**; teclado **não** conta para esse critério (é o 2.1.1). Hoje: botões de zoom existem (2.5.1 pinça ok), mas **não há** clique-para-centrar nem botões de mover. Ramka marca o mesmo buraco como suporte parcial.

**Não** resolver isso com um d-pad novo no header: mudaria o visual. A alternativa que preserva DNA: clique simples com zoom ativo leva o ponto tocado ao centro (`panPointToCenter`), com o mesmo slop de 12 px já usado no duplo toque.

### 2.4 Teclado incompleto para um visualizador

Há Escape / setas / 0 / Tab. Falta, no mesmo diálogo e **sem copy nova na tela**:

| Tecla | Uso esperado |
|---|---|
| `+` `=` | ampliar |
| `-` | reduzir |
| `Home` / `End` | primeira / última |
| `PageUp` / `PageDown` | anterior / próxima |
| Setas **com zoom** | pan (Shift+seta continua trocando foto) |

Hoje a seta **sempre** troca a foto e zera o zoom — correto em 1x; ruim no meio de um detalhe.

### 2.5 Foco

- Foco inicial no **Fechar** (ok como atalho, mas o APG Dialog recomenda `tabindex="-1"` no container e focar o diálogo quando o conteúdo é grande, para o nome ser anunciado sem pular o título).
- Trap só no `keydown` Tab. Se o foco escapar (barra de extensões, restore tardio), **não** há `focusin` devolvendo para o diálogo.
- Não há `inert` no restante da página (aceitável num portal custom; o APG descreve o conteúdo de fora como inerte). `showModal()` nativo faria isso, mas ver §4.

Fonte: [WAI-ARIA APG — Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### 2.6 Contador

O `1 / 12` é só visual. O `aria-live` da **galeria** está nos controles fora do palco; o do **lightbox** não. Quem abre o diálogo e anda com seta não ouve “Foto 3 de 12”. A correção é `sr-only` + `aria-live="polite"` + `aria-atomic="true"` **sem** mudar o texto visível.

### 2.7 Pré-carga “inteligente” só pela metade

Já há ±1 + `decode()`. Falta:

- Respeitar `navigator.connection.saveData` / `effectiveType` `2g` / `slow-2g` / `downlink` baixo — **não** especular a anterior nem a +2. Fonte: [MDN `NetworkInformation.saveData`](https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation/saveData).
- Em rede boa, a **+2** só em `requestIdleCallback` (timeout ~1,2 s), nunca no caminho do LCP.
- Não usar `<link rel="preload">` extra no lightbox: a capa já preloada via `VehicleImage`/`preload()`; duplicar compete com a 1ª dobra. Fonte: [MDN `rel=preload`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preload) — preload só do que vai usar **já**.

### 2.8 Fundo do visor no lightbox (lacuna visual — **fora** desta autorização)

O palco interno do lightbox é `bg-ink` + degradê. A foto vai `object-contain`. Em foto 4:3 dentro de um visor mais largo/alto aparece **faixa sólida**, não a própria foto desfocada (a galeria 4:3 já faz o blur). Corrigir isso **muda o palco**. Com o pedido do Lucas de não mexer no visual, isto fica **registrado** e **adiado**. Quando autorizar: backdrop `object-cover blur-2xl` **fora** do `transform` de zoom, foto nítida `contain` por cima; overlay do diálogo continua preto.

### 2.9 Roda do mouse sem `preventDefault` nativo

O handler é `onWheel` do React. Em vários motores o listener de wheel é **passivo**; `preventDefault` não pega. Zoom e scroll da faixa de miniaturas / da página podem brigar. O conserto é `addEventListener("wheel", …, { passive: false })` no visor, sem mudar layout.

---

## 3. O que vale a pena (quando o Lucas autorizar código)

Ordem por **impacto na qualidade do gesto/a11y** × **risco de quebrar DNA/testes**. Nada disto é “simplificar o lightbox”. Cada item deve ser um PR **só deste tema**, sem misturar LCP da capa (#592).

### P1 — Zoom focal (roda + pinça + duplo toque no ponto)

| | |
|---|---|
| **Ganho** | O detalhe fica sob o dedo/cursor. É o maior salto de qualidade percebida sem mudar uma linha de CSS de marca. |
| **Risco** | Médio. Precisa da mesma origem CSS já usada (`translate` + `scale` no centro). Testes unitários de `zoomTowardPoint` + os de `clampPhotoOffset` existentes. Duplo toque já existe; só passa o ponto. |
| **Não muda** | Botões, copy, 4:3, contain, HD on-demand. |
| **Fontes** | ramka zoom (media-viewer); convenção PhotoSwipe / Google Photos. |

Esboço (quando for implementar — **não** aplicado agora):

```ts
function zoomTowardPoint(offset, currentScale, nextScale, point, viewport) {
  if (!(nextScale > 1) || currentScale <= 0) return { x: 0, y: 0 };
  const relX = point.x - viewport.width / 2;
  const relY = point.y - viewport.height / 2;
  const contentX = (relX - offset.x) / currentScale;
  const contentY = (relY - offset.y) / currentScale;
  return clampPhotoOffset(
    { x: relX - contentX * nextScale, y: relY - contentY * nextScale },
    { ...viewport, scale: nextScale },
  );
}
```

Roda: `nextScale = clamp(current + -deltaY * 0.0025)` no ponto do evento. Pinça: âncora no midpoint inicial + delta do midpoint.

### P1 — Contador anunciado + foco que não escapa

| | |
|---|---|
| **Ganho** | Leitor de tela acompanha a foto; Tab não cai na ficha atrás. APG Dialog. |
| **Risco** | Baixo se o `1 / N` visível e o foco inicial no Fechar **permanecerem** (DNA). Acrescentar `sr-only` live region e `document.focusin` → devolve ao diálogo. `tabIndex={-1}` no dialog **além** do fechar, sem tirar o fechar. |
| **Fontes** | [APG Dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/); foco inicial e restore. |

### P1 — Pré-carga com Save-Data e idle +2

| | |
|---|---|
| **Ganho** | 3G/economia de dados não baixa a anterior “por via das dúvidas”; Wi-Fi esquenta a terceira foto no idle, que é o caso típico de “passar o álbum”. |
| **Risco** | Baixo se continuar usando só `galleryPreviewSrc` (nunca master, nunca Storage de produção) e se o e2e de “não baixar todas” continuar verde. Em Save-Data, **só a próxima**. |
| **Fontes** | MDN `saveData`; MDN `decode()`; Save Data API. |

```ts
function lightboxPreloadIndices(index, total, network) {
  if (total < 2) return { immediate: [], idle: [] };
  const next = wrap(index + 1, total);
  if (network.saveData || network.effectiveType === "2g" || network.effectiveType === "slow-2g") {
    return { immediate: [next], idle: [] };
  }
  const prev = wrap(index - 1, total);
  const plus2 = wrap(index + 2, total);
  return { immediate: [next, prev], idle: plus2 === next || plus2 === prev ? [] : [plus2] };
}
```

### P2 — Teclado de visualizador (`+` `-` Home End, setas = pan com zoom)

| | |
|---|---|
| **Ganho** | Zoom e pan sem mouse; Shift+seta mantém o fluxo atual de trocar foto. |
| **Risco** | Médio se as setas com zoom deixarem de trocar foto: quem memorizou o atalho atual reclama. Mitigação: 1x inalterado; com zoom, seta = pan, **Shift+seta** = próxima (documentar só no PR, sem texto novo na UI — os testes proíbem “Deslize ou use as setas”). |
| **Fontes** | WCAG 2.1.1; ramka ( `+` / `-` / `0` ). |

### P2 — Clique-para-centrar com zoom (alternativa ao drag, 2.5.7)

| | |
|---|---|
| **Ganho** | Ponteiro único sem arrastar. Reusa o timer de 320 ms do duplo toque já existente. |
| **Risco** | Médio: conflito com duplo toque. O timeout do clique simples só pan se `scale > 1` e não houve segundo toque. Sem botão novo. |
| **Fontes** | [WCAG 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements); [G219](https://www.w3.org/WAI/WCAG22/Techniques/general/G219.html). |

### P2 — Swipe ao vivo em 1x + avanço só se o pan **começou** na borda

| | |
|---|---|
| **Ganho** | O álbum “acompanha o dedo”; com zoom, não pula de foto no mesmo gesto que foi só para chegar na borda. |
| **Risco** | Médio no e2e (threshold 55 px). `dragPreview` limitado (~88 px, rubber band) em 1x; `photoDirectionAfterPan(offsetStart, bounds, dx)` — em 1x `maxX = 0`, então o swipe atual continua válido. |
| **Não muda** | Setas na tela, miniaturas, textos. |

### P2 — `wheel` nativo `{ passive: false }` no visor

| | |
|---|---|
| **Ganho** | Zoom não disputa com a rolagem da faixa / da página. |
| **Risco** | Baixo se o listener estiver **só** no visor, não no `window`. |

### P3 — Backdrop desfocado no lightbox (quando o visual for autorizado)

| | |
|---|---|
| **Ganho** | Some a faixa `bg-ink` em volta do contain, alinhando o lightbox à regra de foto **e** à galeria 4:3. |
| **Risco** | Alto para o DNA: é mudança de palco. Só com ok explícito. Overlay preto do diálogo permanece. Usar thumb (`galleryThumbSrc`) no blur para não baixar outro `-g800`. |
| **Fora** | #592 (LCP da capa) e qualquer `object-cover` na foto nítida. |

### P3 — Teste e2e de teclado/foco do diálogo

Hoje o e2e da galeria cobre download e camada visível, não Escape/setas/foco. Um spec novo com fixture `placeholder-car.png` (nunca produção) fecha o regressão. Risco baixo; não é feature.

---

## 4. O que **não** vale a pena — e por quê

| Ideia | Por quê não |
|---|---|
| Trocar o lightbox por PhotoSwipe, GLightbox, yet-another-lightbox | Muda o visual, o bundle e os testes. O componente atual já é o DNA. Biblioteca não conhece `galleryPreviewSrc`, zoom HD, nem a proibição de AVIF/JPG público. |
| `object-cover` na foto nítida da galeria ou do lightbox | Já foi revertido: corta teto/chão. A regra permite cover **ou** blur; a loja escolheu contain + blur. |
| Ligar `next/image` otimizado no palco | Cota Hobby; `docs/ops.md` / anti-padrões. Medir antes, em PR próprio, nunca “de brinde”. |
| Pré-carregar **todas** as fotos ao abrir | Estoura 3G e a regra da galeria rápida (testes unitário + e2e). |
| `<link rel="preload">` de vizinhas no lightbox | Compete com o LCP da capa; a capa já usa `preload()` do React. Prefetch via `Image()` + idle é o teto certo. |
| Variante AVIF “porque é 2026” | Testes da ficha **proíbem** `format=avif` no lightbox/galeria/página. |
| Botão “Baixar foto” / JPG no público | Proibido em `ficha-cta.test.ts`; JPG é admin. |
| Textos de dica (“toque duas vezes…”, “Deslize ou use as setas”) | Travados como *doesNotMatch*. Qualidade aqui é gesto, não copy. |
| `HTMLDialogElement.showModal()` reescrevendo o portal | Ganha `inert` de graça, perde o controle atual de iOS/`pt-safe`/portal fora do sticky. Risco alto, ganho pequeno. |
| Pré-carga do **zoom HD** (`/zoom`) nas vizinhas | O HD só existe depois do gesto; antecipar gasta banda no Hobby e no R2. |
| Download de fotos de produção / Storage para “conferir qualidade” | Egress estourado; AGENTS.md. Só fixture `public/branding/placeholder-car.png`. |
| Mexer em `VehicleGallery.tsx` enquanto #592 estiver aberto | Conflito de área. A galeria 4:3 **já** tem blur + contain. Lacunas de gesto são do `PhotoLightbox`. |
| D-pad, chrome novo, hint overlay maior, troca de tipografia | Pedido do Lucas: não mudar visual/textos/layout/fluxos. |
| Trocar o fundo preto do **overlay** do diálogo por cream/asphalt “mais marca” | A regra **reserva** o preto ao lightbox. Tirar piora o contraste dos controles. |
| Simplificar tirando pinça, HD on-demand ou a camada anterior | Isso é perda de qualidade. O pedido é o contrário. |
| Serviço pago de zoom/CDN nova | Proibido no briefing (“não crie serviço pago novo”). |

---

## 5. Plano de implementação (só depois de autorização)

Um PR, um tema, branch `cursor/ficha-lightbox-gestos`. **Não** abrir junto com #592 na galeria.

1. Extrair `src/lib/lightbox.ts` (índices de preload, teclas, swipe/borda) e estender `photo-zoom.ts` com `zoomTowardPoint` / `photoPanBounds` / `panPointToCenter`. Testes em `src/lib/*.test.ts` **antes** de tocar o JSX.
2. Em `PhotoLightbox.tsx`, sem alterar classes de marca nem strings visíveis: zoom focal, wheel nativo, Save-Data, live region `sr-only`, `focusin`, setas-com-zoom = pan, clique-para-centrar, `dragPreview` em 1x, avanço só com `offsetStart` na borda.
3. Manter `galleryPreviewSrc` / `galleryThumbSrc`, `decode()`, camada anterior, `scrollTo` da faixa, `ZoomDetailImage` on-demand, frases proibidas ausentes.
4. Validar: `npm test` (pelo menos `photo-zoom`, `galeria-rapida`, `ficha-cta`, `ficha-jump`, `safari-public`, novos testes do lib), `npm run lint`, `npx tsc --noEmit`. E2E `e2e/galeria-rapida.spec.ts` + spec novo de teclado com stub de fotos. Build pode falhar local por `DATABASE_URL`; o CI decide.
5. **Não** marcar `preview` até o PR estar pronto para o teste visual final. Conferir 320 / 390 / 430 / 1440: contain, sem cover na nítida, overlay preto só no diálogo.
6. Backdrop desfocado do lightbox: **PR seguinte**, só com ok de visual.

### Arquivos previstos (quando for código)

- `src/lib/lightbox.ts` + `src/lib/lightbox.test.ts` (novo)
- `src/lib/photo-zoom.ts` + `src/lib/photo-zoom.test.ts`
- `src/components/site/PhotoLightbox.tsx`
- `e2e/ficha-lightbox.spec.ts` (novo, fixture local)
- **Não:** `VehicleGallery.tsx` (ocupado por #592), `page.tsx` da ficha, `globals.css`, Prisma, `.env`

---

## 6. Fontes

1. [WAI-ARIA APG — Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) — foco inicial, Tab cíclico, Escape, restore, conteúdo de fora inerte.
2. [WCAG 2.2 SC 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements) — alternativa de um ponteiro sem arrastar; teclado não satisfaz este SC.
3. [Técnica G219](https://www.w3.org/WAI/WCAG22/Techniques/general/G219.html) — clique/botão no lugar do drag.
4. [WCAG 2.5.1 Pointer Gestures](https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures) — pinça precisa de alternativa (já há botão de zoom e duplo toque).
5. [WCAG 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard) — zoom/pan também no teclado.
6. [WCAG 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) — alvos ≥ 24 px (os atuais já passam de 44).
7. [MDN `HTMLImageElement.decode()`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode) — decode antes de promover a camada.
8. [MDN `NetworkInformation.saveData`](https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation/saveData) — não especular em economia de dados.
9. [MDN `rel=preload`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preload) — preload só do recurso iminente; não duplicar tipos.
10. [ramka — Pinch to zoom and accessibility](https://ramka.dev/docs/lightbox/zoom) — zoom focal; 2.5.7 parcial sem pan de um clique.
11. [ramka — Lightbox accessibility](https://ramka.dev/blog/lightbox-accessibility) — foco, SR, limites do drag.
12. Código interno: comentário de contain vs cover em `VehicleGallery.tsx`; `docs/areas/ficha.md` (zoom sob demanda, sem `next/image` sem medir); AGENTS.md (fotos, egress, Hobby).

---

## 7. Conclusão

A galeria da ficha **já tem** o DNA certo: contain, fundo da própria foto desfocada no 4:3, controles fora do LCP, zoom/HD sob demanda, pan limitado à foto, vizinhas pré-decodificadas, diálogo com trap e restore. O que falta para “qualidade de visualizador” não é um facelift: é **zoom no ponto**, **swipe que acompanha o dedo**, **teclado de álbum**, **contador falado**, **foco que não vaza** e **pré-carga que respeita Save-Data**.

O único item que **muda o palco** (blur no visor do lightbox no lugar do `bg-ink`) fica de fora até autorização visual. Implementar agora, com o #592 aberto na galeria, seria conflito e, pelo pedido do Lucas, mudança de DNA.
