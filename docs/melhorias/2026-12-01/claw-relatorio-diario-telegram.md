# Relatório diário de qualidade do Claw (Telegram)

Pesquisa apenas. Nenhum código do site, do painel ou do OpenClaw foi alterado. O Claw (assistente OpenClaw da loja) vive **fora deste repositório**; este arquivo descreve o que o site já oferece, o que falta, o que vale implementar no host do Claw e o que não vale.

Marca nas artes e no relatório: **Garagem**. `suagaragem.net` e `@suagaragem1` são domínio e Instagram, não o nome visível da marca.

---

## 1. Objetivo

Todo dia, o Lucas recebe **uma mensagem curta no Telegram** (DM privado, não o WhatsApp da loja) com a qualidade operacional do Claw:

| Bloco | Pergunta que o Lucas precisa responder em 20 segundos |
| --- | --- |
| Leads | Quantos leads novos o Claw registrou? Quantos ainda estão `novo` sem primeiro contato? |
| Conversas | Quantas conversas ativas, quantas paradas, quantas o bot não soube responder? |
| Rascunhos pendentes | O que espera decisão humana (handoff, aprovação de ferramenta, texto não enviado)? |
| Gastos de IA | Quanto o Claw gastou ontem (estimativa local + cota do provedor), vs. o dia anterior? |
| Saúde | Gateway, canais (WhatsApp/Telegram), autenticação de modelo e filas estão ok? |

Não é um dashboard público, não entra no DNA visual do site e não substitui `/admin/leads`. É um **digest operacional** no mesmo espírito do briefing matinal do OpenClaw, porém com números determinísticos e sem texto de cliente.

Fuso: **America/Sao_Paulo**. Horário comercial já usado no painel: seg–sáb, 08h–18h BRT (`src/lib/lead-response-alert.ts`).

---

## 2. O que já é válido neste repo

O PR **#578** (mergeado em 2026-11-30) ligou o Claw ao CRM da loja por APIs internas autenticadas com `Authorization: Bearer ${CLAW_LEADS_SECRET}` (`src/lib/internal-auth.ts`, comparação em tempo constante). Sem o segredo, as rotas recusam com 401. O valor nunca vai para log nem para `NEXT_PUBLIC_*`.

| Superfície | O que faz | O que **não** faz |
| --- | --- | --- |
| `POST /api/internal/leads/whatsapp` | Cria/atualiza `LeadVenda` com origem `whatsapp-claw`; deduplica por `waChatId` ou telefone no funil de compra aberto; reabre se o anterior está `fechado`/`perdido`; notas com `actor: "claw"` | Não mistura com avaliação (`vender`); não chama IA; não devolve métricas |
| `POST /api/internal/estoque/parecidos` | Sugere anúncios **públicos** disponíveis via embeddings NVIDIA só sobre texto do estoque | Não envia nome, telefone, placa nem áudio do cliente à NVIDIA |
| `POST /api/internal/audio/transcrever` | Whisper (`whisper-1`, `pt`) em multipart | Recusa PDF/documento; 503 sem chave, sem vazar segredo |
| Painel `/admin/leads` | Filtro e selo “WhatsApp da loja”; linha do tempo com badge Claw; alerta de 30 min / 2 h comerciais sem primeiro contato | Não dispara WhatsApp em massa (`docs/areas/admin-leads.md`) |

Campos úteis no banco (após a migration `supabase/migrations/20261130000100_lead_whatsapp_claw.sql`): `phoneNormalized`, `waChatId` (único), `lastInboundAt`, `LeadActivity.actor` (`admin` \| `claw`). Status do funil: `novo`, `contatado`, `conversa`, `visita-marcada`, `visitou`, `avaliado`, `negociando`, `fechado`, `perdido` (`src/lib/leads.ts`).

A Central (`src/lib/admin-stats.ts`) **não** consulta leads de propósito (comentário: “sem consultas de leads, agenda ou placar”). O relatório diário não pode “pegar emprestado” esse loader.

O assistente **do site** (`src/app/api/chat/`, Gemini) é outro produto: outro provedor, outra cota, outro canal. Misturar os dois gastos num único número esconde o Claw.

---

## 3. Lacunas (estado em 2026-12-02)

