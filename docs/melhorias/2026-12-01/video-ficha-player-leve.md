# Vídeo na ficha: player leve, poster, toque e legendas

Pesquisa de 2026-12-02. Nada deste documento foi aplicado no site. Visual, textos, layout e fluxos da ficha continuam como estão. A marca nas telas segue **Garagem**.

Pedido: o visitante poder assistir ao vídeo do carro na ficha, com player leve, poster, download só no toque e legendas, sem piorar o LCP.

Conclusão: o site já trata vídeo com honestidade (não publica arquivo que não existe) e a galeria já protege o LCP. A melhoria vale a pena, mas só como fachada nativa **abaixo** da galeria, com o arquivo no R2 e o `<video>` criado no clique. Encaixar um player na capa, usar embed ou biblioteca, ou tratar o booleano `hasVideo` como se fosse um arquivo público piora o que já está certo.

PRs abertos conferidos em 2026-12-02, sem sobreposição com este documento: #515, #535, #536, #541, #577, #582 a #595. A ficha em si está ocupada (#515, #582, #583, #592, #594). Qualquer implementação futura espera esses rascunhos fecharem antes de editar `page.tsx`, `VehicleGallery.tsx` ou `globals.css`.

## O que já está bom e é válido

- **Não há player porque não há arquivo público.** `Vehicle.hasVideo` está documentado como sinal interno (WhatsApp, Instagram ou arquivo da loja), não como mídia do site (`prisma/schema.prisma`). O cadastro repete isso na seção de fotos: a marcação não publica vídeo; o visitante pede pelo WhatsApp (`src/components/admin/vehicle-form/sections/PhotosSection.tsx`).
- **O pedido de vídeo já converte.** `VehicleQuickActions` oferece "Ver vídeo no WhatsApp" quando `hasVideo` é verdadeiro e "Pedir vídeo" quando não é. O chat, com um único carro e o flag ligado, responde que o consultor manda o vídeo pelo WhatsApp (`src/lib/chat-turn.ts`). O CTA principal da ficha continua o WhatsApp, com `AddToCart` e `Lead`. Isso não deve ser trocado por um play.
- **O flag não vaza para o card.** `PUBLIC_VEHICLE_CARD_SELECT` não inclui `hasVideo` (`src/lib/public-stock.test.ts`). O chip "Vídeo disponível" fica na ficha (`src/lib/vehicle-dossier.ts`). O painel cobra o vídeo como lacuna de cadastro do anúncio ativo (`src/lib/stock-quality.ts`), o que é útil para a operação e não promete playback.
- **A capa é o LCP e já está desenhada para isso.** A galeria reserva `aspect-[4/3]`, a primeira foto entra com prioridade e `decoding="sync"`, e os slides distantes não baixam o WebP de 1280 (`src/components/site/VehicleGallery.tsx`, `src/lib/stock-query.ts`). O PR #592 aperta ainda mais a capa do celular para o preview de 800 px. Não existe `<video>`, `<iframe>` de YouTube nem script de player na ficha: a primeira pintura não disputa banda com mídia pesada.
- **A foto inteira aparece, sem faixa preta.** A galeria usa `object-contain` e preenche a sobra com a própria foto desfocada, porque `object-cover` cortava teto e chão (comentário do Uno 2013 em `VehicleGallery.tsx`). Os controles ficam fora do palco, para não cobrir a capa. O lightbox é o único lugar com fundo preto. Um player futuro tem de repetir esse desenho, não "corrigir" a galeria.
- **Fotos novas já saem do R2, com cache longo na CDN da Vercel e sem `next/image`.** Cards podem ser regravados no mesmo caminho e por isso não usam `immutable`; o restante cacheia um ano (`src/lib/public-photo-http.ts`, `docs/areas/fotos.md`). O egress do Storage do Supabase já estourou. Esse desenho serve de modelo para o vídeo: objeto no R2, URL estável, sem proxy pela Function.
- **Placa de foto já é borrada no arquivo, no admin, antes de publicar** (`PlateBlurEditor`, `src/app/api/upload/blur-region/route.ts`). Host de storage público passa por allowlist (`isAllowedStorageHost` em `src/lib/storage-file-ref.ts`).
- **Vendido não mostra preço, cidade do veículo não vai ao público, texto de formulário não vai à Meta nem ao GA4, depoimentos e a 404 personalizada ficam.** Nenhuma dessas regras depende de vídeo e nenhuma deve ser reaberta para "aproveitar" um player.

