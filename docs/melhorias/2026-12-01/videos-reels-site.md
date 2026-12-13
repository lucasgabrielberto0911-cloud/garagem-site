# Pesquisa: vídeos e Reels no site

**Data:** 2026-12-02  
**Escopo:** só pesquisa. Sem mudança de visual, textos, layout ou fluxos.  
**Área futura, se um dia houver PR de produto:** home / ficha / admin / seo  
**Este PR:** apenas este arquivo.

O pedido original era uma seção de vídeos/Reels (home ou `/videos`) a partir dos vídeos já cadastrados, com desempenho e acessibilidade. O código do site **não tem arquivo de vídeo público**. O que existe é um flag operacional e um CTA de WhatsApp. Por isso a entrega correta agora é diagnóstico, não UI.

PRs abertos conferidos (#577, #582–#595 e posteriores na lista do momento): nenhum cobre player, R2 de vídeo ou rota `/videos`. A home está no #582 (`content-visibility`).

---

## 1. O que já está bom e é válido

### 1.1 O vídeo como conversa, não como player vazio

O schema deixa explícito o contrato atual:

```45:48:prisma/schema.prisma
  /**
   * Já existe vídeo do veículo (WhatsApp / Instagram / arquivo interno).
   * Não é player no site — só qualidade do anúncio no painel.
   */
```

O admin reforça isso no checkbox (“Já temos vídeo deste veículo”) e no texto: *não publica o vídeo no site; o visitante continua pedindo pelo WhatsApp*. A ficha troca o rótulo de “Pedir vídeo” para “Ver vídeo no WhatsApp” quando `hasVideo` é verdadeiro (`VehicleQuickActions`). O chat cita “vídeo disponível” e aponta o mesmo canal.

Isso é **coerente com o DNA do site**: o CTA principal é WhatsApp; eventos `AddToCart` / `Lead` com `content_ids` do veículo permanecem no clique; a loja não promete um player que não existe.

### 1.2 Qualidade interna sem vazar dado no card

`stock-quality.ts` trata a falta de vídeo como lacuna **do anúncio no painel**. `PUBLIC_VEHICLE_CARD_SELECT` **não** inclui `hasVideo`. O visitante da grade não vê um selo “tem vídeo” desconectado de um arquivo. Vendido não ganha chip de vídeo na ficha (`vehicle-seals.test.ts`). Cidade do veículo continua só no admin.

### 1.3 Performance e mídia já no padrão certo (fotos)

O pipeline de fotos (R2, poster/capa, `object-cover` / fundo desfocado da própria imagem, sem faixa preta no card, lightbox preto, LQIP só na 1ª dobra, `unoptimized` no `next/image` por cota Hobby) é o padrão que um vídeo público deveria **imitar**, não substituir. ADR 0005 e `docs/areas/fotos.md` já vetam download de produção e `next/image` pago.

A home já tem `revalidate = 3600`, HTML inicial com destaques, depoimentos, Instagram como link institucional (`@suagaragem1`) e `prefers-reduced-motion` no CSS e em vários clientes. Qualquer faixa de Reels na 1ª dobra brigaria com o LCP que esse desenho protege.

### 1.4 Acessibilidade e privacidade já alinhadas ao que vídeo exigiria

O site já usa foco visível, `min-h-11` em toque, trap de foco no menu, consentimento de cookies, e a regra de **não mandar texto digitado** para Meta/GA4 (#593). LGPD: placa, CPF, telefone, chassi e RENAVAM não vão para IA. Um player futuro teria que herdar isso (evento de play só com id do veículo, nunca transcrição).

### 1.5 Instagram no lugar certo hoje

O Instagram aparece como **canal** (rodapé, contato, bloco de atendimento da home), não como grade de embeds. Isso coincide com a recomendação atual da web: embed de terceiros pesa na main thread; oEmbed do Instagram, mesmo tokenless em 2026, puxa `embed.js`, não devolve thumbnail estável desde nov/2025, e a altura do iframe varia com a legenda (CLS).

Fontes que **validam** o desenho atual (não publicar vídeo até haver arquivo; não autoplay; não embed na dobra):

- [web.dev — Video performance](https://web.dev/learn/performance/video-performance)  
- [web.dev — Lazy-loading video](https://web.dev/articles/lazy-loading-video) (atualizado 2026-07-02)  
- [Google — Video SEO](https://developers.google.com/search/docs/appearance/video) (vídeo só é indexável com arquivo em `<video>`/`<iframe>` no HTML e thumbnail estável)

---

## 2. O que tem lacuna

### 2.1 Não há mídia reproduzível

Não existe `videoUrl`, tabela `VehicleVideo`, objeto no R2, poster de frame, duração, WebVTT nem `contentUrl`. “Vídeos já cadastrados” = checkbox. Não dá para montar `/videos` nem uma faixa de Reels **a partir do cadastro atual** sem inventar player em cima de foto.

### 2.2 O upload de 15 MB só aceita imagem

`POST /api/upload` (`MAX_SIZE = 15 * 1024 * 1024`, magic bytes de JPEG/PNG/WebP/GIF/HEIC) não recebe MP4. A Function Hobby não é o caminho para um walkaround de 20–40 MB: o body da Function estoura muito antes. Não há presign S3/R2 para vídeo.

### 2.3 SEO de vídeo é zero — e deve continuar zero enquanto não houver arquivo

Google exige `VideoObject` com `name`, `thumbnailUrl`, `uploadDate` e, na prática, `contentUrl` para bytes ([documentação VideoObject](https://developers.google.com/search/docs/appearance/structured-data/video)). Markup sem arquivo é dado estruturado vazio. Sitemap hoje lista rotas estáticas e fichas; não há video sitemap — correto.

### 2.4 Acessibilidade de mídia sincronizada ainda não se aplica

WCAG 2.2 1.2.2 (legendas) e 1.2.1 (alternativa para vídeo-only) só entram quando houver `<video>`. Hoje o “vídeo” é um link de WhatsApp; o critério relevante é o do **link** (nome acessível), que já existe.

### 2.5 Dois significados de “tem vídeo”

Internamente: arquivo no WhatsApp/Instagram/HD. Publicamente: o cliente só pede de novo. Se a loja um dia publicar o arquivo, `hasVideo` precisa continuar significando “existe mídia em algum lugar”, não “está no site”, senão o painel de qualidade mente.

### 2.6 Conflito de área se alguém implementar agora

Home (`src/app/(catalog)/page.tsx`) está no PR #582. Ficha em #515, #583, #592, #594. Mexer em seção de Reels na home **agora** duplicaria área. Pesquisa isolada não conflita.

---

## 3. O que vale a pena melhorar (quando houver decisão de produto)

Nada disto entra neste PR. Ordem = prioridade. Ganho e risco são de **produto/técnica**, não de calendário.

### P1 — Tratar o R2 já contratado como destino do walkaround (se a loja quiser player)

| | |
|---|---|
| **O quê** | Guardar MP4 (H.264, `+faststart`) + poster WebP 9:16 no **mesmo R2 das fotos**, prefixo `videos/{vehicleId}/`. Upload **presign** (PUT direto no bucket), commit autenticado. Manter `hasVideo`. |
| **Ganho esperado** | Único caminho que permite `<video controls preload="none" poster>` com LCP no poster, sem `embed.js`, com `contentUrl` estável para o Google, sem serviço pago novo (YouTube/Vimeo) e sem egress extra no Supabase. |
| **Risco** | `schema.prisma` e `package.json` são compartilhados (ok do Lucas). Teto de tamanho. Nome de objeto não pode levar placa. Precisa de encode **no computador da loja** (ffmpeg local); não na Vercel Hobby. |
| **Fontes** | [Video performance](https://web.dev/learn/performance/video-performance); ADR 0005; [Google — URLs estáveis / contentUrl](https://developers.google.com/search/docs/appearance/video) |

**Por que isso é qualidade, não atalho:** oEmbed do Instagram em 2026 ficou tokenless ([anúncio 15/06/2026](https://developers.facebook.com/blog/post/2026/06/15/tokenless-access-to-meta-oembed-apis/)), mas a resposta **não traz mais thumbnail** (changelog 03/11/2025), Stories não entram, contas com embed desligado falham, rate limit 1.000/h sem token, e os termos proíbem persistir metadados para analytics. Não substitui arquivo próprio.

### P2 — Player nativo, abaixo da dobra, só com arquivo real

| | |
|---|---|
| **O quê** | `<video controls playsinline preload="none">` + `poster` em `object-cover` (ou fundo = a própria frame desfocada). `loading="lazy"` onde o browser suportarr. Primeiro poster da **página de vídeos** pode ser LCP; na **home**, a seção só abaixo da dobra, **depois** dos destaques e **sem tirar depoimentos**. Dialog/lightbox pode ter fundo preto; o card não. `prefers-reduced-motion: reduce` ⇒ sem autoplay/loop. WebVTT `pt-BR` se houver fala; senão `figcaption` com 2–4 frases do que o vídeo mostra (WCAG 1.2.1). |
| **Ganho esperado** | Walkaround no site sem matar INP. Elegibilidade a rich result de vídeo. CTA de WhatsApp permanece (negócio), agora como “falar deste carro” ao lado do play. |
| **Risco** | Autoplay (mesmo mudo) baixa o arquivo na hora, inclusive fora da viewport — [web.dev](https://web.dev/learn/performance/video-performance). Poster na 1ª dobra da home compete com o hero. CLS se o aspect ratio não for reservado (`aspect-[9/16]`). Conflito com #582 se a home for editada cedo. |
| **Fontes** | [Lazy-loading video](https://web.dev/articles/lazy-loading-video); [HTML audio/video](https://web.dev/learn/html/audio-video); [WCAG 2.2 §1.2](https://www.w3.org/TR/WCAG22/); [WAI — media players](https://www.w3.org/WAI/media/av/player/) |

Não usar Video.js/Able Player no primeiro corte: o player nativo já cobre teclado, volume, tela cheia e `<track>`. Dependência nova só se um dia houver audiodescrição estendida.

### P3 — `/videos` como watch page, não como item extra no menu principal

| | |
|---|---|
| **O quê** | Uma rota ISR 3600, lista só de veículos `disponivel` com arquivo + poster. Link no rodapé / `SECONDARY_LINKS`, não em `NAV_LINKS` (já está cheio; WhatsApp não pode perder espaço). `revalidatePublicStock()` ganharia **um** `revalidatePath("/videos")` — uma página, não N fichas. JSON-LD `VideoObject` **só** com `contentUrl` real; vendido fora da listagem (ficha vendida já é `noindex`; Reel na home seria conteúdo morto e risco de preço). |
| **Ganho esperado** | URL indexável única, crawl barato no Hobby, SEO de vídeo sem video sitemap prematuro. |
| **Risco** | Video sitemap cedo: mais ISR e URLs para o Googlebot baixar MP4. Google pede watch page que **já performe** antes de indexar o vídeo. Menu principal inchado reduz cliques no estoque. |
| **Fontes** | [VideoObject](https://developers.google.com/search/docs/appearance/structured-data/video); [Video sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/video-sitemaps); `AGENTS.md` (Hobby, `revalidatePath` de ficha) |

### P4 — Ficha: player depois da galeria, fotos continuam LCP

| | |
|---|---|
| **O quê** | Se existir arquivo, o walkaround entra **abaixo** das fotos. O botão “Ver vídeo no WhatsApp” pode passar a significar “assistir aqui” **e** o WhatsApp segue. Não recolocar “Encontre seu próximo seminovo”. Formulário “Não encontrou o modelo?” permanece abaixo da faixa de preço. |
| **Ganho esperado** | Fecha o ciclo “pedir o que a loja já filmou” sem roubar LCP da capa (já alvo de #585/#592). |
| **Risco** | Ficha já tem PRs abertos (#515 sticky, #583 horário, #592 preview 800, #594 60x). Qualquer UI aqui espera esses drafts. |
| **Fontes** | [Poster como LCP](https://web.dev/learn/performance/video-performance); regras de ficha em `AGENTS.md` |

### P5 — Legenda e encode como operação da loja, não como feature de agente

| | |
|---|---|
| **O quê** | Orientação no admin (quando houver upload): 15–45 s, 9:16, faststart, sem placa no quadro, voz falando o modelo (ajuda 1.2.5 “integrado”). VTT opcional. Sem mandar o arquivo a serviço de IA com placa/CPF/chassi/RENAVAM. |
| **Ganho esperado** | WCAG A de verdade; Google indexa texto da descrição/`figcaption`. |
| **Risco** | Legenda automática em API paga = serviço novo + LGPD. Recusar. |
| **Fontes** | [Captions (prerecorded)](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html); [Description of visual information](https://www.w3.org/WAI/media/av/description/) |

Encode de referência (local, nunca contra produção):

```bash
ffmpeg -ss 1 -i walkaround.mov -frames:v 1 \
  -vf "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280" poster.webp
ffmpeg -i walkaround.mov -c:v libx264 -crf 23 -preset medium \
  -movflags +faststart -c:a aac -b:a 96k \
  -vf "scale='min(1080,iw)':-2" video.mp4
```

---

## 4. O que **não** vale a pena — e por quê

| Ideia | Por que recusar |
|---|---|
| **Faixa de Reels agora, com `hasVideo` + foto de capa + ícone play** | Teatro. O clique não toca vídeo; ensina o usuário a desconfiar do play. Duplica o CTA que a ficha já tem. Qualidade ≠ atalho. |
| **Embed Instagram / `embed.js` na home ou `/videos`** | Main thread (o mesmo problema que o YouTube tem na mediana HTTP Archive, ~1,7 s). CLS pela altura variável. Sem thumbnail na API desde nov/2025. Termos: só renderizar, não persistir. Conta pode desligar embed. Rate limit. Contradiz LCP/INP/CLS do `AGENTS.md`. |
| **Autoplay tipo Reels (muted loop) na grade** | Download imediato fora da viewport; péssimo em 4G. `prefers-reduced-motion` é ignorado se não houver pausa. Walkaround de seminovo **informa** (estado do carro): não é vídeo decorativo com `role="none"`. |
| **YouTube/Vimeo como CMS** | Serviço extra (a tarefa veta serviço pago novo; mesmo o gratuito puxa player pesado). Fachada + iframe só faria sentido se o arquivo **já** vivesse lá; hoje não vive. |
| **`next/image` no poster “para performance”** | Cota Hobby; o projeto já desligou otimização. Medir antes, como em fotos. |
| **Video sitemap + JSON-LD sem arquivo** | Google pede bytes e thumbnail estável. Markup mentiroso. |
| **`revalidatePath("/estoque/[id]", "page")` ao publicar vídeo** | Regrava **todas** as fichas. Usar `revalidatePublicStock()` + no máximo `/videos`. |
| **`force-dynamic` em `/videos`** | Hobby: cada hit é Function. ISR 3600 + tag de estoque basta. |
| **Item “Vídeos” no `NAV_LINKS` / bottom nav** | Menu principal e barra inferior já equilibram estoque, vender e WhatsApp. Link secundário / rodapé. |
| **Colocar a faixa na 1ª dobra da home** | LCP das fotos/hero. Se um dia existir, abaixo da dobra, depoimentos intactos. |
| **Publicar Reel de vendido na home** | Conteúdo morto, `noindex` na ficha, risco de preço. |
| **Baixar Reels do Instagram ou fotos de produção para “validar”** | Termos do oEmbed + egress Supabase (já estourou). Fixture local. |
| **Mudar textos, wordmark, paleta, chips grandes, dourado, parcela** | Fora do escopo e contra marca. Financiamento continua “em até 60x”, sem valor de parcela. |
| **Simplificar o checkbox atual** | Ele é honesto. Remover `hasVideo` quebraria qualidade interna, chat e testes da ficha. |

---

## 5. Síntese para o coordenador

O padrão atual (vídeo = WhatsApp, Instagram = perfil, fotos = R2 com cover/desfoque, sem player fantasma) **está certo** enquanto não houver arquivo. A lacuna real é **storage + poster + `<video>` nativo**, não uma seção cosmética.

Melhoria que preserva o DNA: um dia, walkaround no R2, player nativo abaixo da dobra, `/videos` no rodapé, ficha com play depois das fotos, JSON-LD só com bytes. Tudo isso exige ok do Lucas em schema/upload e **não** deve começar enquanto a home e a ficha tiverem PRs abertos.

Até lá, não implementar.

---

## Fontes (lista)

1. https://web.dev/learn/performance/video-performance  
2. https://web.dev/articles/lazy-loading-video  
3. https://web.dev/learn/html/audio-video  
4. https://www.w3.org/TR/WCAG22/  
5. https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html  
6. https://www.w3.org/WAI/media/av/player/  
7. https://www.w3.org/WAI/media/av/description/  
8. https://developers.google.com/search/docs/appearance/structured-data/video  
9. https://developers.google.com/search/docs/appearance/video  
10. https://developers.google.com/search/docs/crawling-indexing/sitemaps/video-sitemaps  
11. https://developers.facebook.com/docs/instagram-platform/oembed  
12. https://developers.facebook.com/blog/post/2026/06/15/tokenless-access-to-meta-oembed-apis/  
13. `docs/decisions/0005-fotos-r2.md`, `docs/areas/fotos.md`, `docs/areas/home.md`, `AGENTS.md`
