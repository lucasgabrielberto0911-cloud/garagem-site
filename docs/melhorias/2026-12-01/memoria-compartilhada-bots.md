# Memória compartilhada entre os bots da loja (OpenMemory, desligada até haver VM)

Pesquisa apenas. **Nenhum código do site foi alterado.** Visual, textos, layout e fluxos públicos e do admin permanecem como estão. Este documento descreve o que já é válido, as lacunas reais, o que vale melhorar (com prioridade, ganho, risco e fontes) e o que **não** vale. Qualidade acima de simplificação: não se recomenda “memória mágica na nuvem” no lugar das regras escritas, nem um vector store que engole placa, CPF ou conversa de cliente.

Marca nas artes: **Garagem**. Domínio `suagaragem.net`, Instagram `@suagaragem1`. Área: infra / coordenação de agentes (não é área de tela). Coordenação: PRs abertos conferidos em 2026-12-02 (`#577`, `#582`–`#595` e os mais novos até `#619`). Nenhum PR aberto trata de OpenMemory, Mem0, stores do Cursor ou memória entre Grok Bot / Claude / Cursor / Antigravity / Codex. Vários drafts em `docs/melhorias/2026-12-01/` existem; este arquivo é **outro slug**, para não colidir.

## Escopo desta frente

Definir um **plano de qualidade** para os bots da operação (não para o assistente público do site):

- o que compartilhar entre Grok Bot, Claude Code, Cursor Cloud, Antigravity e Codex;
- o que nunca entra na memória (LGPD e regra da loja);
- o papel da OpenMemory **desligada até existir VM**;
- alternativas que rodam no **notebook** ou são **grátis** (sem serviço pago novo).

Restrições permanentes:

- Nunca enviar placa, CPF, telefone, chassi, RENAVAM, e-mail de pessoa, nome de cliente, texto digitado em formulário de lead, foto de anúncio de produção ou chave de API para qualquer camada de memória ou para o modelo.
- Não criar serviço pago novo (Mem0 Custom, Supermemory pago, Zep Cloud, Basic Memory Cloud US$ 15/mês, claude-mem Pro).
- Não ligar memória no Assistente público (`src/app/api/chat/`) nem no avaliador de compra.
- Sem `prisma db push`, sem produção, sem `.env`, sem merge.
- OpenMemory **não sobe** nesta etapa. Cloud Agent deste ambiente já vê o namespace `openmemory` em erro: o Grok Bot só alcança esse servidor pelo tailnet a partir dos chats do notebook; daqui não há VM.

## Como a “memória” funciona hoje (mapa)

Há **quatro camadas reais**, nenhuma delas é OpenMemory.

| Camada | Onde | Quem lê | Persistência | Serve para |
|---|---|---|---|---|
| Regras canônicas | `AGENTS.md`, `docs/ANTI-PATTERNS.md`, `docs/areas/*`, `docs/prompts/*` | Todos os agentes no clone | Git | DNA da loja, o que nunca fazer |
| Coordenação viva | `.agentes/em-andamento.md` (hoje vazio), `gh pr list`, `scripts/agentes-conflitos.sh`, issues com `agente:*` e `area:*` | Quem lembra de consultar | Git + GitHub | Evitar dois PRs na mesma área |
| Histórico de decisões | `docs/decisions/`, `docs/pesquisas/`, `docs/CHANGELOG-AGENTES.md`, corpos de PR | Quem busca | Git | “já tentamos X” |
| Store do Cursor | `/cursor/stores/self` (esta run), `/cursor/stores/user` (pessoal), `/cursor/stores/bot` | Só agentes Cursor desta conta / deste Project | Infra Cursor, fora do Git | Preferências da sessão; **não** chega no Claude Code nem no Antigravity |

O script `agentes-conflitos.sh` ainda pede para atualizar `QUADRO-AGENTES.md`, arquivo **inexistente** no repo. A coordenação documentada aponta para `.agentes/em-andamento.md`, que nesta base está só com o título.