1. **Código do Claw não está neste repo.** Workspace, skills, `openclaw.json`, transcripts e cron moram no host do Gateway. Esta pesquisa não inspecionou a instalação real.
2. **Não existe `GET` interno de resumo.** O Claw só consegue *escrever* leads. Para contar “leads de ontem” ele teria de (a) contar nas próprias sessões WhatsApp, (b) usar o painel humano, ou (c) ganhar uma rota somente-leitura de agregados (ver P2).
3. **Produção do CRM Claw pode estar incompleta.** A descrição do #578 registrou que a migration e o `CLAW_LEADS_SECRET` **ainda não** tinham sido aplicados em produção na época do PR. Sem conferir banco real (regra do repo), o relatório precisa degradar: se a API de leads falhar, o bloco “Leads (site)” vira `indisponível` e o bloco “Conversas (Gateway)” continua.
4. **Rascunho no site ≠ rascunho do Claw.** `AdminDraft` é cadastro de veículo/venda no painel (expira em 30 dias; venda não guarda CPF no rascunho). Não pertence ao digest do Claw, senão o Lucas vê “3 rascunhos” e pensa em conversas.
5. **Custo local ≠ fatura.** OpenClaw estima USD a partir de `models.providers.*.models[].cost` e do catálogo; a UI avisa quando falta preço. OAuth/CLI (Claude, Codex) muitas vezes só tem tokens, não dólar. Interrupção de stream zera o turno. O digest deve rotular **estimativa**.
6. **PR #577 (painel WPF)** é complementar, não concorrente: API `GET /api/painel-loja` somente leitura; card de WhatsApp ficou “em breve”. Não implementar o digest Telegram nesse app.
7. **PRs abertos #582–#595 e #596–#610** mexem em ficha, estoque, SEO, leads do *pixel*, avaliador de compra, etc. Nenhum entrega relatório do Claw. A pasta `docs/melhorias/2026-12-01/` é compartilhada por pesquisas irmãs; este arquivo é um slug novo.
8. **Heartbeat / job isolado com modelo cobra token.** Um “agente que lê o dia e escreve um texto bonito” gasta a mesma cota que o atendimento. O digest de qualidade **não** deve ser um `agentTurn` que relê transcripts.

---

## 4. O que vale melhorar

Prioridade: P0 = faz o Lucas agir amanhã; P1 = fecha o buraco de qualidade; P2 = encaixa com o site; P3 = polimento.

| ID | Item | Ganho | Risco | Esforço |
| --- | --- | --- | --- | --- |
| P0 | Job `command` no OpenClaw (sem turno de modelo) que monta JSON + HTML e anuncia no Telegram do Lucas, 08:05 BRT | Sinal diário sem custo de LLM | Entregar PII se o coletor vazar transcript; job falhar em silêncio | Médio (só host Claw) |
| P0 | Contrato de métricas **sem identificadores** (contagens, faixas, ids internos opacos) | LGPD; mensagem estável | Subcontagem se o CRM não estiver ligado | Baixo |
| P0 | Separar **digest** (08:05, `disable_notification` se não houver P0) de **alerta imediato** (Gateway down, canal WhatsApp desconectado, cota &lt; 10%) | Google SRE: pager só para sintoma urgente | Alerta demais → mute | Médio |
| P1 | Saúde via `openclaw doctor --lint`, `openclaw status --usage`, status dos canais, `openclaw security audit` (resumo de findings, sem dump de config) | Detecta pairing quebrado, OAuth expirado, bind exposto | `doctor --fix` automático em produção | Baixo se só `--lint` |
| P1 | Gastos: RPC `usage.cost` / Control UI no fuso `America/Sao_Paulo`, breakdown provedor×modelo, delta vs. ontem, flag `incomplete` | O Lucas vê explosão de custo no mesmo dia | Número ≠ fatura OpenAI/Anthropic | Médio |
| P1 | Conversas: contar sessões WhatsApp do Gateway (ativas 24 h, sem inbound &gt; 2 h comerciais, handoff pendente) **sem** copiar texto | Fecha o buraco “o bot conversou e o CRM não soube” | JID de WhatsApp é dado pessoal — não colocar no Telegram | Médio |
| P1 | Rascunhos **do Claw**: exec approvals, `message` não enviado, skill “precisa do Lucas”, fila de revisão | É o bloco que evita lead esfriar | Inventar status que o runtime não tem | Depende do workspace real |
| P2 | Futuro `GET /api/internal/claw/resumo` neste repo: só agregados do dia, mesmo Bearer, `Cache-Control: no-store`, sem nome/telefone/placa | CRM e Gateway deixam de divergir | Nova rota interna (área `api`/`admin`); precisa PR próprio **depois** desta pesquisa | Médio |
| P2 | Quando #577 mergear: o painel Windows mostra o mesmo JSON; Telegram continua o canal “olhou o celular” | Uma fonte de verdade | Duplicar cards diferentes | Baixo se o JSON for o contrato |
| P3 | Arquivo JSON do digest no disco do Gateway (7–30 dias) para tendência semanal | Comparar segunda com segunda | Disco com PII se o coletor for frouxo | Baixo |

