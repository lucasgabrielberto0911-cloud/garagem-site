# Orquestrador de agentes programadores de IA (fora deste repositório)

Data: 2026-12-01 (revisado 2026-12-02). Frente: **processo / coordenação** (não é tela do site).  
Escopo deste PR: **somente pesquisa**. Não altera visual, textos, layout, fluxos nem o DNA do site. Nenhuma implementação neste repositório além deste arquivo. O orquestrador, se existir, vive **fora** do `garagem-site` (máquina do Lucas, worktrees locais, painel Linear/GitHub, daemon).

Loja: **Garagem** (domínio `suagaragem.net`, Instagram `@suagaragem1`; nas artes a marca é Garagem). Stack do site: Next.js 16 App Router + React 19, Prisma 6, Postgres no Supabase, Vercel Hobby (`gru1`).  
PRs abertos conferidos para não duplicar: #577, #582–#595 e os drafts mais novos (#596–#614). Nenhum cobre orquestração de agentes de código. Há dezenas de PRs de pesquisa em `docs/melhorias/2026-12-01/<slug>.md`; este arquivo usa **slug próprio** e não edita os outros.

Este documento descreve o que o repo **já faz bem**, o que falta para coordenar vários agentes sem degradar qualidade, o que vale construir **fora** da loja, o que **não** vale, e um plano de implementação detalhado.

---

## Resumo

O gargalo de um time de agentes **não é o modelo**. É fila, posse exclusiva, isolamento de checkout, revisão de quem não escreveu o diff, detecção de travamento sem falso positivo, e orçamento (tokens + CI + deploys Hobby).

A Garagem **já tem** o núcleo certo: papéis (Grok Bot mergeia; Codex só pesquisa; Claude/Cursor/Antigravity implementam), **1 tarefa = 1 branch = 1 Draft PR**, exclusão por **área**, `scripts/agentes-conflitos.sh`, arquivos compartilhados só com ok do Lucas, preview Vercel sob demanda, produção intocável. Isso está alinhado com o que a literatura de 2025–2026 chama de *lane*: uma tarefa, um dono, um worktree/branch, um pacote de prova, merge humano.

O que **não** está: protocolo de *claim* atômico, worktree obrigatório no notebook (Claude + Antigravity no mesmo clone), heartbeat por **artefato** (commit/CI/status) em vez de silêncio, limite de WIP pela capacidade de **revisão** (não pelo número de sessões), ledger de custo, e revisão cruzada formal. O quadro `.agentes/em-andamento.md` está vazio na `main`; `QUADRO-AGENTES.md` é citado pelo script de conflitos e **não existe**.

Um orquestrador de qualidade **não** vira produto no Next.js, **não** auto-mergeia, **não** dispara 20 agentes no mesmo contrato, **não** gasta o teto de ~100 deploys Hobby, **não** aponta agentes para o banco de produção. Ele é um *scheduler* + *supervisor* sobre GitHub Issues já existentes.

Fontes-âncora (detalhadas na seção 8):

- Anthropic, *Building effective agents* e *How we built our multi-agent research system* (agentes ≈ 4× tokens de um chat; multi-agente ≈ 15×; a maior parte das tarefas de **código** não paraleliza bem).
- OpenAI Symphony (abr/2026): o tracker é o plano de controle; workspace isolado por issue; stall por inatividade de evento (`stall_timeout_ms` padrão 300_000 ms — agressivo demais para `npm run check`).
- Documentação oficial `git worktree`; Claude Code `--worktree` / `isolation: worktree`; Cursor Cloud Agents (VM por sessão).
- Sphinxstack *run-an-agent-swarm*, Continuum *Multi-agent development*, Compile Theory: WIP limitado pela revisão; worktree isola arquivo, não porta/banco/segredo.
- Estudos de revisão cruzada (2026): o ganho dominante é **sessão fresca**, não necessariamente outra família de modelo; o autor não deve ser o único juiz.

---

## 1. O que já é válido (não desmontar)

### 1.1 Papéis e autoridade de merge

| Agente | Papel hoje | Pode escrever código? | Merge na `main`? |
|---|---|---|---|
| Grok Bot | Coordena, divide, revisa CI/preview, squash-merge | Sim | **Sim** (autorizado 2026-10-10) |
| Codex (GPT) | Pesquisa/diagnóstico | **Não** (`docs/pesquisas/`) | Não |
| Claude Code | Implementa + vídeos complexos | Sim, branch `claude/<tema>` | Não |
| Cursor (cloud) | Segundo programador | Sim, branch `cursor/<tema>` | Não |
| Antigravity (Gemini) | Programador local em paralelo com Claude | Sim, branch `agy/<tema>` | Não |

Isso já implementa a regra de ouro da literatura: **quem escreve não mergeia**. Draft PR obrigatório. Prefixo de branch identifica o runtime, não substitui o tema da tarefa.

