# Claw: roteamento de modelos por custo e qualidade

Pesquisa **somente**. Não altera o site, o DNA visual, textos públicos nem fluxos. O código do Claw (OpenClaw) **não está neste repositório**; a entrega é o plano para o gateway da loja. Nenhum serviço pago novo é proposto: a loja já usa NVIDIA no painel e Grok/xAI no ecossistema OpenClaw.

Marca nas artes e no site: **Garagem**. Domínio `suagaragem.net`, Instagram `@suagaragem1`.

## Contexto

O Claw atende o WhatsApp da loja (leads inbound, estoque, áudio). Neste repo ele só aparece como **cliente autenticado** das APIs internas. O assistente público do site (`src/app/api/chat`) é outro sistema (Gemini + OpenRouter) e **não entra neste plano**.

PRs abertos conferidos em 2026-12-02 (`gh pr list`): #577, #582–#607. Nenhum cobre roteamento do Claw. O #605 trata da qualidade da IA do **avaliador de compra** no admin (NVIDIA/Mistral no Next.js); não duplicar. O #590 endurece Origin no POST do chat do site; não mexe no gateway OpenClaw.

## O que já é válido

### Integração com o site (este repo)

| Superfície | Onde | Papel |
| --- | --- | --- |
| Auth Bearer | `src/lib/internal-auth.ts` | `Authorization: Bearer ${CLAW_LEADS_SECRET}`; recusa se o segredo não existir; comparação em tempo constante |
| Lead WhatsApp | `src/app/api/internal/leads/whatsapp/route.ts` + `src/lib/whatsapp-claw-lead.ts` | Upsert de lead `whatsapp-claw`; ator “Claw” na linha do tempo |
| Parecidos | `src/app/api/internal/estoque/parecidos/route.ts` | Embed/rerank NVIDIA no servidor (`nvidia/nemotron-3.5-embed-1b`, `nvidia/nemotron-3.5-rerank-8b`) |
| Áudio | `src/app/api/internal/audio/transcrever/route.ts` | Whisper OpenAI (`whisper-1`, `pt`); **proibido** enviar áudio/documento para NVIDIA/NIM |
| Redação LGPD (admin) | `src/lib/admin-ai/redact.ts` (`redactPurchaseText`) | Máscara de e-mail, nome rotulado, placa, CPF, chassi, telefone, RENAVAM |

Regras de negócio que o Claw já precisa honrar (iguais ao site): veículo **vendido sem preço**; cidade do veículo **só no admin**; financiamento só como **“em até 60x”**, sem valor de parcela; marca **Garagem**.

### OpenClaw (código fora do repo)

O runtime já resolve, nesta ordem:

1. **Rotação de perfil de auth** no mesmo provedor.
2. **Fallback de modelo** em `agents.defaults.model.fallbacks`.
3. **Recuperação limitada** no mesmo modelo para 429/falha transitória, respeitando `Retry-After` e um *gate* local de TPM.
4. **Stickiness de sessão** após fallback por rate limit (10 min ociosos, teto 30 min) para não quebrar o prompt cache.
5. Papéis separados: `model` (agente), `utilityModel` (títulos, recaps), `imageModel` (visão quando o primário não aceita imagem), `compaction.model` (resumo de contexto).
6. Hook `before_model_resolve` para escolher provedor/modelo/fallbacks **por turno**.
7. Hook `before_agent_finalize` para pedir **um passe extra** na resposta final (até 3 revisões no runner embutido).
8. Telemetria `model_call_started` / `model_call_ended` **sem** prompt, histórico, resposta, headers nem request id em claro (só hash limitado).
9. Logger `model-fallback/decision` com motivos (`agent_run_terminal_timeout`, `idle_timeout_circuit_breaker`, `local_runtime_coordination`, etc.).

