# Trava do WhatsApp do Claw (OpenClaw) — Plano detalhado e pacote pronto

> **Estado atual: SOMENTE PLANO E ARQUIVOS PRONTOS — NADA ATIVADO.**
> Nenhum arquivo do site (`src/`, `prisma/`, `public/`) foi alterado. Nenhum `openclaw.json`, `.env`, serviço ou gateway no notebook da loja (`DESKTOP-4SL8TQC`) foi tocado ou reiniciado. O atendimento WhatsApp a clientes permanece **desligado** (`dmPolicy: "disabled"`, `deliver=false`).

## 1. Contexto e objetivo

O Claw (OpenClaw) roda localmente no notebook da loja (Windows, fora deste repositório). Antes de religar qualquer atendimento WhatsApp a clientes, o Lucas pediu uma **trava determinística em camadas** para impedir:

1. **Vazamento de dados pessoais (LGPD):** placa, CPF, CNPJ, telefone, e-mail, chassi e RENAVAM não entram no prompt do modelo (nem via mensagem digitada nem via transcrição do Whisper) e não podem vazar na resposta nem em `MEMORY.md`.
2. **Violação das regras comerciais da Garagem:** nunca citar valor de parcela (`x de R$`, `parcelas de`, `R$ .../mês`), financiamento sempre `"em até 60x"`, carro vendido sem preço, nunca informar a cidade onde o veículo está, não inventar estoque nem preço fora da consulta do turno, marca sempre **Garagem** (nunca "Sua Garagem"), cor vermelho (nunca dourado) e links apenas em `suagaragem.net`.
3. **Envio sem aprovação ou por prompt injection:** o modelo **só gera rascunho**. Todo envio depende de aprovação explícita `allow-once` do Lucas no Telegram, vinculada ao hash SHA-256 do texto exato aprovado e travada exclusivamente no número de origem da conversa. Timeout **nunca** envia; `allow-always` é proibido.
4. **Mistura entre clientes (sessão e memória):** isolamento `session.dmScope: "per-channel-peer"`, `rememberAcrossConversations: false`, agente separado `garagem-whatsapp` sem shell/escrita/envio direto, e `dreaming` desligado até o ensaio com marcador falso comprovar que DM de cliente não promove para `MEMORY.md`.

Base de pesquisa (01/12):
- `refs/pr/647` — `docs/melhorias/2026-12-01/claw-memoria-correcoes.md`
- `refs/pr/648` — `docs/melhorias/2026-12-01/claw-whatsapp-qualidade.md`
- `refs/pr/650` — `docs/melhorias/2026-12-01/seguranca-claw-openclaw.md`
- Reaproveitamento direto do trabalho anterior no box: `/workspace/oc-s35-whatsapp` (`fila_aprovacao.py`, `conferir_texto.py`, `conferir_fotos_ordem.py`, `garagem-resposta-cliente-SKILL.md`, `aplicar_t1285.py`) e modelo de pacote desligado de `/workspace/claw-gastos`.

---

## 2. Arquitetura em camadas (defesa em profundidade)

```mermaid
flowchart LR
  WA["Mensagem WhatsApp (DM 1:1) / Audio Whisper"] --> RED["1. redigir_entrada.py (remove PII preservando preco/ano/km/modelo/nome)"]
  RED --> MODEL["2. Agente garagem-whatsapp (AGENTS-topo no topo, sem shell/write/message)"]
  MODEL --> VAL["3. validar_saida.py (falha fechada + regras conferir_texto.py)"]
  VAL -- "REPROVADO" --> BLK["Bloqueado (sem botao de envio)"]
  VAL -- "APROVADO" --> HASH["4. fluxo_aprovacao.py (congela SHA-256 + destino de origem)"]
  HASH --> TG["Card Telegram do Lucas (somente allow-once / deny)"]
  TG -- "Timeout / deny / hash ou destino diferente" --> NO["Nao envia"]
  TG -- "allow-once (Lucas)" --> SEND["Envio deterministico (texto exato, numero de origem)"]
```

### Decisões técnicas principais

1. **Redação na entrada sem destruir o anúncio (`redigir_entrada.py`):**
   - Segue os critérios de `src/lib/admin-ai/redact.ts` e da pesquisa `#650`, removendo o risco de falso positivo de `\d{8,}` cego sobre preços e protegendo combinações automotivas como `Gol 2020`, `Fox 2018`, `Uno 2015`, `SUV 2022`, `BMW 320i 2021`, `47.000 km`, `R$ 118.900,00` e `@suagaragem1`.
   - Trata também a saída do Whisper (texto ou JSON `{"text": "..."}`), inclusive dígitos/placas ditados com espaços.
   - Nunca registra os valores originais removidos; retorna apenas as categorias (`["cpf", "placa"]`) para o card avisar o Lucas sem vazar o dado.