Arquivos: `AGENTS.md` (tabela e regras 1–10), `docs/GUIA-PARA-IAS-E-DESENVOLVEDORES.md` §11, `docs/ANTI-PATTERNS.md` (merge por agente = anti-padrão).

### 1.2 Partição por área e por arquivo compartilhado

Áreas: `ficha`, `estoque`, `home`, `admin`, `chat`, `seo`, `api/meta`, `infra`. Dois PRs abertos na **mesma área** de implementação são conflito. Pesquisa em `docs/melhorias/` pode coexistir **se** cada PR toca um arquivo distinto.

Arquivos globais (`layout`, `globals.css`, `schema.prisma`, `package.json` / lock, middleware) exigem ok do Lucas. Isso é o equivalente local de “não paralelizar o contrato”: dois agentes inventando o mesmo tipo compartilhado geram conflito semântico mesmo com worktrees limpos.

### 1.3 Detector de sobreposição de arquivos

`scripts/agentes-conflitos.sh` (e `npm run agentes:conflitos`):

- Antes de começar: `bash scripts/agentes-conflitos.sh <pasta-ou-arquivo>`.
- Antes do push: sem argumentos, compara o diff da branch com os PRs abertos.
- Saída 2 = pare.

Limitações honestas (não são motivo para jogar o script fora):

- Compara **caminho de arquivo**, não comportamento. Dois PRs podem mudar o mesmo contrato (`revalidatePublicStock`, tokens Tailwind, evento Meta) em arquivos diferentes.
- Consulta por pasta (`docs`) marca todos os PRs que tocam qualquer arquivo sob `docs/`. Consulta pelo arquivo **exato** deste relatório não colide.
- Depende de `gh` autenticado; só lê.

Manter o script. Um orquestrador deve **chamá-lo** antes de despachar, não substituí-lo por um segundo mecanismo incompatível.

### 1.4 Economia de Vercel Hobby e CI

Cada push e cada merge podem gerar deploy. O Ignored Build Step (`scripts/vercel-ignore.sh`) **pula** preview até label `preview` ou `[preview]`. Produção (`main`) sempre builda. Teto Hobby ~100 deploys/dia.

Isso já é política de custo. Um swarm que faz push a cada commit intermediário **quebra a loja** mesmo que os diffs sejam bons. O orquestrador tem de tratar “push” como recurso racionado, não como heartbeat.

### 1.5 Isolamento de produção, LGPD e fotos

