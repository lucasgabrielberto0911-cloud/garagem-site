# Pesquisa: qualidade do painel de controle da loja (monitor do notebook)

**Data:** 2026-12-01  
**Área:** docs (pesquisa). Implementação futura: API `GET /api/painel-loja` + app WPF em `painel-windows/` (PR #577).  
**Escopo desta entrega:** só pesquisa. Sem mudança de DNA do site, sem código no site, sem merge, sem env, sem produção.

Marca nas artes e no app: **Garagem**. Domínio: `suagaragem.net`. Instagram: `@suagaragem1`. Notebook alvo: `DESKTOP-4SL8TQC`, Windows, **8 GB de RAM**.

Este documento **não substitui** o PR #577 (`reserva/painel-controle-garagem`). Ele parte do que aquele PR já constrói e aponta o que ainda falta para qualidade, atualização ao vivo e leveza. Qualquer implementação deve esperar o merge (ou o ok do Lucas para empilhar em cima daquela branch), para não duplicar nem conflitar.

---

## 1. Recorte

O pedido é um **painel de parede no monitor do notebook da loja**, sempre à vista, com:

1. **Estoque** (anunciados, próprios/consignados, preparação, parados, reservados).
2. **Leads** (só totais operacionais, sem PII).
3. **Status do Claw** (OpenClaw / WhatsApp da loja: está vivo? está atrasado?).

Não é a “Central da loja” web (`src/app/admin/page.tsx`). O admin continua sendo o lugar de cadastrar, editar, atender e ver telefone. O monitor mostra **o que precisa de ação agora**, em números grandes, sem mouse.

Restrições que valem para qualquer melhoria:

- Vermelho da marca (`brand` / `#F80000` no briefing; no Tailwind atual o token `brand` ainda é `#E8181C` — troca de token é PR próprio). Nunca dourado.
- Sem valor de parcela. Financiamento, se algum dia aparecer neste painel, só **“em até 60x”**.
- Sem placa, CPF, telefone, chassi, RENAVAM, nome de cliente ou texto de conversa (LGPD).
- Sem serviço pago novo (Pusher, Ably, Redis extra, CDN de imagem paga).
- Sem download de fotos de produção / Storage (egress do Supabase).
- Sem WebSocket/SSE “porque é mais live” na Vercel Hobby sem necessidade.
- Um cliente (um notebook). O desenho não precisa escalar para milhares de conexões.

---

## 2. O que já é válido

### 2.1 Na `main` (site)

| Peça | Onde | Por que vale |
| --- | --- | --- |
| Central da loja (admin web) | `src/app/admin/page.tsx`, `src/lib/admin-stats.ts` | Agrega estoque, idade, vendas do mês, meta. Consultas em `Promise.all`, falha parcial, **sem leads/agenda/placa** de propósito. `force-dynamic` — ok no admin, **não** copiar para rota pública. |
| Regras canônicas de estoque | `src/lib/admin-dashboard.ts`, `src/lib/admin-stock-age.ts` | Vitrine = `disponivel` + `historical = false`. Valor de venda **só próprios**. Parados usam `stockEnteredAt ?? createdAt`. |
| Leads e urgência comercial | `src/lib/leads.ts`, `src/lib/lead-response-alert.ts`, `src/app/admin/leads/page.tsx` | Status `novo` … `perdido`. Alerta +30 min e atraso +2 h **em horário comercial** (seg–sáb 08h–18h BRT). Já existe `summarizeUnansweredLeads`. |
| Claw → loja | `POST /api/internal/leads/whatsapp`, `src/lib/whatsapp-claw-lead.ts`, `src/lib/internal-auth.ts` | Bearer `CLAW_LEADS_SECRET`, upsert sem adminId, origem `whatsapp-claw`, dedup de nota, **nunca** devolve conversa para o público. Timeline marca ator `claw`. |
| Outras APIs internas do Claw | `POST /api/internal/audio/transcrever`, `GET/POST /api/internal/estoque/parecidos` | Mesmo Bearer. Transcrição e “parecidos” são **ferramentas do bot**, não do monitor. |
| Rate limit + Retry-After | `src/lib/rate-limit.ts`, login/vender/fotos | Padrão já usado no site. A rota do painel **ainda não existe na `main`**, mas o helper existe. |
| CSS do admin separado | `docs/ops.md`, `src/app/admin/admin.css` | Não inflar o CSS público. Irrelevante para o WPF, relevante se alguém quiser “abrir o admin em kiosk”. |
| Fotos públicas | `/api/fotos/...`, `/api/catalog-jpg/...` | Catálogo Meta em JPEG. Cache CDN. **Não** devem ser puxadas pelo notebook da loja em loop (egress). |

O que **não** existe na `main`: pasta `painel-windows/`, rota `/api/painel-loja`, payload de agregados do monitor, heartbeat do Claw.

### 2.2 No PR #577 (ainda draft)

Código lido em `origin/reserva/painel-controle-garagem` (não está na `main`).

**API**

- `GET /api/painel-loja` somente leitura, `PAINEL_LOJA_TOKEN` (Bearer ou `X-Painel-Token`), comparação em tempo constante (SHA-256 + `timingSafeEqual`).
- 503 se token de ambiente ausente; 401 se inválido; `Cache-Control: private, no-store` + `X-Robots-Tag: noindex`.
- Payload `versao: 1`: anunciados, estoque próprios/consignados, valor de venda (só próprios), vendas do mês (qtd + soma), série de 6 meses **só quantidade**, preparação (em preparo / prontos / postados), reservados, parados +30 dias, últimos 4 anunciados (marca, modelo, versão, ano, preço, capa JPEG), WhatsApp e marketplaces **EM BREVE**.
- Zero PII no contrato e nos testes (`src/lib/painel-loja.test.ts`).
- Cache servidor: `unstable_cache` 30 s, tags `ADMIN_DATA_TAG` + `VEHICLES_PUBLIC_CACHE_TAG`, chave com dia local BRT (virada de mês).
- Reaproveita `summarizeStockCapital` / `summarizeStockAge` — mesma verdade da Central.

**App WPF (.NET 8, self-contained x64)**

- Sem Chromium, Electron ou Tauri. Decisão correta para 8 GB (um Edge + WhatsApp Desktop + OpenClaw já pesam).
- Tela cheia, relógio tabular BRT, indicador AO VIVO / DEMO / OFFLINE, F5, Esc/F11 volta ao Windows **sem matar** Edge, Grok Bot, Tailscale ou OpenClaw.
- Instância única + bandeja. Modo demo local. Snapshot persistido para fallback.
- Offline: mantém últimos números, faixa vermelha, “Tentar novamente”, volta suave ao vivo.
- Polling 45 s (clamp 30–300 s), timeout HTTP 12 s, User-Agent `PainelControleGaragem/1.0`.
- Capas: `DecodePixelWidth = 300`, `BitmapCacheOption.OnLoad`, `Freeze()`, cache 16 itens, máx. 2 MB, mesma origem da API.
- Relógio e animações pausam com janela oculta/minimizada e com `PowerModes.Suspend` (`MainWindow.xaml.cs`). O **polling continua** com a janela oculta.
- Publicação: `PublishSingleFile` + `IncludeNativeLibrariesForSelfExtract` + compressão. Scripts de atalho/autostart **existem e não instalam sozinhos**.
- WhatsApp / Facebook / OLX / Instagram: “EM BREVE” de propósito (sem scrape).

Isso já atende o grosso de **estoque + leveza de runtime** (nativo vs navegador). As lacunas estão em **leads, Claw, live de verdade (304), egress de foto, RAM quando o Windows some o painel, e endurecimento da API**.

---

## 3. Lacunas (o que ainda não está no nível pedido)

### 3.1 Produto

| Lacuna | Evidência | Impacto na loja |
| --- | --- | --- |
| Leads fora do contrato | `PainelLojaPayload` não tem `leads` | O monitor não avisa “3 novos” / “1 atrasado +2 h”. O vendedor só vê isso no admin. |
| Status do Claw inexistente | Só APIs **de escrita** do Claw; nenhum `ok`/`atrasado` | Se o OpenClaw cair, o WhatsApp da loja para de virar lead e o painel continua “verde” no estoque. |
| WhatsApp “esperando resposta” | `aguardandoResposta: null`, `status: "em_breve"` | Combinado no README do #577: depende de hook só-leitura no OpenClaw, **sem** nomes/números/mensagens. |
| `atualizadoEm` = `now` a cada montagem | `buildPainelLojaPayload` | Qualquer hash do JSON inteiro muda a cada poll mesmo com estoque parado. Quebra ETag e anima números sem necessidade. |
| Sem ETag / 304 | `route.ts` sempre 200 + JSON | ~2 polls/min × 24 h = ~2,8 mil corpos/dia para **um** cliente, a maior parte iguais. |
| Sem rate limit / Retry-After | Contrasta com login (#589) | Token vazado vira enumeração barata no Hobby. |
| Capas via `/api/catalog-jpg` | `catalogPhotoJpgPath` + `LoadVehicleCoverAsync` | Rota `force-dynamic`, JPEG para a **Meta**. Cache miss puxa Storage (egress que já estourou). Agentes e o notebook **não** devem baixar foto de produção. |
| Polling não desacelera oculto | `_refreshTimer.Start()` no `Start()`; `SetWindowActivity` só para o relógio | Painel na bandeja continua batendo a Function a cada 45 s. |
| Cache de capa `Clear()` no 17º item | `MaxCoverCacheEntries` | Não é LRU: joga fora as 16 de uma vez. |
| HttpClient padrão | sem `PooledConnectionLifetime` | DNS/TLS velhos em processo que fica dias aberto. |
| `versao: 1` rígido no validador C# | `payload.Versao != 1` rejeita | Campo novo exige coordenar API + exe, ou o painel cai em “offline” após deploy. |
| Sem HEAD | só GET | Não dá para checar token/saúde sem payload. |

### 3.2 Dados do Claw na `main`

Não há processo, PID, porta nem heartbeat persistido. Inferir “Claw vivo” só pelo último lead `whatsapp-claw` **mente** num sábado de manhã sem mensagem. Status de qualidade precisa de ** pulso local no notebook** (o OpenClaw roda ali) +, se o Lucas quiser, um timestamp agregado no servidor **sem PII**.

### 3.3 8 GB na prática

O WPF self-contained é o caminho certo. O risco de RAM não é o JSON de 4 KB: é **Edge + WhatsApp Desktop + Telegram + OpenClaw + painel** no mesmo 8 GB, com o runtime .NET extraído do single-file (`IncludeNativeLibrariesForSelfExtract`). Falta: ReadyToRun documentado, GC workstation explícito, pausar poll/animações na bandeja, **não** baixar JPEG, não abrir o admin em kiosk Chromium.

---

## 4. O que vale melhorar

Prioridade: P0 = qualidade/segurança/custo visível; P1 = produto (leads/Claw) sem PII; P2 = polimento. Ganho e risco são relativos ao #577 já existente.

### P0 — Contrato estável de “ao vivo” (ETag + 304 + `atualizadoEm` estável)

- **Ganho:** polls sem mudança viram cabeçalhos (~centenas de bytes) em vez de JSON + parse + animação de números. CPU do notebook e invocações Hobby caem no horário morto. A tela para de “respirar” sem motivo.
- **Risco:** baixo, se o ETag for hash **sem** `atualizadoEm` (ou `atualizadoEm` só mudar quando os agregados mudarem).
- **Fontes:** MDN ETag / If-None-Match; RFC 9110 §13 e RFC 9111 (validação 304); SoundsCode (dashboard 10–30 s → polling com ETag, não SignalR).

### P0 — Não baixar foto de produção no monitor

- **Ganho:** zero egress extra; menos RAM (BitmapImage); alinhado à regra do repo.
- **Risco:** a faixa “últimos anunciados” fica só texto (marca/modelo/ano) ou usa `Assets/logo.png` / placeholder versionado. Visual continua Garagem (vermelho, cream, asphalt), sem faixa preta.
- **Não vale:** apontar para `/api/fotos` ou Storage “só 4 thumbs”.

### P0 — Rate limit no token do painel + Retry-After

- **Ganho:** um notebook ≈ 80–120 GET/hora; teto tipo 30/5 min com backoff. Token vazado não vira DoS amador.
- **Risco:** baixo; reusar `checkDistributedRateLimit` / Upstash já usado no site. Sem Redis novo pago: o helper já cai no contador local/banco quando Upstash falta (avaliar o mesmo fail-closed das rotas **privadas**, não o fail-closed das públicas).
- **Fonte:** padrão interno do login (#589) e `src/lib/rate-limit.ts`.

### P1 — Leads só como totais (sem lista)

- **Ganho:** o monitor responde “preciso atender alguém?”. Reusa `LEAD_RESPONSE_ALERT_MINUTES` / `OVERDUE` e horário comercial — **não** inventar outro SLA.
- **Risco:** médio se alguém “aproveitar” e mandar nome/telefone. Mitigação: `select` só `status` + `createdAt` (ou `groupBy` + counts) e testes que falham se o JSON tiver `phone`/`name`/`plate`.
- **Campos sugeridos:** `novos`, `alerta` (+30 min comercial), `atrasados` (+2 h), `whatsappClawHoje` (contagem, **não** lista). Sem texto de formulário (já regra do Pixel/GA4).

### P1 — Status do Claw em duas camadas

1. **Local (notebook, sem rede da loja):** processo/porta do OpenClaw em `127.0.0.1`. Sem PII. Se a porta não existir, o card fica “Claw: conferir no PC”, nunca “hack” de WhatsApp Web.
2. **Servidor (opcional):** `claw.ultimoEventoEm` = `MAX(createdAt)` de leads `whatsapp-claw` **ou** heartbeat `POST /api/internal/claw/heartbeat` autenticado com `CLAW_LEADS_SECRET`, gravando só `{ ok, em }` em setting já existente — **sem tabela nova** se der, **sem serviço pago**. Sem pulso há N minutos no expediente → “Claw parado”.
- **Ganho:** o buraco operacional real (bot caiu e ninguém viu).
- **Risco:** heartbeat exige mudança no OpenClaw (fora deste repo) + ok do Lucas. Inferir só por último lead é falso negativo fora do expediente — por isso o card deve usar horário comercial, igual aos leads.

### P1 — Polling adaptativo no WPF

- Janela visível: 30–45 s (já é o “ao vivo” que wallboard usa: 15–30 s para fila, 1–5 min para KPI).
- Janela oculta/suspend: 3–5 min ou pausa até restaurar + um GET no resume.
- Erro: backoff exponencial (45 s → 90 s → 180 s, teto 300 s) + jitter, reset no 200/304.
- 304: **não** dispara animação de número nem “Atualizando”.
- **Ganho:** RAM/CPU/Hobby; bateria do notebook.
- **Fontes:** WFM Labs / IGC (cadência de wallboard); Microsoft “Reduce memory usage” (app desktop **não** suspende sozinho); MDN Page Visibility (análogo: pausar trabalho invisível).

### P2 — Leveza .NET no publish

- `PublishReadyToRun=true` (JIT menor na abertura).
- Manter **Workstation GC** (UI); não ligar Server GC.
- Não ligar `PublishTrimmed` no WPF sem teste longo (quebra reflection/XAML).
- `SocketsHttpHandler { PooledConnectionLifetime = 5 min }`.
- Cache de capa, se um dia houver imagem **local**, LRU de 4 — não 16 JPEGs de produção.
- **Ganho:** cold start e RAM estável em 8 GB.
- **Fonte:** docs Microsoft de redução de memória em desktop; padrão HttpClient de longa duração.

### P2 — Compatibilidade de versão

- Validador C#: aceitar `versao >= 1` e ignorar campos desconhecidos (`JsonSerializer` já ignora por padrão se o modelo não tem a propriedade). Rejeitar só `versao < 1`.
- Campos novos (`leads`, `claw`) opcionais no cliente antigo → admin web e monitor não quebram no deploy.

### P2 — HEAD + `Retry-After` no 429

Simétrico ao resto da API. Útil para o instalador testar token sem puxar Prisma.

---

## 5. O que **não** vale melhorar (e por quê)

| Tentação | Por que não |
| --- | --- |
| Trocar WPF por Electron/Tauri/kiosk Chrome na Central | Chromium sozinho come 300–800 MB. A Central tem PII, `force-dynamic`, formulários. O monitor perderia a premissa de 8 GB e vazaría dados na parede. |
| WebSocket ou SSE na Vercel Hobby | Um cliente, dados que mudam em minutos. Hobby: duração máx. **300 s** por invocação; conexão cai e reconecta; memória provisionada conta o tempo aberto. Push não ganha qualidade aqui. |
| SignalR / Redis pub-sub / Pusher / Ably | Serviço pago ou infra nova. Proibido neste recorte. |
| Poll &lt; 15 s ou “tempo real” de lead | Lead novo já tem alerta no admin. 15–45 s **parece** ao vivo para humano (WFM Labs). Sub-15 s só gasta Hobby e anima à toa. |
| Lista de leads / preview de conversa / foto do WhatsApp | LGPD. Telefone, nome e texto **não** saem desta API. Texto de formulário também não vai para Meta/GA4. |
| Contagem OLX / Marketplace / Instagram por scrape | Sem fonte oficial; login automatizado proibido; frágil; “EM BREVE” no #577 está certo. |
| Baixar capas “com cache CDN então ok” | Cache miss = egress. A rota JPEG é da **Meta**, `force-dynamic`. Placeholder local. |
| Usar `CLAW_LEADS_SECRET` no app da parede | Segredo do bot ≠ token do monitor. Comprometer o exe vaza o Claw inteiro (leads + áudio). |
| Session cookie do admin no WPF | Transforma o painel em cliente autenticado de mutação. Fora do desenho somente leitura. |
| `revalidatePath("/estoque/[id]", "page")` ou `force-dynamic` na rota do painel “para ficar live” | A rota já é on-demand + `unstable_cache` 30 s. `force-dynamic` sem cache aumenta custo. Invalidação já vem das tags quando o admin grava. |
| Mostrar preço de veículo **vendido**, parcela, cidade do carro | Regras globais do site. Cidade só no admin. |
| Gradiente em card inteiro, dourado, Barlow no app | Marca: Sora no site; no WPF, fontes do sistema + logo oficial. Gradiente só filete. |
| Substituir o `explorer.exe` / kiosk de Windows | README do #577 já recusa. O vendedor precisa do desktop. |
| Tabela nova + migration só para heartbeat | Só com ok do Lucas; preferir setting existente ou pulso **local**. |
| Mandar o painel para a Meta/GA4 | Não há pixel no WPF e não deve haver. |
| Implementar isto **em paralelo** editando os arquivos do #577 | Sobreposição. Este PR é só docs; código depois do merge ou com ok explícito. |

---

## 6. Fontes (boas práticas atuais)

1. [MDN — ETag](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag) e [If-None-Match](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-None-Match): 200 com ETag; revalidação; 304 sem corpo.
2. [MDN — HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching): RFC 9110 prefere ETag + Last-Modified; If-None-Match vence If-Modified-Since.
3. [RFC 9110 §13](https://www.rfc-editor.org/rfc/rfc9110) e [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111): comparação fraca no If-None-Match; 304 reusa representação.
4. [SoundsCode — SSE vs WebSockets vs polling no .NET](https://soundscode.com/aspnet-core/net-realtime-choices): dashboard 10–30 s → **polling com ETag**, não SignalR.
5. [Polling vs SSE (carga alta)](https://brechtvdv.github.io/Article-Live-Open-Data-Interfaces/): SSE ganha latência; **memória do servidor cresce por conexão**. Polling estabiliza memória. Com 1 cliente, ETag vence em simplicidade.
6. [Vercel Functions — limites](https://vercel.com/docs/functions/limitations): Hobby max duration **300 s**. [WebSockets nas Functions](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections): conexão morre no teto; memória provisionada enquanto aberta.
7. [WFM Labs — wallboard](https://wiki.wfmlabs.org/wiki/Wallboard_Design_and_Real-Time_Visualization): 3–5 elementos de ação; métrica sem ação não entra; fila 15–30 s, agregados 1–5 min; fonte grande.
8. [TelemetryOS — dashboards em tela grande](https://www.telemetryos.com/blog/data-dashboards-large-screens-best-practices): 4–8 métricas primárias; contraste; hierarquia.
9. [IGC — operational dashboards](https://www.intelligentgraphicandcode.com/design/dashboard-design/operational-dashboards): “ao vivo” ≠ push; timestamp de atualização; sem hover; dark por glare; 48 px+ nos números.
10. [WCAG 2.2 SC 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum): texto grande ≥ 3:1; não transmitir estado **só** com cor (offline = faixa + palavra “OFFLINE”).
11. [Microsoft — reduce memory usage (desktop)](https://github.com/MicrosoftDocs/windows-dev-docs/blob/main/hub/apps/develop/launch/reduce-memory-usage.md): desktop **não** suspende sozinho; soltar bitmaps com a janela oculta.
12. Documentação WPF `DispatcherTimer`: o timer **mantém vivo** o objeto com handler; `Stop` + unsubscribe no `Dispose` (o #577 já faz `Stop` no `Dispose`).
13. Regras internas: `AGENTS.md` (egress, Hobby, PII), `docs/areas/admin-leads.md`, `docs/ops.md` (JPEG da Meta, `unoptimized`), PR #577 README.

---

## 7. Plano de implementação (depois do #577, PRs separados)

Não misturar com SEO, ficha ou admin web. Ordem pensada para **não** gastar deploy Hobby à toa: API primeiro (um PR), WPF depois (outro PR), Claw/OpenClaw por último (ok do Lucas).

### Fase A — API: ETag, rate limit, `atualizadoEm` canônico, leads agregados

**Arquivos (quando o #577 estiver na `main`):** `src/lib/painel-loja.ts`, `src/lib/painel-loja-data.ts`, `src/app/api/painel-loja/route.ts`, `src/lib/painel-loja.test.ts`.

1. Separar **conteúdo** e **carimbo**:
   - Calcular agregados.
   - `atualizadoEm` = máximo dos timestamps que realmente mudam o quadro (ex.: `MAX(vehicle.updatedAt)` dos ativos, `MAX(sale.saleDate)` do mês, `MAX(lead.createdAt)` dos `novo`) **ou** hash estável; **não** `new Date()` incondicional.
2. ETag fraco do JSON **canônico** (campos ordenados, sem o carimbo se o carimbo for “agora”).
3. GET:
   - Auth token (já existe).
   - Rate limit por hash do token (não logar o token).
   - Se `If-None-Match` bate → **304** com o mesmo ETag, sem montar UI no cliente, sem body.
   - Senão 200 + `ETag` + `Vary: Authorization`.
4. `leads` só counts (query barata, **sem** `select` de PII). Reusar `leadResponseUrgency` em memória **somente** se a lista for `{ status, createdAt }[]` de `status = 'novo'` (volume da loja é pequeno; ainda assim preferir agregar no SQL se passar de centenas).
5. `claw` opcional nesta fase: só `{ ultimoEventoEm: string | null }` via `MAX(createdAt)` em `whatsapp-claw`. Sem telefone.
6. Testes: 304; ETag estável se só o relógio passou; payload **não** contém `phone`/`cpf`/`plate`/`chassi`; consignado fora do valor; vendido fora da vitrine.

Exemplo (ilustrativo, não aplicar neste PR):

```ts
import { createHash, timingSafeEqual } from "node:crypto";

function painelContentEtag(content: unknown): string {
  const json = JSON.stringify(content);
  const digest = createHash("sha256").update(json).digest("hex").slice(0, 16);
  return `"p1-${digest}"`;
}

function ifNoneMatchHits(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((part) => part.trim())
    .some((part) => part === "*" || part === etag);
}

// no GET, depois de autenticar e passar o rate limit:
const etag = painelContentEtag(contentWithoutClock);
if (ifNoneMatchHits(request.headers.get("if-none-match"), etag)) {
  return new NextResponse(null, {
    status: 304,
    headers: {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
```

Consulta de leads **sem** PII:

```ts
const novos = await prisma.lead.findMany({
  where: { status: "novo" },
  select: { status: true, createdAt: true },
});
const summary = summarizeUnansweredLeads(
  novos.map((row, i) => ({ id: String(i), status: row.status, createdAt: row.createdAt })),
);
// API: { novos: novos.length, alerta: summary.alertCount, atrasados: summary.overdueCount }
```

`id: String(i)` é só para o helper atual que exige `id` — **não** enviar esse id ao monitor. Melhor evoluir o helper para counts puros num PR de leads, sem espalhar array fictício.

### Fase B — WPF: 304, backoff, pausa na bandeja, sem foto remota

**Arquivos:** `MetricsService.cs`, `MainViewModel.cs`, `MainWindow.xaml.cs`, testes C# do #577.

1. Guardar ETag; mandar `If-None-Match`; 304 = sucesso, `IsOffline = false`, **não** `ApplyResult` animado.
2. `SetWindowActivity(false)` também **para ou alonga** `_refreshTimer` (não só o relógio).
3. `Resume` / visível de novo → um `RefreshAsync()` imediato.
4. Remover `LoadVehicleCoverAsync` contra `suagaragem.net` **ou** limitar a placeholder em `Assets/`. Texto do carro já está no JSON.
5. Backoff + jitter. Respeitar `Retry-After`.
6. ReadyToRun no `publicar-windows.ps1`. Medir RAM no notebook (Task Manager) com Edge+WhatsApp abertos **antes/depois**.
7. `versao >= 1`. Campos novos opcionais.

Exemplo C# (304):

```csharp
if (!string.IsNullOrEmpty(_etag))
{
    request.Headers.TryAddWithoutValidation("If-None-Match", _etag);
}

using var response = await _httpClient.SendAsync(
    request,
    HttpCompletionOption.ResponseHeadersRead,
    cancellationToken);

if (response.StatusCode == System.Net.HttpStatusCode.NotModified)
{
    return new MetricsFetchResult
    {
        Success = true,
        IsDemo = false,
        IsOffline = false,
        Payload = _lastKnownPayload,
        LastUpdatedAt = _lastKnownTimestamp,
        StatusNote = "Sem alteração"
    };
}

if (response.Headers.ETag != null)
{
    _etag = response.Headers.ETag.Tag;
}
```

### Fase C — Status do Claw (ok do Lucas)

1. Descobrir no notebook como o OpenClaw expõe saúde (porta local, arquivo de lock, serviço Windows). **Não** scrape de WhatsApp.
2. Card no WPF: `OK` / `PARADO` / `SEM SINAL`, cor vermelha + texto (não só cor). Fora do expediente comercial, “sem sinal” não vira alarme vermelho — vira neutro.
3. Se houver heartbeat: rota interna Bearer `CLAW_LEADS_SECRET`, body `{ ok: true }`, persiste ISO em setting. O `GET /api/painel-loja` lê **só** esse ISO. O exe da parede **não** ganha o secret do Claw.
4. Contagem “WhatsApp esperando resposta”: **só** inteiro vindo do plugin OpenClaw. Sem mensagem. Continua “EM BREVE” até essa fonte existir.

### Fase D — Não fazer

Marketplaces, Electron, SSE, migration de heartbeat se o setting bastar, preview Vercel (o WPF não roda no Linux da CI; o job Windows do #577 já cobre print demo).

### Como testar (quando houver código)

- `npm test` (incluir casos novos em `painel-loja.test.ts`).
- `npm run lint` e `npx tsc --noEmit`.
- `dotnet run --project painel-windows/tests/PainelGaragem.Tests/...` no Windows.
- Demo: `--demo --janela`. Offline: `--offline-demo`.
- Ao vivo: só depois de `PAINEL_LOJA_TOKEN` na Vercel **pelo Lucas**, config em `%LOCALAPPDATA%\Garagem\PainelControle\painel.json`, **sem** commit de token.
- Confirmar no Fiddler/DevTools do HttpClient: segundo GET em 45 s com estoque parado → **304**.
- Confirmar que o JSON nunca tem telefone/placa; que vendido não entra; que consignado não soma valor.
- RAM: painel tela cheia 30 min no notebook de 8 GB, depois 30 min na bandeja; a curva tem que **achar teto**, não subir.
- Sem `curl` de `/api/fotos` nem Storage.

### Preview Vercel

Não necessário para esta pesquisa. Quando a Fase A existir: label `preview` **só** no teste final da API (token de preview ≠ produção).

---

## 8. Relação com PRs abertos (não duplicar)

| PR | Relação |
| --- | --- |
| **#577** | Implementação do painel. Esta pesquisa é o backlog de **qualidade** em cima dele. Não reeditar `painel-windows/` daqui. |
| #589 | Retry-After / timing no login — **copiar o espírito** na rota do painel, não o cookie de admin. |
| #593 | Não mandar texto de formulário a Meta/GA4 — o monitor nem deve ter Pixel. |
| #601, #603, #605, #613 | Pesquisas de **admin web** (leads, auditoria, IA compra, cadastro). Outro produto. Reusar regras de PII e urgência de lead, não telas. |
| #582–#588, #590–#592, #594–#595 | Site público / SEO / ficha. Fora. |
| #596–#612 (docs/melhorias do dia) | Outros temas. Arquivo **deste** PR é só `docs/melhorias/2026-12-01/painel-controle-loja-qualidade.md`. |

---

## 9. Resumo executivo

O repo **já tem** a peça certa: app WPF nativo + API agregada somente leitura no PR #577, e o admin web como ferramenta de trabalho. O que falta para um monitor de loja de verdade em 8 GB não é “mais framework”: é **ETag/304** (ao vivo barato), **leads em contagem**, ** pulso do Claw sem PII**, **zero foto de produção**, **polling que dorme na bandeja** e **rate limit**. SSE/WebSocket, Electron, scrape de anúncio e lista de conversas **pioram** qualidade, custo Hobby, RAM e LGPD.

Implementação: esperar o #577; depois um PR de API e um PR de WPF; Claw só com ok do Lucas e secret separado do token da parede.