Ganho de qualidade (não de simplicidade): o formato é **curto porque é agregado e exception-based**, não porque faltou informação. Cada linha tem ação ou é omitida.

---

## 5. O que **não** vale melhorar (e por quê)

| Tentação | Por que não |
| --- | --- |
| `agentTurn` isolado do tipo “leia as conversas de ontem e resuma” | Manda texto de cliente a um LLM (LGPD art. 6º minimização; regra da loja: não mandar placa/CPF/telefone/chassi/RENAVAM para IA). Prompt injection via mensagem de cliente. Custa token todo dia. Alucina “3 leads quentes”. |
| Postar no grupo da loja, no WhatsApp comercial ou no Instagram | Canal de clientes. Digest tem saúde, custo e falhas. Só DM do Lucas (e, se ele pedir, um segundo user id allowlisted). |
| Serviço pago novo (Datadog, PagerDuty, bot SaaS de digest) | Regra explícita da tarefa. OpenClaw já agenda, já fala Telegram, já tem `usage.cost`. |
| Página `/admin/claw-relatorio` no Next.js nesta frente | Muda o painel, disputa deploys Hobby, e o Gateway é a fonte da saúde/custo. CRM entra depois, P2. |
| Reusar `GET /api/painel-loja` do #577 para o digest | Token diferente (`PAINEL_LOJA_TOKEN`); WhatsApp “em breve”; não cobre usage OpenClaw. |
| Incluir rascunhos de veículo/venda do admin | Outro produto; polui o “pendente” do Claw. |
| Somar gasto do chat do site (Gemini) no mesmo total | Dois sistemas; o Lucas não consegue agir. |
| Dump de `/status` emoji-rico, transcripts, `openclaw.json`, tokens | Estoura 4096 caracteres; vaza segredo; HTML/Markdown quebra. |
| Heartbeat a cada 55 min só para “esquentar cache” do briefing | Isolated job **não** esquenta a sessão de atendimento; cada turno cobra. Docs oficiais: comparar uso total, não assumir cache hit. |
| `doctor --fix` no cron | Pode migrar config sozinho. Digest é `--lint` + `security audit` somente leitura. |
| Enviar o digest para a Meta, GA4 ou qualquer pixel | Mesma regra dos formulários: texto e operação interna não vão a anúncio. |
| Mudar copy, layout, ficha, depoimentos, 404, fotos | Fora do escopo. DNA do site intocado. |
| Mostrar parcela, dourado, “Sua Garagem” no texto do bot | Marca **Garagem**; financiamento, se um dia aparecer num rascunho de mensagem, continua “em até 60x” e sem valor de parcela — o digest nem deveria citar financiamento. |

---

## 6. Boas práticas atuais (fontes)

### 6.1 OpenClaw (runtime do Claw)