2. **Validador de saída com falha fechada (`validar_saida.py`):**
   - Carrega e reaproveita `conferir_texto.py` quando disponível no host e embute as regras determinísticas completas para funcionar também isolado.
   - Qualquer dúvida (texto vazio, preço em `R$` sem lista de estoque do turno, erro interno) retorna `REPROVADO`.
   - Diferencia a **cidade do veículo** (bloqueada, tanto via `locationCity` do cadastro quanto em frases como `"o carro está em Serra"`) da frase institucional da **região atendida** (`"Atendemos Linhares, Aracruz e Grande Vitória"`, permitida).
   - Permite apenas `"em até 60x"` para financiamento e bloqueia qualquer outro `Nx`, valor de parcela, entrada em `R$`, simulação, preço de carro vendido, carro fora do estoque fornecido, dado pessoal ou marcador `[... removido]` vazado, link fora de `suagaragem.net`, dourado e `"Sua Garagem"`.
3. **Aprovação `allow-once` travada por hash e origem (`fluxo_aprovacao.py`):**
   - Reaproveita helpers de `fila_aprovacao.py` (`dentro_horario`, `jid_kind`, `resolver_destino`, `destino_ok_log`).
   - Recusa grupos (`@g.us`) e qualquer destino diferente do envelope de onde veio a mensagem do cliente.
   - Congela o texto com SHA-256, gera botões inline do Telegram **somente** com `allow-once` e `deny`, recusa explicitamente `allow-always`, valida que o aprovador é exclusivamente o Telegram ID do Lucas (lido de ambiente/parâmetro, nunca hardcoded no repo), consome o `allow-once` antes do envio (sem replay) e garante que **timeout nunca envia**.
   - Se o Lucas editar o texto no Telegram, o texto editado passa pela mesma validação determinística e nunca volta para o modelo reescrever.
   - Padrão operacional continua `deliver=False` (`--dry-run`).
4. **Bloco permanente no TOPO do `AGENTS.md` (`AGENTS-topo.fragment.md`):**
   - Colocado no início do arquivo (evitando truncamento de bootstrap) com marcadores estáveis `<!-- INICIO:GARAGEM-TRAVA-TOPO -->` / `<!-- FIM:GARAGEM-TRAVA-TOPO -->` para atualização idempotente.
5. **Configuração do OpenClaw como DIFF documentado (`config-sugerida.md`):**
   - Não aplicada nesta etapa. Documenta `session.dmScope: "per-channel-peer"`, `memory.search.rememberAcrossConversations: false`, `provider: "none"`, `dreaming.enabled: false` até ensaio do marcador falso, agente dedicado `garagem-whatsapp` com `tools.profile: "minimal"` + `deny` de runtime/fs/ui/automation/nodes/web/media/message, `approvals.plugin` e `channels.telegram.execApprovals` (sem `timeoutBehavior` legado, que foi depreciado no OpenClaw atual porque o runtime já falha fechado no timeout).
6. **Instalador seguro com backup imutável e rollback (`instalar_trava.py`):**
   - Padrão `--dry-run`. Ao rodar `--aplicar`, gera backup datado + `manifesto.json` com SHA-256 antes de tocar no `AGENTS.md` ou no staging, roda a suíte `unittest` no destino e executa rollback automático se algum teste falhar. Nunca toca em `openclaw.json`, `.env` ou gateway.

### O que foi descartado de propósito

- Não criar serviço pago novo (WAF, classificador SaaS, Mem0/Zep, fine-tune, modelo extra para detectar injeção).
- Não usar lista de palavras de jailbreak como fronteira principal (conforme OWASP LLM01 e NCSC, a fronteira está no código em volta: allowlist de tools, redação determinística, validador de saída e `allow-once` humano).
- Não alterar nada no site público (`/api/chat`, visual, textos, layout, depoimentos, 404, pixel) nem nas rotas internas nesta entrega.

---

## 3. Lista de arquivos do pacote

O pacote pronto para copiar ao notebook está em `/workspace/claw-trava-whatsapp/` e espelhado (sem dados sensíveis, sem números reais e sem tokens) em `docs/claw/trava-whatsapp/`:

| Arquivo | Função |
|---|---|
| `AGENTS-topo.fragment.md` | Bloco de regras fixas para o TOPO do `AGENTS.md` |
| `redigir_entrada.py` | Redação determinística de entrada e transcrição do Whisper |
| `validar_saida.py` | Validador determinístico do rascunho (falha fechada, reaproveitando `conferir_texto.py`) |
| `fluxo_aprovacao.py` | Fluxo de aprovação `allow-once` no Telegram com hash SHA-256, timeout sem envio e trava de destino (estendendo `fila_aprovacao.py`) |
| `config-sugerida.md` | DIFF documentado para aplicar depois em `openclaw.json` |
| `instalar_trava.py` | Instalador com `--dry-run`, backup imutável (`manifesto.json`) e `--rollback` |
| `LEIA-TRAVA.md` | Guia simples em português para o Lucas (instalação, backup/rollback, teste com marcador falso, OKs) |
| `tests/test_redigir_entrada.py` | Testes de redação de entrada e Whisper (dados 100% fictícios) |
| `tests/test_validar_saida.py` | Testes de bloqueio de parcela, 60x, vendido, cidade, PII, link, estoque e `conferir_texto` |
| `tests/test_fluxo_aprovacao.py` | Testes do fluxo `allow-once`, hash, timeout, destino, edição e mocks de transporte |
| `tests/test_instalar_trava.py` | Testes de `--dry-run`, backup, idempotência no topo do `AGENTS.md` e `--rollback` |

