# VideoObject e sitemap de vídeo dos carros

Pesquisa de 2026-12-02. Nenhum código do site foi alterado. A ficha continua sem player, o JSON-LD do veículo continua sendo só `Car` ou `Motorcycle`, e o `sitemap.xml` continua só com páginas e fotos.

Conclusão: **não publicar `VideoObject` nem sitemap de vídeo enquanto a ficha não tiver um vídeo que o visitante assista na própria página.** A flag `hasVideo` não é esse vídeo. Marcar o que o Google não consegue ver é dado estruturado que não corresponde à página, e a documentação do Google avisa que isso pode virar ação manual. O ganho, hoje, é zero.

Quando existir um vídeo público de verdade, o caminho que vale a pena é estreito: player do YouTube (modo privacidade) no HTML da ficha indexável, `VideoObject` num script separado, e a extensão `video:` só naquela URL do sitemap que já existe. Não vale criar página de “watch”, hospedar MP4 no Supabase, nem usar WhatsApp ou Instagram como URL do player.

## O que já está bom e é válido

Isto deve permanecer. Não é lacuna.

- A ficha indexável descreve o carro, não um filme. `vehicleJsonLd` (`src/lib/seo.ts`) emite `Car` ou `Motorcycle` com oferta, quilometragem, imagens em HTTPS e `@id` no slug canônico. Vendido e aguardando entrega saem sem preço. O texto passa por `sanitizeVehicleJsonLdDescription`, que corta placa, chassi, RENAVAM e frases de parcela. Isso está alinhado com a regra do estoque e com a política de dado estruturado que precisa bater com a página.
- O sitemap público (`src/app/sitemap.ts`, `revalidate = 300`) lista estáticas, landings com estoque e fichas `disponivel` ou `reservado`, com `historical: false`. Vendidos ficam de fora, no mesmo critério do `noindex, follow` de `buildVehicleFichaMetadata` (`src/lib/vehicle-seo.ts`). Cada ficha leva as fotos já reescritas para `/fotos/v1/...`.
- `robots.ts` entrega esse sitemap e bloqueia `/admin` e `/api`. `/fotos/` não está no `disallow`, então uma miniatura servida por esse prefixo é rastreável. Uma miniatura em `/api/fotos/` ou no host `*.supabase.co` não serviria para o Google.
- O Next.js 16.4.3 já sabe gerar sitemap de vídeo. O tipo `MetadataRoute.Sitemap` aceita `videos`, e o gerador acrescenta `xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"` só quando alguma URL tem vídeo (`node_modules/next/dist/build/webpack/loaders/metadata/resolve-route-data.js`). Não precisa de biblioteca nova nem de feed mRSS.
- A alteração de estoque já invalida `sitemap.xml` em `revalidatePublicStock` (`src/lib/public-stock-revalidate.ts`). Um vídeo pendurado na mesma URL entra nessa invalidação sem rota nova e sem `revalidatePath("/estoque/[id]", "page")`.
- O cadastro já diz a verdade. `Vehicle.hasVideo` está comentado no schema como sinal interno (WhatsApp, Instagram ou arquivo), “não é player no site”. O checkbox em `PhotosSection` repete: “Não publica o vídeo no site. O visitante continua pedindo pelo WhatsApp.” O `JsonLd` escapa `<` no JSON. Esse desenho está certo e não deve ser sobrecarregado.

## O que tem lacuna

Não há vídeo indexável em lugar nenhum do repositório.

