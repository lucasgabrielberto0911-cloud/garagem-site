# Custos de IA e assinaturas da loja — pesquisa (sem mudar o site)

Pesquisa **somente**. Nenhum código, CSS, Prisma, env ou fluxo do site foi alterado. Visual, textos, layout e DNA da Garagem ficam iguais. Este documento recomenda **onde gastar menos sem perder qualidade** e o que **não** cortar.

Data da leitura das fontes: 2026-12-02. Preços em USD, sujeitos a imposto e a mudança do provedor. Conferir o painel de cada conta antes de cancelar ou assinar.

## Resumo executivo

A loja mistura **duas classes de gasto** que não devem ser misturadas na decisão:

1. **IA do produto (site/admin):** Gemini Flash-Lite no assistente, OpenRouter só como terceira reserva, NVIDIA grátis no painel, Jev na nota do anúncio, Whisper da OpenAI na transcrição interna.
2. **IA da operação (Lucas + agentes):** Grok / X Subscription (Grok Bot, Cursor, cloud agents), Gemini AI Pro (app Gemini, Antigravity, créditos de API), ElevenLabs (voz/artes/Reels — **não está no código do site**).

O desenho atual do **chat já é barato de propósito** (`gemini-3.5-flash-lite`, raciocínio `minimal`, teto de 400 tokens, recorte de 16 fichas, modelo “caro” no env nunca vai na frente). O maior risco de dinheiro mal gasto **não** é o Flash-Lite: é (a) assinatura cara que não alimenta o site, (b) chave Gemini no *free tier* estourando 429 e queimando o OpenRouter, (c) NVIDIA gratuita usada como se fosse SLA de produção, (d) ElevenLabs ou Grok API no caminho do visitante.

**Regra de qualidade:** não trocar o modelo do chat por um mais barato e pior; não desligar reserva; não mandar placa/CPF/telefone/chassi/RENAVAM para nenhum provedor; não criar serviço pago novo.

## Mapa do que já existe no repo

| Superfície | Provedor no código | Papel | Onde |
| --- | --- | --- | --- |
| Assistente público | Gemini 3.5 Flash-Lite → 2.5 Flash-Lite → DeepSeek V4.1 Flash (OpenRouter) | Texto ao visitante | `src/lib/chat-gemini.ts`, `src/lib/chat-openrouter.ts` |
| Pesquisa técnica do chat | Gemini + `google_search` | Grounding de dado de fábrica | `generateGroundedResearch` em `chat-gemini.ts` |
| Nota do anúncio / leitura de intenção | Jev (`api.typesafe.ai`) | Decisão estruturada, não prosa | `src/lib/jev.ts` |
| Admin: revisar texto, legenda, ajuda, compra | NVIDIA NIM `mistralai/mistral-large-4-1t-a52b` | JSON no painel | `src/lib/admin-ai/` |
| Admin: veículos parecidos | NVIDIA embed + rerank | Recuperação | `nvidia-client.ts`, `internal-similar-vehicles.ts` |
| Transcrição interna | OpenAI `whisper-1` | Áudio → texto | `src/lib/internal-audio-transcribe.ts` |
| Grok / ElevenLabs | **ausentes do site** | Operação / artes / agentes | — |

Proteções já válidas (não desmontar):

- `configuredModels()` recusa colocar modelo “Pro” na frente (`isCheapChatModel`).
- `CHAT_GEMINI_THINKING_LEVEL = "minimal"`: em `low` o 3.5 Flash-Lite já devolveu resposta vazia (raciocínio come o teto de saída).
- `CHAT_GEMINI_MAX_OUTPUT_TOKENS = 400` e retry 160.
- Recorte de estoque: `CHAT_PROMPT_STOCK_LIMIT = 16` — “não manda 80 fichas”.
- Rate limit: 30 mensagens/sessão/dia e 120/IP/dia (`chat-session.ts`).
- Telemetria `[chat] turn` **sem texto do visitante**.
- Admin: `redact.ts` bloqueia PII antes da NVIDIA; cache 15 min com hash, sem placa em claro.
- Transcrição: **não** cai na NVIDIA se a OpenAI faltar; chave nunca no log.
- OpenRouter só entra se os dois Gemini falharem (erro, 429, créditos, vazio).
- Sem serviço de voz no site público (ElevenLabs fora do DNA).

## O que já é válido (manter)