O Assistente do site (`src/lib/chat-prompt.ts`, `chat-turn.ts`) tem regras fixas e cache de estoque; **não** tem memória de visitante entre sessões além do que cabe no turno. O avaliador de compra já sanitiza PII **antes** da NVIDIA (`src/lib/admin-ai/redact.ts`, `purchaseAiPayload`). Rate limit do chat público, sem Upstash, cai em memória **do pod** (`src/lib/launch-readiness.ts`) — isso é anti-abuso, não memória compartilhada de bots.

## O que já está bom e é válido

Não substituir estes contratos por um vector store. São decisões corretas e alinhadas à literatura de 2025–2026.

| Ponto | Por que é válido | Onde |
|---|---|---|
| Fonte de verdade no Git, em português | Humano e IA leem o mesmo texto; diff, blame e PR revisam. Não depende de VM nem de MCP. | `AGENTS.md`, `docs/` |
| 1 tarefa = 1 branch = 1 Draft PR, prefixo por agente | Evita dois escritores na mesma área; o Grok Bot mergeia. | `AGENTS.md` |
| Conflito por **arquivo** via `gh pr list` | Detecta sobreposição real, não só “área” subjetiva. | `scripts/agentes-conflitos.sh` |
| Áreas nomeadas (`ficha`, `estoque`, `admin`…) | Coordenação humana simples; cabe no prompt. | `docs/areas/`, labels GitHub |
| Regras de PII já no código de IA do painel | Placa/CPF/telefone/chassi/RENAVAM não vão à NVIDIA; cache sem texto em claro. | `redact.ts`, `nvidia-client.ts` |
| Chat público isolado | Estoque via cache público; vendido sem preço; sem cidade do veículo. | `docs/areas/chat.md` |
| Proibição de egress de foto | Memória de agentes não pode “lembrar” baixando o bucket. | `AGENTS.md` |
| Docs de pesquisa não mudam o site | Codex e este tipo de PR já usam `docs/pesquisas/` e agora `docs/melhorias/`. | `docs/pesquisas/README.md` |
| Stores pessoais do Cursor separados do store do Project | A documentação do Cursor (dez/2026) isola `/cursor/stores/user` dos colegas. | [Cursor Projects](https://cursor.com/docs/agent/projects) |

Isso já segue, na prática: **minimização** (LGPD art. 6º, III), **privacy by design** (art. 46), **não treinar/indexar o que não precisa**, e **instruções persistentes no prompt** em vez de “o modelo lembra sozinho” ([Cursor Rules / AGENTS.md](https://cursor.com/docs/rules); [Guia RAG — Gov.br](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial/publicacoes/guia-de-rag)).

## Lacunas (o que hoje é frágil ou incompleto)

### 1. OpenMemory mudou de natureza em 2026 — e nesta operação está desligada

O nome **OpenMemory** hoje **não** é o Docker local de 2025.

- Julho/2026: pasta `openmemory/` removida do monorepo `mem0ai/mem0` (PR #6530 / commit `ea2ee075`). O README legado avisa sunset e aponta para `cd server && make bootstrap` ([cópia histórica](https://github.com/mem0ai/mem0/blob/3e6ab394/openmemory/README.md)).
- O repositório `mem0-mcp` foi **arquivado**; o MCP oficial é **hospedado**: `https://mcp.mem0.ai/mcp`, “nothing runs on your machine”, memórias no **conta Mem0**, não no notebook ([docs Mem0 MCP](https://docs.mem0.ai/platform/mem0-mcp)).
- `mem0.ai/openmemory` ainda vende “local-first”; a documentação operacional contradiz isso. Tratar o marketing como fonte é erro.
- Neste Cloud Agent o namespace MCP `openmemory` está em **erro**: só o Grok Bot, via tailnet do notebook, alcança o servidor. **Até haver VM (ou o notebook ligado no tailnet para todos), a decisão de deixar desligado está correta.**

Subir o MCP hospedado da Mem0 **agora** seria: (a) tratamento internacional de dado operacional; (b) extração de fatos com LLM de terceiro (depois de 30 dias exige BYOK e o texto **é enviado ao provedor** — [FAQ de preço](https://docs.mem0.ai/platform/pricing)); (c) risco de virar uso pago (billing por excesso). Isso fere a regra “não criar serviço pago novo” e a LGPD de minimização.

### 2. Cada família de bot tem memória incompatível

| Bot | Memória nativa | Cruza com os outros? |
|---|---|---|
| Cursor Cloud | Stores + (opcional) Cursor Project Context | Só outros Cursor no mesmo Project/time |
| Claude Code | `CLAUDE.md` + memória local do produto | Não |
| Antigravity | Clone + `.agentes/em-andamento.md` se alguém escrever | Só via Git |
| Codex | Relatórios em `docs/pesquisas/` | Só via Git |
| Grok Bot | MCP OpenMemory no tailnet (hoje quebrado da nuvem) | Só se a VM existir |

Resultado observado nesta data: dezenas de PRs de pesquisa simultâneos no mesmo diretório `docs/melhorias/2026-12-01/`. O Git evita conflito de **arquivo**; **não** evita dois agentes pesquisarem o mesmo tema sem saber. Memória compartilhada de qualidade começaria por **ocupação de tema**, não por embedding.

### 3. O quadro vivo não é usado

`.agentes/em-andamento.md` está vazio. `QUADRO-AGENTES.md` não existe. Sem isso, OpenMemory só copiaria o caos: o modelo “lembraria” PRs velhos, branches mortas e decisões já revertidas (OWASP **LLM04 Data and Model Poisoning** e **LLM08 Vector and Embedding Weaknesses** — [Top 10 2025](https://genai.owasp.org/llm-top-10/)).

### 4. Não há contrato do que pode ser gravado

Sem schema, um agente “prestativo” grava: trecho de lead, placa de teste, `DATABASE_URL`, print de admin, nome de comprador. O código do avaliador já prova que isso acontece se ninguém filtrar (`redactPurchaseText` existe **porque** o risco é real). Memória de bots sem o mesmo filtro é regressão de LGPD.

### 5. Memória vetorial sem curadoria piora qualidade

Literatura de RAG (Gov.br, 2025) e OWASP LLM08: embedding de texto misto (regra + anedota + PII + “acho que o Lucas disse”) faz o modelo recuperar o trecho errado com confiança. Na Garagem, a fonte canônica **já está** em `AGENTS.md`. Um índice semântico só agrega se guardar **fatos curtos, datados, com dono e validade** — não transcripts.

### 6. Cloud Agent ≠ notebook

Mesmo Basic Memory / Engram / Mem0 OSS no laptop **não aparecem** neste ambiente, a menos que: (i) a memória viva no **Git** que o Cloud Agent clona, ou (ii) exista **VM/self-hosted worker** no mesmo tailnet (é o desenho atual da OpenMemory do Grok Bot). Plano que ignore isso falha na prática.

## O que vale a pena melhorar

Ordem de impacto × esforço. Qualquer implementação futura = **PR próprio**, só docs/processo de agentes, sem mexer em ficha/estoque/chat público.

### P0 — Contrato de memória no Git (grátis, já funciona na nuvem e no notebook)

**Ganho:** todos os bots, inclusive Cloud Agents sem MCP, passam a ter a mesma lista de “o que está em andamento”, “o que já foi decidido”, “o que é proibido lembrar”. Zero infra nova. Zero serviço pago.

**Risco:** arquivo vira lixo se ninguém podar. Mitigação: schema rígido, validade, um arquivo por tipo, CI de PII (regex) **depois**, em PR separado.

**O que gravar (allowlist):**

| Tipo | Exemplo | TTL sugerido |
|---|---|---|
| `ocupacao` | agente, branch, área, arquivos, PR | até o PR fechar |
| `decisao` | “nunca `revalidatePath("/estoque/[id]", "page")`” | até ADR contradizer |
| `armadilha` | “teste de galeria sem isolar `R2_*` bate no bucket” | 90 dias, renovar |
| `medicao` | “LCP da home no preview X = …” sem URL de foto real | 90 dias |
| `anti-duplicata` | “pesquisa de memória compartilhada = este doc / este PR” | até o merge |

**O que nunca gravar (denylist):** placa, CPF, CNH, RG, telefone, e-mail de pessoa, chassi, RENAVAM, endereço de cliente, texto livre de formulário, valor de parcela, preço de venda nominado a pessoa, dump de `.env`, tokens, URLs `*.supabase.co/storage`, `/api/fotos/` de produção, PII de lead (`LeadVenda`, clientes, promissórias).

Formato sugerido (Markdown estável, não binário):

```markdown
# .agentes/memoria/2026-12-02-ocupacao.md
---
tipo: ocupacao
agente: cursor
branch: cursor/memoria-compartilhada-bots-b1c2
area: infra
arquivos:
  - docs/melhorias/2026-12-01/memoria-compartilhada-bots.md
pr: null
expira: 2026-12-16
pii: false
---

Pesquisa de memória compartilhada entre bots. Não implementar site.
```

Isso **é** a memória compartilhada de qualidade no curto prazo. OpenMemory, quando existir VM, só indexa **este** corpus já limpo — nunca o Postgres da loja.

### P1 — Notebook: MCP local-first em Markdown (grátis), apontando para o mesmo corpus

**Ganho:** Claude Code, Cursor local e Antigravity no laptop buscam por significado (“qual a regra de ISR da ficha?”) sem mandar o texto para a Mem0.

**Risco:** AGPL-3.0 do Basic Memory se a loja **distribuir** um serviço derivado; uso interno no notebook do Lucas, lendo arquivos do repo, é o caso típico de ferramenta local. Ainda assim **não** embutir Basic Memory no app Next.js (copyleft no produto da loja). Alternativa MIT/Apache: `@modelcontextprotocol/server-memory` (JSONL, busca por substring — fraco, mas oficial) ou **Engram** (Go + SQLite FTS5, MIT, git-sync, sem Docker obrigatório) — [comparativo 2026](https://mnemoverse.com/docs/library/memory-mcp-servers-compared).

Recomendação de qualidade (não a mais simples): **Basic Memory local** **ou** um índice FTS no próprio `.agentes/memoria/` com o MCP oficial só se o Basic Memory for recusado por licença. Os arquivos continuam no Git; o MCP é só o leitor.

Exemplo de MCP no notebook (não commitar chave; não usar no Cloud Agent até a VM):

```json
{
  "mcpServers": {
    "garagem-memoria": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"]
    }
  }
}
```

O projeto do Basic Memory deve ser o diretório `.agentes/memoria/` do clone (não `~/basic-memory` genérico, para não misturar vida pessoal com a loja).

**Não** ligar o tier Cloud US$ 15/mês ([basicmemory.com](https://github.com/basicmachines-co/basic-memory/)).

### P2 — Quando existir VM: Mem0 **OSS** (Docker) + LLM local, MCP só na rede privada

**Ganho:** busca semântica de decisões + auditoria (`/docs` da API, chaves por agente) para Grok Bot, Claude e Cursor **ao mesmo tempo**, sem conta Mem0 e sem BYOK para OpenAI.

**Risco:** Compose oficial do `server/` usa OpenAI por padrão (`gpt-5-mini` + `text-embedding-3-small`) e Postgres+pgvector ([overview OSS](https://docs.mem0.ai/open-source/overview), [server README](https://github.com/mem0ai/mem0/blob/main/server/README.md)). Se alguém subir com a chave padrão, **todo fato extraído sai do Brasil**. Qualidade aqui = **Ollama + embedder local obrigatórios** antes do primeiro `add`.

O servidor OSS **não** expõe MCP oficial (issue comunitária #6370). Qualidade > atalho: um **adaptador MCP fino** na VM (stdio/HTTP na Tailscale) que só chama `POST /memories` depois do filtro de PII, em vez do MCP hospedado `mcp.mem0.ai`.

Esboço de config local (biblioteca, notebook ou VM) — fatos **já sanitizados**:

```python
from mem0 import Memory

config = {
    "llm": {
        "provider": "ollama",
        "config": {"model": "llama3.1:8b", "ollama_base_url": "http://127.0.0.1:11434"},
    },
    "embedder": {
        "provider": "ollama",
        "config": {"model": "nomic-embed-text", "ollama_base_url": "http://127.0.0.1:11434"},
    },
    "vector_store": {
        "provider": "qdrant",
        "config": {"path": "/var/lib/garagem-mem0/qdrant"},
    },
    "custom_instructions": (
        "Extraia só decisões de engenharia da loja Garagem. "
        "Recuse placa, CPF, telefone, chassi, RENAVAM, nomes de pessoas, "
        "valores de parcela e qualquer dado de cliente ou lead. "
        "Se o texto tiver dado pessoal, não grave memória."
    ),
}

memory = Memory.from_config(config)
memory.add(
    [{"role": "user", "content": "ISR da ficha: revalidatePublicStock() por slug, nunca revalidatePath da pasta."}],
    user_id="garagem-ops",
    agent_id="cursor",
    metadata={"tipo": "decisao", "pii": False},
)
```

Portas só em `127.0.0.1` ou Tailscale; nunca na Vercel Hobby e nunca em `gru1`.

### P3 — Cursor Projects / store compartilhado **só** para a frota Cursor

**Ganho:** workers Cursor no mesmo Project leem `/cursor/stores/self` sem Git. Documentado em nov/2026 ([Projects multiplayer](https://cursor.com/blog/projects-multiplayer), [docs](https://cursor.com/docs/agent/projects)).

**Risco:** Claude, Codex e Antigravity **não leem** esse store. Tratar como cache da família Cursor, com espelho no Git (P0) senão a “memória da loja” parte ao meio. Automations do Cursor têm `MEMORIES.md` fora do disco de trabalho — útil, mas **envenenável** por input não confiável (a própria doc avisa). Não ligar automations que ingiram comentários de issue pública sem filtro.

## O que **não** vale melhorar (e por quê)

| Tentação | Por que não |
|---|---|
| Ligar `https://mcp.mem0.ai/mcp` “no plano Free” | Memória sai do notebook; após 30 dias BYOK manda o texto ao LLM de terceiro; excesso vira billing; Graph Memory é Custom. Fere “sem serviço pago novo” e minimização. Fontes: [Mem0 MCP](https://docs.mem0.ai/platform/mem0-mcp), [Pricing FAQ](https://docs.mem0.ai/platform/pricing). |
| Restaurar OpenMemory sunset (`curl …/openmemory/run.sh`) | Código morto, default OpenAI, MCP local **removido de propósito**. Dívida de segurança. |
| Memória no Assistente público / transcripts de visitante | Cliente não consentiu memória de longo prazo; texto de formulário já é proibido na Meta/GA4; chat não pode herdar orçamento nem PII. |
| Indexar Postgres (clientes, leads, vendas, documentos) | LGPD art. 6º (necessidade) + regra explícita da loja. O avaliador **já** redige; a memória de bots não pode ser o caminho de volta. |
| Supermemory, Zep Cloud, Membase, Mnemoverse hosted, Basic Memory Cloud | Serviço novo, dado fora do controle, vários pagos. |
| Substituir `AGENTS.md` por busca vetorial | Regras de negócio (vendido sem preço, 60x sem valor de parcela, marca Garagem) precisam ser **injetadas sempre**, não “recuperadas se o score passar”. |
| Um único `user_id` com dump de chat dos agentes | OWASP LLM01 (injeção) + LLM04 (envenenamento): um PR malicioso ou um comentário vira “fato”. |
| Memória com foto / URL de Storage | Egress Supabase já estourou; AGENTS.md proíbe. |
| `force-dynamic` ou rota Next só para memória | Fora do escopo do site; custa Hobby. |
| Commits de memória com PII “porque o CI não lê” | GitHub é cópia permanente; titular pode pedir acesso/eliminação. |

## Privacidade e LGPD (plano de qualidade)

Base: [Lei 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) arts. 6º (finalidade, necessidade, prevenção), 7º (bases legais), 46 (segurança); [Guia RAG Gov.br](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial/publicacoes/guia-de-rag); [Guia IA generativa Gov.br](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial/publicacoes/guia-ia-generativa); [padrões RIPD/ANPD sobre IA, 18/11/2026](https://www.gov.br/anpd/pt-br/assuntos/noticias/rede-ibero-americana-de-protecao-de-dados-presidida-pela-anpd-aprova-padroes-para-uso-de-ia); OWASP LLM02 (Sensitive Information Disclosure), LLM08 (embeddings).

Regras operacionais para **qualquer** backend (Git, Basic Memory, Mem0 OSS, OpenMemory futura):

1. **Finalidade única:** ajudar bots de desenvolvimento a não repetir erro e não colidir. Não é CRM, não é atendimento, não é treino de modelo da loja.
2. **Dado pessoal de cliente/lead = zero.** Anonimizar “João da Silva, placa ABC1D23” não basta se a combinação marca+modelo+km+dia identifica a venda (guia Gov.br: mascarar CPF não impede reidentificação).
3. **Filtro na escrita, não só na leitura.** Igual `redactPurchaseText`: se o regex bater, **recusa o `add`**. Memória já gravada com PII é incidente: apagar na origem (Git history rewrite só com o Lucas; no vector store, `delete`).
4. **Dois espaços:** `ops` (agentes) e **nunca** `publico` (visitante do site).
5. **Transferência internacional:** MCP Mem0 hosted e BYOK OpenAI/Anthropic = transferência. Sem VIP, sem DPA da loja, **não usar**. Ollama na VM/notebook mantém o ciclo no equipamento.
6. **Direitos do titular:** se um dia um dado pessoal entrar, precisa dar para achar e apagar (`delete_memory` / `git grep` / dashboard). Por isso o schema exige `pii: false` explícito.
7. **Logs:** não gravar prompt completo nem memória recuperada em log de CI ou Vercel.
8. **Automations:** comentário de issue/PR é input não confiável (LLM01). Só promover a `decisao` o que um humano (Lucas) ou o Grok Bot já consolidou em docs.

Filtro mínimo (espelha o espírito de `src/lib/admin-ai/redact.ts`; **não** copiar PII de teste real):

```ts
const BLOQUEIO = [
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,           // CPF
  /\b[A-Z]{3}-?\d{4}\b/i,                        // placa antiga
  /\b[A-Z]{3}\d[A-Z]\d{2}\b/i,                   // Mercosul
  /\b(renavam|chassi|vin)\b/i,
  /\b(\+?55)?\s?\(?\d{2}\)?\s?9?\d{4}-?\d{4}\b/, // telefone
  /\b[\w.-]+@[\w.-]+\.\w{2,}\b/,
  /\b(DATABASE_URL|SECRET|TOKEN|API_KEY)\b/i,
];

export function memoriaPermitida(texto: string): boolean {
  return !BLOQUEIO.some((re) => re.test(texto));
}
```

Na implementação, reutilizar `redactPurchaseText` em vez de uma regex paralela fraca.

## Comparativo das alternativas (notebook / grátis)

| Opção | Custo | Onde o dado fica | MCP | Serve Cloud Agent hoje | Qualidade para a loja |
|---|---|---|---|---|---|
| Git `.agentes/memoria/` + docs atuais | Zero | Repo | Não precisa | **Sim** | Melhor custo/benefício; audível |
| Cursor Project store | Incluso no plano Cloud | Infra Cursor | Nativo Cursor | Só Cursor | Complemento, não fonte única |
| Basic Memory local | Zero (Cloud é pago — **não**) | Disco + Git | Sim | Não, até VM | Melhor MCP local se licença AGPL for aceita no notebook |
| Engram | Zero | SQLite + git sync | Sim | Não, até VM | Forte se quiser MIT e um binário só |
| `@modelcontextprotocol/server-memory` | Zero | JSONL | Sim | Não, até VM | Fraco (substring); só protótipo |
| Mem0 OSS + Ollama | Zero de vendor; hardware | VM/notebook | REST; MCP próprio | Sim, **depois** da VM/Tailscale | Melhor longo prazo **com** filtro PII |
| Mem0 Platform MCP | Free com limite; BYOK depois; Custom pago | Conta Mem0 + LLM terceiro | Sim, hosted | Sim (HTTPS) | **Não usar** |
| OpenMemory legado Docker | Zero, mas abandonado | Local + OpenAI default | Era local | — | **Não usar** |
| OpenMemory/tailnet atual | Já existe, **desligada** | Notebook do Lucas | Sim, se a VM/tailnet estiver up | Não neste Cloud Agent | Ligar só com P0+filtro, na VM |

## Plano de implementação (quando o Lucas autorizar — outro PR)

Nada disto entra neste PR. Ordem obrigatória: **P0 no Git → filtro PII → MCP no notebook → VM/Mem0 OSS**. Pular para OpenMemory hosted quebra qualidade e LGPD.

### Etapa A — Corpus no repo (1 PR, só `.agentes/` + docs de processo)

1. Criar `.agentes/memoria/README.md` com allowlist/denylist deste documento.
2. Preencher `.agentes/em-andamento.md` no início/fim de cada tarefa (a regra **já existe** e não é cumprida).
3. Ou criar `QUADRO-AGENTES.md` **ou** corrigir a mensagem do `agentes-conflitos.sh` para o arquivo que de fato existe (hoje a linha 70 mente).
4. Template de nota `tipo` + `expira` + `pii: false`.
5. Teste unitário do filtro (fixtures **sintéticas**, nunca lead real).
6. `bash scripts/agentes-conflitos.sh .agentes` antes do push.

### Etapa B — Notebook (sem Vercel, sem produção)

1. Instalar Basic Memory **ou** Engram só na máquina do Lucas.
2. Apontar o vault para `.agentes/memoria/`.
3. Round-trip: gravar “financiamento só em até 60x, sem valor de parcela”; em **outro** cliente MCP, recuperar a frase.
4. Tentar gravar CPF fictício `000.000.000-00` e **exigir recusa**.
5. Não expor porta 0.0.0.0.

### Etapa C — VM (condição da OpenMemory)

1. VM no mesmo tailnet do Grok Bot (é o bloqueio atual do MCP `openmemory`).
2. Docker: Qdrant ou pgvector + Ollama (`nomic-embed-text` + modelo 8B). Sem `OPENAI_API_KEY` no `.env` da memória.
3. Adaptador MCP privado (não `mcp.mem0.ai`).
4. Ingestão **somente** de arquivos `pii: false` do Git (cron `git pull` + `add` com `infer` cuidadoso).
5. Dashboard Mem0 OSS só em localhost/Tailscale.
6. Runbook em `docs/runbooks/` (PR próprio de infra): backup do volume, como apagar memória, o que fazer em incidente de PII.
7. Só então religar o MCP que o Grok Bot já espera — com o mesmo contrato de conteúdo, não um dump de chats.

### Etapa D — Explicitamente fora

- Site Next.js, Prisma, Supabase, chat público, Pixel/GA4, fotos.
- Conta Mem0 Platform, chave `MEM0_API_KEY` na Vercel, `npx mcp-add` nos Cloud Agents.

### Critérios de pronto (qualidade)

- Um fato de `decisao` gravado no Git é recuperado por Cursor **e** Claude no notebook **e** (após C) pelo Grok Bot, com o mesmo texto.
- Tentativa de gravar placa/CPF/telefone falha nos três caminhos.
- `AGENTS.md` continua a fonte das regras duras; a memória só aponta para o arquivo (`ver AGENTS.md § Cache`).
- Nenhum retrieve manda o modelo “lembrar” valor de parcela ou cidade do veículo.
- Nenhuma foto de produção foi baixada para “enriquecer” memória.

## Relação com PRs abertos (não duplicar)

| PR | Sobreposição? |
|---|---|
| `#605` qualidade IA `/admin/compra` | Não implementar memória no avaliador. Reaproveitar **depois** o `redactPurchaseText`. |
| `#619` leads admin LGPD | Não indexar tela de leads. |
| `#590` Origin no POST do chat | Chat público continua sem memória de visitante. |
| `#577` painel Windows | Fora. |
| `#582`–`#595`, `#596`–`#618` | Telas/SEO/e2e; este PR só o slug de memória. |

## Fontes

1. [Mem0 — Open Source Overview](https://docs.mem0.ai/open-source/overview) (OSS: library vs `server/`, defaults OpenAI).
2. [Mem0 — Platform vs Open Source](https://docs.mem0.ai/platform/platform-vs-oss) (graph/decay/Dream só na Platform; OSS = controle do dado).
3. [Mem0 MCP](https://docs.mem0.ai/platform/mem0-mcp) (hosted `mcp.mem0.ai`, memórias na conta Mem0).
4. [Mem0 Pricing FAQ](https://docs.mem0.ai/platform/pricing) (Free 30 dias; depois BYOK; texto vai ao provedor).
5. [Mem0 server README](https://github.com/mem0ai/mem0/blob/main/server/README.md) (`make bootstrap`, dashboard `:3000`, API `:8888`).
6. [OpenMemory legado — aviso de sunset](https://github.com/mem0ai/mem0/blob/3e6ab394/openmemory/README.md).
7. [Comparativo Memory MCP 2026 (Mnemoverse Docs, atualizado 14/11/2026)](https://mnemoverse.com/docs/library/memory-mcp-servers-compared) — OpenMemory removida em 29/07/2026; Basic Memory, Engram, server-memory.
8. [Basic Memory — README](https://github.com/basicmachines-co/basic-memory/) e [quickstart local](https://docs.basicmemory.com/start-here/quickstart-local).
9. [Cursor Projects](https://cursor.com/docs/agent/projects) e [anúncio multiplayer (10/11/2026)](https://cursor.com/blog/projects-multiplayer).
10. [Cursor Automations — Memories](https://cursor.com/docs/cloud-agent/automations) (envenenamento por input não confiável).
11. [OWASP Top 10 for LLM Apps 2025](https://genai.owasp.org/llm-top-10/) — LLM01, LLM02, LLM04, LLM08.
12. [LGPD — Lei 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
13. [Guia de Introdução ao RAG (Gov.br)](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial/publicacoes/guia-de-rag).
14. [Guia de boas práticas de IA generativa (Gov.br)](https://www.gov.br/governodigital/pt-br/infraestrutura-nacional-de-dados/inteligencia-artificial/publicacoes/guia-ia-generativa).
15. [RIPD/ANPD — padrões de dados pessoais em IA (18/11/2026)](https://www.gov.br/anpd/pt-br/assuntos/noticias/rede-ibero-americana-de-protecao-de-dados-presidida-pela-anpd-aprova-padroes-para-uso-de-ia).
16. Código da loja: `AGENTS.md`, `scripts/agentes-conflitos.sh`, `.agentes/em-andamento.md`, `src/lib/admin-ai/redact.ts`, `src/lib/chat-prompt.ts`.

## Como validar esta pesquisa (sem mudar o site)

- `bash scripts/agentes-conflitos.sh docs/melhorias/2026-12-01/memoria-compartilhada-bots.md` — nenhum outro PR deve listar **este** arquivo.
- `npm test`, `npm run lint`, `npx tsc --noEmit` — regressão zero (diff só de Markdown).
- Build: se falhar só por `DATABASE_URL` deste ambiente, o CI do PR decide (`docs/areas/infra.md`: PR só docs pula e2e/migrations no job `changes`).
- Conferir no GitHub que `#577` e `#582`–`#619` não cobrem o mesmo tema.
