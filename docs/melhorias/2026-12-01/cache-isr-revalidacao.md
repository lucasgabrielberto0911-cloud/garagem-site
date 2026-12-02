# Cache, ISR e revalidação sob demanda (estoque, ficha, vendido)

**Data:** 2026-12-01 (pesquisa; revisão em 2026-12-02)
**Área:** `infra` (com efeito em `ficha`, `estoque`, `admin`)
**Escopo deste documento:** pesquisa. Não altera visual, textos, layout nem fluxos do site.
**PRs abertos conferidos:** #577, #582–#595 e os mais novos no momento da leitura. Nenhum cobre a estratégia de cache/ISR. `scripts/agentes-conflitos.sh` não apontou sobreposição nesta frente.

A marca visível continua **Garagem**. `suagaragem.net` é só o domínio.

---

## Resumo executivo

O DNA de cache do site já está certo para o plano Hobby da Vercel: HTML público com ISR de 1 h, dados de estoque em `unstable_cache` com a tag `vehicles-public`, e invalidação **por slug** depois do painel — nunca `revalidatePath("/estoque/[id]", "page")` numa edição de um carro (ADR 0001).

O que falta não é “simplificar o cache”. São três lacunas de **correção e prova**:

1. A ficha e as listagens principais atualizam na hora **se** o painel chama `revalidatePublicStock()`. Isso está no código, mas **não há teste que aqueça o ISR, edite no admin e leia a ficha de novo**. Os testes atuais só lêem o fonte.
2. O Data Cache (tag) e o Full Route Cache (HTML ISR) são camadas distintas. Expirar a tag **não** regrava sozinha `/marca/honda`, `/modelo/...` nem `/seminovos/[cidade]`. Essas páginas podem ficar até 1 h com HTML velho depois de uma venda ou troca de preço.
3. O cron de reservas (`src/app/api/cron/reservas/route.ts`) **duplica** a invalidação e não passa pelo helper: não revalida `/vendidos` e não herda melhorias futuras do helper.

Não vale a pena, neste site, baixar o TTL global, tornar a ficha `force-dynamic`, adotar Cache Components (`"use cache"`) agora, nem usar `revalidateTag(..., "max")` no estoque (isso serviria preço/status velhos em stale-while-revalidate).

---

## Como o cache funciona hoje (o que já está bom)

Há **três camadas**. Confundi-las é o erro mais comum.

| Camada | Onde | TTL típico | Como cai |
|---|---|---|---|
| Data Cache | `unstable_cache` em `src/lib/vehicles.ts` (e landings, chat, sitemap) | 3600 s, tag `VEHICLES_PUBLIC_CACHE_TAG` (`vehicles-public`) | Server Action: `updateTag`. Route Handler: `revalidateTag(tag, { expire: 0 })` |
| Full Route Cache (ISR) | `export const revalidate = 3600` nas páginas públicas | 3600 s (sitemap 300 s) | `revalidatePath("/caminho/concreto")` |
| CDN | `/api/estoque` (`s-maxage=120`), feed Meta (`s-maxage=900`), fotos | próprio | **não** é ISR; o helper **não** revalida o CSV da Meta de propósito |

O helper único é `revalidatePublicStock()` / `revalidatePublicStockMany()` / `revalidateAllPublicFichas()` em `src/lib/public-stock-revalidate.ts`.

Numa edição de um veículo o helper:

1. Expira dados do painel (`expireAdminData()`, tag `admin-data`, `expire: 0`).
2. Expira a tag pública **na hora** (`updateTag` em Server Action; `revalidateTag(..., { expire: 0 })` em Route Handler). Não usa o perfil `"max"`.
3. Marca HTML de `/`, `/estoque`, `/vendidos`, `/sitemap.xml`, `/api/estoque`.
4. Marca **só** o path canônico da ficha (`vehiclePath()`), e o slug antigo se marca/modelo/ano mudaram.

Isso bate com a documentação atual do Next.js 16:

