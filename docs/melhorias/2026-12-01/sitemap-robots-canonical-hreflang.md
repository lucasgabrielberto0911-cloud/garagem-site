# Auditoria: sitemap, robots, canonical, hreflang e sitemap de imagens

**Data:** 2026-12-01 (redação em 2026-12-02)  
**Tipo:** só pesquisa. Nenhum código do site foi alterado.  
**Marca nas artes/site:** Garagem. Domínio: `www.suagaragem.net`.  
**Método:** leitura do código em `main`, cópias locais (`e2e/public-samples.json`, `docs/pesquisas/2026-11-09-ordem-kicks-storage-blob.md`, testes) e documentação atual do Google / Next.js. **Não** houve GET/HEAD/download de fotos de produção, Storage, `/fotos`, `/api/fotos` nem `/api/catalog-jpg`.

PRs abertos conferidos (#577, #582–#595 e demais): nenhum mexe em `src/app/sitemap.ts`, `src/app/robots.ts` nem no contrato de canonical/hreflang. Há SEO em #588 (ContactPoint/OG de cidade) e #586 (JSON-LD Article/HowTo); qualquer implementação futura desta frente deve continuar fora desses arquivos.

---

## Resumo executivo

O esqueleto técnico está **alinhado às práticas atuais** do Google: sitemap na raiz em HTTPS `www`, `robots.txt` com `Sitemap:` absoluto, canonical autorreferente nas páginas públicas, `html lang="pt-BR"`, vendido fora do sitemap com `noindex, follow`, 404 sem canonical extra, apex e subdomínios redirecionando para o canônico.

A **lacuna real de qualidade** não é “falta de hreflang” nem “falta de sitemap de imagens”. O sitemap **já emite** `images` no formato que o Next transforma em `image:image` / `image:loc`. O problema é **o que entra nesse campo**: URLs de Storage legado são reescritas para `/fotos/v1/1280-contain-q78/...` **sem** o segmento `blob/`. Essa rota responde **410** de propósito (bloqueio de egress). Anunciar 410 no sitemap pede ao Googlebot que gaste crawl em recurso morto e contradiz a própria política de fotos.

Não vale inventar `hreflang` num site de um só idioma. Não vale mexer em visual, textos, layout ou fluxos.

---

## 1. O que já está bom e é válido

### 1.1 Sitemap de páginas

| Sinal | Onde | Por que é válido |
| --- | --- | --- |
| Arquivo na raiz, UTF-8 via App Router | `src/app/sitemap.ts` | Google recomenda sitemap na raiz para cobrir o host inteiro. |
| URLs absolutas `https://www.suagaragem.net/...` | `absoluteUrl()` + `site.url` | O Google rastreia exatamente o `loc` listado. |
| `revalidate = 300` + tag de estoque | `sitemap.ts`, `revalidatePublicStock()` | `lastmod` e o conjunto de fichas acompanham o painel sem regravar todas as fichas. |
| Vendidos / históricos fora | `loadPublicSitemapVehicles` + e2e `seo-fichas.spec.ts` | Sitemap é sinal fraco de canônico: só entra o que se quer nos resultados. |
| Landings `/marca/` e `/modelo/` só com estoque disponível | `stockLandingLinks` filtrado por `disponivel` | Páginas vazias são `noindex`; não entram no sitemap. |
| Rotas estáticas de apoio | `/`, `/estoque`, `/vender`, `/troca`, `/cidades`, `/seminovos/*`, guias, `/links` | Cobertura bate com as `page.tsx` públicas que devem indexar. |
| `/favoritos` e `/offline` fora | metadata `noIndex` / `index: false` | Página pessoal (localStorage) e PWA offline não são destino de busca. |
| `/admin` fora | `robots` + layout admin | Painel não é conteúdo público. |

O Next.js, com `images: string[]`, gera o namespace `xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"` e um `image:image` por URL. Isso **é** o sitemap de imagens atual (não um arquivo separado). Fonte: [Next.js — sitemap `images`](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap).

`changeFrequency` e `priority` estão preenchidos. O Google declara que esses campos **não** são usados de forma confiável; deixá-los como estão não prejudica. Não há ganho em “tunar” números.

### 1.2 robots.txt

`src/app/robots.ts`:

- `User-agent: *` com `Allow: /` e `Disallow: /admin`, `/api`, `/atalho`.
- **Não** bloqueia `/estoque`, fichas, `/fotos`, `/marca`, `/modelo`, `/seminovos`.
- `Sitemap: https://www.suagaragem.net/sitemap.xml` (absoluto; o Google não infere www/http sozinho).
- Exceções **só** para crawlers Meta: `/api/meta/catalog.csv$` (âncora `$` = prefixo mais específico) e `/api/catalog-jpg/`.
- `Google-Extended` e `Applebot-Extended` estão na lista de IA (treino), **não** são o Googlebot de busca. Bloqueá-los não esconde o site da Pesquisa Google.

Isso segue o modelo atual: robots para o que **nunca** deve ser rastreado; `noindex` para o que o usuário ainda abre (vendido, 404, favoritos). Fonte: [robots.txt](https://developers.google.com/search/docs/crawling-indexing/robots/intro), [criar robots.txt](https://developers.google.com/crawling/docs/robots-txt/create-robots-txt).

### 1.3 Canonical

- `metadataBase` = `https://www.suagaragem.net` (`src/app/layout.tsx`).
- Páginas públicas usam `buildPageMetadata` / `buildVehicleFichaMetadata` com `alternates.canonical` **relativo** (`pageCanonicalPath`), resolvido para absoluto pelo App Router.
- Canonical da ficha = `vehiclePath()` (`/estoque/{slug-com-id}`), o mesmo `loc` do sitemap.
- `/estoque` com filtros no cliente continua canônico `/estoque` (sem URL indexável por query).
- Apex `suagaragem.net` e subdomínios `vendidos.` / `vender.` / `links.` → 301 para `www` (`next.config.mjs`, `vercel.json`).
- Anúncios aposentados em `RETIRED_*` → 301 `/estoque`.
- Slug com maiúsculas em landings → redirect para minúsculas (`canonicalSlugRedirect`).
- 404 raiz: só `title` + `description`, **sem** `buildPageMetadata({ noIndex })` — o App Router já emite `noindex` no 404; segundo meta quebraria o e2e. Fonte interna: `docs/ANTI-PATTERNS.md`.
- Link morto de ficha: sem canonical (`e2e/link-antigo-vendido.spec.ts`).
- Vendido: `noindex, follow` **e** canonical próprio. O Google recomenda não usar `noindex` *no lugar* de canonical para deduplicar duas URLs vivas; aqui o anúncio saiu da busca de propósito. O canonical próprio evita que um slug antigo “puxe” um disponível. Coerente com AGENTS.md.

Fontes: [consolidar URLs duplicadas](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [canonicalização](https://developers.google.com/search/docs/crawling-indexing/canonicalization).

### 1.4 Idioma (sem hreflang)

- `<html lang="pt-BR">` no layout raiz.
- Open Graph `locale: pt_BR`.
- JSON-LD de veículo com `inLanguage: "pt-BR"`.
- Não há `hreflang` no HTML nem no sitemap (`alternates.languages` do Next não é usado).

Isso está **correto**. O Google usa `hreflang` só quando existem **versões** do mesmo conteúdo em outro idioma/região. Com um único mercado (pt-BR / ES), `lang` basta. `x-default` existe para seletor de idioma ou fallback entre variantes — não para repetir a mesma URL. Fontes: [versões localizadas](https://developers.google.com/search/docs/specialty/international/localized-versions), [x-default](https://developers.google.com/search/blog/2023/05/x-default).

### 1.5 Fotos públicas vs Storage (contrato já no código)

- Origem legado fixa no código: `PHOTO_STORAGE_ORIGIN = https://vesmqhyxautgtvgccweo.supabase.co` (`src/lib/public-photo-url.ts`).
- `publicPhotoSrc` reescreve Storage conhecido para `/fotos/v1/{variante}/{chave}`; origem diferente vira placeholder.
- `servePublicPhoto` (`src/lib/public-photo-http.ts`): se o upstream **não** é Blob público da loja, responde **410** + `Cache-Control: no-store`, **sem** fetch ao Storage (exceção estreita: foto do fundador em `SiteSettings`, só variante `original`).
- Fontes que o servidor pode buscar: Blob (`PHOTO_BLOB_ORIGIN`) e R2 (`isPublicPhotoSource`).
- Catálogo Meta (`catalog-feed.ts`) **já** omite URL que não passa em `isPublicPhotoSource`. O sitemap de imagens **ainda não** usa o mesmo critério — essa é a assimetria.

Nenhum HEAD/GET foi feito nesta auditoria contra esses hosts.

---

## 2. Lacunas (código atual)

### 2.1 Sitemap de imagens anuncia proxy 410

Em `src/app/sitemap.ts`:

```ts
vehicle.photos.map((photo) =>
  photo.url ? absoluteUrl(publicVehiclePhotoSrc(photo.url)) : "",
)
```

`publicVehiclePhotoSrc` em URL `…supabase.co/storage/v1/object/public/veiculos/{arquivo}` vira:

`https://www.suagaragem.net/fotos/v1/1280-contain-q78/{arquivo}`

Sem `blob/` no caminho, `publicPhotoUpstream` devolve o Storage e `servePublicPhoto` devolve **410**.

O Google pede `image:loc` **rastreável**. CDN em outro host é permitido se o host estiver verificado no Search Console. URL 410 **não** é rastreável. Fontes: [image sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps) (atualizado 2025-12-10), [Image SEO](https://developers.google.com/search/docs/appearance/google-images) (2026-03-02).

O mesmo mapeamento aparece no JSON-LD (`vehicleJsonLd` em `src/lib/seo.ts`) e no Open Graph da ficha (`vehicleAbsolutePhotoUrl`). Fora do escopo visual desta frente, mas o sinal para o Google Images / rich results **também** aponta para 410 quando a foto no banco ainda é Storage.

### 2.2 Inventário legado (só cópias locais)

Não foi consultado o banco de produção. Evidências locais:

| Fonte local | O que mostra |
| --- | --- |
| `docs/pesquisas/2026-11-09-ordem-kicks-storage-blob.md` | SELECT de metadados (pesquisa anterior): 361 fotos / 44 veículos; **128** no Blob; **233** ainda no Storage, em 32 veículos; 16 fotos de anúncios **disponíveis** (Haval H6, Fazer 250, Ka+). Retrato do fundador também no Storage. Lista longa de URLs `vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/…` (galeria, não documentos). |
| `e2e/public-samples.json` | Três fixtures de e2e com capa **e** `-card` no mesmo host/prefixo Storage (Civic, Duster, HR-V). IDs e nomes são de amostra de teste, não inventário vivo. |
| Testes (`public-photo.test.ts`, `seo.test.ts`, etc.) | Usam o mesmo origin como contrato, sem bytes de produção. |

Padrão das URLs antigas (não baixar):

```
https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/object/public/veiculos/{timestamp}-{uuid}.webp|.jpg
https://vesmqhyxautgtvgccweo.supabase.co/storage/v1/render/image/public/veiculos/{chave}?width=…   (recorte)
```

`/fotos` no site **não** é o Storage: é o proxy. 410 no proxy é o comportamento desejado para legado. O erro é **listar** esse proxy no sitemap.

### 2.3 Critério “quem entra no sitemap” vs helper público

`PUBLIC_SITEMAP_VEHICLE_WHERE` (`src/lib/public-stock.ts`) = `status: "disponivel"` + `historical: false`. Usado em catálogo e landings.

`loadPublicSitemapVehicles` lista `disponivel` **e** `reservado`. O comentário no arquivo trata reservado como indexável. A ficha reservada **não** leva `noindex` em `buildVehicleFichaMetadata` (só vendido / aguardando entrega).

Isso não é bug óbvio: reservado ainda tem ficha pública. É **deriva de contrato**: o helper chamado “sitemap” não é o que o sitemap usa. Vale alinhar o comentário/helper numa implementação futura, sem mudar DNA da ficha.

### 2.4 `/api` bloqueado × imagens

Googlebot **não** pode pedir `/api/catalog-jpg/…` nem `/api/fotos/…` (Disallow `/api`). Se o sitemap (ou JSON-LD) apontasse essas rotas, o Image Search não indexaria. Hoje o sitemap aponta `/fotos/…` (permitido) ou a URL crua do Blob/R2 (outro host). Manter `/api/*` fora de `image:loc` é obrigatório.

### 2.5 XML sem escape no gerador do Next

O loader de sitemap do Next interpola `loc` e `image:loc` **sem** escape XML. URLs com `&` (query) quebrariam o XML. As fotos públicas válidas (Blob/R2) já recusam query/hash. Não é incidente atual; qualquer filtro futuro deve **recusar** `& < > ' "`.

### 2.6 Search Console / hosts de CDN

Image sitemap em host diferente do site exige verificação do host no Search Console (`*.public.blob.vercel-storage.com` e `pub-….r2.dev` ou domínio `fotos.` se existir `R2_PUBLIC_URL`). Isto é **ops**, não código, e não foi verificado aqui (sem acesso a GSC nesta tarefa).

---

## 3. O que vale a pena melhorar

Uma linha de implementação por item. **Não executar agora.** Sem mudança de visual, copy, layout ou fluxo.

### P1 — Filtrar `image:loc` do sitemap (e, num PR seguinte, JSON-LD/OG da mesma regra)

| | |
| --- | --- |
| **Ganho esperado** | Googlebot deixa de receber centenas de `image:loc` 410. Imagens que já estão no Blob/R2 passam a ser o único conjunto anunciado — o mesmo critério do CSV da Meta. Melhora crawl budget e reduz “URL discovered / crawled - currently not indexed” / erro de sitemap de imagem no GSC. |
| **Risco** | Fichas **só** com Storage legado ficam no sitemap **sem** bloco de imagens (a URL da ficha continua). Google Images pode deixar de tentar indexar capa morta — o que já é o caso na prática (410). Não muda HTML da galeria. |
| **Arquivos previstos** | `src/lib/sitemap-vehicle-images.ts` (novo), teste unitário, `src/app/sitemap.ts` (só a montagem de `images`). JSON-LD/OG em PR próprio por sobreposição com #588. |
| **Fontes** | Image sitemaps; Image SEO; crawl budget ([404/410](https://developers.google.com/crawling/docs/crawl-budget)); `servePublicPhoto` 410. |

Esboço (não aplicado):

```ts
// Só Blob/R2, ou /fotos/v1/{variante}/blob/... cujo upstream passa em isPublicPhotoSource.
// Storage, /fotos sem blob, placeholder e /api/* → omitir.
export function sitemapVehicleImageUrls(photos: { url?: string | null }[]): string[] {
  // deduplicar; teto 1000 (limite Google por <url>); recusar XML inseguro
}
```

No sitemap: `...(images.length ? { images } : {})` para não emitir `image:image` vazio.

Cobertura de teste mínima: Blob entra; R2 entra; `…supabase.co/storage/v1/object/public/veiculos/…` sai; `/fotos/v1/original/{chave}` sem `blob/` sai; `/api/catalog-jpg/…` sai; placeholder sai.

### P2 — Alinhar `PUBLIC_SITEMAP_VEHICLE_WHERE` ao `where` real (ou o inverso)

| | |
| --- | --- |
| **Ganho** | Evita o próximo agente “corrigir” o sitemap para só `disponivel` sem perceber que reservado é indexável de propósito. |
| **Risco** | Se alguém **tirar** reservado do sitemap sem `noindex` na ficha, o Google continua achando o anúncio por link interno — só some o sinal de sitemap. Decisão de produto: reservado deve aparecer na Pesquisa? |
| **Fontes** | Sitemap = URLs que se quer nos resultados. |

Recomendação de pesquisa: **manter reservado no sitemap** enquanto a ficha for indexável; renomear/documentar o helper para não mentir.

### P2 — Verificar no Search Console os hosts Blob e R2

| | |
| --- | --- |
| **Ganho** | Relatórios de erro de crawl nas fotos de CDN; o Google aceita `image:loc` fora do domínio do site se o host estiver verificado. |
| **Risco** | Zero de código. Trabalho manual do Lucas. |
| **Fontes** | Image sitemaps (CDN + verificação). |

### P3 — Teste de regressão de contrato (sem e2e de rede em produção)

Unitário: o XML lógico (array do `sitemap()` mockando Prisma) não contém `supabase.co` nem `/fotos/v1/` sem `/blob/`.  
E2e local já pede `/sitemap.xml`; pode assertar ausência de `vesmqhyxautgtvgccweo` **depois** do P1, no banco seed.

Não criar job que HEAD em produção (egress / AGENTS.md).

---

## 4. O que **não** vale a pena — e por quê

| Ideia | Por que não |
| --- | --- |
| **hreflang `pt-BR` + `x-default` na mesma URL** | Não há versão alternativa. Anotação reflexiva não ajuda a Pesquisa e vira manutenção falsa. Google: hreflang é para *localized versions*. |
| **Sitemap de imagens separado** (`/sitemap-images.xml`) | Equivalente para o Google ao campo `images` no sitemap atual. Dois arquivos = dois deploys e ignore-build. Corrigir o `image:loc` no arquivo que já existe. |
| **`image:title` / `caption` / `geo_location` / `license`** | Depreciados desde 2022; sem efeito de indexação após 2022-08-06. Alt na página e JSON-LD importam; tags extras no XML não. [Spring cleaning](https://developers.google.com/search/blog/2022/05/spring-cleaning-sitemap-extensions). |
| **Tunar `priority` / `changefreq`** | Google não usa de forma confiável. Ruído em diff. |
| **`generateSitemaps()` (partir em 50k URLs)** | Estoque da loja está ordens de magnitude abaixo do limite 50 000 URLs / 50 MB. |
| **Listar `/api/catalog-jpg` ou `/api/fotos` no sitemap** | `Disallow: /api`. Googlebot não baixa. |
| **Voltar a servir Storage via `/fotos` para “completar” o sitemap** | Estoura Cached Egress (já estourou 6,3/5 GB). 410 é a política correta até republicar no Blob/R2. |
| **Baixar o bucket ou o site para “conferir” 410** | Proibido (AGENTS.md). Cópia local e código bastam para o diagnóstico. |
| **Bloquear `/fotos` no robots** | Proxy das fotos **vivas** (`…/blob/…`) precisa ser rastreável se um dia o HTML/sitemap usar o mesmo host do site. |
| **Bloquear `/estoque`** | Anti-pattern documentado. |
| **Canonical no `not-found.tsx` / segundo `noindex`** | Quebra o 404 do App Router e o e2e. |
| **hreflang nas landings de cidade** (`/seminovos/linhares` vs `/seminovos/aracruz`) | Não são traduções: são páginas de **área atendida**, conteúdo distinto. Canonical próprio já existe. hreflang misturaria regiões como se fossem o mesmo documento. |
| **Mudar visual da galeria, textos, layout, fluxos, depoimentos, CTA** | Fora do pedido. DNA do site permanece. |
| **`force-dynamic` no sitemap** | ISR 300 s + `revalidatePublicStock` já cobre Hobby. |
| **Incluir vendidos no sitemap “para histórico”** | Contradiz `noindex` e AGENTS.md. |

---

## 5. Plano de implementação (quando o Lucas autorizar código)

1. Branch `cursor/seo-sitemap-imagens-rastreaveis` (PR **só** desse tema).
2. Helper puro + testes (P1). Sem UI.
3. `sitemap.ts` passa a usar o helper; páginas e fotos iguais.
4. `npm test` (pelo menos o arquivo novo + `robots.test.ts`) e `npm run lint` / `tsc`.
5. **Não** marcar `preview` até o teste final. Sem `[preview]` em commit intermediário.
6. PR seguinte, se ainda fizer sentido: a mesma função em JSON-LD/OG — esperar #588 mergear para não conflitar `src/lib/seo.ts`.
7. Ops: verificar Blob e R2 no Search Console; republicar fotos ainda no Storage (trabalho de mídia, não deste PR).

Nada disso foi feito neste PR.

---

## 6. Como validar no futuro (sem produção)

- Unitário: matriz Blob / R2 / Storage / `/fotos` 410 / `/api` / placeholder.
- E2e local (`E2E_TEST=1`, seed): `GET /sitemap.xml` → 200; `loc` das fichas disponíveis; **nenhum** `supabase.co`; vendido ausente (já existe).
- `GET /robots.txt`: `Sitemap: https://www.suagaragem.net/sitemap.xml`; `/estoque` permitido; `/api` bloqueado.
- View-source local: um `rel="canonical"` por página pública; 404 sem canonical; `lang="pt-BR"`; **zero** `hreflang`.
- Nunca `curl`/`wget` em `www.suagaragem.net/fotos`, Storage ou R2 de produção.

---

## 7. Fontes

1. [Image sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps) — Google Search Central, atualizado 2025-12-10.  
2. [Image SEO best practices](https://developers.google.com/search/docs/appearance/google-images) — 2026-03-02.  
3. [Spring cleaning: sitemap extension tags](https://developers.google.com/search/blog/2022/05/spring-cleaning-sitemap-extensions) — 2022-05-06.  
4. [Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).  
5. [Consolidate duplicate URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls).  
6. [Canonicalization](https://developers.google.com/search/docs/crawling-indexing/canonicalization).  
7. [Localized versions / hreflang](https://developers.google.com/search/docs/specialty/international/localized-versions).  
8. [How x-default can help you](https://developers.google.com/search/blog/2023/05/x-default) — 2023-05-08.  
9. [robots.txt introduction](https://developers.google.com/search/docs/crawling-indexing/robots/intro).  
10. [Create a robots.txt](https://developers.google.com/crawling/docs/robots-txt/create-robots-txt).  
11. [Crawl budget](https://developers.google.com/crawling/docs/crawl-budget) — 404/410 vs robots.  
12. [Next.js MetadataRoute.Sitemap `images`](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap).  
13. Código: `src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/public-photo-url.ts`, `src/lib/public-photo-http.ts`, `src/lib/public-photo-source.ts`, `src/lib/seo.ts`, `src/lib/vehicle-seo.ts`, `src/lib/public-stock.ts`, `src/app/layout.tsx`.  
14. Cópia local de URLs Storage: `docs/pesquisas/2026-11-09-ordem-kicks-storage-blob.md`, `e2e/public-samples.json`.