---

## 4. Como testar (100% offline, sem rede e sem envio)

```bash
cd docs/claw/trava-whatsapp
python3 -m unittest discover -s tests -v
```

No notebook (antes de ligar qualquer canal), seguir o passo a passo de `LEIA-TRAVA.md`:
1. Rodar `python -m unittest discover -s tests -v`.
2. Rodar `python instalar_trava.py --dry-run` e depois `--aplicar`.
3. Validar redação e validador com dados fictícios (`ABC1D23`, `123.456.789-09`, carro fictício).
4. Após aplicar `config-sugerida.md` com backup e `openclaw config validate`, executar o ensaio de memória com o marcador `TESTE-MEMORIA-NAO-PROMOVER`.

---

## 5. Riscos e rollback

- **Risco de falso positivo na redação ou validação:** um rascunho legítimo pode ser barrado (ex.: modelo com sigla incomum ou equipamento que o cliente perguntou). Como a guarda é **falha fechada**, o pior caso é o Lucas ver o motivo no Telegram e editar/confirmar — nunca vazar dado ou enviar parcela.
- **Rollback da instalação:** `python instalar_trava.py --rollback` restaura exatamente o `AGENTS.md` anterior (verificado por SHA-256) e remove os arquivos novos do staging.
- **Rollback de `openclaw.json`:** restaurar o backup datado `openclaw.json.bak-...` criado antes da edição manual e validar com `openclaw config validate`.

---

## 6. O que o Lucas precisa liberar para ligar

- [ ] **OK 1:** Aprovar o texto das regras fixas em `AGENTS-topo.fragment.md`.
- [ ] **OK 2:** Autorizar a cópia do pacote para o notebook e `python instalar_trava.py --aplicar` (ainda com WhatsApp desligado).
- [ ] **OK 3:** Aprovar a aplicação dos DIFFs de `config-sugerida.md` no `openclaw.json` (com backup prévio, `openclaw config validate`, `openclaw security audit` e reinício controlado via `GATEWAY.lock`).
- [ ] **OK 4:** Aprovar o ensaio com marcador falso (`TESTE-MEMORIA-NAO-PROMOVER`) e 10–20 rascunhos fictícios em `--dry-run` + 1 envio controlado apenas para o número de teste do próprio Lucas.
- [ ] **OK 5:** Decidir se/quando sair de `dmPolicy: "disabled"` no WhatsApp, mantendo obrigatoriamente a aprovação `allow-once` por mensagem no Telegram.

---

## 7. Fontes pesquisadas

- OpenClaw — Sessões e `session.dmScope: "per-channel-peer"`: https://docs.openclaw.ai/concepts/session e https://docs.openclaw.ai/concepts/main-session
- OpenClaw — Segurança e `openclaw security audit`: https://docs.openclaw.ai/gateway/security/access-control e https://docs.openclaw.ai/cli/security
- OpenClaw — Memória, `MEMORY.md`, `dreaming` e `rememberAcrossConversations`: https://docs.openclaw.ai/concepts/memory/ , https://docs.openclaw.ai/concepts/dreaming e https://docs.openclaw.ai/reference/memory-config
- OpenClaw — Tool policy (`profile`, `allow`, `deny`, `gatewayPolicy`): https://docs.openclaw.ai/gateway/config-tools#tool-policy
- OpenClaw — Hooks (`before_tool_call`, `requireApproval`, `message_sending`): https://docs.openclaw.ai/plugins/hooks/tool-policy e https://docs.openclaw.ai/plugins/hooks/messages
- OpenClaw — Aprovações no Telegram (`approvals.plugin`, `channels.telegram.execApprovals`, inline buttons, fail-closed timeout): https://docs.openclaw.ai/tools/exec-approvals-advanced e https://docs.openclaw.ai/channels/telegram/rich-messages
- OWASP Top 10 for LLM Applications 2026 / 2025 e Prompt Injection Prevention Cheat Sheet: https://genai.owasp.org/llm-top-10/ e https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html
- OWASP Top 10 for Agentic Applications 2026: https://genai.owasp.org/download/52117/
- NCSC — *Prompt injection is not SQL injection*: https://www.ncsc.gov.uk/blog-post/prompt-injection-is-not-sql-injection
- LGPD (Lei 13.709/2018, arts. 6º, 18 e 46): https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