- Automations: job `command` roda **sem** turno de modelo, captura stdout e entrega com `--announce --channel telegram --to "<user id>"`. `NO_REPLY` no stdout suprime envio (útil quando o dia está limpo **e** a política for “só falar se houver exceção”). Docs: [CLI automations](https://docs.openclaw.ai/cli/cron), [payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads), [delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery), [schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules) (`--tz America/Sao_Paulo`).
- `agentTurn` isolado serve a briefing que **precisa** raciocinar. Para KPI, é o caminho errado (custo + PII). Artigo de briefing: [computertech.co, 2026-03-24](https://computertech.co/openclaw-morning-briefing-automated-daily-ai-report/) — útil como inspiração de horário, não como desenho de qualidade.
- Custo: `/usage cost`, Control UI Usage, RPC `usage.cost` e `sessions.usage` com `mode: "specific"` + IANA timezone. Totais = histórico local, **não** fatura. Streams incompletos marcam agregado `incomplete`. [Token use](https://docs.openclaw.ai/reference/token-use), [API usage and costs](https://docs.openclaw.ai/reference/api-usage-costs), [RPC](https://docs.openclaw.ai/gateway/protocol/rpc-system-and-channels).
- Saúde: `openclaw doctor` (modo lint), `openclaw status`, `openclaw security audit`. Um Gateway = um limite de confiança; DM Telegram default é **pairing**; grupo é allowlist. [Doctor](https://docs.openclaw.ai/gateway/doctor), [Security](https://docs.openclaw.ai/gateway/security), [Telegram](https://docs.openclaw.ai/channels/telegram).
- Heartbeat virou automation comum ([migração](https://docs.openclaw.ai/heartbeat/)). Não recriar monitor paralelo.

### 6.2 Telegram

- `sendMessage`: 1–4096 caracteres **depois** do parse das entidades. HTML escapa só `& < >`. MarkdownV2 exige escapar 18 caracteres — quebra fácil com `gpt-4.1`, `R$ 12,00`, underscores. Preferir **HTML**. [Bot API sendMessage](https://core.telegram.org/bots/api#sendmessage), [formatting](https://core.telegram.org/bots/api#formatting-options).
- FAQ: ~1 msg/s por chat; grupos ~20/min; honrar `retry_after` no 429. Digest = **uma** mensagem, não um card por lead.
- `disable_notification: true` no digest calmo; notificação barulhenta só no alerta P0. Prática de produto: [Extenify, out/2026](https://extenify.app/blog/telegram-bot-notifications).

### 6.3 Operação / SRE

- Alertar sintoma urgente e acionável; o resto vai para ticket/digest. [Google SRE — Monitoring distributed systems](https://sre.google/sre-book/monitoring-distributed-systems/).
- Digest matinal exception-based, agrupa causa, status NEW/ONGOING/RESOLVED, um `Fix:` por item. [Dash0 Agent0 digest](https://www.dash0.com/blog/resolved-isnt-fine-daily-failed-check-digest).

### 6.4 Observabilidade de LLM

- Semântica GenAI do OpenTelemetry (tokens, modelo, provedor) para *telemetria interna*, não para o Telegram. [OTel gen-ai attributes](https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/). O digest mostra totais já agregados.

### 6.5 LGPD

- Minimização e necessidade (LGPD art. 6º, II e III). Guia de boas práticas do Ministério do Planejamento (abr/2025): limitar coleta, acesso e tempo ao mínimo da finalidade. [PDF](https://www.gov.br/planejamento/pt-br/acesso-a-informacao/tratamento-de-dados-pessoais/boas-praticas-lgpd-versao-final-02-04-2025-compactado.pdf).
- ANPD: [segurança da informação para agentes de pequeno porte](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte).
- No Telegram **não entram**: nome, telefone, JID, placa, CPF, chassi, RENAVAM, trecho de conversa, áudio, foto. Entram: contagens, status, ids internos opacos (`lead_…` só se for o CUID já usado no admin e ainda assim é opcional — o digest curto não precisa).

---

## 7. Contrato do digest (formato curto)

Uma mensagem, teto **3 500** caracteres (folga para entidades HTML), seções fixas. Linha omitida se o valor for zero **e** não for exceção. Primeira linha = veredito.

```
<b>Garagem · Claw</b> · 01/12 · 08:05
<b>Veredito:</b> 2 ações hoje

<b>Leads</b>
Novos 24h: 4 (site 3 · só WhatsApp 1)
Ainda “novo”: 2 · atrasado &gt;2h: 1
Fechado 24h: 0 · perdido 24h: 0

<b>Conversas</b>
Ativas 24h: 6 · paradas &gt;2h: 2
Handoff humano: 1

<b>Rascunhos Claw</b>
Aprovações de ferramenta: 1
Mensagens não enviadas: 0

<b>IA (estimativa local)</b>
Ontem: US$ 1,84 · vs anteontem +12%
Tokens: 410k in / 38k out · incomplete: não
Cota OpenAI: 73% restante (janela)

<b>Saúde</b>
Gateway: ok · WhatsApp: ok · Telegram: ok
Doctor lint: 0 erro · audit: 1 aviso (ver host)

<b>Ações</b>
1. Lead atrasado: abrir /admin/leads?origem=whatsapp-claw&amp;status=novo
2. Aprovação de ferramenta pendente no Control UI
```

Regras de veredito:

| Veredito | Condição |
| --- | --- |
| `ok — sem ação` | Nenhum atrasado, nenhum handoff, saúde ok, custo dentro da faixa |
| `N ações hoje` | Lista numerada; cada item tem *onde clicar* (admin ou Control UI), nunca o telefone do cliente |
| `P0 — Claw parado` | Gateway down, WhatsApp desconectado, 401 no CRM, cota ~0 |

Faixa de custo (exemplo operacional, ajustar com 7 dias reais): alerta se ontem &gt; 1,5× a mediana dos 7 dias anteriores **ou** se `incomplete=true` em &gt; 10% dos turnos.

---

## 8. Plano de implementação (host do Claw, fora deste repo)

Não executar agora. Ordem pensada para qualidade, não para “um cron que pede ao modelo para inventar o dia”.

### Fase 0 — Inventário no Gateway (humano + `openclaw`)

1. Confirmar Gateway como serviço (`openclaw gateway status`), canais WhatsApp e Telegram, `allowFrom` do Lucas.
2. `openclaw doctor --lint` e `openclaw security audit` uma vez, à mão; anotar findings. Não `--fix` no automático.
3. Descobrir o user id Telegram do Lucas (`channels.telegram` / pairing). Digest **somente** para esse id.
4. Conferir se `CLAW_LEADS_SECRET` existe no host e se `POST /api/internal/leads/whatsapp` já funciona em produção. Se não, o bloco Leads fica `indisponível` até o Lucas aplicar a migration do #578 — **sem** o agente aplicar.
5. Mapear no workspace o que é “rascunho pendente” de verdade (arquivo, skill, exec approval). Sem esse mapa, o bloco Rascunhos mostra `não instrumentado` em vez de zero falso.

### Fase 1 — Coletor determinístico (P0)

Script `node` no host (argv explícito, sem `sh -lc` solto). Lê:

- Sessões/transcripts **locais** do OpenClaw: só metadados (session id interno, canal, timestamps, flags de erro/handoff). Redator recusa se o objeto tiver `phone`, `jid`, `body`, `text`, `caption`.
- CLI: `openclaw status --json` (se existir) / `openclaw status --usage`.
- `openclaw doctor --lint` (exit code + contagem de findings por severidade).
- Opcional: RPC `usage.cost` no intervalo `[ontem 00:00, hoje 00:00)` em `America/Sao_Paulo`.
- Opcional: `HEAD` ou `GET` de saúde do site **sem** corpo de lead. Enquanto não houver rota de resumo, **não** varrer `/admin/leads`.

Saída: um JSON no schema abaixo, gravado em `~/.openclaw/reports/YYYY-MM-DD.json` com permissão 0600. Falha o script (exit 2) se o redator achar PII — o cron então usa `failureDestination` para avisar “relatório recusado: PII”, não envia o JSON cru.

### Fase 2 — Formatador HTML (P0)

Função pura: JSON → string HTML &lt; 3500 chars. Sem rede. Testes unitários no repo do Claw (não neste). Casos: tudo zero; 1 atrasado; Gateway down; custo `incomplete`; texto com `<` e `&`.

Stdout do command job = HTML. Se a política for silêncio no dia limpo: stdout `NO_REPLY` **exceto** segunda-feira (heartbeat semanal de “ok”).

### Fase 3 — Automation OpenClaw

```bash
openclaw automations create "5 8 * * *" \
  --tz America/Sao_Paulo \
  --name "claw-digest-diario" \
  --command-argv '["node","/home/claw/garagem-claw/scripts/digest-telegram.mjs"]' \
  --announce \
  --channel telegram \
  --to "TELEGRAM_USER_ID_DO_LUCAS"
```

Por que `command` e não `message`/`agentTurn`:

- Zero token extra.
- Output reproduzível (o mesmo JSON gera o mesmo HTML).
- Sem injeção por conversa de cliente.
- Falha = exit ≠ 0 → notificação de falha do próprio scheduler ([delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery)).

Job **separado** para P0, intervalo curto, só saúde:

```bash
openclaw automations create "every 10m" \
  --name "claw-saude-p0" \
  --command-argv '["node","/home/claw/garagem-claw/scripts/health-p0.mjs"]' \
  --announce --channel telegram --to "TELEGRAM_USER_ID_DO_LUCAS"
```

O script P0 imprime `NO_REPLY` se Gateway + WhatsApp ok; só fala na transição ok→ruim (e, no máximo, um lembrete a cada 2 h se continuar ruim). Evita mute.

Teste: `openclaw automations run <job-id>` à tarde, conferir uma mensagem no Telegram, sem agendar `[preview]` neste repo.

### Fase 4 — CRM alinhado (P2, **outro** PR neste repo)

Só depois do digest local existir:

- `GET /api/internal/claw/resumo?dia=YYYY-MM-DD` com o mesmo Bearer.
- Resposta: `{ novos, aindaNovo, atrasado2h, fechados, perdidos, inbound24h }` — **inteiros**.
- `where source = 'whatsapp-claw'`; atraso = `leadResponseUrgency` já testado.
- Sem lista de leads, sem telefone, sem nota.
- Testes em `src/lib` com Prisma mock, iguais aos de `whatsapp-claw-lead.test.ts`.
- Não usar `revalidatePath` de ficha; não tocar estoque público.

Até lá, o digest declara a fonte: `conversas: gateway` e `leads: indisponível` ou `leads: só gateway`.

### Fase 5 — Qualidade contínua

- Comparar estimativa OpenClaw × fatura do provedor 1× por mês (humano). Ajustar `models[].cost`.
- Retenção dos JSON de digest: 30 dias, depois apagar. Transcripts de atendimento seguem a política do Gateway, não a do Telegram.
- Nunca ligar `/usage full` no canal WhatsApp do cliente (footer de custo vaza operação).

---

## 9. Código de exemplo (ilustrativo, não colar no site)

### 9.1 Schema do snapshot (sem PII)

```ts
export type ClawDigestSnapshot = {
  date: string; // YYYY-MM-DD em America/Sao_Paulo
  generatedAt: string; // ISO
  verdict: "ok" | "acoes" | "p0";
  leads: {
    source: "site" | "gateway" | "indisponivel";
    novos24h: number | null;
    aindaNovo: number | null;
    atrasado2h: number | null;
    fechados24h: number | null;
    perdidos24h: number | null;
  };
  conversas: {
    ativas24h: number;
    paradas2h: number;
    handoffHumano: number;
  };
  rascunhos: {
    instrumentado: boolean;
    aprovacoesFerramenta: number | null;
    mensagensNaoEnviadas: number | null;
  };
  ia: {
    usdOntem: number | null;
    usdAnteontem: number | null;
    tokensIn: number | null;
    tokensOut: number | null;
    incomplete: boolean;
    quotaLeftPct: number | null;
    quotaProvider: string | null;
  };
  saude: {
    gateway: "ok" | "down" | "desconhecido";
    whatsapp: "ok" | "down" | "desconhecido";
    telegram: "ok" | "down" | "desconhecido";
    doctorErros: number;
    auditAvisos: number;
  };
  acoes: string[]; // já redigidas, sem PII
};
```

### 9.2 Redação de PII (fail-closed)

```ts
const PII =
  /\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2}|[A-Z]{3}-?\d[A-Z0-9]\d{2}|\+?55\d{10,11}|@s\.whatsapp\.net)\b/i;

export function assertNoPii(value: unknown, path = "$"): void {
  if (typeof value === "string" && PII.test(value)) {
    throw new Error(`PII em ${path}`);
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (/phone|jid|body|text|caption|placa|cpf|chassi|renavam|name/i.test(k)) {
        throw new Error(`campo proibido: ${path}.${k}`);
      }
      assertNoPii(v, `${path}.${k}`);
    }
  }
}
```

Telefone e JID **não** são “anonimizáveis com os últimos 4 dígitos” neste digest: a finalidade não precisa deles. Minimização &gt; mascaramento.

### 9.3 HTML Telegram

```ts
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function formatDigestHtml(d: ClawDigestSnapshot): string {
  const veredito =
    d.verdict === "ok"
      ? "ok — sem ação"
      : d.verdict === "p0"
        ? "P0 — Claw parado"
        : `${d.acoes.length} ações hoje`;
  const linhas = [
    `<b>Garagem · Claw</b> · ${esc(d.date)}`,
    `<b>Veredito:</b> ${esc(veredito)}`,
    "",
    "<b>Saúde</b>",
    `Gateway: ${d.saude.gateway} · WhatsApp: ${d.saude.whatsapp}`,
  ];
  if (d.acoes.length) {
    linhas.push("", "<b>Ações</b>", ...d.acoes.map((a, i) => `${i + 1}. ${esc(a)}`));
  }
  const html = linhas.join("\n");
  if ([...html].length > 3500) throw new Error("digest acima de 3500");
  return html;
}
```

Montar o restante das seções no mesmo estilo (Leads / Conversas / Rascunhos / IA). Não usar MarkdownV2.

### 9.4 Envio direto (só se o announce do OpenClaw não bastar)

O caminho preferido é stdout → `--announce`. Fallback explícito à Bot API, com o token **já** configurado no canal Telegram do Gateway (não criar bot pago novo):

```http
POST https://api.telegram.org/bot<token>/sendMessage
{
  "chat_id": "<id do Lucas>",
  "text": "<html>",
  "parse_mode": "HTML",
  "disable_notification": true
}
```

`disable_notification` vira `false` só se `verdict === "p0"`.

### 9.5 O que um `agentTurn` *poderia* fazer — e por que não é a Fase 1

```bash
# NÃO usar como digest de qualidade
openclaw automations create "5 8 * * *" \
  --tz America/Sao_Paulo \
  --name "claw-digest-com-modelo" \
  --session isolated \
  --light-context \
  --announce --channel telegram --to "…" \
  "Leia os transcripts de ontem e resuma os clientes."
```

Isso viola LGPD da loja, gasta a cota de atendimento e é injetável. Se no futuro o Lucas quiser **uma frase** de contexto (“movimento fraco para segunda”), ela só pode ser gerada a partir do JSON já redigido, com `--light-context` e tools de arquivo **somente** no snapshot. Ainda assim é P3, depois do command job estável.

---

## 10. Como validar (quando for implementar)

No host do Claw:

```bash
openclaw gateway status
openclaw automations list
openclaw automations run <id-do-digest>
openclaw automations runs <id-do-digest>
```

Conferir: uma mensagem no Telegram do Lucas; nenhum telefone/placa; HTML renderiza negrito; dia limpo → `NO_REPLY` ou “ok — sem ação”; matar o Gateway no teste local → job P0 fala uma vez.

Neste repo, **agora**: nenhum teste de aplicação precisa mudar. `npm test`, `npm run lint` e `npx tsc --noEmit` devem passar no CI de docs (job `unit` sempre roda; e2e é pulado se só `docs/**` mudou).

Não rodar contra banco de produção, não criar `CLAW_LEADS_SECRET`, não imprimir tokens.

---

## 11. Relação com outras frentes

| Frente | Relação |
| --- | --- |
| #578 leads WhatsApp Claw | Base do bloco Leads; migration/segredo ainda são operação humana |
| #577 painel WPF | Destino futuro do mesmo JSON; não misturar PRs |
| #593 pixel sem texto de formulário | Mesma doutrina: operação interna não vai para Meta/GA4 |
| #605 qualidade da IA do avaliador de compra | Outro modelo (admin `/compra`); fora deste digest |
| Chat do site (`docs/areas/chat.md`) | Outro assistente; custo Gemini não entra neste total |
| `AdminDraft` / wizard de veículo | Rascunho de anúncio, não de conversa |

---

## 12. Recomendação

Implementar o digest **no OpenClaw**, como job `command` + JSON sem PII + HTML curto no Telegram do Lucas, com alerta P0 separado. Só depois, se o CRM estiver ligado em produção, abrir PR próprio neste site com `GET` de agregados. Não resumir conversas com modelo. Não criar serviço pago. Não tocar no site nesta frente.