- `updateTag` só em Server Action; o próximo request **espera** dado fresco (read-your-own-writes). [updateTag](https://nextjs.org/docs/app/api-reference/functions/updateTag)
- Fora de Server Action, `{ expire: 0 }` no `revalidateTag` para **não** servir stale. [revalidateTag](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)
- `revalidateTag(..., "max")` é stale-while-revalidate e é o “recomendado” genérico da Vercel para catálogo que tolera atraso. **Aqui não tolera:** vendido sem preço, preço à vista, `noindex` da ficha vendida. [Revalidating](https://nextjs.org/docs/app/getting-started/revalidating)
- `revalidatePath` invalida **aquele** path; a regeneração ocorre na **próxima visita**, não no clique do admin. Padrão `[id]` + `type: "page"` revalida **todas** as fichas. [revalidatePath](https://nextjs.org/docs/app/api-reference/functions/revalidatePath) · [ISR](https://nextjs.org/docs/app/guides/incremental-static-regeneration)

A ficha (`src/app/(vehicle)/estoque/[id]/page.tsx`) declara `revalidate = 3600` e `dynamicParams = true`. O detalhe público passa por `loadVehicleDetailCached` (`vehicle-detail-v7`) com a tag. Inclui **vendido** de propósito, para a ficha não virar 404 depois da venda (título `(vendido)`, `noindex, follow`, sem preço). Isso é regra de negócio, não detalhe de cache.

Mutações do painel que já chamam o helper (amostra conferida no fonte):

- criar / salvar / excluir / preço / status / destaque em `src/app/admin/veiculos/actions.ts`
- lote de status (`revalidatePublicStockMany`)
- reserva / preço / alguns documentos em `commercial-actions.ts`
- selos/ops visíveis ao público em `ops-actions.ts` e `verified-actions.ts`
- venda em `src/app/admin/vendas/actions.ts` e `src/app/api/admin/vehicles/[id]/sell/route.ts` (este último com `"route-handler"`)
- backfill de miniaturas: `revalidateAllPublicFichas()` — único lugar permitido para o catch-all de fichas (`scripts/check-footguns.sh`)

Guardas de qualidade que já existem e devem permanecer:

- ADR 0001 (`docs/decisions/0001-revalidate-estoque-por-slug.md`)
- testes de leitura de fonte em `src/lib/public-stock-revalidate.test.ts` (TTL 3600, `updateTag` vs `revalidateTag`, ops internas sem derrubar cache público, depoimentos com `updateTag(TESTIMONIALS_CACHE_TAG)`)
- feed Meta fora do ISR (`docs/decisions/0006-feed-meta-cdn.md`, `s-maxage=900`) — a Meta puxa de hora em hora; reescrever o CSV a cada save gastaria Function à toa
- Functions em `gru1` junto do Postgres `sa-east-1` (`docs/ops.md`)

Comentário desatualizado (não muda comportamento): `getVehicleByParam` diz “cacheia 60s”; o `cache()` do React só deduplica **no request**. O TTL real do detalhe é 3600 s via `unstable_cache`.

---

## O que tem lacuna

### L1 — Duas camadas: tag ≠ HTML ISR

`updateTag("vehicles-public")` expira o Data Cache. Páginas que **não** receberam `revalidatePath` continuam servindo o HTML ISR até 3600 s.

Hoje o helper **não** marca:

- `/marca/{slug}` e `/modelo/{slug}` do carro editado (nem as URLs antigas se a marca mudou)
- `/modelos` (índice gerado do estoque real)
- `/seminovos` (vitrine com `getFeaturedVehicles`)
- `/seminovos/{cidade}` (conjunto **fechado** de cidades atendidas em `SERVICE_CITIES` — região comercial, não a cidade do veículo)

A landing `src/app/(catalog)/marca/[slug]/page.tsx` só faz `revalidate = 3600` e lê dados tagueados. Sem path, um Honda vendido pode continuar na grade de `/marca/honda` por até 1 h, mesmo com a ficha já correta.

Isso é exatamente o que a doc do `revalidatePath` descreve: invalidar `/blog` não atualiza outra página que usa a mesma tag. [revalidatePath — relação com tags](https://nextjs.org/docs/app/api-reference/functions/revalidatePath)

### L2 — Cron de reservas fora do helper

`src/app/api/cron/reservas/route.ts` (Route Handler) faz a coisa certa na tag (`revalidateTag(..., { expire: 0 })`), mas a lista de paths é outra:

`/`, `/estoque`, `/sitemap.xml`, `/api/estoque`, `/admin/veiculos` + slug da ficha.

Não marca `/vendidos`. Não marca landings. Qualquer evolução do helper não chega no cron. O painel, no mesmo fluxo (`releaseExpiredReservations` em `commercial-actions.ts`), **já** usa `revalidatePublicStockMany`.

Quando a reserva expira, o carro volta a “disponível”: a ficha e o estoque precisam acompanhar o helper, não uma lista paralela.

### L3 — Prova de que a ficha atualiza depois do admin

`src/lib/public-stock-revalidate.test.ts` garante o **contrato no fonte**, não o comportamento no Next.

Não existe hoje:

- teste unitário da **lista de paths** (o helper mistura Next + Prisma; os paths não estão extraídos);
- e2e que (1) visite a ficha **antes** do save (gera ISR com preço antigo), (2) salve no admin, (3) visite de novo e veja o preço novo **sem** esperar 3600 s.

Sem o passo (1), um MISS de cache depois do save passa mesmo se `revalidatePath` nunca rodou. Por isso o e2e de edição (`e2e/admin-veiculo-edicao.spec.ts`) não prova ISR: ele confere o Prisma, não o HTML público.

O spec `e2e/estoque-carga-infinita.spec.ts` documenta o contrário: veículos criados só no banco **não** entram no HTML gerado no build. Isso é ISR funcionando — e é o motivo de um teste de revalidação precisar passar pelo **save do admin**, não por `prisma.vehicle.update` isolado.

### L4 — `/api/estoque` na CDN

A listagem inicial vive no HTML ISR de `/estoque` (revalidada). A rolagem infinita vem de `/api/estoque` com `Cache-Control: public, s-maxage=120, stale-while-revalidate=300`. O helper chama `revalidatePath("/api/estoque")`, que no App Router invalida o cache de rota do Next; **não é garantia** de purge imediato da CDN da Vercel para um Route Handler com `s-maxage`. [CDN / Data Cache](https://vercel.com/docs/runtime-cache/data-cache)

Efeito: quem já está no estoque e pede a página 2 pode ver um card por até ~2 min (e SWR até 5 min) depois de uma venda. A primeira dobra, a ficha canônica e o WhatsApp da ficha não passam por essa API.

### L5 — Superfícies “de graça” que o Hobby não deve reescrever todas

- Cards de “mesma faixa de preço” em **outras** fichas: o pool está no Data Cache tagueado, mas o HTML da ficha B só cai no TTL ou se alguém revalidar o slug de B. Um Uno vendido pode aparecer como similar no Civic por até 1 h.
- `loadRelatedCached` e o chat (`src/lib/chat-stock-cache.ts`, TTL 600 s, **mesma tag**): a tag resolve o chat; as outras fichas ISR não.

Isso é o custo explícito do ADR 0001. Não é bug de ficha A; é consistência cruzada.

### L6 — `/vendidos` vs “veículo vendido”

A página `/vendidos` hoje é grade de entregas Instagram (`src/data/vendidos-insta.json`), ISR 3600. O helper revalida esse path a cada edição de carro. É barato e inofensivo; o HTML **não** depende do Prisma.

`src/lib/sold-showcase.ts` tem cache tagueado (`sold-vehicles-showcase-v1` + `VEHICLES_PUBLIC_CACHE_TAG`), mas **não há import** em página pública no momento da pesquisa — só testes. A regra de negócio “vendido = sem preço / noindex” vive na **ficha** e nos cards, não nessa página.

### L7 — `revalidatePublicStockMany` sem contexto de Route Handler

A função sempre usa o default `"server-action"` (`updateTag`). Hoje só é chamada de Server Actions. Se o cron passar a usá-la sem ganhar o parâmetro `context`, `updateTag` **lança** em Route Handler. Qualquer unificação precisa do mesmo segundo argumento que a venda por API já usa.

---

## O que vale a pena melhorar

Prioridade = impacto no cliente (preço / vendido / SEO) × esforço × risco no Hobby. Ganho esperado é qualitativo; não há medição de “segundos até a ficha nova” em produção neste relatório.

### P1 — E2E de ficha depois do admin (prova do contrato)

| | |
|---|---|
| **Ganho** | Única forma de afirmar que a ficha “atualiza rápido”. Falha se alguém tirar o `revalidatePublicStock` do save ou voltar o catch-all. |
| **Risco** | Baixo se o spec criar veículo próprio, aquecer **só a ficha**, salvar preço, reler a ficha. Evitar aquecer `/estoque` no mesmo spec (contamina ISR da listagem — já documentado em `estoque-carga-infinita`). Rodar **um** viewport. Fixture de foto local (`stubPageFotos` / `placeholder-car.png`). Banco `E2E_TEST=1` local. |
| **Não muda DNA** | Nenhuma tela nova. Só teste. |
| **Fontes** | [ISR on-demand](https://nextjs.org/docs/app/guides/incremental-static-regeneration) · `e2e/README.md` · `docs/TESTES.md` |

Esboço do critério (não implementar neste PR):

```ts
// 1) Aquece ISR com preço antigo (GET da ficha pública).
await page.goto(vehiclePath(vehicle));
await expect(page.locator(".ficha-price")).toHaveText(/R\$\s*58\.900/);

// 2) Save real no admin (dispara revalidatePublicStock).
// 3) Relê a ficha sem reload forçado de “disable cache”.
await page.goto(vehiclePath(vehicle));
await expect(page.locator(".ficha-price")).toHaveText(/R\$\s*64\.800/);
await expect(page.locator(".ficha-price")).not.toHaveText(/58\.900/);
```

Complemento unitário: extrair `collectPublicStockRevalidatePaths()` (lista pura, sem `next/cache`) e testar slug antigo, marca/modelo, hubs, e a **ausência** de `/estoque/[id]`.

### P1 — Cron de reservas passar pelo helper

| | |
|---|---|
| **Ganho** | Uma lista de paths. Reserva expirada volta a aparecer no estoque e na ficha com a mesma semântica do painel. |
| **Risco** | Baixo. É Route Handler: `revalidatePublicStockMany(ids, "route-handler")`. Manter `revalidatePath("/admin/veiculos")` se o helper não cobrir admin. |
| **Fontes** | [revalidateTag `{ expire: 0 }` fora de Server Action](https://nextjs.org/docs/app/api-reference/functions/revalidateTag) |

### P2 — `revalidatePath` das landings **daquele** carro (conjunto fechado)

| | |
|---|---|
| **Ganho** | `/marca/honda` e `/modelo/honda-civic` acompanham venda/preço na próxima visita, sem reescrever todas as fichas. `/modelos` e `/seminovos` (vitrine) idem. Cidades atendidas: 13 paths fechados em `SERVICE_CITIES` — válido porque a vitrine de `/seminovos/[cidade]` usa estoque real; **não** é a cidade do veículo (essa continua só no admin). |
| **Risco** | Médio-baixo. `revalidatePath` **não** regenera na hora; só marca stale. O custo é a Function na **próxima** visita de cada path. 1 ficha + 2 landings + hubs + 13 cidades ≪ N fichas. Incluir `previous` quando a marca muda, senão `/marca/honda` fica com o carro que agora é Fiat. |
| **Não fazer** | `revalidatePath("/marca/[slug]", "page")` em **toda** edição. Isso é o anti-padrão do ADR 0001 aplicado às landings. Catch-all de marca/modelo só em `revalidateAllPublicFichas` (backfill de thumb, HTML de card em massa). |
| **Fontes** | ADR 0001 · [revalidatePath literal vs padrão](https://nextjs.org/docs/app/api-reference/functions/revalidatePath) · Vercel ISR Hobby (regeneração por visita) [quickstart ISR](https://vercel.com/docs/incremental-static-regeneration/quickstart) |

Esboço (quando houver PR de código, separado):

```ts
revalidatePath(vehiclePath(vehicle));
const marca = vehicleBrandLandingPath(vehicle); // ex. /marca/honda
const modelo = vehicleModelLandingPath(vehicle); // ex. /modelo/honda-civic
if (marca) revalidatePath(marca);
if (modelo) revalidatePath(modelo);
```

Hoje só existe `vehicleModelLandingPath`. A de marca seria simétrica em `stock-landings.ts` — mudança de helper, não de UI.

### P2 — Documentar as duas camadas nos guias de área

| | |
|---|---|
| **Ganho** | IAs param de achar que `updateTag` sozinho atualiza `/marca/...`. ADR 0001 hoje não cita landings nem cron. |
| **Risco** | Nenhum no runtime. Arquivos: `docs/decisions/0001-...`, `docs/areas/ficha.md`, `estoque.md`, `infra.md`, `GLOSSARIO.md`, comentário de 60 s em `getVehicleByParam`. |
| **Fontes** | este arquivo · docs oficiais ligadas acima |

### P3 — CDN de `/api/estoque`

| | |
|---|---|
| **Ganho** | Rolagem infinita um pouco menos velha depois de vender. |
| **Risco** | Mexer em `Cache-Control` aumenta hit no Postgres se baixar `s-maxage` demais. Tag de CDN da Vercel (`Cache-Tag` / purge) é caminho mais preciso, mas é infra extra e precisa de conferência no Hobby. |
| **Sugestão** | Só depois do P1 (medir se alguém reclama de card fantasma na página 2). A primeira dobra já está coberta pelo ISR de `/estoque`. |

### P3 — `revalidatePublicStockMany(..., context)`

Necessário se o P1 do cron for feito. Sem isso, não unificar.

---

## O que **não** vale a pena (e por quê)

| Ideia | Por que recusar |
|---|---|
| `revalidatePath("/estoque/[id]", "page")` em toda edição | Regrava **todas** as fichas. Proibido no ADR 0001, no `AGENTS.md` e no `check-footguns.sh`. No Hobby cada regeneração é visita × Function. |
| `export const dynamic = "force-dynamic"` na ficha ou no estoque | Mata ISR. Cada view bate no banco. Hobby + `gru1` aguentam o painel, não o catálogo público sem cache. |
| TTL 60 s (ou menos) em todas as páginas | “Atualiza sozinho” sem o painel, mas piora TTFB e multiplica ISR. A regra do repo é TTL longo **porque** o painel invalida. |
| `revalidateTag("vehicles-public", "max")` no estoque | A doc do Next 16 recomenda `"max"` para catálogo que tolera atraso. Aqui atraso = preço de vendido na ficha, Offer no JSON-LD, indexação. Manter `updateTag` / `{ expire: 0 }`. |
| Migrar agora para Cache Components (`"use cache"`, `cacheTag`, `cacheLife`) | Next 16 já está no `package.json` (`16.4.3`), mas o site não usa `cacheComponents`. Migrar muda o modelo de render (DNA de dados), exige medição de LCP/INP e não resolve sozinho o Hobby. PR próprio, só com ok do Lucas. [Runtime Cache](https://vercel.com/docs/runtime-cache) |
| Religar `next/image` Optimization | Cota Hobby já estourou (`docs/ops.md`). 402 = estoque sem foto. Fora desta frente. |
| Endpoint público `/api/revalidate?secret=` | Superfície nova, segredo, e o painel **já** invalida na Server Action. Webhook só faria sentido se o banco mudasse por fora do Next. |
| Serviço pago de cache (Redis, KV, Fastly) | Proibido criar serviço pago novo neste pedido. O Data Cache da Vercel já é a camada certa. |
| Revalidar **todas** as fichas quando o preço de A muda (para similares) | Qualidade cruzada perfeita, custo linear no catálogo. O similar abaixo da dobra na ficha B pode esperar o TTL. Não trocar isso por “ dynamism”. |
| Revalidar `/cidades` a cada carro | A página é diretório institucional, sem grade de estoque. |
| Invalidar o CSV da Meta no save | Cache CDN 15 min + fetch horário da Meta. ADR 0006. |
| Teste e2e que dá `prisma.vehicle.update` e espera a ficha mudar | **Não prova revalidação.** Só o save (ou a API de venda) dispara o helper. |
| Baixar fotos de produção para “ver o cache” | Egress proibido. Fixture local. |
| Mudar textos, layout, galeria, depoimentos, 404, pixel, formulários | Fora da frente e do pedido do Lucas. |

---

## Plano de implementação (quando houver PR de código, um tema por PR)

Ordem que preserva o DNA e a cota Hobby. **Este PR de pesquisa não executa nenhum passo.**

### PR A — prova + cron (recomendado primeiro)

1. E2E `ficha-revalidacao-admin` com aquecimento da ficha, save de preço, releitura; skip se não for banco local `E2E_TEST=1`; um viewport; `stubPageFotos`.
2. Cron chama `revalidatePublicStockMany(ids, "route-handler")`.
3. `revalidatePublicStockMany` ganha `context`.
4. Teste de fonte: cron não chama `revalidateTag` solto; e2e novo no mapa `docs/TESTES.md`.

Critério de pronto: o e2e falha se o save deixar de chamar o helper.

### PR B — landings do veículo alterado

1. Helper de paths puros + testes (slug antigo, Honda→Fiat, sem catch-all).
2. Helper público passa a marcar marca/modelo daquele carro, `/modelos`, `/seminovos`, e o conjunto fechado `/seminovos/{slug}`.
3. `revalidateAllPublicFichas` pode ganhar catch-all de `/marca/[slug]` e `/modelo/[slug]` **só** no backfill.
4. Atualizar ADR 0001 e guias de área.

Critério de pronto: unitário da lista de paths + os testes de fonte atuais ainda verdes. Sem mudança de CSS/copy.

### PR C — só se a rolagem infinita mostrar vendido

Investigar `Cache-Tag` / purge da CDN em `/api/estoque` sem cair `s-maxage` para 0. Medir no preview (`[preview]` só no teste final).

Não misturar A+B+C com ficha visual, SEO JSON-LD ou painel WPF (#577).

---

## Fontes

### Código e decisões deste repo

- `src/lib/public-stock-revalidate.ts` — helper, contextos, catch-all
- `src/lib/public-stock-revalidate.test.ts` — contrato no fonte
- `src/lib/vehicles.ts` — `VEHICLES_PUBLIC_CACHE_TAG`, `PUBLIC_CACHE` 3600, `loadVehicleDetailCached`
- `src/app/(vehicle)/estoque/[id]/page.tsx` — ISR da ficha, `dynamicParams`
- `src/app/api/cron/reservas/route.ts` — duplicação
- `src/app/api/estoque/route.ts` — CDN 120 s
- `src/app/api/admin/vehicles/[id]/sell/route.ts` — `route-handler`
- `scripts/check-footguns.sh` — uma chamada catch-all permitida
- `docs/decisions/0001-revalidate-estoque-por-slug.md`
- `docs/decisions/0006-feed-meta-cdn.md`
- `docs/ANTI-PATTERNS.md`, `docs/areas/ficha.md`, `estoque.md`, `infra.md`, `AGENTS.md` (Hobby, `updateTag` só em Server Action)

### Next.js 16 e Vercel (consultados para este relatório)

- [updateTag](https://nextjs.org/docs/app/api-reference/functions/updateTag) — expire imediato; só Server Action; read-your-own-writes
- [revalidateTag](https://nextjs.org/docs/app/api-reference/functions/revalidateTag) — `"max"` = SWR; `{ expire: 0 }` quando não pode servir stale; segundo argumento obrigatório no Next 16
- [Revalidating (getting started)](https://nextjs.org/docs/app/getting-started/revalidating)
- [revalidatePath](https://nextjs.org/docs/app/api-reference/functions/revalidatePath) — path literal vs padrão dinâmico; regeneração na próxima visita
- [Incremental Static Regeneration](https://nextjs.org/docs/app/guides/incremental-static-regeneration)
- [Upgrade to version 16 — revalidateTag](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [Vercel ISR quickstart](https://vercel.com/docs/incremental-static-regeneration/quickstart)
- [Vercel Data Cache](https://vercel.com/docs/runtime-cache/data-cache)
- [Vercel Runtime Cache (`cacheTag` / `cacheLife`)](https://vercel.com/docs/runtime-cache)
- [Vercel CDN purge](https://vercel.com/docs/caching/cdn-cache/purge)

---

## Fora desta frente (não misturar)

- Visual da ficha, galeria `cover`/blur, bloco “Encontre seu próximo seminovo”, formulário “Não encontrou o modelo?”, depoimentos, 404, pixel/GA4, financiamento “em até 60x”.
- Cidade do veículo no público.
- PRs abertos de estoque/ficha/leads/SEO (#582–#595) e o painel WPF (#577).