## Lacunas

- Não existe URL, caminho, poster, duração nem WebVTT. O select público da ficha traz `hasVideo` e as fotos, e só (`PUBLIC_VEHICLE_DETAIL_SELECT` em `src/lib/vehicles.ts`).
- `hasVideo === true` não significa "dá para dar play". Pode ser um arquivo no celular da loja ou um Reel. Ligar o player nesse booleano mostraria um botão morto ou publicaria mídia que não foi revisada.
- Quem chega fora do expediente (o PR #583 avisa o horário junto ao WhatsApp) não tem como ver o carro andando sem esperar resposta. Essa é a lacuna real de produto, não a ausência de uma biblioteca de player.
- Não há receita de encode, teto de tamanho, checagem de placa no quadro do vídeo nem cabeçalho `Accept-Ranges` pensado para seek.
- Não há legenda. Também não há fala padronizada: muitos vídeos de seminovo são passeio mudo ou com música. Tratar os dois casos como se fossem iguais gera legenda falsa ou bloqueia vídeo que a ficha já descreve em texto.
- Não há `VideoObject` no JSON-LD (`src/lib/seo.ts` não cita vídeo). Isso está certo enquanto não houver arquivo estável e página indexável. Inventar o JSON-LD antes do arquivo faz o Google buscar um MP4 que não existe.

## O que vale a pena

Ordem abaixo é a ordem de fazer. Cada item é um PR futuro, separado, e nenhum deles redesenha a ficha.

### P1. Fachada nativa, abaixo da galeria, sem `<video>` até o toque

Prioridade alta. É a única forma de cumprir "carregamento só no toque" sem mexer no LCP.

Ganho esperado: quem já tem arquivo revisado assiste na hora, em especial com a loja fechada, sem baixar o MP4 na abertura da ficha. O LCP continua sendo a capa WebP de 800 px. Quem não toca não gasta dado móvel nem cota de origem.

Risco: colocar o vídeo no lugar da capa, como primeiro slide ou com `src` no HTML inicial faz o pôster (ou o primeiro quadro) virar candidato a LCP e disputa a banda da foto. O `preload` é só uma dica: o navegador pode ignorar `preload="none"`. Mesmo com `preload="none"`, o Chrome busca o `poster` na hora, e `preload="metadata"` dispara requisição de faixa para cabeçalho. `loading="lazy"` no `<video>` existe no Chrome e no Edge 150+ (junho/julho de 2026) e **não existe no Safari nem no Firefox**, inclusive no iPhone. A fachada (nenhum elemento de vídeo até o clique) é o que funciona no celular que a loja realmente atende.

Como fazer, sem mudar o DNA:

- Bloco novo, logo abaixo de `#fotos`, na coluna da galeria. Não entra em `VehicleGallery`. Não cobre a capa. Não vira slide. Não muda texto de WhatsApp, chips, preço, 60x, depoimentos nem a ordem "carros da mesma faixa e, embaixo, Não encontrou o modelo?".
- A caixa reserva a proporção do arquivo (em geral 16:9) com `aspect-ratio`, para o CLS continuar 0. Largura e altura explícitas: sem isso o vídeo padrão do HTML é 300×150.
- O pôster é a capa que a ficha já baixou (`galleryLcpSrc` da primeira foto), não um JPEG novo. Segunda requisição da mesma URL sai do cache. Não usar `<link rel="preload">` para pôster nem para MP4: se o pôster não for o LCP, o preload rouba banda da capa.
- A sobra do quadro usa a mesma capa desfocada (`scale` + `blur`), com o vídeo em `object-contain`. Sem faixa preta, sem `bg-black`, sem cor chapada. Fundo preto continua exclusivo do lightbox.
- O `<video>` nasce dentro do handler do clique, e `play()` é chamado no mesmo gesto. `setState` e `autoPlay` no commit seguinte perdem o gesto do usuário: o arquivo baixa e o iOS pede um segundo toque. `playsinline` mantém a reprodução no quadro em vez de tomar a tela.
- `controls` nativo. Teclado, legenda, tela cheia e picture-in-picture já vêm no controle do sistema, sem JS de player.
- `prefers-reduced-motion`: não há autoplay antes do toque. O clique continua válido, porque a pessoa pediu o movimento.
- Só renderiza se existir caminho público validado. `hasVideo` sozinho mantém o botão atual de WhatsApp.
- Carro vendido: o player só entra se o arquivo não tiver preço falado nem escrito. Preço no vídeo de um vendido fura a regra que já vale para ficha, card, JSON-LD e WhatsApp. Na dúvida, o vendido fica sem player e sem preço.
- Financiamento, se alguém falar no vídeo ou na legenda: "em até 60x", nunca valor de parcela.

Exemplo do gesto (ilustração, não código do site):

```html
<!-- HTML inicial: nenhuma URL de mídia. A imagem é a capa já usada no LCP. -->
<div class="relative aspect-video overflow-hidden">
  <div aria-hidden="true" class="absolute inset-0 scale-110 bg-cover bg-center blur-2xl"
       style="background-image: url('/capa-ja-carregada.webp')"></div>
  <button type="button" aria-label="Assistir vídeo deste veículo">
    <img alt="" src="/capa-ja-carregada.webp" class="h-full w-full object-contain" />
    Assistir vídeo
  </button>
</div>
```

```js
button.addEventListener("click", () => {
  const video = document.createElement("video");
  video.controls = true;
  video.playsInline = true;
  video.preload = "auto";
  video.poster = posterJaCarregado;
  video.className = "relative h-full w-full object-contain";
  video.src = urlDoMp4NoR2;
  // track só aqui, nunca no HTML da ficha
  stage.replaceChildren(video);
  video.play();
});
```

Medição de aceite, no preview, celular, antes de sair de rascunho: LCP continua a capa (não o pôster novo nem o vídeo), LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1. No HTML da resposta não pode existir `src` de `.mp4`. No Network, o MP4 só aparece depois do toque.

Fontes: [Lazy-load video, web.dev, atualizado em 2026-07-02](https://web.dev/articles/lazy-loading-video); [Video performance, web.dev](https://web.dev/learn/performance/video-performance); [Lazy-load video and audio, Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/lazy-load-video-and-audio); [suporte de `loading=lazy` em mídia](https://caniuse.com/loading-lazy-media); [`preload` é dica, HTML](https://html.spec.whatwg.org/multipage/media.html#attr-media-preload); [`playsinline`, MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/video).

### P2. Um MP4 H.264 no R2, com faststart, sem passar pela Vercel nem pelo Supabase

Prioridade alta, junto com a P1. Sem o arquivo certo, o player leve não existe.

Ganho esperado: o iPhone toca H.264/AAC sem transcode no cliente. `+faststart` põe o `moov` no início, então o play começa antes do arquivo inteiro. Seek usa `Range`. Um passeio de cerca de um minuto em 720p, CRF 23, cabe em poucos megabytes. O R2 não cobra egress. A Vercel Hobby inclui 100 GB de Fast Data Transfer e 10 GB de Fast Origin Transfer por mês: um MP4 de 8 MB visto mil vezes pela Function já come a cota de origem. O Supabase não entra nessa conta de jeito nenhum.

Risco: o quadro do vídeo mostra placa com a mesma facilidade da foto, e não dá para borrar um retângulo na hora do play sem canvas e CORS. A placa tem de sair do arquivo **antes** do upload. Áudio com placa, telefone, CPF, chassi ou RENAVAM falados tem o mesmo problema. Não mandar o arquivo, o áudio nem o quadro para IA. O admin já borra foto num retângulo; vídeo é outra ferramenta (corte no arquivo), não um filtro CSS.

Receita, rodada na máquina de quem edita, nunca contra produção:

```bash
ffmpeg -i entrada.mov -vf "scale=-2:720" -c:v libx264 -crf 23 -preset medium \
  -c:a aac -b:a 96k -movflags +faststart saida.mp4
```

Teto prático para recusar no upload futuro: acima de 12 MB em clipe de até 90 s, até existir encode automático. Medir um passeio real da loja antes de fixar o número. Caminho com versão ou hash no nome. Se o mesmo caminho for regravado, não usar `immutable` (a mesma lição do `-card.webp`). `Content-Type: video/mp4` e `Accept-Ranges: bytes` no objeto. A URL pública só entra se `isAllowedStorageHost` aceitar o host. Nada de URL colada de rede social.

Não criar serviço pago (Stream, Mux, Bunny ou equivalente). O limite padrão de banda do R2 anunciado em 2026-12-01 (até 100 Gbps, com 429 se estourar) é um teto de rajada, não um motivo para outro fornecedor: o volume da loja não chega perto disso.

Fontes: [H.264 e `-movflags +faststart`, wiki do FFmpeg](https://trac.ffmpeg.org/wiki/Encode/H.264); [preço do R2, egress gratuito](https://developers.cloudflare.com/r2/pricing/); [limite de banda do R2, 2026-12-01](https://developers.cloudflare.com/changelog/post/2026-12-01-r2-bandwidth-limit/); [Vercel Hobby, 100 GB / 10 GB](https://vercel.com/docs/plans/hobby); [VideoObject pede a URL dos bytes, não a da página](https://developers.google.com/search/docs/appearance/structured-data/video).

### P3. Legenda WebVTT em pt-BR, só quando há fala, e só no clique

Prioridade média. Não bloqueia um vídeo mudo cuja ficha já descreve o carro.

Ganho esperado: com narração, a legenda cumpre WCAG 2.2, critério 1.2.2 (A): diálogo, quem fala e sons que importam, não só o texto da fala. Muita gente assiste no mudo. O arquivo `.vtt` tem quilobytes e só é pedido quando o `<track>` é criado, no mesmo clique do play.

Risco: legenda queimada no quadro não desliga, aumenta o arquivo e falha acessibilidade. Transcrever com IA o áudio bruto pode gravar placa ou telefone ditos em voz alta. A legenda é texto escrito pela loja, ou transcrição revista à mão, sem placa, CPF, telefone, chassi ou RENAVAM. `kind="captions"`, `srclang="pt-BR"`, `label="Português"`. `default` faz sentido aqui: o controle nativo permite desligar, e o visitante no mudo vê o texto na hora.

Quando a WCAG não exige legenda: se o vídeo não tem informação além do que a ficha já mostra em texto, ele é alternativa do texto e o 1.2.2 abre exceção. Vídeo só com imagem, sem áudio relevante, cai no 1.2.1, e a ficha já é essa alternativa, desde que o botão deixe claro que é um passeio do mesmo anúncio. Música de fundo sem fala não pede legenda de "música instrumental" para valer o critério. Não inventar legenda para parecer completo.

O `.vtt` fica na mesma origem da página (arquivo pequeno, cacheável). Assim o `<video>` do R2 não precisa de `crossorigin`. Faixa em outra origem exige CORS no MP4 e no VTT; se o CORS do vídeo falhar, o play quebra inteiro. Não vale esse acoplamento para um texto de poucos quilobytes.

Fontes: [WCAG 2.2, 1.2.2](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html); [técnica H95, elemento `track`](https://www.w3.org/WAI/WCAG22/Techniques/html/H95.html); [elemento `track`, MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track); [1.2.1, vídeo sem áudio e alternativa em texto](https://www.w3.org/WAI/WCAG22/Understanding/audio-only-and-video-only-prerecorded.html).

### P4. Cadastro do arquivo, separado do booleano, quando os PRs da ficha e do wizard fecharem

Prioridade média, e só depois da P1–P3 estarem aceitas num preview. Não é o primeiro PR.

Ganho esperado: a loja publica o caminho revisado sem transformar o checkbox atual em outra coisa. `hasVideo` continua "temos vídeo em algum canal". Um campo novo, nulo por padrão (caminho do objeto no R2, e opcionalmente o caminho do `.vtt`), é o que a ficha lê. Card, comparação, filtros e assistente continuam sem o arquivo. Mudança no caminho chama `revalidatePublicStock()` do slug daquele veículo.

Risco: `schema.prisma` é arquivo compartilhado. A seção de fotos do wizard está no PR #536, a prévia do anúncio no #535, a página da ficha nos #515, #582 e #583, a galeria no #592. Editar esses arquivos agora gera o conflito que o `scripts/agentes-conflitos.sh` já aponta. Migração nova só em `supabase/migrations`, sem aplicar em produção neste ciclo. O campo não aceita URL arbitrária.

`VideoObject` fica para um PR de SEO posterior, e só na ficha disponível e indexável: `name`, `thumbnailUrl` (a capa já pública), `uploadDate`, `contentUrl` apontando para os bytes. Descrição sem preço se o vídeo não fala preço. Ficha vendida é `noindex`: JSON-LD de vídeo ali não entra. Não fazer isso no mesmo PR do player.

Fontes: [vídeo na Pesquisa Google exige página de exibição indexada e dados consistentes com o arquivo](https://developers.google.com/search/docs/appearance/video); propriedades obrigatórias em [Video structured data](https://developers.google.com/search/docs/appearance/structured-data/video).

### Plano de implementação (quando o Lucas autorizar código)

Um PR por tema, nesta ordem, cada um em rascunho:

1. **Arquivo e contrato, sem UI.** Tipo e validação do caminho (allowlist de host, sufixo `.mp4`, sem URL livre), teste de "o HTML da ficha não ganha `src` de vídeo só com `hasVideo: true`". Sem migração ainda, se der para manter o contrato num módulo puro testado com fixture.
2. **Migração nula + leitura pública.** Colunas opcionais. `PUBLIC_VEHICLE_DETAIL_SELECT` passa a ler o caminho; `PUBLIC_VEHICLE_CARD_SELECT` não. `revalidatePublicStock()` na action. Sem `prisma db push`. Sem download de mídia de produção.
3. **Fachada na ficha.** Componente novo em `src/components/site/`. Um único encaixe em `src/app/(vehicle)/estoque/[id]/page.tsx`, abaixo de `#fotos`, fora de `VehicleGallery`. E2E com MP4 local ou fixture, interceptando a rota como as fotos já fazem com `placeholder-car.png`. Nunca buscar o MP4 de produção para o teste.
4. **Legenda.** `.vtt` de fixture em pt-BR, `kind="captions"`, ausente no HTML até o play. Caso mudo segue sem `<track>`.
5. **Campo no admin**, num PR só de admin, depois do #536. Checkbox atual intacto. Texto curto: o arquivo publicado é outro passo, a placa já foi borrada, a legenda não leva dado pessoal.
6. **Medição no preview** (label `preview` só nesse push) e, se o LCP continuar na capa, aí sim o JSON-LD em PR de SEO.

Arquivos que a implementação não deve abrir para "ajustar visual": `globals.css` (ocupado por #515 e #582), galeria, barra de WhatsApp, faixa de confiança (#594), depoimentos, 404, pixel.

Teste que segura a regressão de LCP, em cima do HTML renderizado:

```js
assert.equal(html.includes(".mp4"), false);
assert.match(html, /Assistir vídeo/); // só quando houver caminho público
assert.doesNotMatch(html, /<video[\s>]/);
```

O clique que cria o `<video>` e chama `play()` no mesmo turno fica no e2e, com arquivo local de poucos quilobytes.

## O que não vale a pena

- **Video.js, Plyr, JW ou controle desenhado à mão.** Dezenas ou centenas de quilobytes de JS, foco e legenda refeitos pior do que o controle nativo, e zero ganho para um passeio de um minuto. O player "leve" é o `<video controls>`.
- **Embed de YouTube, Instagram, TikTok ou Reels.** O iframe puxa script de terceiro, cookie e pôster que não é a capa da ficha. A fachada de terceiro ainda assim executa o player deles depois do clique. A loja perde a placa, o cache e o LCP. O Instagram continua sendo o canal `@suagaragem1`, não o palco da ficha.
- **HLS, DASH, vários bitrates, AV1 obrigatório, WebM "também".** Faz sentido em catálogo longo com encode automático. Aqui o custo de operar dois arquivos por carro é maior do que o ganho, e o iPhone segue precisando de H.264. Um MP4 basta até o volume justificar outra faixa.
- **Serviço pago de streaming.** Foge da regra de não criar custo novo. R2 já está no caminho das fotos e não cobra egress.
- **Autoplay, mesmo mudo, na primeira dobra.** O primeiro quadro vira LCP, gasta dado de quem não pediu e briga com `prefers-reduced-motion`. Loop estilo GIF não é o anúncio.
- **Confiar só em `preload="none"` ou em `loading="lazy"`.** Os dois ajudam no Chrome novo e falham no Safari, que é o celular da loja. `preload="metadata"` no HTML inicial pede faixa de bytes em todo mundo que só quer a foto.
- **`<link rel="preload" as="video">` e prefetch no hover.** No toque de celular não existe hover. No desktop, passar o mouse já baixa metadado de quem não ia assistir. A web.dev mostra o truque do `mouseenter`; para esta ficha o ganho não paga o dado.
- **Vídeo como slide 0 ou no lugar da galeria.** Desfaz a capa, o srcset de 800 px e a regra de não cobrir o palco. Também mistura foto (zoom, lightbox) com play.
- **`object-cover` cortando o carro, faixa preta ou cor sólida no palco.** A galeria já rejeitou o corte. O preto fica no lightbox.
- **Legenda queimada no vídeo, capítulo, transcrição duplicada na página, ou legenda obrigatória em vídeo mudo.** A ficha já é o texto. Outro bloco repete descrição e pode reintroduzir preço ou placa.
- **Mandar o vídeo para a IA "gerar a legenda".** O admin já revisa texto de anúncio sem receber placa, CPF, telefone, chassi ou RENAVAM. Áudio e quadro não entram nesse fluxo.
- **Proxy `/api/video` na Function da Vercel.** Dobra egress (origem Hobby de 10 GB) e atrapalha `Range` se o corpo passar pela função. O objeto público do R2, com cache, é o caminho. Não usar a rota de fotos (`/api/fotos`, `/fotos`): ela é de imagem, cache de card e bloqueio de Storage legado.
- **Sobrecarregar `hasVideo`.** O booleano continua a operação e o WhatsApp. Vira mentira se passar a significar "tem MP4 no ar".
- **`VideoObject` agora, ou em ficha vendida.** Sem `contentUrl` real o Google busca arquivo inexistente. Ficha vendida é `noindex`. Preço dentro da description do vídeo, com o carro vendido, fura a regra de vendido.
- **Evento novo de play na Meta ou no GA4 neste ciclo.** O que não pode ir é texto digitado, e também não deve ir transcrição. O `AddToCart` / `Lead` do WhatsApp fica. Um evento de play, se um dia existir, leva só o id do veículo, nunca a legenda.
- **Mostrar o vídeo no card, no comparador ou no filtro.** O card já omite `hasVideo` de propósito. Chip grande de "tem vídeo" compete com foto e preço.
- **Mudar horário, 60x, depoimentos, 404, galeria ou a barra de WhatsApp "já que vamos na ficha".** São outros PRs, vários deles abertos.

## Fontes

- web.dev, [Lazy-load video](https://web.dev/articles/lazy-loading-video) (atualizado em 2026-07-02) e [Video performance](https://web.dev/learn/performance/video-performance): poster, `preload` como dica, primeiro quadro como LCP, não pré-carregar pôster que não seja o LCP.
- Chrome, [Lazy-load video and audio](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/lazy-load-video-and-audio): poster é buscado mesmo com `preload="none"`; `metadata` gera range; não usar `loading="lazy"` no elemento que é LCP; reservar largura e altura.
- [Can I use, lazy loading de vídeo e áudio](https://caniuse.com/loading-lazy-media): Chrome/Edge 150+; Safari e Firefox sem suporte (consulta em 2026-12-02).
- WHATWG, [atributo `preload`](https://html.spec.whatwg.org/multipage/media.html#attr-media-preload) e MDN, [`<video>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/video) e [`<track>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track).
- W3C WAI, [WCAG 2.2, 1.2.2](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html), [1.2.1](https://www.w3.org/WAI/WCAG22/Understanding/audio-only-and-video-only-prerecorded.html) e [H95](https://www.w3.org/WAI/WCAG22/Techniques/html/H95.html).
- FFmpeg Wiki, [Encode H.264](https://trac.ffmpeg.org/wiki/Encode/H.264) (`-crf 23`, `-movflags +faststart`).
- Cloudflare, [preço do R2](https://developers.cloudflare.com/r2/pricing/) e [limite de banda em 2026-12-01](https://developers.cloudflare.com/changelog/post/2026-12-01-r2-bandwidth-limit/).
- Vercel, [Hobby](https://vercel.com/docs/plans/hobby).
- Google Search Central, [boas práticas de vídeo](https://developers.google.com/search/docs/appearance/video) e [dados estruturados de vídeo](https://developers.google.com/search/docs/appearance/structured-data/video).