### Chat no Flash-Lite, não no Pro

O assistente precisa de latência, regras fixas e estoque injetado — não de raciocínio longo. A [página do modelo](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) e a [tabela de preços](https://aistudio.google.com/docs/pricing) cobram, no *paid tier*, **US$ 0,30 / 1M de entrada** e **US$ 2,50 / 1M de saída** (tokens de *thinking* entram na saída). Isso é uma ordem de grandeza abaixo do Grok 4.7 na [API xAI](https://docs.x.ai/developers/pricing) (US$ 2 / US$ 6 por 1M abaixo de 200k).

Ordem de grandeza (não é fatura; é teto): 100 turnos/dia × 4 000 tokens de entrada × 200 de saída ≈ 12 M in + 0,6 M out/mês ≈ **US$ 3,60 + US$ 1,50 ≈ US$ 5/mês** no *paid* padrão, **antes** de cache e grounding. Volume típico de uma revenda pequena fica nessa faixa ou abaixo.

### Cadeia de reserva Gemini → Gemini → OpenRouter

Qualidade primeiro: o visitante não pode ver “assistente fora do ar” porque o Google devolveu 429. DeepSeek V4.1 Flash no OpenRouter lista **US$ 0,051 / US$ 0,567 por 1M** ([página do modelo](https://openrouter.ai/deepseek/deepseek-v4.1-flash)). Os US$ 5 de crédito duram **milhares** de turnos de reserva se o Gemini estiver saudável. Não subir o saldo “por precaução”.

### NVIDIA grátis no painel, não no chat público

O endpoint hosted em `integrate.api.nvidia.com` é o [protótipo gratuito do NIM](https://build.nvidia.com/search): sem cobrança por token, limite por RPM (a NVIDIA fala “até 40 RPM na maioria dos modelos”; o valor real aparece no dashboard). O Mistral Large 4 ([página do modelo](https://build.nvidia.com/mistralai/mistral-large-4-1t-a52b)) tem saída estruturada, que o painel já usa. Isso é o lugar certo para qualidade alta **com volume baixo** (operador, não visitante).

### Assinatura Gemini AI Pro ≠ fatura da API do site

[Google AI Pro](https://gemini.google/subscriptions/) (~US$ 19,99/mês) é o plano **consumidor** (app Gemini, 5 TB, Flow, Antigravity, limites no *playground*). A [documentação dos planos no AI Studio](https://aistudio.google.com/docs/google-ai-plans) deixa explícito: a cota diária da assinatura **não** é a cota da `GEMINI_API_KEY`; o Pro inclui **US$ 10/mês de créditos promocionais de Cloud** para a API, reivindicáveis no AI Studio, **depois** de um pré-pago mínimo de US$ 5 na conta de billing. Não cancelar o Pro se o Lucas usa Gemini, Antigravity ou o armazenamento. Não “subir para Ultra” para baratear o chat.

### Grok para coordenação, não para o visitante

[The X Subscription](https://docs.grok.com/x-subscription/pricing) / [preços Grok](https://grok.com/pricing): Plus US$ 8 (sem Grok Bot), **Premium US$ 30** (Grok Bot, cloud agents, 4× o Plus), Super US$ 100 (15×), Ultra US$ 200. O Grok Bot **é** o coordenador deste repo. Cortar o Premium quebra o fluxo de Draft PR. Colocar `grok-4.7` no `/api/chat` seria **pior e mais caro**.

### ElevenLabs fora do site

Não há import, rota nem env de ElevenLabs. Manter assim. Voz no Instagram/Reels é operação de conteúdo, não produto. [Preços](https://elevenlabs.io/pricing) e [billing](https://elevenlabs.io/docs/overview/administration/billing): Free 10k créditos; Starter ~US$ 6 / 30k; Creator ~US$ 22 / 121k; Pro US$ 99 / 600k; Scale US$ 299 / 1,8 M. TTS na web = 1 crédito/caractere; na API, Flash/Turbo = 0,5. Speech-to-text = 330 créditos/minuto. Não ligar isso no assistente.

## Lacunas (o que não dá para afirmar daqui)

| Lacuna | Por que importa | Como fechar (humano, sem agente) |
| --- | --- | --- |
| A `GEMINI_API_KEY` de produção é *free tier* ou *paid*? | *Free* treina produto Google e tem RPM/RPD apertados (medições de terceiros: Flash-Lite ~15 RPM / ~500 RPD — [aiplug](https://aiplug.work/en/blog/gemini-free-tier-limits), [aifreeapi](https://www.aifreeapi.com/en/posts/google-gemini-api-free-tier); Google **não publica** a tabela). 429 dispara OpenRouter. *Paid* não usa o conteúdo para treinar ([pricing](https://aistudio.google.com/docs/pricing)). | AI Studio → Usage / Rate limits do **mesmo** projeto da Vercel. Não colar a chave neste PR. |
| Os US$ 10 de crédito do Gemini AI Pro foram reivindicados? | Se o Pro está pago e o crédito não foi *claim*, a loja paga US$ 19,99 e a API continua *free* ou cobra à parte. | Fluxo oficial: [claim credits](https://aistudio.google.com/docs/google-ai-plans). |
| Plano Grok real (Premium vs Super vs legado SuperGrok) | Super só se os cloud agents estiverem batendo no teto semanal. | Painel grok.com / X Subscription. |
| Plano e consumo ElevenLabs (créditos do mês) | Creator ocioso é desperdício; Scale é overkill para Reels pontuais. | Billing ElevenLabs; créditos não usados rolam até 2 meses no plano pago. |
| Fatura OpenRouter: quanto dos US$ 5 já foi e se há auto top-up | Auto recarga silenciosa vira “serviço pago novo” sem decisão. | openrouter.ai → Credits; desligar auto top-up; teto de gasto. |
| NVIDIA: RPM observado, 429 no admin, ToS de “prototype” | Hosted grátis **não é SLA**. A página do Mistral avisa que input/output podem ser gravados para melhorar produtos. | Dashboard build.nvidia.com; nunca mandar PII (já redigido). |
| Volume real de `[chat] turn` e de grounding | Sem `prompt_tokens` no log, não dá para saber se o prefixo passa do mínimo de cache (4 096 no Gemini 3). | Amostrar logs Vercel **sem** mensagem do visitante; ou `usageMetadata` no próximo PR de código. |
| Custo Jev (TypeSafe) | Já é serviço pago opcional; fora do pedido, mas entra na conta. | Painel TypeSafe; se a nota não é usada, não renovar — sem substituir por LLM no admin. |
| OpenAI Whisper: minutos/mês e data de *shutdown* | `whisper-1` está **deprecated** com desligamento em **2027-02-26** ([guia de transcrição](https://developers.openai.com/api/docs/guides/transcription)). | Usage OpenAI; migrar para `gpt-transcribe` (~US$ 0,0045/min) ou `gpt-4o-mini-transcribe` (~US$ 0,003/min) **depois** de teste de qualidade em PT-BR. |

## O que vale melhorar (prioridade × ganho × risco)

Prioridade: P0 = desta semana, sem código ou só conferência humana; P1 = PR futuro pequeno; P2 = quando houver medição.

| ID | Prioridade | Item | Ganho | Risco se errar | Qualidade |
| --- | --- | --- | --- | --- | --- |
| A | P0 | Inventário mensal das 5 contas (Grok, Gemini Pro, ElevenLabs, OpenRouter, NVIDIA) + se a chave do site é paid | Evita assinatura morta e 429 surpresa | Cancelar Grok Premium ou Pro usado no Antigravity quebra operação | Neutro se só conferir |
| B | P0 | *Claim* dos US$ 10/mês do Gemini AI Pro na **mesma** conta da API, com teto de gasto no projeto | API do chat pode sair do *free* (privacidade + RPM) quase sem fatura extra | Ligar billing **sem** spend cap | Sobe: *paid* não treina no conteúdo |
| C | P0 | OpenRouter: sem auto top-up; alerta em 50% dos US$ 5; `provider` com preferência de qualidade se um dia a reserva ficar frequente | US$ 5 duram; evita host fp4 aleatório na cara do cliente | Forçar o host mais barato piora a resposta | Reserva continua; qualidade do fallback sobe |
| D | P0 | NVIDIA: aceitar como **protótipo**; se o admin 429, **esperar**, não contratar NIM pago nem mandar o chat para a NVIDIA | Zero fatura nova | Tratar 429 com retry agressivo = piora o RPM compartilhado | Painel degrada com mensagem já existente |
| E | P0 | ElevenLabs: se créditos < 30% por 2 meses, descer para Starter; se TTS só na web, gerar com Flash na API (0,5 crédito) **nas artes**, não no site | US$ 16–90/mês se estiver no plano errado | Descer abaixo do que os Reels usam | Artes: usar Flash só depois de ouvir a voz da marca |
| F | P1 | Logar `promptTokenCount` / `candidatesTokenCount` / `cachedContentTokenCount` no `[chat] turn` **sem** texto | Decide cache implícito com dado, não chute | Logar mensagem = LGPD | Neutro se o payload continuar sem PII |
| G | P1 | Ordem estável do prefixo Gemini (system → tools → estoque recortado → histórico) para [cache implícito](https://aistudio.google.com/docs/optimization) (90% off na entrada em Gemini 3 se prefixo ≥ 4 096) | Até ~90% da entrada em turnos seguintes | Mexer no prompt e **piorar** a regra de vendido/sem cidade | Só se eval de chat continuar verde |
| H | P1 | Grounding: manter; no *paid*, 5 000 buscas/mês grátis depois US$ 14/1 000 ([pricing](https://aistudio.google.com/docs/pricing)). Não ligar Maps. Não usar Flex/Priority no chat | Evita fatura de search; Flex (50% off) tem latência de minutos — **inaceitável** no visitante | Desligar grounding “para economizar” piora ficha técnica | Manter pesquisa só no caminho técnico atual |
| I | P1 | Whisper: plano de migração para `gpt-transcribe` antes de 2027-02-26, com teste cego em áudio PT-BR da loja | −25% a −50% por minuto e evita *deadline* | Trocar ID sem medir WER em sotaque ES | Só após teste |
| J | P2 | Eval contínuo do chat (`docs/chat-evaluation.md`) **com** provedor real em staging, não só mock | Impede “economia” que quebra intenção de compra | Eval na produção com dados reais | Obrigatório antes de qualquer troca de modelo |
| K | P2 | Se o Grok Super (US$ 100) estiver ativo **sem** estouro de cota Premium, descer para Premium | US$ 70/mês | Perder Grok Bot / agents no pico | Operação, não visitante |

## O que **não** vale melhorar (e por quê)

| Tentação | Por que recusar |
| --- | --- |
| Trocar o chat por Grok API, Claude, GPT-4.1, Gemini 4 Neon/Carbon | Mais caro, mais lento, ou muda o tom. O código **já** empurra modelo caro para o fim da fila. |
| Usar NVIDIA no `/api/chat` | RPM compartilhado, ToS de trial, input gravado, latência 20 s, sem grounding Google. Qualidade e LGPD piores. |
| ElevenLabs (ou HeyGen) no assistente / áudio da ficha | Serviço pago novo; muda o DNA; créditos somem rápido (1 crédito/caractere). Voz continua nas artes. |
| Flex inference / Batch no chat | 50% off, mas fila de minutos a 24 h ([optimization](https://aistudio.google.com/docs/optimization)). Visitante abandona. |
| Priority inference no chat | 75–100% **mais** caro. Flash-Lite padrão já é o ponto certo. |
| Subir `GEMINI_THINKING_LEVEL` | Já quebrou resposta vazia. Qualidade vem da ficha no prompt, não do *thinking*. |
| Mandar o estoque inteiro no system para “cachear melhor” | Estoura TPM, aumenta alucinação, fere o recorte de 16. Cache precisa de prefixo **estável**, não de 80 fichas. |
| Auto top-up OpenRouter ilimitado | Vira fatura sem teto. |
| Contratar NIM pago / GPU só para o avaliador | Volume de operador não paga o mínimo. Se a NVIDIA hosted acabar, aí sim avaliar DeepSeek/Gemini **no admin** com os mesmos redactors — PR próprio, sem serviço novo até o Lucas autorizar. |
| Google AI Ultra (US$ 99–199) para “liberar a API” | Créditos de API (US$ 40–100) não justificam; o chat precisa de Flash-Lite *paid*, não de Carbon no Studio. |
| Scraper / API paga de OLX, WebMotors, placa | Fora do pedido; LGPD; o #605 já recusou para qualidade do avaliador. |
| Desligar Jev para “economizar” sem medição | A nota é estruturada; um LLM barato **não** substitui. Medir uso, depois decidir. |
| Logar prompt completo, placa, telefone | LGPD. Já proibido. |
| `revalidatePath` / rotas `force-dynamic` por causa de IA | Custo Vercel Hobby, assunto outro. |
| Segunda chave Gemini “de graça” no mesmo projeto | Cota é **por projeto**, não por chave ([rate limits](https://aistudio.google.com/docs/rate-limits)). |

Sobreposição com PRs abertos: **#605** trata qualidade do avaliador (prompts/schema), não custo de assinatura. **#599/#616/#617** falam de vídeo no site — não colocar ElevenLabs lá. Nenhum PR de #577–#622 implementa esta frente.

## Fontes

Preços e limites (conferidos em 2026-12-02):

- [Gemini Developer API pricing](https://aistudio.google.com/docs/pricing)
- [Gemini 3.5 Flash-Lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite)
- [Gemini optimization (Standard / Flex / Priority / Batch / cache)](https://aistudio.google.com/docs/optimization)
- [Google AI plans e créditos de API](https://aistudio.google.com/docs/google-ai-plans)
- [Gemini API billing / tiers](https://aistudio.google.com/docs/billing)
- [Rate limits (sem tabela free pública)](https://aistudio.google.com/docs/rate-limits)
- [Google AI Pro (consumidor)](https://gemini.google/subscriptions/) · [Google One AI plans](https://one.google.com/about/google-ai-plans/)
- Medições *free tier* (não oficiais): [aiplug 2026-09-02](https://aiplug.work/en/blog/gemini-free-tier-limits), [aifreeapi 2026-11-11](https://www.aifreeapi.com/en/posts/google-gemini-api-free-tier)
- [OpenRouter DeepSeek V4.1 Flash](https://openrouter.ai/deepseek/deepseek-v4.1-flash) · [OpenRouter pricing (taxa 5,5% no crédito)](https://openrouter.ai/pricing)
- Qualidade vs preço no roteamento: [MxChat, 2026-10](https://mxchat.ai/openrouter-pricing-vs-direct-api/)
- [NVIDIA NIM FAQs (grátis, RPM)](https://build.nvidia.com/search) · [Mistral Large 4 NIM](https://build.nvidia.com/mistralai/mistral-large-4-1t-a52b) · [fórum NVIDIA sobre créditos vs RPM](https://forums.developer.nvidia.com/t/nim-rpm-rate-limit/378937/7)
- [Grok / X Subscription](https://grok.com/pricing) · [docs SpaceXSI](https://docs.grok.com/x-subscription/pricing) · [xAI API](https://docs.x.ai/developers/pricing)
- [ElevenLabs pricing](https://elevenlabs.io/pricing) · [Billing / rollover](https://elevenlabs.io/docs/overview/administration/billing)
- OpenAI: [pricing](https://developers.openai.com/api/docs/pricing) · [transcription deprecation](https://developers.openai.com/api/docs/guides/transcription)
- Boas práticas de prompt prefix / cache: documentação Gemini *optimization* acima (mínimo 4 096 tokens no Gemini 3; 2 048 no 2.5).

Internas:

- `AGENTS.md` (produção intocável, sem serviço pago novo, LGPD, Hobby)
- `docs/areas/chat.md`, `docs/chat-evaluation.md`
- `docs/pesquisas/2026-10-10-chat-jev-ajustes-lucas.md`
- `docs/pesquisas/2026-11-10-compra-rapida-mistral.md`
- `.env.example` (cadeia Gemini / OpenRouter)

## Plano de implementação (PRs futuros — **não aplicado**)

Um tema por PR. Ordem sugerida. Nada disto entra neste draft.

### PR 0 — conferência humana (zero código)

Checklist para o Lucas (valores **não** vão para o Git):

1. AI Studio: *free* ou *paid*? RPM/RPD do `gemini-3.5-flash-lite`. Spend cap mensal (sugestão: US$ 15).
2. *Claim* dos créditos do AI Pro na conta `@gmail` assinante.
3. OpenRouter: saldo, auto top-up **off**, limite US$ 5.
4. Grok: Premium vs Super; se Super sem 429 de cota, descer.
5. ElevenLabs: créditos usados nos últimos 60 dias vs cota; descer plano se ocioso.
6. NVIDIA: 429 recente no admin? Se sim, conviver com o fallback já existente — não pagar GPU.

### PR 1 — telemetria de tokens sem PII (área `chat`)

Estender `ChatTurnMetric` com inteiros opcionais. Nunca logar `contents`.

Exemplo (ilustrativo):

```ts
// src/lib/chat-metrics.ts — acrescento, sem texto
export type ChatTurnMetric = {
  // ...campos atuais
  promptTokens?: number | null;
  outputTokens?: number | null;
  cachedTokens?: number | null;
  provider?: "gemini" | "openrouter" | "local";
};

// Ao parsear a resposta do Gemini:
const usage = data?.usageMetadata;
logChatTurn({
  ms,
  model,
  promptTokens: usage?.promptTokenCount ?? null,
  outputTokens: usage?.candidatesTokenCount ?? null,
  cachedTokens: usage?.cachedContentTokenCount ?? null,
  provider: "gemini",
});
```

Aceite: teste unitário com fixture JSON **sem** mensagem real; `npm test` no arquivo de métricas; grep garante que `mensagem` não entra no `console.info`.

### PR 2 — cache implícito (só se PR 1 mostrar prefixo ≥ ~4k)

Não criar `cachedContents` explícito no Gemini 4 (a doc diz que explícito **não** existe no 4; no 3.5 Flash-Lite o implícito basta). Garantir ordem: instruções de sistema **idênticas** → declarações de ferramenta → recorte de estoque o mais estável possível → turno.

Não inflar o estoque. Se o prefixo estável ficar abaixo de 4 096, **não** forçar lixo no prompt — o desconto não vale a alucinação.

### PR 3 — OpenRouter com teto de qualidade na reserva

Só se os logs mostrarem reserva **frequente**. Preferir host com boa uptime, não o `floor` mais barato (MxChat: hosts fp4/fp8 divergem).

Exemplo de corpo extra (conferir schema atual da API OpenRouter no dia do PR):

```ts
provider: {
  sort: "throughput", // não "price"
  allow_fallbacks: true,
  // opcional: ignore hosts com quantização não documentada, depois de medir
}
```

Manter `reasoning: { enabled: false }` e `max_tokens: 400`. Não tornar OpenRouter o primário.

### PR 4 — Whisper → `gpt-transcribe` (área interna)

Depois de teste cego em 10 áudios PT-BR da loja (WER + nomes de modelo). Manter `language=pt`, rejeitar não-áudio, nunca NVIDIA. Não usar STT da ElevenLabs (330 créditos/min + serviço novo).

### PR 5 — admin NVIDIA (só se 429 ou ToS inviabilizar)

Troca de provedor **não** é economia: é continuidade. Candidato: o **mesmo** Gemini Flash-Lite *paid* já pago, com `response_format` JSON e os redactors atuais. Não misturar com o prompt do assistente público (`purchase-nvidia.ts` já isola). Coordenar com #605 (schema), não duplicar.

### O que nenhum desses PRs faz

- Mudar copy, layout, depoimentos, galeria, 404, WhatsApp, pixel.
- Mostrar parcela ou mudar “em até 60x”.
- `prisma db push`, env na Vercel, merge.
- Novo SaaS (voz, CRM de IA, busca paga).

## Estimativa de conta mensal (ordem de grandeza)

| Linha | Se estiver otimizada | Se estiver “no automático” |
| --- | --- | --- |
| Grok Premium | US$ 30 | Super US$ 100 sem necessidade |
| Gemini AI Pro | US$ 19,99 (e US$ 10 de crédito API) | Ultra US$ 99+ |
| Gemini API do site | ~US$ 0–5 além do crédito | 429 + OpenRouter + dados no *free* |
| OpenRouter | US$ 0–5 (saldo, não recorrente) | auto top-up |
| NVIDIA hosted | US$ 0 | NIM pago desnecessário |
| ElevenLabs | US$ 0–22 | Pro/Scale ocioso |
| Whisper | centavos | irrelevante até o *shutdown* |
| Jev | conferir fatura | renovar sem uso |

Teto saudável de **produto** (site): Gemini *paid* com cap + OpenRouter 5 + NVIDIA 0. Teto de **operação**: Grok Premium + Gemini Pro + ElevenLabs no menor plano que cubra os Reels reais.

## Como validar este documento

- Leitura. Nenhum runtime mudou.
- `bash scripts/agentes-conflitos.sh docs/melhorias/2026-12-01/custos-ia-assinaturas.md` — o arquivo é novo; a pasta `docs/melhorias/2026-12-01/` tem outros PRs de pesquisa com slugs distintos.
- Não há preview Vercel.
- Não houve chamada a banco, Storage, fotos de produção nem impressão de chave.
