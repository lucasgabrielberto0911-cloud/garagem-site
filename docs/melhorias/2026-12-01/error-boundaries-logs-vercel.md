# Error boundaries, páginas de erro, logs estruturados e alertas (Vercel Hobby)

Data: 2026-12-01 (revisado 2026-12-02). Frente: **infra / observabilidade**.  
Escopo deste PR: **somente pesquisa**. Não altera visual, textos, layout, fluxos nem o DNA do site. Nenhuma implementação neste repositório além deste arquivo.

Loja: Garagem (domínio suagaragem.net). Stack: Next.js 16.4 App Router, Prisma, Supabase, Vercel Hobby (`gru1`).  
PRs abertos conferidos para não duplicar: #577, #582–#595 e demais drafts. Nenhum cobre `error.tsx`, `global-error.tsx`, `instrumentation.ts` ou logger. Este tema **não conflita** com estoque/ficha/leads/SEO desses PRs, desde que um PR futuro de implementação **não unifique UI** nem mexa em `globals.css`, home, ficha ou rotas já ocupadas.

---

## Resumo

O site **já tem** malha de erro do App Router (grupos `catalog`, `site`, `vehicle`, `admin` + `global-error`) e **404 personalizada** com testes. Isso é válido e deve ser preservado.

A lacuna real não é a tela: é **observabilidade**. Falhas de Server Component, Route Handler e Server Action não passam por um `onRequestError`. Os `console.error` são texto livre, sem `digest`, sem JSON pesquisável no Runtime Logs da Vercel, e muitos `catch` engolem o erro (o visitante vê fallback; o log não vira alerta). O plano Hobby **já** classifica `console.error` como `level:error`, retém ~1 h de logs e envia e-mail de **falha de deploy** e, se ligado, **anomalia de erros 5xx**. Não falta Sentry: falta usar o que a Vercel já grava, com linha JSON + `digest` + redação LGPD.

Um PR futuro de implementação deve ser **invisível para o visitante**: logger + `instrumentation.ts` + troca de `console.error` em `catch` internos. **Não** redesenhar `error.tsx`, **não** mudar copy, **não** mostrar código de referência na tela, **não** criar endpoint novo, **não** serviço pago.

---

## 1. O que já está bom e é válido

### 1.1 Error boundaries do App Router

| Arquivo | Papel | Por que manter |
|---|---|---|
| `src/app/(catalog)/error.tsx` | Home / estoque | Fallback em português, `reset`, link ao início, tokens `brand` / `cream`, sem vazar `error.message` na UI |
| `src/app/(site)/error.tsx` | Institucional, vender, FAQ etc. | Mesma intenção + WhatsApp (`trackingLabel="erro"`) + estoque; filete `bg-brand-gradient` só como detalhe |
| `src/app/(vehicle)/error.tsx` | Ficha | Reexporta o de catálogo — um DNA só na ficha |
| `src/app/admin/error.tsx` | Painel | Copy própria (“desta tela”, dashboard); classes do `btn` do admin (o CSS do painel **não** varre `components/site`) |
| `src/app/global-error.tsx` | Quebra do root layout | `html`/`body` próprios (exigência do Next); fundo asphalt `#0D0D0F`, vermelho `#E8181C`, cream; estilos inline porque o CSS global **não entra** |

Isso segue o modelo oficial: `error.js` envolve o segmento e os filhos; **não** envolve o `layout.js` do mesmo segmento; falha no root layout cai em `global-error.js`. Em produção o Next **redige** a mensagem do Server Component e deixa só `digest` no cliente.