- Sem `prisma db push`, migrate, seed ou e2e contra o banco real.
- Sem download de foto de produção / Storage (egress já estourou).
- Sem placa, CPF, telefone, chassi, RENAVAM para IA.
- Sem texto de formulário para Meta/GA4 (há PR #593).
- Sem serviço pago novo.

Qualquer orquestrador **herda** essas regras. Credencial de produção não entra no workspace do agente.

### 1.6 Instruções versionadas no repo

`AGENTS.md`, `docs/PRIMEIROS-PASSOS-IA.md`, `docs/areas/*.md`, `docs/prompts/{cursor,claude,codex,antigravity,chatgpt}.md`, `docs/runbooks/ambiente-agente.md`, templates de issue/PR. Isso é o `WORKFLOW.md` que a spec Symphony pede: política no repositório, não só na cabeça do coordenador.

### 1.7 Isolamento nativo por plataforma (já existe, usar)

| Runtime | Isolamento de arquivos | O que ainda colide |
|---|---|---|
| Cursor Cloud Agent | VM própria + clone próprio (doc Cursor: “run as many as you want in parallel”) | GitHub (mesma `main`, mesmos PRs, mesma cota Vercel/CI), labels, issues |
| Claude Code | `--worktree` / subagente `isolation: worktree`; bloqueia edit no checkout principal | Porta 3000, `.env`, Docker, Postgres local, `node_modules` |
| Codex | Threads + worktree exclusivo (padrão Thread Team / Symphony workspace) | Mesmos recursos locais se o worker for na máquina do Lucas |
| Antigravity local | **Não** isolado se compartilhou o clone do Claude | Checkout, index, porta, banco |

Conclusão: cloud já isola disco. O orquestrador da Garagem precisa isolar **o plano de controle GitHub** e, no notebook, **worktree + porta + DATABASE_URL local**.

---

## 2. Lacunas (o problema de verdade)

### 2.1 Quadro de posse é honorário

`.agentes/em-andamento.md` na `main` contém só o título. Agentes devem adicionar uma linha ao começar e remover ao terminar; na prática o arquivo fica vazio enquanto dezenas de PRs correm. Não há *compare-and-swap*: dois agentes podem “pegar” a mesma área no mesmo minuto.

`QUADRO-AGENTES.md` é citado em `scripts/agentes-conflitos.sh` e **não existe** no repo. Quem lê o aviso do script não acha o quadro.

GitHub Issues com `agente:claude` / `agente:cursor` / `area:*` existem como intenção, mas não há daemon que recuse despacho se a área já tem Draft aberto.

### 2.2 Worktree não é protocolo do repo

O processo oficial fala em branch/PR, não em `git worktree add`. Pesquisas antigas do Codex citam `/home/lucas/wt/codex` — evidência de que o notebook **já usou** worktrees, mas isso não está em `AGENTS.md`. Claude e Antigravity no mesmo diretório são a falha mais comum descrita por Codex Thread Team: “shared checkouts corrupt everything”.

Worktree **não** isola: `~/.ssh`, Docker daemon, porta 3000, `DATABASE_URL` no `.env` da home, cache do Next em outro caminho se mal configurado, e o remoto Git (force-push, merge). Continuum documenta essa lista; a Garagem tem o caso extra de **não** apontar worktree para o Postgres do Supabase.

### 2.3 Sem fila externa à memória do coordenador

O Grok Bot divide tarefas no chat. Se a sessão morre, a fila morre. Symphony e Sphinxstack concordam: a fila vive no tracker (Linear/GitHub), cada item tem id, definição de pronto, status, dono, timestamp de claim. Issues do GitHub já poderiam ser essa fila; faltam estados (`claimed`, `stalled`, `dead-letter`) e um claim atômico (label + comment + expect-etag, ou um arquivo JSON com lockfile).

Hoje (2026-12-02) há dezenas de Drafts simultâneos, quase todos pesquisa em `docs/melhorias/2026-12-01/`. Isso prova que o despacho escala; a **revisão** e o **merge** não. Continuum: coluna “pronto para revisão” crescendo significa sistema **mais lento**, não mais rápido.

### 2.4 Travamento mal definido

Não há heartbeat. Um Cloud Agent pode ficar 40 min em `npm run check` (sinal de vida) ou 40 min em loop de ferramenta (travado). Symphony usa `elapsed_ms` desde o último evento Codex, default **5 minutos** — curto demais para o `check` deste repo. Issue OpenAI/codex#16900 (2026): o pai interpreta silêncio de um filho em turno longo como stall, **refaz o trabalho**, duplica tokens e estoura o contexto.

Lacuna: progresso tem de ser **artefato** (commit, comentário de PR, log de teste com exit code, arquivo de status), não “o processo ainda está vivo”.

### 2.5 Revisão cruzada informal

O Grok Bot revisa CI/preview e mergeia. Não há passo obrigatório “agente B, sessão nova, sem ferramentas de escrita, revisa o pacote de prova do agente A”. Estudos 2026:

- *Fresh Eyes Beat a Second Family* (Stephens, replay pré-registrado): o ganho atribuído a “outra família de modelo” é em grande parte **sessão independente**; o autor ignora findings (2 de 6 bugs escapados tinham sido levantados e recusados).
- arXiv:2607.21656 (Opus 4.7 revisando GPT-5.5 sobe pass rate; o inverso **piora**). Revisão cruzada é **assimétrica**.
- arXiv:2610.01471: uma revisão fresca + uma cruzada cobre mais erros plantados do que duas revisões da mesma sessão; revisor fraco não acrescenta.

Lacuna: falta o contrato de revisor (read-only, input completo, veredito `MATERIAL` / `NADA` / `INCERTO`, evidência persistida). Sem isso, o Grok Bot vira único gargalo e único ponto cego.

### 2.6 Custo invisível

Custos reais deste repo, em ordem de dano:

1. **Deploy Vercel Hobby** (~100/dia). Push de 15 agentes estoura a cota e atrasa produção.
2. **GitHub Actions** (`npm ci`, Playwright em shards, migrations job). Cada PR dispara CI; retry em loop é dinheiro e fila.
3. **Tokens** (Cursor: pool semanal + crédito; Cloud Agent cobra o modelo selecionado, janela maior = mais tokens; ~US$ 2 de folga no teto para *iniciar* um Cloud Agent — fórum Cursor, 2026). Anthropic: multi-agente ≈ 15× um chat.
4. **Egress Supabase** (já estourou). Swarm que “confere foto” é incidente, não otimização.
5. **Disco local** (`node_modules` × N worktrees). Sphinxstack: disco livre ≥ agentes × 2 × tamanho do build frio.

Não há ledger por tarefa (`tokens_in`, `tokens_out`, `ci_minutes`, `pushes`, `previews`). Sem número, o coordenador não sabe quando parar.

### 2.7 Subagentes dentro de uma sessão ≠ time entre fornecedores

Claude Code *agent teams* (experimental), Cursor cloud subagents, Codex threads: coordenação **dentro** de um vendor. A Garagem mistura Grok + Claude + Cursor + Gemini + Codex. Um “orquestrador” que só existe no prompt do Grok Bot não vê heartbeat do Claude local. Falta um processo **vendor-agnostic** (issue + branch + worktree + proof bundle).

---

## 3. O que vale melhorar (prioridade × ganho × risco)

Escala: P0 = fazer antes de aumentar paralelismo; P1 = em seguida; P2 = refinamento. Ganho e risco: alto / médio / baixo. Tudo abaixo é **fora** do site, salvo onde diz “ajuste mínimo de docs/scripts”.

### P0-1 — Fila no GitHub Issues com claim atômico

- **Ganho:** alto. Uma fonte de verdade; acaba com duas IAs na mesma área.
- **Risco:** baixo se o claim for só label + comentário (não muda o site).
- **Por quê:** Symphony, Sphinxstack e Continuum coincidem: tracker = control plane. A Garagem já tem labels `agente:*` e `area:*`.
- **Como:** issue tem `area`, `agente` sugerido, definição de pronto, comando de aceite (`npm test && npm run lint`). Claim = `POST` de label `claimed:<agente>` **somente se** a área não tem Draft aberto (consulta `gh pr list` + `agentes-conflitos.sh`). Quem não consegue o claim não começa.

### P0-2 — WIP limitado pela revisão, não pelas sessões

- **Ganho:** alto (qualidade). Impede a fila de Drafts impilhada (#596–#614 como sintoma).
- **Risco:** baixo (política).
- **Regra inicial para a Garagem:** no máximo **2 lanes de implementação** ao mesmo tempo (ex.: Claude em `admin` + Cursor em `docs` de outro tema) e **N lanes de pesquisa read-only** até o teto de revisão do Grok Bot no mesmo dia. Continuum: 1 lane de implementação por revisor disponível + 1 lane de verificação. Subir o teto só se os diffs forem revisados no mesmo dia e o retrabalho não subir.
- **Não** disparar 8 Cloud Agents “porque o plano deixa”.

### P0-3 — Isolamento: 1 lane = 1 branch = 1 worktree (local) ou 1 VM (cloud)

- **Ganho:** alto contra corrupção de checkout.
- **Risco:** médio (disco, `node_modules`, `.env` copiado errado).
- **Local (Claude + Antigravity + Codex no notebook):** `git worktree add` a partir de `origin/main`, branch com prefixo do agente, `.env` só com `127.0.0.1`, porta derivada do id da lane, **nunca** URL de Supabase. Cloud Cursor: a VM já isola; o orquestrador só garante que a **issue** não está claimed.
- Fonte: [git-worktree](https://git-scm.com/docs/git-worktree), [Claude Code worktrees](https://code.claude.com/docs/en/worktrees).

### P1-1 — Stall por artefato, não por silêncio

- **Ganho:** médio-alto (para tokens duplicados e tarefas zumbi).
- **Risco:** médio se o timeout for curto (falso stall no `npm run check` / Playwright).
- **Regra:** janela de stall **≥ 3× o p95** de `npm run check` neste repo (medir; palpite inicial 45–90 min, não 5 min do default Symphony). Progresso válido: commit, comentário no PR, arquivo `.agentes/status/<id>.json` atualizado, log de teste com timestamp. Processo vivo sem artefato **não** conta. Após 3 ciclos sem artefato: pedido de status; se não houver, dead-letter com notas do que já foi feito (não recomeçar do zero). Três *releases* do mesmo item → vira investigação para **um** agente (Sphinxstack: pingue-pongue = item errado).

### P1-2 — Revisão cruzada obrigatória antes do Grok Bot mergear implementação

- **Ganho:** alto em bugs que o autor recusa; médio em docs.
- **Risco:** médio (custo de uma sessão extra; revisor fraco piora o diff — ver arXiv:2607.21656).
- **Contrato:** revisor em sessão **nova**, ferramentas de escrita **desligadas**, vê o pacote de prova completo (plano, diff, comandos, riscos). Veredito persistido no PR. Findings materiais exigem resposta do autor ou aceite explícito do Lucas/Grok Bot. Pesquisa-only pode pular se o coordenador estiver saturado.
- **Não** usar o mesmo modelo na mesma conversa como “revisor”. **Não** deixar o revisor mergear.

### P1-3 — Ledger de custo por tarefa e teto escrito

- **Ganho:** alto para Hobby e tokens; evita noite de swarm inútil.
- **Risco:** baixo.
- **Teto sugerido (ajustar com números reais do Lucas):**
  - Máx. **2 pushes** por PR até o lote final (CI local primeiro).
  - Label `preview` **só** no teste final.
  - Máx. **K** Cloud Agents simultâneos (começar em 3; o limite real é revisão + pool semanal).
  - Stop se deploys do dia ≥ 70% da cota Hobby, ou se o round de “defeitos encontrados / esforço” achatar (Sphinxstack: saturação).
  - Registrar modelo, janela de contexto, tokens se a API expuser, minutos de CI.
- Cursor: Cloud Agents consomem o pool do plano no preço do modelo; **não** há taxa extra de VM; janela maior aumenta tokens. Fonte: [Cloud Agents](https://cursor.com/docs/cloud-agent), [Models & Pricing](https://cursor.com/docs/models-and-pricing).

### P2-1 — Supervisor em ciclo fixo (fora do Next)

Daemon curto (5–15 min, não 4 min se o check demora): lê issues, despacha ociosos, libera stall, não inventa trabalho quando a fila zera. Symphony: *reconciliation* a cada tick. Parar com comando único testado enquanto alguém observa (Sphinxstack).

### P2-2 — Pacote de prova uniforme

Toda lane devolve os mesmos artefatos (Continuum): plano, diff no escopo, comandos + exit code, nota de risco (LGPD, cache, fotos, Vercel), handoff (base SHA, branch, dependências). O template de PR da Garagem **já pede** isso; falta recusar PR de implementação sem os checkboxes de `test`/`lint` preenchidos com evidência.

### P2-3 — Ajuste mínimo *neste* repo (só quando o Lucas pedir PR próprio)

Não neste PR. Candidatos futuros, um tema cada:

- Criar `QUADRO-AGENTES.md` ou preencher `.agentes/em-andamento.md` com schema YAML.
- Estender `agentes-conflitos.sh` para também listar PRs da **mesma `area:`** (hoje só path).
- Documentar worktree no `runbooks/ambiente-agente.md`.

Esses toques **não** são o orquestrador; são ganchos para o daemon externo.

---

## 4. O que NÃO vale melhorar (e por quê)

| Ideia | Por que recusar |
|---|---|
| Orquestrador **dentro** do Next.js / admin / nova rota Vercel | Fora do DNA da loja; consome Functions Hobby; mistura loja e fábrica de código. Pedido: entregar docs, implementar fora. |
| Auto-merge quando CI passa | Autorização explícita: só Grok Bot. Agente que mergeia o próprio diff ignora findings (Stephens). |
| Swarm de 8+ implementadores no mesmo dia | WIP > revisão; Hobby; CI; Anthropic: código tem poucas tarefas realmente paralelas. |
| Best-of-N (vários modelos, mesma tarefa, pegar o “melhor”) como padrão | Cursor recomenda isso para problema **difícil**; no dia a dia triplica tokens. Reservar a 1–2 fichas realmente travadas, nunca ao cadastro de veículo. |
| Duas IAs no mesmo arquivo “porque worktree isola” | Isola disco, não o merge. Compile Theory: integração é o custo escondido. |
| Checkout compartilhado Claude+Agy | Falha nº 1 dos times Codex. |
| Stall = processo sem stdout por 5 min | Falso positivo em `npm run check` / Playwright; duplica trabalho (codex#16900). |
| Revisor com ferramentas de escrita | Vira segundo autor e mistura autoria. |
| Revisão cruzada **sempre** Codex→Claude na direção que piora o pass rate | A direção importa (arXiv:2607.21656). Preferir sessão fresca do revisor mais forte no tipo de diff. |
| LLM-as-judge como único gate de merge | Anthropic usa judge para **eval de pesquisa**, não para substituir humano em código que vai a produção. |
| Agente com credencial de produção / Storage | Egress e LGPD. |
| `pkill -f` / matar por nome | Várias lanes no mesmo host; a regra deste ambiente exige PID específico. Continuum: capturar PID no launch. |
| Inventar tarefas quando a fila zera | Sphinxstack: primeiro rodar skills de teste; senão parar. Agente ocioso “melhorando” `globals.css` é incidente de marca. |
| Paralelizar DNA visual, copy, layout, fluxos | Pedido do Lucas: qualidade, não simplificar. Duas IAs no mesmo CTA/WhatsApp geram regressão de pixel e de Meta `AddToCart`. |
| Serviço pago de orquestração (nova SaaS) | “Não crie serviço pago novo.” GitHub Issues + script local bastam. |
| Linear Symphony como dependência obrigatória | A spec é útil; a Garagem já opera em GitHub. Trocar de tracker não aumenta qualidade. |
| Subagentes síncronos em cascata no Grok Bot para implementar a ficha | Anthropic: lead espera filhos; bottleneck. Para código da loja, 1 agente forte com `AGENTS.md` vence um comitê. |
| Worktree com `DATABASE_URL` de `*.supabase.co` | Produção intocável. |
| Preview em todo push do swarm | Cota Hobby. |
| Deixar o orquestrador reescrever escopo para “não ficar ocioso” | Continuum: orquestrador roteia; não inventa produto. |

---

## 5. Modelo mental recomendado para a Garagem

```
                    GitHub Issues (fila)
                           │
                           ▼
              Orquestrador (daemon fora do repo)
               - WIP cap
               - claim CAS por área + arquivos
               - cria worktree OU dispara Cloud Agent
               - supervisiona artefatos
               - nunca mergeia
                           │
          ┌────────────────┼────────────────┐
          ▼                ▼                ▼
     Lane pesquisa     Lane impl A      Lane impl B
     (Codex/Cursor     (claude/…)       (cursor/… VM)
      só markdown)
          │                │                │
          └────────┬───────┴────────┬───────┘
                   ▼                ▼
            Revisor fresco    (read-only)
                   │
                   ▼
              Grok Bot: CI + preview sob demanda + squash-merge
```

Três tipos de trabalho, três políticas:

1. **Pesquisa** (este PR): muitos em paralelo, um arquivo cada, sem CI de app, sem preview. Barato. Ainda assim: um tema por PR.
2. **Implementação de área**: no máximo uma lane por área; worktree/VM; proof bundle; revisor; Grok Bot.
3. **Arquivo compartilhado / DNA**: fila serial, ok do Lucas, nenhum paralelismo.

Anthropic: use multi-agente quando o valor paga 15× tokens **e** as subtarefas são independentes. Na Garagem isso descreve “várias pesquisas de qualidade no mesmo dia”, não “oito agentes na ficha”.

---

## 6. Plano de implementação (orquestrador **fora** deste repo)

Não aplicar neste PR. Ordem deliberada: política → isolamento → supervisor → revisão → custo. Pular direto ao daemon sem P0 produz swarm caro e diffs piores.

### Fase 0 — Política (1 arquivo no *outro* repo ou na home do Lucas)

Escrever `ORCHESTRATOR.md` fora do `garagem-site` (ou, depois, num PR próprio de docs de processo se o Lucas quiser versionar aqui). Conteúdo mínimo:

- WIP: 2 impl + N pesquisa.
- Claim: issue + área + `agentes-conflitos.sh`.
- Stop: cota Vercel, teto de tokens, saturação de revisão.
- Merge: somente Grok Bot.
- Segredos: nenhum no prompt; `.env` local só `127.0.0.1`.

### Fase 1 — Worktrees locais (Claude + Antigravity)

```bash
# a partir de um clone bare ou do main limpo
git fetch origin main
git worktree add -b claude/admin-fotos-pipeline ../garagem-claude-admin origin/main
git worktree add -b agy/seo-jsonld ../garagem-agy-seo origin/main
git worktree list

# cada lane recebe .env próprio — NUNCA copiar URL de produção
cp ../garagem-site/.env.example ../garagem-claude-admin/.env.local
# DATABASE_URL=postgresql://...@127.0.0.1:5432/garagem_claude_admin

# portas determinísticas (não “a primeira livre”)
# Claude: 3001  |  Agy: 3002  |  e2e: 3100+laneId
```

Limpeza (paths validados; sem `rm -rf` escolhido pelo modelo):

```bash
git worktree remove ../garagem-claude-admin
git worktree prune
```

Claude Code: `claude --worktree admin-fotos` (worktrees em `.claude/worktrees/`; gitignore). Fonte: docs Claude Code.

**Não** compartilhe `node_modules` entre worktrees de lockfile diferente. Aceite o custo de disco; é mais barato que lockfile misturado.

### Fase 2 — Claim atômico na issue

Exemplo de política (GitHub CLI; o daemon trata exit ≠ 0 como “não pegou”):

```bash
# recusa se a área já tem PR aberto
bash scripts/agentes-conflitos.sh src/app/admin || exit 2

AREA=admin
ISSUE=1234
AGENTE=claude

# claim visível
gh issue edit "$ISSUE" --add-label "claimed:${AGENTE}" --add-label "area:${AREA}"
gh issue comment "$ISSUE" --body "claim ${AGENTE} $(date -u +%Y-%m-%dT%H:%M:%SZ) worktree=../garagem-claude-admin"
```

Para ser realmente atômico contra duas máquinas, use a API com *if-match* no ETag da issue, ou um lock no objeto da issue (um comentário sentinela único). Arquivo Git no repo **não** é CAS bom: dois clones commitam a mesma linha.

### Fase 3 — Supervisor (pseudocódigo)

```ts
// daemon fora do Next.js — TypeScript/Node ou Python, tanto faz
type Lane = {
  issue: number;
  area: string;
  agent: "claude" | "cursor" | "agy" | "codex";
  branch: string;
  lastArtifactAt: number; // Date.now() do último commit/comentário/status
  pushes: number;
};

const STALL_MS = 60 * 60 * 1000; // 60 min: > p95 de check+e2e local; NÃO 5 min
const WIP_IMPL = 2;
const MAX_PUSHES = 2;

function isProgress(lane: Lane, now: number) {
  return now - lane.lastArtifactAt < STALL_MS;
}

function supervise(lanes: Lane[], queue: Issue[]) {
  const now = Date.now();
  for (const lane of lanes) {
    if (!isProgress(lane, now)) {
      requestStatus(lane); // 1 ping
      // se ainda morto no próximo ciclo: dead-letter com notas, NÃO redispatch silencioso
    }
    if (lane.pushes > MAX_PUSHES) pause(lane, "cota de push");
  }
  const implActive = lanes.filter((l) => l.agent !== "codex" && !isResearch(l)).length;
  if (implActive >= WIP_IMPL) return; // não despachar só porque há GPU/API ociosa
  const next = queue.find((i) => !blocked(i) && areaLivre(i.area));
  if (next) dispatch(next);
}
```

**Redispatch** só depois de dead-letter com contexto (“já alterou X; testes Y falharam”). Redispatch cego = tokens ×2 e dois PRs no mesmo tema.

Heartbeat **mínimo** que o worker deve emitir (arquivo local ou comentário):

```json
{
  "issue": 1234,
  "sha": "abc123",
  "files": ["src/lib/foo.ts"],
  "tests": { "cmd": "npm test", "exit": 0 },
  "updatedAt": "2026-12-02T01:00:00Z"
}
```

Processo vivo + `files` inalterado + `tests` ausente por um ciclo = **spin**, não progresso.

### Fase 4 — Revisor fresco

```text
Você é revisor, não autor.
Ferramentas de escrita: desligadas. Sem commit, sem push, sem gh pr merge.
Leia o pacote de prova. Classifique cada finding:
- MATERIAL: quebra regra AGENTS.md, LGPD, preço em vendido, cidade no público,
  revalidatePath em massa, foto de produção, DNA visual, teste vermelho.
- NIT: estilo fora do pedido; não bloquear merge.
- INCERTO: falta evidência de teste.
Não reescreva o patch. Não “aproveite para refatorar”.
```

O Grok Bot só squash-mergeia implementação com CI verde **e** revisão `MATERIAL=0` ou waiver explícito do Lucas.

### Fase 5 — Integração serial

Mesmo com worktrees paralelos, merge é **uma** fila (Compile Theory):

```bash
git checkout main && git pull --ff-only
git merge --no-ff claude/admin-fotos-pipeline
npm test && npm run lint   # se vermelho: revert, não emendar o próximo
# só então o segundo PR faz rebase na main nova — feito pelo dono da lane, não pelo outro agente
```

Nunca merge em lote de 5 branches para “ganhar o dia”.

### Fase 6 — Observabilidade e stop

- Um log de supervisão (uma linha por ciclo): idle, stalled, disk, queue, deploys restantes.
- Comando de pânico: lista PIDs gravados no launch, mata **esses** PIDs, `git worktree list` permanece para auditoria.
- Quando a fila zera: parar. Não inventar “melhorias visuais”.

### Fase 7 — O que **não** entra no daemon v1

- Auto-rebase da branch de outro agente.
- Auto-label `preview`.
- Acesso a Supabase/R2 de produção.
- Compra de ferramenta SaaS.
- Alterar `globals.css` / layout / Prisma por iniciativa do supervisor.

---

## 7. Como isso se aplica aos PRs abertos de 2026-12-02

| Observação | Lição |
|---|---|
| #577 painel WPF, #582–#595 implementação/reserva, #596–#614 pesquisas Cursor no mesmo diretório de data | Pesquisa paraleliza; implementação de `ficha`/`estoque` **não** deveria empilhar. |
| Vários agentes em `docs/melhorias/2026-12-01/*.md` | OK **porque** cada slug é um arquivo. Conflito só se dois editarem o mesmo path ou `docs/README.md`. |
| Script de conflitos em `docs/` acusa pasta inteira | Consultar o **arquivo** do slug, não o diretório pai, ao despachar pesquisa. |
| `.agentes/em-andamento.md` vazio | O honor system falhou na carga; o claim tem de ser a issue. |
| Hobby + muitos Drafts | Não ligar `preview` em lote. Grok Bot escolhe 1–2 PRs de implementação por dia para preview. |

Nada disto pede mudança de UI, copy, galeria, depoimentos, 404, WhatsApp ou financiamento. Financiamento continua **“em até 60x”** sem valor de parcela; vendido sem preço; cidade só no admin — o orquestrador apenas **recusa** lanes que violem essas regras no review.

---

## 8. Fontes

Documentação oficial e pesquisa primária (preferir estas):

1. [Git — git-worktree](https://git-scm.com/docs/git-worktree) — worktree ligado, uma branch por árvore, `lock`/`prune`/`remove`.
2. [Claude Code: parallel sessions with worktrees](https://code.claude.com/docs/en/worktrees) — `--worktree`, isolamento de edit no checkout principal, `isolation: worktree` em subagentes.
3. [Claude Code: run agents in parallel](https://code.claude.com/docs/en/agents) — subagentes vs agent view vs agent teams vs worktrees.
4. [Cursor Cloud Agents](https://cursor.com/docs/cloud-agent) — VM por agente, paralelismo, billing no preço do modelo, spend limit.
5. [Cursor Cloud Agent best practices](https://cursor.com/docs/cloud-agent/best-practices) — ambiente, secrets, AGENTS.md, skills.
6. [Cursor: best practices for coding with agents](https://cursor.com/blog/agent-best-practices) — worktrees nativos; best-of-N só em tarefa difícil.
7. [Cursor Models & Pricing](https://cursor.com/docs/models-and-pricing) — pool semanal, crédito, teto.
8. [Anthropic: Building effective agents](https://www.anthropic.com/research/building-effective-agents) — começar simples; agente custa latência e dinheiro.
9. [Anthropic: How we built our multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system) (13 jun 2025) — 4× / 15× tokens; código é mau fit para multi-agente síncrono; delegar com objetivo, formato, fronteira; evals pequenas primeiro.
10. [OpenAI: Symphony](https://openai.com/index/open-source-codex-orchestration-symphony/) (27 abr 2026) — tracker como control plane; workspace por issue; `stall_timeout_ms` (default 300000); não exigir `Done` se o workflow pede `Human Review`.
11. [openai/codex#16900](https://github.com/openai/codex/issues/16900) — falso stall em turno longo; heartbeat ≠ progresso.

Guias de engenharia (secundários, convergentes):

12. [Sphinxstack: run an agent swarm](https://sphinxstack.com/skills/run-an-agent-swarm/) — fila, claim, supervisor, stall em 3 ciclos, saturação, não inventar trabalho.
13. [Continuum: Multi-agent development](https://continuumcode.ai/guides/multi-agent-development/) (ago 2026) — WIP = revisão; proof bundle; worktree ≠ sandbox de porta/DB.
14. [Compile Theory: Managing Parallel Coding Agents](https://compiletheory.com/articles/from-ai-editor-to-agent-orchestrator-managing-parallel-coding-agents) — isolamento raso vs integração; merge um a um com testes.
15. [AR Labs: Multi-agent orchestration](https://arlabs.tech/engineering/multi-agent-orchestration) — claim que não expira sozinho; dead-letter após 3 falhas.
16. [amux: Multi-agent coding orchestrator](https://amux.io/guides/multi-agent-orchestrator-architecture/) — watchdog; alerta de stall.
17. [itmada/codex-thread-team](https://github.com/itmada/codex-thread-team) — 1 thread, 1 branch, 1 worktree; recusa time mode sem isolamento.

Revisão cruzada (2026):

18. [arXiv:2607.21656](https://arxiv.org/abs/2607.21656) — revisão cruzada assimétrica (Opus 4.7 ajuda GPT-5.5; o inverso piora).
19. [Stephens: Fresh Eyes Beat a Second Family](https://stephens.page/blog/fresh-eyes-beat-a-second-family/) — sessão fresca > “outra família”; autor que recusa finding.
20. [arXiv:2610.01471](https://arxiv.org/abs/2610.01471) — segunda revisão de modelo diferente ajuda no conjunto, não como substituto de sessão fresca.
21. [arXiv:2610.10961](https://arxiv.org/abs/2610.10961) — contrato de revisor: pool distinto, input completo, escrita bloqueada, evidência durável.

Interno (este repo): `AGENTS.md`, `docs/PRIMEIROS-PASSOS-IA.md`, `docs/ANTI-PATTERNS.md`, `scripts/agentes-conflitos.sh`, `docs/runbooks/ambiente-agente.md`, `docs/runbooks/preview-vercel.md`, `.github/pull_request_template.md`.

---

## 9. Critério de pronto de um orquestrador “bom o bastante”

Não medir “agentes rodando”. Medir:

- Lead time issue → Draft revisado.
- Retrabalho em 7 dias após merge.
- Conflitos de merge / arquivos tocados em dois PRs.
- Deploys Hobby no dia (meta: folga, não teto).
- Tokens por issue fechada (não por sessão iniciada).
- Falsos stalls (redispatch de tarefa que ainda estava no `npm run check`).
- Zero pushes com credencial de produção, zero download de foto, zero merge por autor.

Quando defeitos encontrados por unidade de esforço achatarem, **parar o round**.

---

## 10. Tarefas futuras (issues/PRs), se o Lucas quiser

Orquestrador em si: **outro repositório ou scripts na home**, nunca feature da loja.

Neste `garagem-site`, só com PR próprio e ok do Lucas:

1. Docs: worktree + porta + Postgres local no `runbooks/ambiente-agente.md`.
2. Criar `QUADRO-AGENTES.md` **ou** schema de `.agentes/em-andamento.md` (não os dois).
3. Estender `agentes-conflitos.sh` para `area:` além de path.
4. Checklist de proof bundle no template de PR (já quase existe).

Nenhuma dessas tarefas muda o site que o cliente vê.