| O que o Google pede | O que o site tem |
| --- | --- |
| Página em que a pessoa assiste o vídeo, com `<video>`, `<embed>`, `<object>` ou `<iframe>` no HTML renderizado, sem depender de clique, deslize ou login | Nenhum desses elementos na ficha. “Ver vídeo” abre conversa no WhatsApp |
| `VideoObject` com `name`, `thumbnailUrl` e `uploadDate` (ISO 8601 com fuso). Recomendado: `contentUrl` ou, na falta dele, `embedUrl`; mais `description` e `duration` | O JSON-LD da ficha não tem `VideoObject`. Não existe URL de arquivo, URL de player, data de publicação do vídeo nem duração |
| No sitemap, `<video:thumbnail_loc>`, `<video:title>`, `<video:description>` e `<video:content_loc>` ou `<video:player_loc>`. Os dois últimos não podem ser a URL da ficha | O sitemap só tem `<loc>`, data, frequência, prioridade e `<image:loc>` |
| Miniatura estável, única, em BMP, GIF, JPEG, PNG, WebP, SVG ou AVIF, no mínimo 60×30, com pelo menos 80% dos pixels opacos, liberada para o Googlebot e o Googlebot-Image | A capa do carro existe e é estável em `/fotos/v1/`, mas é foto do anúncio, não quadro do vídeo. O placeholder da marca não representa vídeo nenhum |
| Arquivo de vídeo num formato que o Google processa (MP4, WebM, MOV e outros da lista) em URL estável, se quisermos prévia animada ou momentos-chave automáticos | Não há arquivo público. O que existe, quando existe, fica no WhatsApp, no Instagram ou num arquivo interno |

A flag booleana não preenche nenhuma linha dessa tabela. Dois carros com `hasVideo` podem ter vídeos em lugares diferentes, sem URL, sem data e sem miniatura própria.

Há também um desenho de produto que a documentação separa com clareza. A ficha é página de produto: o vídeo, se um dia entrar, é complemento do anúncio. O Google lista “página de produto com um vídeo 360 do produto” como exemplo do que **não** é watch page. Watch page é a página cujo motivo de existir é assistir um vídeo. Consequência prática: um walkaround incorporado na ficha pode, no máximo, ajudar o Google a achar o vídeo e a mostrar um selo de vídeo no resultado de texto ou de imagem da própria ficha. Não torna a ficha elegível aos recursos de vídeo que exigem watch page (resultado de vídeo como peça principal, momentos-chave nesse formato, selo LIVE).

O gerador de sitemap do Next, se for usado no futuro, tem três limites que o código de exemplo mais abaixo já contorna:

- Não escapa `&`, `<` e `>` em título e descrição. Um `&` no nome do carro quebra o XML do sitemap inteiro.
- `publication_date` e `expiration_date` são interpolados crus. Um objeto `Date` vira a string padrão do JavaScript, que não é W3C. `lastmod` é o único campo convertido com `toISOString`.
- `tag` é uma string só. O Google aceita até 32 `<video:tag>`, mas um tag não é obrigatório.

## O que vale a pena melhorar

Nada disto entra no site neste PR. A ordem é de dependência: o item 1 sem o item 2 não deve ir para produção.

### 1. Guardar o vídeo público separado de `hasVideo`

Prioridade: primeiro, e só quando a loja for de fato publicar o vídeo na ficha. Sem essa decisão, não há o que marcar.

Ganho esperado: passa a existir um vídeo que o visitante e o Googlebot conseguem abrir. Sem isso, JSON-LD e sitemap não têm efeito. O Google não garante rich result mesmo com a marcação correta.

Risco: baixo se a tabela for nova e opcional, no estilo de `VehicleVerifiedInfo`. Alto se alguém reaproveitar `hasVideo` ou enfiar a URL em `description`. `schema.prisma` é arquivo compartilhado e só muda com ok do Lucas. Migração nova fica em `supabase/migrations`, com rollback em `supabase/rollback`. Não rodar `prisma db push` nem SQL em produção.

Campos mínimos, todos públicos e sem dado de documento:

- `contentUrl`: URL HTTPS do arquivo (MP4, WebM etc.), ou vazio.
- `embedUrl`: URL HTTPS do player, em geral `https://www.youtube-nocookie.com/embed/<id>`.
- `thumbnailUrl`: URL HTTPS estável da miniatura.
- `title` e `description`: texto único daquele vídeo, já visível na página.
- `uploadDate`: data real da primeira publicação, com fuso `-03:00`. Não copiar `vehicle.createdAt` se o vídeo entrou depois.
- `durationSeconds`: opcional, de 1 a 28800.