Fontes: [error.js](https://nextjs.org/docs/app/api-reference/file-conventions/error), [Error Handling](https://nextjs.org/docs/app/getting-started/error-handling).

### 1.2 404 personalizada (não mexer)

- `src/app/not-found.tsx`: metadata só com `title`/`description` (sem `noIndex` / `buildPageMetadata` — o App Router já manda `noindex`; ver `docs/ANTI-PATTERNS.md`).
- Envolve `NotFoundContent` no `SiteLayout` para header/footer únicos.
- `(site)/not-found.tsx` reutiliza o conteúdo sem duplicar layout.
- Ficha: `src/app/(vehicle)/estoque/[id]/not-found.tsx`.
- Admin: `src/app/admin/not-found.tsx`.
- Testes: `src/lib/not-found.test.ts`, `e2e/pagina-404.spec.ts`.

Pedido explícito do Lucas: a 404 personalizada **fica**. Qualquer PR de erro que altere essa tela está fora de escopo.

### 1.3 Degradação parcial (estoque/home não “morrem” no banco)

`safeQuery` em `src/lib/vehicles.ts` captura falha de consulta, registra `console.error` e devolve fallback em vez de derrubar a página. A intenção é correta: um Prisma instável não deve virar tela vermelha na home. `SiteErrorNotice` existe para aviso discreto (hoje o componente não tem uso no `src/` além da definição). **Não remover depoimentos** nem trocar esse fallback por um throw global.

### 1.4 Logs e alertas que a Vercel Hobby já entrega

- Runtime Logs em **todos** os planos, inclusive Hobby. `console.error` → `stderr` → `level:error` (filtrável). `console.warn` em function não streaming também entra como error no painel. Fonte: [Runtime Logs](https://vercel.com/docs/runtime-logs).
- Busca em texto livre no **message** e no **requestPath**; filtro `level:error`, host, rota, 5xx, environment. CLI: `vercel logs --environment production --query 'level:error' --since 1h`. Fonte: [debug production errors](https://vercel.com/docs/observability/debug-production-errors).
- Prisma em produção já loga `error` (`src/lib/prisma.ts`).
- `next.config.mjs` usa `compiler.removeConsole` **excluindo** `error`, `warn` e `info`. Ou seja: `console.log` some no build; os níveis que a Vercel classifica **permanecem**. Qualquer logger futuro **precisa** usar `console.error` / `warn` / `info`, nunca só `console.log`.
- Chat já emite objeto estruturado sem texto do visitante: `logChatTurn` em `src/lib/chat-metrics.ts` (`console.info("[chat] turn", { ms, model, … })`). Padrão a copiar: **nunca** logar mensagem, telefone, placa, CPF.
- Redação LGPD já existe e é testada: `redactPurchaseText` em `src/lib/admin-ai/redact.ts` (placa, CPF, telefone, chassi, e-mail, RENAVAM via dígitos longos). Reusar; não inventar regex paralela.
- Notificações nativas (Settings → My Notifications), **sem custo extra**:
  - **Deployment Failures** — e-mail/web ao criador do deploy (ligado por padrão).
  - **Error Anomalies** — taxa alta de invocações 5xx.
  - Domínio / certificado / usage (críticos não dá para desligar os dois canais).
  Fonte: [Notifications](https://vercel.com/docs/notifications).
- `@vercel/analytics` e `@vercel/speed-insights` já estão no projeto. São vitals/analytics, **não** substituto de log de exceção.

### 1.5 O que o Next já garante em produção

Erro de Server Component chega no `error.tsx` como mensagem genérica + `digest`. O stack e o texto original ficam no servidor. Por isso **mostrar `error.message` na UI pública não ajuda** o Lucas e, em desenvolvimento, poderia vazar detalhe de Prisma. A UI atual **não mostra** a mensagem — está certo.

Fonte: [error.js — `error.digest`](https://nextjs.org/docs/app/api-reference/file-conventions/error).

---

## 2. Lacunas (o problema de verdade)

### 2.1 Não há `onRequestError`

Não existe `src/instrumentation.ts` nem `instrumentation.js` na raiz. Desde o Next 15 o hook `onRequestError` é o ponto único para falha de:

| Onde quebra | `onRequestError` | `error.tsx` | `global-error.tsx` |
|---|---|---|---|
| Render de Server Component | sim (`routeType: render`) | sim | só se não houver `error` mais perto |
| `route.ts` | sim (`route`) | não (o cliente recebe 500 HTTP) | não |
| Server Action | sim (`action`) | pode borbulhar | idem |
| `proxy.ts` (ex-middleware) | sim (`proxy`) | não | não |
| Root layout | sim | não | sim |
| Client render | **não** | sim | último recurso |
| `onClick` / `setTimeout` / promise | **não** | **não** | **não** |

Hoje um 500 em `/api/estoque` ou numa action **não** gera linha correlacionável com o `digest` que o Next atribui no RSC. O log do Next no servidor existe, mas some no meio de `console.error("[algo]", error)` sem campos.

Fontes: [instrumentation.js — onRequestError](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation), [Catch: onRequestError](https://catch.dev/blog/nextjs-onrequesterror).

### 2.2 `console.error` não é log estruturado

Dezenas de rotas e libs usam `console.error("[prefixo]", error)` (admin actions, upload, chat, sitemap, storage…). Efeitos:

1. A busca do Runtime Logs é full-text no **message**. Prefixo solto + `Error` serializado não tem `event`, `digest`, `routeType`, `requestId` (`x-vercel-id`).
2. Objeto `Error` no segundo argumento **não** é JSON estável; a Vercel guarda uma linha por `console.*`. Fonte: [Runtime Logs — uma linha por write](https://vercel.com/docs/runtime-logs).
3. `catch` que **não relança** nunca dispara `onRequestError`. Exemplos de alta alavancagem: `safeQuery` (`vehicles.ts`), `site-settings.ts`, `catalog-feed-http.ts`, `lead-notify.ts`, `supabase.ts`. O site “funciona” com fallback; o Lucas não vê pico de erro no filtro 5xx porque a HTTP pode ser 200.

### 2.3 `digest` existe mas ninguém junta os lados

Os `error.tsx` fazem `console.error("[catalog]", error)` **no browser**. Isso não entra no Runtime Logs. Em produção a mensagem é genérica; o `digest` está no objeto e **não é logado no servidor de forma explícita** pelo app. Se um cliente mandar print, não há como colar o código no painel da Vercel e achar a linha (e a retenção Hobby é **1 hora**).

Fonte retenção: [Runtime Logs — Limits](https://vercel.com/docs/runtime-logs) (Hobby: 1 h; Pro: 1 dia; Observability Plus: 30 dias — **pago, fora de escopo**).

### 2.4 Grupo `links` sem `error.tsx` próprio

`src/app/links/` tem layout mínimo (bio). Não há `src/app/error.tsx` na raiz. Uma exceção na página de links sobe até o default do Next ou `global-error` se o layout raiz quebrar. Não é buraco de marca no happy path; é cobertura incompleta. **Não** justifica redesenhar a bio. Um `error.tsx` raiz no futuro deveria **copiar o visual já usado** no grupo, não criar um terceiro layout.

### 2.5 Risco LGPD nos logs atuais

`safeQuery` guarda `error.message` (Prisma) no meta da consulta. Se isso um dia for pintado na UI, vaza detalhe interno. Nos `console.error` de storage/leads, um `Error` pode carregar path, SQL ou payload. **Não** há redação no caminho de log. A regra do projeto: nunca mandar placa, CPF, telefone, chassi ou RENAVAM para IA; o mesmo vale para **log** que a Vercel indexa (Hobby 1 h ainda é dado pessoal em trânsito).

### 2.6 Alertas: o que o Hobby **não** é

- Log Drains: **Pro/Enterprise**. Fonte: [Logs](https://vercel.com/docs/observability/logs).
- Monitors custom (`rule.json`, limiar “>20 × 5xx em 5 min”): documentação de [Alerts](https://vercel.com/docs/alerts/configure-alerts) — não tratar como incluso no Hobby.
- Retenção > 1 h exige upgrade. Não “resolver” com drain HTTP para um SaaS novo.

O alerta útil **já incluso**: e-mail de deploy quebrado + (se habilitado) Error Anomalies de 5xx + olhar Logs `level:error` na hora do incidente.

---

## 3. O que vale a pena melhorar

Prioridade = impacto operacional × esforço, **sem mudar o que o visitante vê**. Ganho esperado e risco são para um PR **futuro**, não para este.

### P0 — `onRequestError` + linha JSON no stderr

| | |
|---|---|
| **O quê** | `src/instrumentation.ts` exportando `onRequestError`. Uma linha `JSON.stringify` via `console.error`, campos: `event: "server.request_error"`, `ts`, `level`, `digest`, `name`, `code` (Prisma), `message` redigida, `stack` truncada, `path` **sem query string**, `method`, `routePath`, `routeType`, `requestId` só de `x-vercel-id`. Redigir com `redactPurchaseText`. Omitir `cookie`, `authorization`, IP. |
| **Ganho** | Todo 500 de RSC/route/action/proxy vira evento pesquisável (`digest:…` no campo message). Correlaciona com o hash que o Next já manda ao cliente. Alimenta o filtro `level:error` e, em rajada de 5xx, o alerta nativo de anomalia. Route handlers passam a ter telemetria que o `error.tsx` **nunca** vê. |
| **Risco** | Baixo se o hook só logar (sem fetch). Se o logger lançar, o Next ainda reportou o erro original — capturar internamente. Não importar Prisma/`site.ts` no arquivo de instrumentation (cold start). `await` de import dinâmico do logger, como a doc pede para trabalho async. |
| **Visual** | Zero. |
| **Fontes** | [instrumentation onRequestError](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation), [Estiaje: logs Next em produção](https://estiaje.mx/en/blog/nextjs-logging), [Runtime Logs](https://vercel.com/docs/runtime-logs). |

Esboço (não aplicar neste PR):

```ts
// src/instrumentation.ts — futuro
export async function onRequestError(error, request, context) {
  const { logRequestError } = await import("./lib/server-log");
  logRequestError(error, request, context);
}
```

```ts
// ideia do payload (stderr = level error na Vercel)
console.error(JSON.stringify({
  ts: new Date().toISOString(),
  level: "error",
  event: "server.request_error",
  digest,
  routeType: context.routeType,
  routePath: context.routePath,
  path: pathnameSemQuery,
  method: request.method,
  requestId: headers["x-vercel-id"],
  vercelEnv: process.env.VERCEL_ENV,
  name, code, message: redactPurchaseText(message),
}));
```

### P1 — Logger único nos `catch` que hoje engolem o erro

| | |
|---|---|
| **O quê** | `logServerError(event, error, { label })` nos pontos que **não relançam**: `safeQuery` / `generateStaticParams` em `vehicles.ts`, `site-settings.ts`, `catalog-feed-http.ts`, `lead-notify.ts` (sem o body do lead), falhas de storage em `supabase.ts` (sem path de documento). Manter o fallback e a mensagem **exata** de hoje para a UI. |
| **Ganho** | Home 200 com banco caído deixa de ser invisível. Feed Meta CSV vazio deixa rastilho `event: "meta.catalog_csv"`. Webhook de lead falho não some. |
| **Risco** | Médio se o PR também **alterar** o texto que `attachQueryError` guarda (`error.message` cru do Prisma). Melhorar redação da meta é qualidade, mas pode afetar aviso se `SiteErrorNotice` for ligado depois. No primeiro PR de código: **só o log**, mesma string de fallback. Não tocar `src/app/(catalog)/page.tsx` enquanto o #582 estiver aberto. |
| **Fontes** | mesma tabela onRequestError vs catch; [Runtime Logs — 5xx vs log line](https://vercel.com/docs/runtime-logs). |

### P1 — Disciplina de alerta no Hobby (ops, sem código)

| | |
|---|---|
| **O quê** | Checklist no `docs/ops.md` (PR de docs/ops, não de UI): confirmar e-mail de Deployment Failures; ligar Error Anomalies se estiver off; no incidente, `Logs` → `level:error` + colar `digest` na busca, dentro de 1 h. Comando: `vercel logs runtime --environment production --query 'level:error' --since 1h`. |
| **Ganho** | Deploy quebrado e rajada de 5xx já acordam o Lucas **sem** Sentry. |
| **Risco** | Nenhum de produto. Anomalia demais se o catálogo Meta falhar em loop — aí o P1 de logger ajuda a ver o `event`, não a desligar o alerta. |
| **Fontes** | [Notifications](https://vercel.com/docs/notifications), [CLI logs](https://vercel.com/docs/functions/troubleshooting). |

### P2 — `src/app/error.tsx` para `/links` (só se um dia a bio quebrar)

| | |
|---|---|
| **O quê** | Boundary na raiz **reutilizando o mesmo bloco visual já usado** em `(site)/error.tsx` (copy idêntica, mesmos botões). Sem “código de referência”, sem layout novo. |
| **Ganho** | `/links` deixa de cair no default inglês/genérico do Next. |
| **Risco** | Qualquer diferença de copy/espaçamento vira mudança de DNA. Só vale se o arquivo **for um reexport** do componente já existente, sem polir. Hoje o volume de `/links` é baixo. |
| **Fontes** | [error.js — hierarquia](https://nextjs.org/docs/app/api-reference/file-conventions/error). |

### P2 — Next 16: aceitar `retry` além de `reset` (sem mudar botão)

Os tipos atuais (`ErrorInfo` / `GlobalErrorComponent` em `next/dist/client/components`) expõem `reset` **e** `retry`. A UI hoje só usa `reset`. Um PR mínimo pode tipar os dois e chamar o que existir, **mesmo rótulo** “Tentar novamente”. Zero mudança visual.

Fonte: tipos Next 16.4 (`error-boundary.d.ts`, `builtin/global-error.d.ts`).

---

## 4. O que **não** vale a pena (e por quê)

| Ideia | Por que recusar |
|---|---|
| Sentry, Better Stack, Axiom, Datadog, Logtail | Serviço pago novo. Proibido neste pedido. O Hobby já guarda stderr. |
| Observability Plus / Log Drain | Pago (Plus ou Pro). Retenção 1 h é limite do plano, não bug do site. |
| Monitor custom `rule.json` / Vercel Alerts avançado | Docs de Alerts não são o plano atual; Error Anomalies nativo cobre o caso 5xx. |
| Endpoint `POST /api/client-error` + `sendBeacon` | Function extra no Hobby (~100 deploys/dia já apertado; invocação por visitante); superfície de abuso; risco de mandar `error.message` de cliente (formulário). `error.tsx` **não** pega `onClick` de qualquer forma. |
| `instrumentation-client.ts` com `window.onerror` | JS extra em **todas** as páginas (LCP). O log iria só ao DevTools do visitante, não à Vercel, a menos que exista o endpoint acima. |
| Unificar as quatro telas de erro num componente novo, mostrar digest, WhatsApp no catálogo, etc. | Muda visual/texto/fluxo. Pedido do Lucas: DNA intacto. O catálogo hoje **não** tem WhatsApp na tela de erro; o `(site)` tem. Manter a diferença. |
| Redesenhar 404, `SiteErrorNotice`, `global-error` | 404 está testada em e2e. `global-error` precisa de hex inline (sem Tailwind). Mexer é regressão fácil de hidratação/header duplicado. |
| Mandar erro ao Pixel / GA4 | Explicitamente proibido (texto de formulário e, por extensão, payload de erro). |
| Relançar todos os `catch` para “aparecer no onRequestError” | Derrubaria home/estoque no lugar do fallback. Pior para o cliente. Logar **dentro** do catch. |
| `console.log` JSON | Removido pelo `removeConsole` no build. |
| Logar headers, cookie, query string, body de lead, path de documento | LGPD. Query em `/admin/promissorias?cpf=` é o exemplo clássico. |
| Cron que lê a API de logs e manda e-mail | Token de conta, Function a mais, exemplo oficial usa SMTP próprio (serviço novo). |
| `force-dynamic` em rota de erro | Não existe “rota de erro”; `error.tsx` é Client Component. |
| Mostrar `error.message` ou stack na UI pública | Em prod é genérico; em preview vaza Prisma. A tela atual já omite — manter. |
| Teste e2e que força throw na página | Sem rota de debug, polui o app. O precedente do repo para 404 é teste de **fonte** (`not-found.test.ts`) + e2e da página real. Erro 500 não tem URL estável. |

---

## 5. Plano de implementação (quando o Lucas autorizar código)

Um único PR, área `infra`, branch `cursor/error-boundaries-logs-*`. **Sem** label `preview` até o logger estar coberto por teste. **Sem** unificar UI.

1. `src/lib/server-log.ts` + `src/lib/server-log.test.ts`: redação (reuso de `redactPurchaseText`), strip de query, omissão de headers, `logRequestError` / `logServerError`, assertiva de que o stderr é **uma** string JSON e que placa/CPF/telefone/chassi não saem.
2. `src/instrumentation.ts` com `onRequestError` (import dinâmico).
3. Trocar `console.error` **só** nos `catch` listados no P1, **sem** mudar strings de UI.
4. Parágrafo curto em `docs/ops.md`: como filtrar `level:error`, como buscar `digest`, retenção 1 h, notificações nativas. Sem tutorial de upgrade de plano.
5. Não editar `error.tsx` / `global-error.tsx` / `not-found.tsx` nesse PR.
6. Validação: `npm test` (arquivo novo), `npm run lint`, `npx tsc --noEmit`. Não precisa e2e (nenhuma tela pública muda). Build pode falhar só por `DATABASE_URL` no agente.

Conflitos a evitar no dia da implementação: não abrir o mesmo arquivo que PRs de ficha/estoque/home (`page.tsx`, `globals.css`). `vehicles.ts` é compartilhado — se houver PR nele, esperar ou limitar o diff ao `safeQuery`.

---

## 6. Fontes

Documentação normativa (2025–2026):

1. [Next.js — error.js](https://nextjs.org/docs/app/api-reference/file-conventions/error)
2. [Next.js — Error Handling](https://nextjs.org/docs/app/getting-started/error-handling)
3. [Next.js — instrumentation.js / onRequestError](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation)
4. [Vercel — Runtime Logs](https://vercel.com/docs/runtime-logs) (nível stderr, retenção Hobby 1 h, 256 linhas/request)
5. [Vercel — Logs (visão geral)](https://vercel.com/docs/observability/logs) (drains fora do Hobby)
6. [Vercel — Debug production errors](https://vercel.com/docs/observability/debug-production-errors)
7. [Vercel — Notifications](https://vercel.com/docs/notifications) (Deployment Failures, Error Anomalies)
8. [Vercel — Configure alerts](https://vercel.com/docs/alerts/configure-alerts) (monitors custom; não assumir no Hobby)
9. [Catch — onRequestError vs error.tsx](https://catch.dev/blog/nextjs-onrequesterror)
10. [Estiaje — Next.js logging in production](https://estiaje.mx/en/blog/nextjs-logging)

Código interno citado: `src/app/(catalog)/error.tsx`, `src/app/(site)/error.tsx`, `src/app/(vehicle)/error.tsx`, `src/app/admin/error.tsx`, `src/app/global-error.tsx`, `src/app/not-found.tsx`, `src/lib/not-found.test.ts`, `e2e/pagina-404.spec.ts`, `src/lib/vehicles.ts` (`safeQuery`), `src/lib/chat-metrics.ts`, `src/lib/admin-ai/redact.ts`, `src/lib/prisma.ts`, `next.config.mjs` (`removeConsole`).

---

## 7. Conclusão

A malha de **páginas de erro e 404 já é o DNA certo**. A melhoria de qualidade está em **fazer o Hobby trabalhar**: JSON no `console.error`, `digest` como chave, redação com o helper que o admin-ai já testa, `onRequestError` para o que o React boundary não vê, e os e-mails de deploy/5xx que a Vercel já manda. Qualquer redesenho de tela, digest na UI, beacon, Sentry ou Plus é troca de qualidade por teatro — e neste pedido está fora.
