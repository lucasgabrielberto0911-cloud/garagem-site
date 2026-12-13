# Coleta de Core Web Vitals reais (campo)

Pesquisa apenas. **Não altera visual, textos, layout nem fluxos do site.** Nenhuma implementação neste PR.

Marca nas artes e no site: **Garagem**. Domínio: `suagaragem.net`.

## Resumo

O site já envia telemetria de desempenho para a Vercel (`@vercel/speed-insights` + `@vercel/analytics`) depois do `load`, só em produção, sem passar pelo Pixel da Meta nem pelo GA4. Isso está alinhado com “adiar analytics” e com a política de privacidade.

Isso **não** equivale a Core Web Vitals de campo utilizáveis no dia a dia da loja:

- No plano Hobby, o Speed Insights gratuito mostra só o **Real Experience Score (RES)**. LCP, INP, CLS, FCP, TTFB, rotas “Poor”, seletor do elemento e janela de 28/90 dias exigem **Speed Insights Plus**, que pede plano Pro e custa US$ 10 por projeto/mês.
- A regra da loja **proíbe serviço pago novo**.
- Lighthouse e medições locais no repo já estão documentadas como **laboratório**, não como campo. INP não se prova no Lighthouse.
- Não há painel no `/admin`. Os números oficiais de ranking (CrUX) ficam no Search Console / PageSpeed Insights, fora do painel da loja.

**Decisão recomendada agora:** não instrumentar o site. Ler o que já existe (Search Console + PSI + RES da Vercel, se houver amostra). Só depois, se o Lucas quiser RUM operacional no admin **sem** Plus, um PR próprio de código com `web-vitals` + endpoint first-party, sem PII, sem GA4/Meta, sem mudar o DNA visual.

## Fontes

Consultadas em 2026-12-02:

| Fonte | Uso |
|---|---|
| [web.dev — Web Vitals](https://web.dev/articles/vitals) | LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1; aprovação = p75 nos três, mobile e desktop separados; INP estável desde 2024 (substitui FID). |
| [web.dev — medir no campo](https://web.dev/articles/vitals-field-measurement-best-practices) | `web-vitals` + `sendBeacon`/`fetch keepalive`; **não usar média**; p75 (e opcionalmente p90/p95); adiar o script; APIs `buffered`; não criar long tasks; `visibilitychange`, não `unload`. |
| [web.dev — começar a medir](https://web.dev/articles/vitals-measurement-getting-started) | CrUX (PSI, Search Console, DevTools) para começar; RUM próprio para diagnóstico; 75% das visitas “good”. |
| [web.dev — CrUX vs RUM](https://web.dev/articles/crux-and-rum-differences) | CrUX = Chrome com opt-in, sem iOS; RUM cobre mais browsers; consentimento enviesa RUM; CrUX é o dataset do programa Core Web Vitals / busca. |
| [npm `web-vitals`](https://www.npmjs.com/package/web-vitals) | `onLCP` / `onINP` / `onCLS` (não FID); `id` para upsert; limiares oficiais exportados. |
| [Vercel Speed Insights](https://vercel.com/docs/speed-insights) e [limites e preço](https://vercel.com/docs/speed-insights/limits-and-pricing) | Grátis em todos os planos: RES + 10 mil eventos / 30 dias; Plus = métricas CWV, breakdown Poor, 30 dias, drains; Plus só em Pro/Enterprise. |
| Código do repo | `DeferredMarketing.tsx`, `(site)/layout.tsx`, `privacidade/page.tsx`, `docs/ops.md`, pesquisas de 2026-10. |

Tentativa de ler CrUX via API pública do PageSpeed Insights para `https://www.suagaragem.net/` retornou **429** (cota diária do projeto anônimo). Esta pesquisa **não** baixa fotos de produção nem Storage. Os números de campo oficiais devem ser lidos no Search Console da propriedade e em [PageSpeed Insights](https://pagespeed.web.dev/analysis?url=https://www.suagaragem.net/) no navegador do Lucas.

## O que já está bom e é válido

1. **Coletor oficial da Vercel já está no bundle de produção.** `package.json` declara `@vercel/speed-insights` ^2.0.0 e `@vercel/analytics` ^2.0.1. `DeferredMarketing` importa os dois só quando `NODE_ENV === "production"` e o host não é localhost. Não polui e2e nem o painel local.

2. **Não compete com a primeira pintura.** O chunk só sobe depois de `load` + idle (timeout 6 s) + 1,5 s (ou 4 s sem `requestIdleCallback`). Isso segue a orientação de adiar analytics para não piorar LCP. As APIs de CWV aceitam `buffered: true`, então LCP tardio ainda pode ser recuperado.

3. **Não mistura com anúncio.** GA4 só com aceite de marketing. Pixel da Meta no aceite ou em visita de anúncio. Speed Insights / Analytics da Vercel estão fora desse caminho. A política (`privacidade/page.tsx`, bloco 8) já descreve a telemetria da Vercel como desempenho técnico, sem o texto da conversa.

4. **Cobertura das jornadas que importam.** `(catalog)/layout.tsx` e `(vehicle)/layout.tsx` reexportam o layout de `(site)`, então home, estoque e ficha recebem o mesmo `DeferredMarketing`. São as rotas de LCP/INP que o negócio precisa.

5. **O repo já sabe que laboratório ≠ campo.** `docs/ops.md` (fontconfig / FCP falso em agente Linux), `docs/pesquisas/2026-10-19-seo-modelos-medicao.md` e revisões de Lighthouse repetem: LCP local ~3,5 s não é CrUX; INP não sai do Lighthouse; TBT não substitui INP.

6. **Há um padrão de beacon first-party bem feito para funil.** `/api/funil` exige mesma origem, limita corpo, hasheia IP só no rate limit, não grava URL/UTM/telefone/IP no evento, reusa `AdminAudit`. Qualquer RUM futuro deve copiar essa disciplina — não o destino `AdminAudit`.

7. **Regras de negócio que um coletor não pode quebrar** já estão explícitas: vendido sem preço, cidade só no admin, WhatsApp como CTA com `AddToCart`/`Lead`, sem placa/CPF/telefone/chassi/RENAVAM para IA, sem texto de formulário para Meta/GA4.

## Lacunas

| Lacuna | Detalhe | Impacto |
|---|---|---|
| Hobby ≠ CWV | Speed Insights grátis = só RES. Sem LCP/INP/CLS no dashboard da Vercel. | Não dá para saber se a ficha passa no p75. |
| Teto de eventos | 10 mil eventos / 30 dias no time, depois pausa ≥ 14 dias. Cada visita gera vários eventos (várias métricas). Loja pequena cabe; pico ou preview + produção somados podem pausar a coleta. | Buracos no histórico exatamente quando se publica mudança. |
| Janela curta | Grátis: 24 h e 7 dias. Google usa **28 dias**. | Impossível alinhar o RES da Vercel com o relatório da Search Console. |
| Sem painel na loja | Nada em `/admin`. Elias/Lucas precisam da Vercel ou do Search Console. | Operação fora do fluxo do painel. |
| `/links` sem coletor | Layout próprio, sem `DeferredMarketing`. | Instagram bio não entra no RES. Volume baixo; não é a ficha. |
| Observador de INP atrasado | Script depois de load+1,5 s. Interações no primeiro segundo (menu, busca, WhatsApp) podem ficar de fora do INP da Vercel. `web-vitals` documenta que o observador precisa estar ativo durante a vida da página. | INP otimista demais. |
| CrUX pode estar vazio ou grosso | Origem pequena; CrUX exige popularidade mínima; só Chrome com opt-in; sem iOS. | Search Console pode não ter URL-level; origin-level mistura home+estoque+ficha. |
| Lab no repo sem série de campo | Várias PRs de performance (LQIP, `content-visibility`, WhatsApp preconnect, capa 800 px) abertas sem baseline de campo. | Risco de “otimizar o Lighthouse” e piorar celular real. |
| Consentimento enviesa GA4 | Se no futuro alguém mandar CWV no `gtag`, só entram visitas com aceite. | RUM mais rápido que a realidade (web.dev, CrUX vs RUM). |

## O que vale a pena melhorar

Nada disto entra neste PR. Ordem para quando o Lucas autorizar código ou só operação.

### P0 — Operação, zero código (fazer já)

**O quê.** Tratar Search Console (relatório Core Web Vitals) + PageSpeed Insights (campo 28 dias, origem e URL) como fonte da verdade de ranking. Abrir Speed Insights na Vercel só para ver se o RES está subindo e se a cota de 10 mil eventos não pausou.

**Ganho.** Saber se o site “passa” no critério do Google (p75 dos três vitais) sem mexer no DNA, sem schema, sem deploy, sem serviço pago.

**Risco.** Baixo. CrUX atrasa ~28 dias e pode não ter amostra por URL. Não substitui diagnóstico fino.

**Fontes.** web.dev measuring getting started; web.dev vitals (p75); CrUX vs RUM.

**Como.** No Search Console da propriedade `https://www.suagaragem.net/`: relatório Experiência → Core Web Vitals (celular primeiro). No PSI, olhar o bloco “Descubra o que seus usuários reais estão enfrentando”, não só o Lighthouse. Anotar data, origem vs URL, mobile vs desktop. Não usar o agente para baixar fotos do site.

### P1 — RUM first-party no admin, sem Plus (só com PR próprio + ok do Lucas)

**O quê.** Biblioteca `web-vitals` (LCP, INP, CLS; FCP/TTFB só diagnóstico), `sendBeacon` para `/api/vitals`, persistência própria, painel simples em `/admin/vitals` com **p75 / p90**, % good, amostra, recorte por grupo de rota (`home` / `estoque` / `ficha` / `vender` / `outras`) e por aparelho. Sem URL completa, sem query, sem slug de carro, sem IP, sem UA cru, sem texto de formulário.

**Ganho.** Métricas iguais às do Chrome, em todos os browsers que expõem as APIs, no painel da loja, janela 28 dias, sem US$ 10/mês nem upgrade Pro. Permite validar PRs de foto/LCP com campo, não com Lighthouse de agente.

**Risco.** Médio-alto se mal feito: `schema.prisma` e `package.json` são arquivos compartilhados (ok do Lucas); cada hide de página vira write no Postgres Hobby; endpoint público precisa de origem + rate limit fail-closed (padrão do `/api/funil`); painel novo no `AdminShell` mexe e2e de navegação. Se o coletor for grande ou sincrono, piora INP — exatamente o que se quer medir.

**Por que não o Speed Insights Plus.** Serviço pago novo + plano Pro. Proibido.

**Por que não só o GA4.** GA4 só carrega com marketing consent → amostra enviesada. Evento custom mistura desempenho com o mesmo pipeline de anúncio que **não** deve receber texto de formulário. Painel do GA4 não é o admin da loja.

**Fontes.** web-vitals README; field-measurement-best-practices; limites Speed Insights.

Esboço (futuro — não aplicar agora). Cliente mínimo, sem mudar layout visual:

```ts
import { onCLS, onINP, onLCP } from "web-vitals";

function send(metric: { name: string; value: number; id: string; rating: string; navigationType: string }) {
  const body = JSON.stringify({
    name: metric.name,
    value: metric.value,
    id: metric.id,
    rating: metric.rating,
    navigationType: metric.navigationType,
    routeGroup: classifyPathname(location.pathname), // home | estoque | ficha | …
    device: classifyDevice(window.innerWidth),
  });
  const blob = new Blob([body], { type: "application/json" });
  navigator.sendBeacon?.("/api/vitals", blob) ||
    fetch("/api/vitals", { method: "POST", body: blob, keepalive: true });
}

onCLS(send);
onINP(send);
onLCP(send);
```

Agregação (Postgres, não média):

```sql
SELECT
  "name",
  percentile_cont(0.75) WITHIN GROUP (ORDER BY "value") AS p75,
  percentile_cont(0.90) WITHIN GROUP (ORDER BY "value") AS p90,
  COUNT(*)::int AS samples,
  COUNT(*) FILTER (WHERE "rating" = 'good')::int AS good
FROM "WebVitalSample"
WHERE "createdAt" >= NOW() - INTERVAL '28 days'
GROUP BY 1;
```

Upsert por `metric.id` (valor final da visita). Retenção 90 dias no insert. Rate limit com hash de IP, sem persistir IP. Recusar pathname com `?`, `#`, `/admin`, `/api`. Não enviar para Meta/GA4.

Observador: chunk **pequeno e separado** do `SiteExtras`, ainda assíncrono, mas **antes** do idle de 1,5 s se o objetivo for INP honesto — senão o P1 herda a lacuna atual. Medir tamanho do chunk; teto informal do repo ~220 KiB até `load` (`docs/pesquisas/2026-10-19-seo-modelos-medicao.md`).

### P2 — Fechar buracos do coletor Vercel atual (código mínimo, sem painel)

Só se P1 for recusado e ainda assim quiserem melhorar o RES:

- Não carregar Speed Insights em preview (hoje o pacote dispara em produção **e** preview, segundo a doc da Vercel). Preview come a cota de 10 mil.
- `beforeSend` para ignorar `/admin` se o componente algum dia for para o root layout.
- Não unir Speed Insights no mesmo `Promise.all` que `SiteExtras` (splash, install prompt): um extra lento atrasa o observador de INP.

**Ganho.** Menos pausa de cota; INP um pouco menos cego. **Ainda não entrega LCP/INP/CLS no Hobby.**

**Risco.** Mexer em `DeferredMarketing` afeta primeira pintura se alguém “adiantar” o chunk demais. Precisa medição.

### P3 — Atribuição (`web-vitals/attribution`)

Guardar só o **tipo** do elemento LCP (`IMG`, `H1`), nunca URL de `/api/fotos` (egress) nem seletor com texto de preço. Útil depois que o p75 da ficha estiver ruim de verdade.

**Ganho.** Diagnóstico. **Risco.** Payload maior; vazamento de URL de foto se copiar o exemplo da doc ao pé da letra.

## O que **não** vale a pena — e por quê

| Ideia | Por que não |
|---|---|
| Contratar Speed Insights Plus / subir para Pro só por CWV | Serviço pago novo. Plus não existe no Hobby. |
| Datadog, Sentry Performance, SpeedCurve, Calibre, DebugBear pago | Idem; e mais JS no celular. |
| Mandar LCP/INP/CLS para GA4 ou para o Pixel | Consentimento enviesa; mistura com anúncio; regra de não mandar texto de form para esses canais; GA4 não é o admin. |
| Tratar Lighthouse do CI/agente como Core Web Vitals | `docs/ops.md`: atraso de ~1,2 s é fontconfig Linux, não o site. INP inexistente no lab. Já documentado. |
| Usar média ou “score único” no lugar do p75 | web.dev: média não representa visita nenhuma. RES da Vercel no Hobby é um índice proprietário, não o critério da busca. |
| `reportAllChanges: true` sem upsert | Multiplica beacons, estoura cota Vercel ou o Postgres, distorce contagem. |
| Gravar URL completa, UTM, `fbclid`, slug do carro, IP, UA | LGPD; cardinality inútil; funil da loja já evitou isso. |
| `revalidatePath("/estoque/[id]", "page")` ou rota pública `force-dynamic` “para o painel de vitals” | Anti-padrão do repo; o coletor é POST, o admin que seja dinâmico. |
| Implementar RUM neste ciclo, com o DNA do site congelado | Pedido explícito do Lucas: pesquisa só. Schema/nav/e2e sem ok. |
| Duplicar Speed Insights **e** RUM próprio ao mesmo tempo no primeiro PR de código | Dois beacons, duas verdades. Se houver first-party, o Speed Insights pode ficar só como RES ou sair num PR seguinte, medido. |
| Experimentos A/B de performance no cliente | web.dev: bloquear render até o grupo do experimento piora LCP. |
| Usar a intake API antiga `vitals.vercel-analytics.com/v1/vitals` | Depreciada; exemplos ainda citam FID/`getLCP`. |

## Plano de implementação (quando houver PR de código)

Escopo de um único PR, área `infra` (coleta) + `admin` (painel). Não misturar com ficha/estoque.

1. Confirmar no Search Console se já há p75 de origem (P0). Se a origem já “passa” nos três vitais no celular, o RUM próprio é diagnóstico, não emergência.
2. Ok do Lucas para `schema.prisma`, `package.json` (`web-vitals`) e item no `AdminShell`.
3. Tabela só com métrica, valor, rating, `metricId`, `navigationType`, `routeGroup`, `device`, `connection` (`unknown`/`4g`/…), timestamps. RLS + `REVOKE` anon/authenticated. Rollback `DROP TABLE`. `scripts/check-migrations-prod.sql`.
4. `POST /api/vitals`: mesma origem obrigatória, corpo ≤ 1 KiB, rate limit fail-closed, upsert, prune 90 dias. 204 vazio.
5. Cliente: três métricas estáveis; classificar rota no servidor de novo; pular localhost e `/admin`.
6. `/admin/vitals`: 7 e 28 dias; cartões LCP/INP/CLS com p75 e % good; aviso se amostra &lt; ~50 (p75 instável); FCP/TTFB em secundário; **nunca** média como número principal; tokens `asphalt` / `cream` / `brand` (vermelho, sem dourado).
7. Privacidade: uma frase no bloco 8 — medição first-party de desempenho, sem dado pessoal, retenção 90 dias, sem aceite de marketing.
8. Testes: parser (rejeita PII/path admin/query), agregação p75 em fixture, e2e de navegação do admin. Sem download de foto.
9. Não marcar `preview` até o coletor estar medido em preview **uma** vez, de propósito, para validar o POST — e então tirar preview da cota se Speed Insights continuar ligado.

## Relação com PRs abertos

Nenhum dos drafts #577 e #582–#595 implementa RUM de CWV. Há PRs de **velocidade de página** (#582 `content-visibility`, #584 preconnect WhatsApp, #585 LQIP, #592 capa 800 px) que **precisam** de campo para não serem avaliados só no Lighthouse. Este documento não conflita com eles: não mexe nos mesmos arquivos.

PRs de admin (#536 wizard, #535 preview, #589 login, #577 painel WPF) também não cobrem `/admin/vitals`.

## Conclusão

O que existe hoje é um coletor Vercel **adiado e limpo**, válido como telemetria técnica, insuficiente como Core Web Vitals no Hobby e invisível no admin. O caminho de qualidade sem pagar e sem mudar o site agora é **ler CrUX (Search Console / PSI)**. O caminho de qualidade depois, se a loja quiser o número no painel, é **RUM first-party com `web-vitals`**, não Plus, não GA4, não laboratório.