É obrigatório ter `contentUrl` ou `embedUrl`. Os dois juntos são melhores; se só um existir, o Google pede o arquivo (`contentUrl`) em primeiro lugar e aceita o player como alternativa. Para YouTube, o arquivo bruto não é nosso: o caminho documentado é `player_loc` / `embedUrl`, como no exemplo oficial de embed do YouTube.

`hasVideo` continua significando “o consultor tem vídeo para mandar no WhatsApp”. São fatos diferentes. Um carro pode ter os dois, um só, ou nenhum.

Fontes: [VideoObject](https://developers.google.com/search/docs/appearance/structured-data/video) (atualizado em 2026-09-24), propriedades obrigatórias e a recomendação de `contentUrl` antes de `embedUrl`; [sitemap de vídeo](https://developers.google.com/search/docs/crawling-indexing/sitemaps/video-sitemaps) (atualizado em 2026-05-20), tags obrigatórias e o exemplo de `player_loc` do YouTube; [boas práticas de vídeo](https://developers.google.com/search/docs/appearance/video) (atualizado em 2025-12-18), “qual URL é qual”.

### 2. Player no HTML da ficha, e só então o `VideoObject`

Prioridade: junto com o item 1. É o mesmo lançamento. Marcação sem player não sai.

Ganho esperado: a ficha fica elegível a descoberta do vídeo e, se o Google aceitar, a um selo de vídeo no resultado que a ficha já tem. O JSON-LD do carro permanece o principal. O `VideoObject` entra noutro `<script type="application/ld+json">`, não dentro de `Car`. Misturar os dois arrisca o rich result do veículo, que já funciona.

Onde colocar o player, quando isso for feito:

- Fora do visor das fotos. A galeria segue preenchendo com `cover` ou com a própria foto desfocada. O iframe do YouTube tem letterbox interno; isso é o player, não uma faixa preta pintada por nós. Fundo da seção continua o da página. Preto fica só no lightbox, como hoje.
- `<iframe>` no HTML do servidor, com `src` já preenchido. O Google ignora fragmento (`#t=`) e não indexa vídeo que só aparece depois de um clique. Fachada “lite-youtube”, que troca uma imagem pelo iframe no clique, falha nessa regra.
- `youtube-nocookie.com`, sem `autoplay`. O iframe não pode ficar escondido atrás do botão de consentimento: o Googlebot não aceita cookies. O modo privacidade do YouTube é o meio-termo habitual (o player está no HTML e o cookie de acompanhamento espera a reprodução). A decisão de privacidade é do Lucas; isto não é parecer jurídico.
- Abaixo da galeria, para a capa continuar sendo o LCP. Não substituir a foto pelo vídeo.
- Mesma URL de miniatura em `poster` (se houver `<video>`), `thumbnailUrl` e `<video:thumbnail_loc>`. Mesmo título e a mesma descrição, no sentido pedido pelo Google: não precisa ser cópia palavra por palavra, mas não pode contradizer a página.
- Título e descrição passam pelo mesmo filtro do JSON-LD do carro: sem placa, chassi, RENAVAM, CPF, telefone, cidade do veículo e sem valor de parcela. Financiamento, se aparecer, é “em até 60x”. Descrição do sitemap com no máximo 2048 caracteres. Vendido não leva preço em lugar nenhum, inclusive nesse texto.
- `uploadDate` com fuso. `duration` no JSON-LD em ISO 8601 (`PT1M30S`); no sitemap, o mesmo valor em segundos. `family_friendly: yes`, `requires_subscription: no`, `live: no`. Não inventar `view_count`, `rating` nem `interactionStatistic`.
- Não preencher `expires` nem `<video:expiration_date>` “para quando vender”. Data no passado tira o vídeo da busca mesmo com a página no ar. Venda já tem o mecanismo certo: a ficha vai para `noindex` e sai do sitemap.

Arquivos que um PR futuro deve preferir, para não esbarrar nos rascunhos abertos em 2026-12-02: lógica nova em `src/lib/vehicle-video-seo.ts` e teste ao lado. Não editar `vehicleJsonLd` em `src/lib/seo.ts` (PR #588). A ficha (`page.tsx`) está nos PRs #515, #582 e #583; a galeria está no #592; o formulário de fotos do admin está no #536. O gancho na ficha deve ser um segundo `<JsonLd>` ao lado do que já existe, mais o player fora da galeria, feito quando esses rascunhos saírem da frente ou com diff mínimo e combinado.

Risco: médio. Iframe a mais pesa na ficha; por isso fica fora da primeira dobra. Embed atrás de consentimento, ou `src` injetado só no clique, faz o URL Inspection não ver o vídeo. Dado estruturado que não aparece na página expõe o domínio a ação manual ([aviso na própria doc do VideoObject](https://developers.google.com/search/docs/appearance/structured-data/video) e [políticas de dado estruturado](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)).

Validação futura, sem baixar foto de produção: teste de unidade da função pura (os casos do código abaixo); Rich Results Test; URL Inspection confirmando o iframe no HTML renderizado; relatório de vídeo do Search Console depois de algumas fichas. E2E, se houver, intercepta mídia com fixture local.

Fontes: as três páginas do Google citadas no item 1; requisitos de indexação (“não dependa de ação do usuário”, “o vídeo não pode estar escondido atrás de outros elementos”, página de produto não é watch page) em [boas práticas de vídeo](https://developers.google.com/search/docs/appearance/video).

### 3. Estender o sitemap atual, só na URL que tem player

Prioridade: no mesmo PR do item 2. Sitemap sem a página correspondente não cria vídeo indexável; a página sem o sitemap só fica mais difícil de achar.

Ganho esperado: o Google descobre vídeo novo sem esperar o rastreio comum. Para uma loja com dezenas de anúncios, isso é descoberta, não ranking. O sitemap já está em `robots.txt` e já é revalidado com o estoque. Acrescentar `videos` na entrada daquela ficha evita um segundo arquivo, uma segunda linha no `robots.ts` e outro `revalidatePath`.

A entrada só entra se a função pura devolver um vídeo completo. Caso contrário a chave `videos` fica ausente. Entrada pela metade (título e miniatura sem `content_loc` e sem `player_loc`) é inválida, e o Next a emitiria assim mesmo.

Critério de página, igual ao de `loadPublicSitemapVehicles`: `historical: false` e status `disponivel` ou `reservado`. Não usar `PUBLIC_SITEMAP_VEHICLE_WHERE`, que é só `disponivel` e deixaria de fora o reservado indexável. Não incluir vendido nem aguardando entrega: estão `noindex` e fora do sitemap. Se o player não for renderizado nesses status, o sitemap também não os lista.

Miniatura: a capa pública do próprio carro em `/fotos/v1/...`, só quando a foto é daquele anúncio. Não usar `placeholder-car.png`, não apontar para `*.supabase.co` (egress já estourou e o sitemap de fotos já evita o host cru) e não usar URL que expira. WebP opaco de 1280 px passa do mínimo de 60×30. Se no futuro houver um quadro extraído do vídeo, essa URL substitui a capa nos três lugares ao mesmo tempo.

Texto: escapar `&`, `<` e `>` antes de entregar ao Next, porque o gerador não escapa. Passar `publication_date` como string W3C com fuso, nunca como `Date`. Não mandar `expiration_date`. Não mandar `tag` se for preciso inventar categoria. `uploader` pode ser o nome da loja com `info` na home, no mesmo domínio da `<loc>`.

Risco: alto se um título com `&` invalidar o `sitemap.xml` inteiro, que hoje também lista o estoque e as landings. O teste de unidade precisa cobrir escape e recusa. Risco baixo de cota: a URL já é gerada; não nasce rota dinâmica nova.

Fontes: [sitemap de vídeo](https://developers.google.com/search/docs/crawling-indexing/sitemaps/video-sitemaps) (pode ser sitemap separado ou tags no sitemap existente; as duas formas são válidas, a segunda é a que já está ligada no `robots.txt`); [especificações da miniatura](https://developers.google.com/search/docs/appearance/video); gerador do Next 16.4.3 no arquivo citado acima.

### 4. Medir depois, em poucas fichas

Prioridade: depois do lançamento, não antes.

Ganho esperado: saber se o Google indexou o vídeo ou recusou, em vez de supor. Relatório de indexação de vídeo, relatório de rich result de `VideoObject` e o filtro de aparência “Vídeos” no desempenho. A documentação pede publicar algumas páginas, inspecionar a URL e só então expandir.

Risco: baixo. Não exige código além do que os itens 2 e 3 já terão.

Fonte: seções “Monitor rich results” e “Monitor video watch pages” nas docs citadas.

### Código de exemplo

Não está no site. É o contrato que um PR futuro deve testar antes de ligar a ficha. A função recusa o vídeo quando falta qualquer peça obrigatória ou quando a página não é indexável.

```ts
type VideoIndexStatus = "disponivel" | "reservado" | "vendido" | "aguardando_entrega" | string;

type PublicVehicleVideoInput = {
  status: VideoIndexStatus;
  historical?: boolean | null;
  contentUrl?: string | null;
  embedUrl?: string | null;
  thumbnailUrl?: string | null;
  title?: string | null;
  description?: string | null;
  uploadDate?: string | null; // "2026-12-01T10:00:00-03:00"
  durationSeconds?: number | null;
};

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const YOUTUBE_EMBED = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[\w-]{11}\/?$/;
const OWN_THUMB = /^https:\/\/www\.suagaragem\.net\/fotos\/v1\/.+\.(?:webp|jpe?g|png)$/i;

function httpsUrl(value: string | null | undefined, extra?: RegExp): string | null {
  const raw = value?.trim() ?? "";
  if (!raw || /^(?:data|javascript|blob):/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
    return extra && !extra.test(url.href) ? null : url.href;
  } catch {
    return null;
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isoDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `PT${h ? `${h}H` : ""}${m}M${s}S`;
}

/** null = não emitir JSON-LD nem entrada de sitemap. */
function publicVehicleVideo(input: PublicVehicleVideoInput) {
  const indexable =
    input.historical !== true &&
    (input.status === "disponivel" || input.status === "reservado");
  const contentUrl = httpsUrl(input.contentUrl);
  const embedUrl = httpsUrl(input.embedUrl, YOUTUBE_EMBED);
  const thumbnailUrl = httpsUrl(input.thumbnailUrl, OWN_THUMB);
  const uploadDate = input.uploadDate?.trim() ?? "";
  const title = escapeXml((input.title ?? "").replace(/\s+/g, " ").trim()).slice(0, 100);
  const description = escapeXml((input.description ?? "").replace(/\s+/g, " ").trim()).slice(0, 2048);
  const duration =
    input.durationSeconds != null &&
    Number.isInteger(input.durationSeconds) &&
    input.durationSeconds >= 1 &&
    input.durationSeconds <= 28800
      ? input.durationSeconds
      : null;
  if (!indexable || !thumbnailUrl || !title || !description || !ISO_WITH_ZONE.test(uploadDate)) {
    return null;
  }
  if (!contentUrl && !embedUrl) return null;
  return { contentUrl, embedUrl, thumbnailUrl, title, description, uploadDate, duration };
}

function vehicleVideoJsonLd(video: NonNullable<ReturnType<typeof publicVehicleVideo>>) {
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description: video.description,
    thumbnailUrl: video.thumbnailUrl,
    uploadDate: video.uploadDate,
    ...(video.duration ? { duration: isoDuration(video.duration) } : {}),
    ...(video.contentUrl ? { contentUrl: video.contentUrl } : {}),
    ...(video.embedUrl ? { embedUrl: video.embedUrl } : {}),
    publisher: {
      "@type": "AutoDealer",
      "@id": "https://www.suagaragem.net/#loja",
      name: "Garagem",
      url: "https://www.suagaragem.net/",
    },
  };
}

function sitemapVideo(video: NonNullable<ReturnType<typeof publicVehicleVideo>>) {
  return {
    title: video.title,
    description: video.description,
    thumbnail_loc: video.thumbnailUrl,
    ...(video.contentUrl ? { content_loc: video.contentUrl } : {}),
    ...(video.embedUrl ? { player_loc: video.embedUrl } : {}),
    ...(video.duration ? { duration: video.duration } : {}),
    publication_date: video.uploadDate,
    family_friendly: "yes" as const,
    requires_subscription: "no" as const,
    live: "no" as const,
  };
}
```

`embedUrl` e `player_loc` têm de ser o `src` do iframe, não a URL da ficha. O `@id` do `publisher` é o mesmo `localBusinessJsonLd` (`/#loja`). A URL da ficha não vai dentro do `VideoObject`: ela é a `<loc>` do sitemap.

Casos que o teste precisa recusar: só `hasVideo: true`; vendido e aguardando entrega; `historical`; player igual à URL da ficha; HTTP, `data:` ou URL com `#`; miniatura no Supabase ou em `/api/`; `uploadDate` sem fuso; duração 0 ou acima de 8 horas; título vazio; descrição com placa. Caso que precisa passar: reservado indexável, com embed nocookie, capa em `/fotos/v1/` e data com `-03:00`, sem `contentUrl`.

## O que não vale a pena

- **Emitir `VideoObject` ou `<video:video>` a partir de `hasVideo`.** A página não reproduz nada. O Google exige o vídeo na página e trata marcação que não corresponde ao conteúdo visível como abuso. Ganho zero, risco de ação manual no domínio inteiro, não só na ficha.
- **Criar uma watch page por carro** (`/videos/...` cujo único fim é o player). A doc diz que os recursos principais de vídeo pedem esse tipo de página, e ao mesmo tempo diz que página de produto com vídeo do produto não é watch page. Para a Garagem a busca que importa é a do seminovo (“HB20 2022”), e essa página já existe, já tem `Car` e já está no sitemap. Uma segunda URL do mesmo carro compete com a ficha, pede layout novo e foge do que o site é. O selo de vídeo, se vier, aparece na ficha. Watch page só faria sentido num canal em que o vídeo é o conteúdo (não é o caso do estoque).
- **Hospedar o MP4 no Supabase, no Blob ou num CDN novo para ter `contentUrl`.** O Google prefere o arquivo porque é assim que ele gera prévia animada e momentos-chave automáticos. Cada rastreio do Googlebot e cada play de visitante consumiriam egress. O Cached Egress do projeto já estourou (6,3 de 5 GB em 26/10/2026) e a regra do repositório proíbe baixar foto desse Storage. Vídeo seria pior. Também seria serviço de mídia que a loja não tem hoje. YouTube já é a alternativa que a própria doc do sitemap mostra.
- **Usar WhatsApp, Instagram ou Reels como `player_loc`.** O arquivo precisa ser acessível sem login. O WhatsApp não é. O Instagram não está nos exemplos de player (YouTube e Vimeo estão), o embed é instável e muitas vezes pede conta. O vídeo pode continuar no `@suagaragem1` para as pessoas; isso não é sitemap.
- **Feed mRSS.** O Google recomenda sitemap de vídeo e trata mRSS como alternativa. O Next já emite o sitemap. Um segundo feed duplica título, miniatura e data, e a doc pede que essas URLs sejam as mesmas em todas as fontes.
- **`Clip`, `SeekToAction`, `BroadcastEvent`, selo LIVE e Indexing API.** Momentos-chave pedem vídeo de pelo menos 30 segundos e URL que busca um segundo que não é o início (`?t=30`). A ficha não é um player com esse parâmetro. Capítulos, se um dia existirem, ficam na descrição do YouTube, que o Google já lê. `BroadcastEvent` é livestream. A Indexing API, na doc de vídeo, só serve para livestream. Não há transmissão ao vivo na loja.
- **Inventar contagem de views, nota ou estatística de interação.** A doc recomenda `interactionStatistic` quando o número existe. Número chutado é marcação enganosa.
- **Restringir o vídeo ao Brasil ou ao ES** com `<video:restriction>` ou `regionsAllowed`. Quem pesquisa de outro estado deixa de ver o vídeo. A loja atende a região, mas a ficha não é bloqueada por UF. Omitir a tag significa “pode aparecer em qualquer lugar”, que é o comportamento atual do anúncio.
- **Data de expiração na venda.** O mecanismo de remoção que já funciona é `noindex` mais saída do sitemap, revalidados por `revalidatePublicStock`. Expiração no passado some com o vídeo e ainda assim pode deixar a página como resultado de texto. É fácil gravar a data errada.
- **Marcar vídeo na home, no `/estoque` ou numa landing de marca.** A doc manda não listar vídeo que não é o assunto da página, e uma listagem com vários vídeos do mesmo peso não é watch page. Uma entrada por ficha que realmente incorpora aquele vídeo.
- **Abrir `/api` no `robots.txt` para a miniatura passar.** A miniatura correta já tem caminho público em `/fotos/v1/`. Afrouxar `/api` expõe o resto das rotas.
- **Trocar o sitemap de fotos, o JSON-LD do carro ou o Open Graph da ficha por causa de vídeo.** `og:video` é uma terceira fonte opcional. Só vale no dia em que a URL for a mesma do iframe, e mesmo assim não substitui `VideoObject` nem o sitemap. Até lá, a capa do anúncio continua sendo a imagem de OG.
- **Sitemap de vídeo separado além das tags no sitemap atual.** As duas formas são válidas. As duas ao mesmo tempo repetem URL. O arquivo separado ainda precisaria de outra linha em `sitemap` no `robots.ts` e de outro `revalidatePath`, para um volume que cabe numa entrada extra da ficha.
- **Gerar título ou descrição do vídeo com IA a partir da ficha crua.** A ficha interna tem placa, chassi, RENAVAM e telefone. Isso não vai para modelo nenhum. Se um dia o texto for sugerido, a entrada já entra filtrada pelo sanitizador do JSON-LD, e um humano publica.

## Conflitos vistos em 2026-12-02

Nenhum PR aberto implementa `VideoObject` ou sitemap de vídeo. #586 é `Article` e `HowTo` em guias, noutros arquivos. #588 mexe em `src/lib/seo.ts` (ContactPoint e capa de cidade). A ficha está em #515, #582 e #583. A galeria está em #592. O admin de fotos está em #536. `sitemap.ts`, `robots.ts` e `public-stock-revalidate.ts` não estavam nesses diffs. Um PR de implementação deve nascer em arquivos novos e no `sitemap.ts`, e só tocar a ficha quando esses rascunhos não estiverem editando o mesmo bloco.

## Fontes

- [Video (VideoObject, Clip, BroadcastEvent) structured data](https://developers.google.com/search/docs/appearance/structured-data/video), Google Search Central, atualizado em 2026-09-24. Propriedades obrigatórias, `contentUrl` preferível a `embedUrl`, diretrizes de `Clip` e `SeekToAction`, aviso de ação manual.
- [Video sitemaps and examples](https://developers.google.com/search/docs/crawling-indexing/sitemaps/video-sitemaps), Google Search Central, atualizado em 2026-05-20. Tags obrigatórias, exemplos de YouTube e Vimeo, tags obsoletas, mRSS como alternativa.
- [Video SEO best practices](https://developers.google.com/search/docs/appearance/video), Google Search Central, atualizado em 2025-12-18. Watch page versus página de produto, HTML de embed, miniatura, URLs estáveis, remoção por `noindex`.
- [General structured data guidelines](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), Google Search Central. Marcação tem de descrever conteúdo visível na página.
- Next.js 16.4.3 neste repositório: tipo `Videos` em `node_modules/next/dist/lib/metadata/types/metadata-types.d.ts` e serialização em `node_modules/next/dist/build/webpack/loaders/metadata/resolve-route-data.js`.
- Código atual: `prisma/schema.prisma` (`hasVideo`), `src/components/admin/vehicle-form/sections/PhotosSection.tsx`, `src/lib/seo.ts`, `src/lib/vehicle-seo.ts`, `src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/public-stock-revalidate.ts`, `src/lib/public-photo-url.ts`.