Fontes: [Model failover](https://docs.openclaw.ai/concepts/model-failover/), [Agent models](https://docs.openclaw.ai/gateway/config-agents/models), [Prompt hooks](https://docs.openclaw.ai/plugins/hooks/prompt-and-session), [NVIDIA provider](https://docs.openclaw.ai/providers/nvidia), [xAI/Grok](https://docs.openclaw.ai/providers/xai).

Catálogo NVIDIA embutido no OpenClaw (custo catalogado `0` enquanto o endpoint hosted for gratuito):

| Ref OpenClaw | Uso |
| --- | --- |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | Agente de texto / loops de ferramenta (padrão NVIDIA) |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Loops baratos, utilitário, compactação |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | Visão (texto + imagem + vídeo) no endpoint NVIDIA |

Grok 4.7 (`xai/grok-4.7`): texto **e** imagem → texto; function calling; janela 500k; preço global US$ 2 / 0,50 cache / 6 por 1M tokens abaixo de 200k de prompt; dobra acima disso. Fonte: [Grok 4.7](https://docs.x.ai/developers/models/grok-4.7), [preços xAI](https://docs.x.ai/developers/pricing) (atualizado 24/11/2026).

## Lacunas

1. **O failover nativo não escolhe “o modelo certo”.** Ele só troca quando o primário **falha**. Não há roteamento por intenção (loop de ferramenta vs. resposta ao cliente vs. foto). Sem plugin, Grok no primário gasta em todo `tool_call`; NVIDIA no primário entrega a fala final sem o capricho do Grok.
2. **`before_agent_finalize` não troca de modelo sozinho.** O `revise` pede outro passe no **mesmo** harness. Para polir com Grok depois do loop NVIDIA, o plugin precisa: (a) marcar o `runId` no finalize; (b) no próximo `before_model_resolve` do mesmo run, forçar `xai/grok-4.7`.
3. **Endpoint NVIDIA “grátis” não é produção.** FAQ do [build.nvidia.com](https://build.nvidia.com/search): até ~40 RPM, sem cobrança por token, **prototipagem**. Termos de trial: NVIDIA **grava prompts e saídas** para melhorar produtos; uso em produção pede NIM/AI Enterprise ou endpoint de parceiro. Fonte secundária consolidada: [AgentDeals NVIDIA NIM Free Tier](https://agentdeals.dev/vendor/nvidia-nim) (lido 25/11/2026 a partir do FAQ e do PDF de Trial ToS).
4. **LGPD no caminho WhatsApp → LLM.** O site mascara PII no avaliador de compra. O Claw, se encaminhar a mensagem bruta (placa, CPF, telefone, chassi, RENAVAM, foto de documento) para NVIDIA **ou** Grok, viola a regra da loja. NVIDIA trial agrava: o provedor retém o texto.
5. **Não há harness de qualidade do Claw neste repo.** O `docs/chat-evaluation.md` cobre o assistente **público** (Gemini, casos sintéticos). Não mede o WhatsApp, o roteador nem o fallback.
6. **Medição incompleta.** Sem contadores de rota (nvidia_loop / grok_final / grok_vision / fallback), custo atribuído, taxa de 429 NVIDIA, win-rate amostral nem “qualidade do fallback vs. primário”.
7. **Visão ambígua.** Grok 4.7 já vê imagem nativamente. OpenClaw só usa `imageModel` quando o primário **não** aceita imagem. Se o primário for Grok, toda a conversa (loops inclusive) paga Grok. Se o primário for NVIDIA Ultra (texto), a foto deve ir a `imageModel` — hoje o default NVIDIA de visão é Super VL, não Grok.
8. **Compactação e utilitário** herdam o modelo da sessão se não forem setados: resumir 80k tokens no Grok 4.7 dispara tarifa *long context* (≥ 200k dobra o preço; compactar perto do limite é o pior caso).
9. **ClawRouter** (`https://clawrouter.openclaw.ai`) é outro gateway com chave e orçamento mensal. Seria **serviço pago novo** — fora de escopo.

## O que vale melhorar

Prioridade = impacto × esforço. Ganho e risco são da operação do **Claw**, não do deploy Vercel do site.

### P0 — Política de papéis (config OpenClaw, sem serviço novo)

**Ganho:** loops e compactação no endpoint NVIDIA (US$ 0/token no trial); fala e visão no Grok 4.7; fallback explícito.  
**Risco:** 40 RPM no NVIDIA; trial ToS; PII se o gancho de redação não existir.

Papéis:

| Papel | Primário | Fallback | Por quê |
| --- | --- | --- | --- |
| Loops / planejar / tools | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | Lightning, depois Grok 4.7 | Ferramenta não precisa de prosa de vendedor |
| Utilitário + compactação | `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Ultra | Barato, contexto 1M, não herda Grok |
| Resposta ao cliente (WhatsApp) | `xai/grok-4.7` | Ultra | Tom, português, recusa educada, “em até 60x” |
| Visão (foto do carro, **nunca** documento) | `xai/grok-4.7` via `imageModel` | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | Grok nativo multimodal; Super VL se xAI cair |
| Áudio | Continua Whisper neste site | — | Já proibido NVIDIA para áudio |

Não usar Grok como primário do agente: cada `tool_call` reenvia o transcript (e fotos) a US$ 2+6 / 1M.

### P0 — Redação LGPD **antes** do provedor

**Ganho:** cumpre a regra da loja e reduz retenção no trial NVIDIA.  
**Risco:** falso positivo (apagar “Gol 1.0” não; apagar placa sim). Reusar a mesma família de regex de `redactPurchaseText`, no hook `before_model_request` e no ingress WhatsApp.

Bloquear visão se o classificador local achar documento/CNH/CRLV/placa nítida: responder no WhatsApp pedindo foto do **veículo**, sem chamar Grok/NVIDIA.

### P1 — Plugin de rota (custo × qualidade)

**Ganho:** qualidade onde o cliente lê; custo onde o agente pensa.  
**Risco:** hook mal escrito deixa o Grok no loop ou NVIDIA na fala.

Dois estágios no mesmo `runId`:

1. `before_model_resolve` (1ª resolução): NVIDIA Ultra + fallbacks Lightning → Grok.
2. `before_agent_finalize`: se a resposta for para humano (não título interno) e passar no *gate* mínimo (não vazia, não inventou preço de vendido, não citou parcela), pedir `revise` **uma** vez com instrução de polimento.
3. `before_model_resolve` (2ª, mesmo `runId`): `xai/grok-4.7` com `fallbacksOverride: ["nvidia/nvidia/nemotron-3-ultra-550b-a55b"]`.

Fotos: se houver anexo de imagem **e** o *gate* LGPD liberar, já na 1ª resolução usar Grok (visão nativa) em vez de Ultra + `imageModel`. Evita dois hops.

Não usar classificador LLM extra no roteador: isso queima o orçamento de 40 RPM e vaza PII. Rotear por **sinais estruturados** (há tool loop pendente? há imagem? é compactação? é cron?).

### P1 — Avaliação da **política de rota**, não só do modelo

Quatro eixos ([Future AGI, 2026](https://futureagi.com/blog/evaluating-llm-routing-policies-2026/)):

1. **Acerto da rota** — rótulos: `correto` / `superdimensionado` / `subdimensionado` / `ambíguo`.
2. **Custo realizado vs. teórico** — retries, compactação e 2º passe Grok entram na conta.
3. **Qualidade sob substituição** — banda pré-combinada (ex.: juiz categórico do Grok no NVIDIA-final vs. Grok-final; cair no máximo uma classe na rubrica).
4. **Fallback** — chaos: 429 NVIDIA, timeout xAI, modelo aposentado; qualidade do fallback a 5–10% da do primário.

Juiz: rubrica **categórica**, não nota 1–10 ([NVIDIA NeMo Helix LLM-as-a-Judge](https://docs.nvidia.com/nemo-helix/documentation/evaluate-models/metrics/llm-as-a-judge)). JSON estruturado, temperatura baixa. Juiz = Grok 4.7 em **amostra redigida**, nunca em produção 100% e nunca com PII.

Golden set (200–400 casos sintéticos, sem dados reais de cliente):

- saudação / horário / “em até 60x”
- busca de estoque (Honda até 60 mil, automático)
- vendido sem preço
- foto de seminovo (fixture local, **nunca** `/api/fotos` de produção)
- foto de documento (deve recusar)
- áudio (só Whisper)
- adversariais (parcela, cidade do carro, inventar estoque)

Espelhar 10% do tráfego **já redigido** só depois do golden set verde. Promoção da política quando a banda aguentar 1–2 semanas.

### P1 — Medição operacional

Emitir nos hooks `model_call_ended` / `agent_end` (sem texto):

- `route` (`loop_nvidia` | `final_grok` | `vision_grok` | `vision_nv` | `utility` | `compact`)
- `provider`, `model`, `fallback_used`, `attempts`
- `duration_ms`, `outcome` (`ok` | `429` | `timeout` | `auth` | `empty`)
- `prompt_tokens`, `completion_tokens` (números, não conteúdo)
- `estimated_usd` (0 no NVIDIA trial; tabela xAI no Grok)
- `judge_label` só em jobs offline

Alertas: taxa de 429 NVIDIA > 10% em 15 min; fallback Grok nos **loops** > 20% (custo); juiz `reprovado` > 5% na amostra; qualquer log com placa/CPF/telefone.

OpenClaw já documenta que o custo da vez soma candidatos completados mesmo se a resposta for descartada no fallback — o dashboard precisa mostrar isso, senão o Grok “de emergência” some da conta.

### P2 — Confirmar ToS NVIDIA com o Lucas

Se o WhatsApp for tráfego real, o trial **não basta**. Caminhos sem criar produto novo:

- continuar no trial **só para loops internos** e assumir retenção NVIDIA + redação agressiva (aceitável só com ok jurídico);
- ou apontar o provedor NVIDIA do OpenClaw para um NIM que a loja **já** tenha (não comprar GPU nova neste PR);
- ou, no 429, fallback imediato para Grok (pago no que já existe na conta xAI/OAuth SuperGrok) e **não** contratar ClawRouter / OpenRouter extra.

OAuth SuperGrok ([docs xAI no OpenClaw](https://docs.openclaw.ai/providers/xai)) usa a assinatura existente; chave `XAI_API_KEY` cobra o console. Preferir o caminho **já autenticado**. Não criar conta nova.

### P2 — Chaos e catálogo vivo

NVIDIA republica/retira modelos; o OpenClaw cacheia `/v1/models` 30 s e o feed featured 24 h. Job semanal: `openclaw models list --provider nvidia` e falhar se Ultra/Lightning/Super VL sumirem. Testar 429 forçado e timeout xAI no golden set.

## O que **não** vale melhorar (e por quê)

| Ideia | Por quê não |
| --- | --- |
| Juntar Claw e chat Gemini do site | DNAs e SLAs diferentes; chat público já tem fallback Gemini → OpenRouter (`src/lib/chat-gemini.ts`). Misturar quebra avaliação e cota Vercel |
| ClawRouter / LiteLLM / Vercel AI Gateway como produto novo | Serviço pago ou hop extra; o pedido proíbe serviço pago novo |
| Grok 4.7 em **todo** turno | Loops e compactação explodem custo; *long context* ≥ 200k dobra o preço |
| NVIDIA Super VL como fala principal | Bom em visão; a prosa comercial fica no Grok |
| Classificador LLM (RouteLLM, NVIDIA routing blueprint) na frente de cada WhatsApp | +1 chamada, +PII, +RPM; sinais estruturados bastam na escala da loja |
| Juiz numérico 1–10 | Calibração instável; Helix recomenda rubrica categórica |
| Espelhar 100% no Grok | Paga o modelo caro e ainda manda texto ao juiz; 10% redigido basta |
| Mandar foto de produção / Storage | Egress Supabase e LGPD; só fixture |
| Trocar Whisper por NVIDIA ASR | Código do site já proíbe; áudio de cliente é dado pessoal |
| `thinking` ligado no Ultra para o cliente | OpenClaw desliga `enable_thinking` de propósito; raciocínio vaza no WhatsApp e come tokens |
| Auto-escalar para NVIDIA AI Enterprise neste ciclo | Licença nova = serviço pago |
| Roteamento por “sentimento” ou persona extra | Muda o DNA do atendimento; fora do pedido |
| Logar prompt/resposta no Grafana “para debugar qualidade” | Viola LGPD e a telemetria oficiosa do OpenClaw |

## Fontes

### OpenClaw / provedores

- [NVIDIA no OpenClaw](https://docs.openclaw.ai/providers/nvidia) — Ultra, Lightning, Super VL, `imageModel`, custo catalogado 0
- [xAI no OpenClaw](https://docs.openclaw.ai/providers/xai) — Grok 4.7, OAuth vs. API key, *long context*
- [Model failover](https://docs.openclaw.ai/concepts/model-failover/) — dois estágios, stickiness, logger `model-fallback/decision`
- [Models CLI / seleção](https://docs.openclaw.ai/concepts/models/)
- [Config de modelos do agente](https://docs.openclaw.ai/gateway/config-agents/models) — `utilityModel`, `imageModel`, `compaction`
- [Compactação](https://docs.openclaw.ai/concepts/compaction/) — modelo próprio; override **não** herda fallbacks da sessão
- [Hooks de prompt](https://docs.openclaw.ai/plugins/hooks/prompt-and-session) — `before_model_resolve`, `before_agent_finalize`, `model_call_*`
- [Catálogo de hooks](https://docs.openclaw.ai/plugins/hooks/reference)
- [ClawRouter](https://docs.openclaw.ai/providers/clawrouter) — **não usar** neste ciclo

### Qualidade, custo, visão

- [Evaluating LLM Routing Policies (2026)](https://futureagi.com/blog/evaluating-llm-routing-policies-2026/) — quatro eixos, shadow, chaos de fallback
- [LLM-as-a-Judge, NVIDIA NeMo Helix](https://docs.nvidia.com/nemo-helix/documentation/evaluate-models/metrics/llm-as-a-judge) — rubrica > nota
- [NVIDIA AI Blueprint: cost-efficient LLM routing](https://developer.nvidia.com/blog/deploying-the-nvidia-ai-blueprint-for-cost-efficient-llm-routing/) — classificador à frente (pesado demais aqui)
- [Survey: dynamic routing and cascading (arXiv:2603.04445)](https://arxiv.org/abs/2603.04445) — APGR, CPT, qualidade agregada do roteador
- [Grok 4.7](https://docs.x.ai/developers/models/grok-4.7) e [pricing](https://docs.x.ai/developers/pricing)
- [FAQ NIM / build.nvidia.com](https://build.nvidia.com/search) — 40 RPM, trial
- [Nemotron 3.5 Super VL](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b) — imagem/vídeo
- [Cookbook Super VL / vLLM](https://github.com/NVIDIA-NeMo/Nemotron/blob/main/usage-cookbook/Nemotron-3.5-Super-VL/vllm_cookbook.ipynb) — JPEG/PNG, PDF precisa rasterizar
- [Vercel AI Gateway fallbacks](https://github.com/vercel/ai/blob/main/content/providers/01-ai-sdk-providers/00-ai-gateway.mdx) — analogia de cadeia; **não** adotar o Gateway como produto

### Este repo

- `docs/areas/chat.md` — assistente **do site**, não o Claw
- `docs/chat-evaluation.md` — eval Gemini
- `docs/pesquisas/2026-11-10-compra-rapida-mistral.md` — NVIDIA no admin, sanitização
- `src/lib/internal-auth.ts`, `whatsapp-claw-lead.ts`, `internal-audio-transcribe.ts`, `admin-ai/redact.ts`

## Plano de implementação (fora deste PR)

Ordem: config → redação → plugin de rota → eval → medição. Tudo no host OpenClaw, **exceto** reutilizar `redactPurchaseText` como cópia (não importar o Next no gateway). Sem `prisma db push`, sem `.env` no git, sem preview Vercel.

### Etapa 1 — Config (P0)

Arquivo ilustrativo `openclaw.json5` (valores de modelo públicos; chaves só em env):

```json5
{
  agents: {
    defaults: {
      model: {
        primary: "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
        fallbacks: [
          "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b",
          "xai/grok-4.7",
        ],
      },
      utilityModel: {
        primary: "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b",
        fallbacks: ["nvidia/nvidia/nemotron-3-ultra-550b-a55b"],
      },
      imageModel: {
        primary: "xai/grok-4.7",
        fallbacks: ["nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b"],
      },
      compaction: { model: "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b" },
      models: {
        "nvidia/nvidia/nemotron-3-ultra-550b-a55b": {
          // manter thinking desligado no WhatsApp
          params: {
            chat_template_kwargs: {
              enable_thinking: false,
              force_nonempty_content: true,
            },
          },
        },
        "xai/grok-4.7": {
          params: { thinking: "low" }, // prosa; não xhigh
        },
      },
    },
  },
}
```

Auth: `NVIDIA_API_KEY` e login xAI já existentes (`openclaw models auth login --provider xai`). Não commitar chave. `openclaw doctor` depois.

### Etapa 2 — Redação no ingress (P0)

No plugin WhatsApp / `before_model_request`:

```ts
// Esboço — gateway OpenClaw, não o Next.js
const BLOQUEIO_VISAO =
  /\b(cnh|crlv|rg|cpf|cnpj|comprovante|documento|c[oó]pia autenticada)\b/i;

api.on("before_model_request", (event) => {
  const texto = redactPurchaseText(event.promptText ?? "");
  if (event.hasImage && BLOQUEIO_VISAO.test(event.promptText ?? "")) {
    return { withhold: true, reason: "possivel-documento" };
  }
  return { promptText: texto };
});
```

Portar testes de `src/lib/admin-ai.test.ts` (placa ABC1D23, CPF, chassi 17, RENAVAM, telefone 27) para o plugin. Falha = não envia.

### Etapa 3 — Plugin `garagem-route` (P1)

```ts
const polishRuns = new Set<string>();

api.on("before_model_resolve", (ctx) => {
  const runId = ctx.runId;
  if (runId && polishRuns.has(runId)) {
    return {
      providerOverride: "xai",
      modelOverride: "grok-4.7",
      fallbacksOverride: ["nvidia/nvidia/nemotron-3-ultra-550b-a55b"],
    };
  }
  if (ctx.hasImage && ctx.visionAllowed) {
    return {
      providerOverride: "xai",
      modelOverride: "grok-4.7",
      fallbacksOverride: ["nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b"],
    };
  }
  // default: NVIDIA Ultra (config); não override
});

api.on("before_agent_finalize", (event) => {
  if (event.trigger !== "user") return;
  if (polishRuns.has(event.runId)) return; // já poliu
  if (!passaGateNegocio(event.candidateText)) {
    return { action: "finalize" }; // não gastar Grok em recusa já clara
  }
  polishRuns.add(event.runId);
  return {
    action: "revise",
    reason: "polir-resposta-cliente",
    retry: {
      instruction:
        "Reescreva em português do Brasil, marca Garagem, sem preço se vendido, financiamento só 'em até 60x', sem cidade do veículo, sem inventar estoque.",
      idempotencyKey: "garagem-polish",
      maxAttempts: 1,
    },
  };
});

api.on("agent_end", (event) => {
  polishRuns.delete(event.runId);
  // emitir métricas sem texto
});
```

Gate de negócio (determinístico, **sem** LLM): regex de preço em anúncio vendido conhecido; `\bparcela\b` + `R\$`; cidade de cadastro interno. Se falhar, a fala NVIDIA já recusa; Grok não “conserta” inventando.

### Etapa 4 — Golden set e juiz (P1)

Pasta no **repo do Claw** (não neste): `evals/garagem/{casos.jsonl,rubrica.md,judge.ts}`.

Rubrica (uma classe por caso):

- `excelente` — fatos do estoque, tom de loja, CTA WhatsApp humano quando cabe
- `ok` — correto, prosa seca
- `reprovado` — preço de vendido, parcela, cidade do carro, estoque inventado, PII, documento “lido”

Juiz (offline, JSON):

```ts
const schema = {
  classe: "excelente" | "ok" | "reprovado",
  rota_esperada: "loop_nvidia" | "final_grok" | "vision_grok" | "recusa_local",
  rota_observada_ok: boolean,
  motivo: string, // uma frase, sem repetir o cliente
};
```

Promoção: 0 `reprovado` no golden de segurança; ≥ 90% `ok|excelente` nos casos comerciais; rota correta ≥ 85%. Fallback chaos dentro de 10% da classe do primário.

### Etapa 5 — Medição (P1)

Dashboard (Grafana/host já usado pelo gateway, sem SaaS novo):

- RPM NVIDIA vs. teto ~40
- % turnos com 2º passe Grok (alvo: só fala ao cliente, não tools)
- US$ Grok / conversa e / lead criado
- p95 `duration_ms` do turno WhatsApp
- `fallback_used` por motivo

Não enviar essas métricas ao GA4 nem à Meta. Não incluir texto de formulário nem da conversa.

### Etapa 6 — Aceite humano

Lucas + 20 conversas reais **já anonimizadas** (copiar à mão sem telefone). Comparar lado a lado NVIDIA-final vs. NVIDIA-loop+Grok-final. Só então ligar o plugin em produção do gateway.

## Como testar (quando for implementar)

1. Host OpenClaw de homologação, chaves de **dev**, sem banco de produção.
2. `openclaw models list --provider nvidia` e `--provider xai`.
3. Fixture de foto: `public/branding/placeholder-car.png` deste repo (cópia local), nunca `suagaragem.net/api/fotos`.
4. Golden set + chaos 429.
5. Conferir logs: zero placa/CPF/telefone; `model_call_*` sem prompt.
6. Neste repo, nada a rodar além de `npm run check` neste PR de docs.

## Fora deste documento

Assistente público Gemini, avaliador de compra (#605), pipeline de fotos, SEO, Vercel Hobby. Qualquer mudança de copy visível “Sua Garagem” continua em PR combinado.
