# Memória do Claw: aprender com as correções do Lucas

Pesquisa apenas. **Nenhum código, texto, layout ou fluxo do site foi alterado.** O Claw é o assistente OpenClaw da loja; o código dele **não está neste repositório**. Este arquivo diz o que já vale, o que falta, o que vale guardar, o que não vale, como o Lucas revisa e como o mesmo erro deixa de voltar.

Marca nas artes e nas respostas: **Garagem**. Domínio `suagaragem.net`. Instagram `@suagaragem1` é o perfil, não um texto novo de marca. Área: assistente de WhatsApp (fora do site) e, só como contraste, o chat público do site. Coordenação em 2026-12-02: PRs abertos `#577`, `#582`–`#610` e os demais abertos. Nenhum deles trata de memória do Claw. Os PRs de chat abertos são outro assunto (`#590` exige Origin no POST do chat do site; `#610` é o balão no celular). `bash scripts/agentes-conflitos.sh docs/melhorias/2026-12-01/claw-memoria-correcoes.md` não achou sobreposição.

## Escopo

Ensinar o Claw com as correções do Lucas: o que guardar, como revisar e como não repetir o erro. Comparar as abordagens atuais de memória de agentes e escolher uma que caiba no OpenClaw que a loja já usa.

Restrições que este plano não atravessa:

- Não mudar o DNA do site (visual, textos, layout, fluxos) e não implementar código aqui.
- Nunca mandar placa, CPF, telefone, chassi ou RENAVAM para um modelo (LGPD). O mesmo vale para o texto que seria “a memória”.
- Não criar serviço pago novo (Mem0 hospedado, Zep, fine-tune, API de embedding extra, banco de grafo).
- Financiamento é sempre **em até 60x**. Sem valor de parcela. Sem dourado. Carro vendido sem preço. Cidade do veículo só no admin.
- Não tirar depoimentos. Não mexer na 404. Não mandar texto de formulário para a Meta nem para o GA4 (isso é regra do site, já em PR próprio; o Claw também não manda conversa para analytics).
- A fila de correções e os diários do Claw **não entram neste git**. Podem ter dado de cliente. O workspace do OpenClaw, se for versionado, fica em repositório privado do host do Claw ([documentação](https://docs.openclaw.ai/start/openclaw)).

## Dois assistentes, duas memórias

| | Chat do site | Claw (OpenClaw) |
| --- | --- | --- |
| Onde mora | `src/app/api/chat/`, `src/lib/chat-*` | Fora deste repo. Gateway no computador da loja. WhatsApp via WhatsApp Web ([canal](https://docs.openclaw.ai/channels/whatsapp/)) |
| Como “aprende” hoje | Regra no código + teste. A correção do Lucas vira regressão em `src/lib/chat-lucas-regression.test.ts` e guardas (`chat-claims`, `chat-warranty`, `chat-search-filters`) | Arquivos Markdown no workspace. Não há, neste repo, um caderno das correções do Lucas para o Claw |
| O que o site já oferece ao Claw | Bearer `CLAW_LEADS_SECRET` (`src/lib/internal-auth.ts`); lead `whatsapp-claw` (`src/lib/whatsapp-claw-lead.ts`); parecidos do estoque público (`src/app/api/internal/estoque/parecidos/route.ts`); transcrição de áudio (`src/app/api/internal/audio/transcrever/route.ts`) | O Claw chama essas rotas. Estoque e lead continuam no site. A memória longa do modelo não substitui isso |
| Dado pessoal | A política do **chat do site** diz que telefone, e-mail e documentos saem antes do provedor (`src/app/(site)/privacidade/page.tsx`). Isso **não** documenta o Claw | Áudio vai para transcrição e volta em texto. Lead guarda telefone no Postgres, para a equipe, não para o modelo |

Não misturar os dois. Copiar o *método* do chat do site (correção vira regra permanente + prova) é o caminho. Instalar um banco de memória no chat do site não é.

## O que o OpenClaw já lembra (e já é válido usar)

Fonte primária, lida em 2026-12-02: [Memory](https://docs.openclaw.ai/concepts/memory/), [arquitetura](https://docs.openclaw.ai/concepts/memory-architecture), [Dreaming](https://docs.openclaw.ai/concepts/dreaming), [proveniência](https://docs.openclaw.ai/concepts/memory-provenance), [busca](https://docs.openclaw.ai/concepts/memory-search), [configuração](https://docs.openclaw.ai/reference/memory-config), [sessão](https://docs.openclaw.ai/concepts/session), [sessão principal](https://docs.openclaw.ai/concepts/main-session). Não há estado escondido: o modelo só lembra o que foi gravado em disco.

| Camada | Arquivo | Entra em todo turno? | Para que serve na loja |
| --- | --- | --- | --- |
| Instruções | `AGENTS.md` do workspace | Sim (é o prompt de trabalho) | Regras que não podem falhar: 60x, vendido sem preço, sem cidade, sem inventar estoque |
| Perfil | `USER.md` | Sim, orçamento pequeno. Troca no lugar; não acumula ordem contraditória | Jeito do Lucas falar com o Claw. Não é ficha de cliente |
| Longo prazo | `MEMORY.md` | Sim, até estourar o orçamento; aí a cópia injetada é cortada e o arquivo em disco fica inteiro | Fatos duráveis já revisados, curtos, com fonte |
| Diário | `memory/AAAA-MM-DD.md` | Não. Hoje e ontem recarregam em `/new` ou `/reset`. Na busca, meia-vida de 30 dias. `MEMORY.md` e `USER.md` não decaem | Rascunho do dia. Não é o lugar de uma regra permanente |
| Sonho | `DREAMS.md` | Não é fonte de promoção | O Lucas lê. O dreaming escreve o que tentou promover |
| Fila (a criar) | `revisao/fila.md`, **fora** de `memory/` | Não deve ser indexada | Correção bruta, com a frase errada, até o Lucas aprovar |

Ferramentas nativas: `memory_search` (híbrida: sentido + palavra; padrão de embedding é OpenAI), `memory_get`, `intent`. Busca só por palavra: `memory.search.provider: "none"` (modo `fts-only`, sem extensão `vector` e sem mandar o texto a um provedor). Ranking da busca builtin: relevância × recência × importância, no espírito de Generative Agents ([arXiv:2304.03442](https://arxiv.org/abs/2304.03442)), sem chamada extra de modelo na consulta.

Dreaming (ligado por padrão, cron `0 3 * * *`) promove para `MEMORY.md` só quem passa nota, vezes em que foi lembrado e diversidade de perguntas. Antes do prompt de consolidação, candidatos `untrusted` e `system` saem. O modelo não reescreve o arquivo à mão: devolve operações; o writer aplica, guarda a versão anterior e exige `Source:` em cada entrada nova. Perda de entradas antigas acima de 25% (`maxPriorEntryLossFraction`) é recusada. O diário não vira memória. Isso segue sleep-time compute ([arXiv:2504.13171](https://arxiv.org/abs/2504.13171)).

Proveniência que o modelo não escreve por prosa: `owner` (o dono, num canal confiável), `agent` (derivado do que o dono disse), `untrusted` (página, saída de ferramenta, participante que não é o dono em grupo), `system` (heartbeat, cron). O que não dá para classificar **não** vira `owner`. Sessões de cron, heartbeat e subagente não geram candidato durável. Texto que já veio da memória não é reaprendido (evita o loop “lembrei cem vezes, gravei cem vezes”).

Memória **não aplica** a regra. A documentação diz isso com todas as letras: aprovação, prazo e “não faça isto” podem estar anotados, mas o controle duro é configuração, sandbox e ferramenta. Uma linha em `MEMORY.md` não impede o modelo de citar parcela. Por isso a regra de loja fica no prefixo (`AGENTS.md`), curta e sempre presente, e não só “em algum lugar pesquisável”.

Gatilho forte injeta no máximo três trechos compactos, e só de `MEMORY.md` e `USER.md`. Diário e transcrição não são injetados sozinhos. Até três memórias recuperadas não substituem uma regra que precisa estar em toda resposta.

## Lacunas

### 1. A sessão padrão junta todos os WhatsApps

`session.dmScope` padrão é `main`: toda DM cai na mesma conversa ([sessão principal](https://docs.openclaw.ai/concepts/main-session), [controle de acesso](https://docs.openclaw.ai/gateway/security/access-control)). Numa loja, o cliente A e o cliente B dividiriam histórico. `openclaw security audit` recomenda isolar quando há mais de um remetente. O isolamento certo para a inbox da loja é `per-channel-peer`. Com isso, a recordação entre conversas (`memory.search.rememberAcrossConversations`) fica desligada, a menos que alguém ligue de novo.

Isso separa o **transcript**. Não separa o `MEMORY.md`, que entra em toda sessão nova. Isolar a DM é obrigatório e não chega.

### 2. Não está provado que a fala do cliente seja `untrusted`

A doc marca como `untrusted` o participante que não é o dono **em grupo**, mais página e saída de ferramenta. Não há, no texto lido, uma frase que diga “DM de um cliente da loja nunca promove”. Se o classificador tratar o interlocutor daquela sessão como dono, o dreaming pode levar “meu CPF é …” ou “quero o Civic vermelho” para o `MEMORY.md` de **todos** os próximos atendimentos.

Enquanto um ensaio não mostrar o contrário, dreaming de conversa de cliente fica sob suspeita. O ensaio está no plano (fase 0). Não se assume que o portão já resolve.

### 3. A política de admissão não trava a escrita

`memoryPolicy.excludeSessions` tira sessões da ingestão do dreaming e do backfill, por canal, tipo de chat (`direct`, `group`, `channel`) ou origem de hook. Não apaga o que já foi gravado, não desliga a busca em transcript e **não impede** o agente de escrever `MEMORY.md` na hora ([configuração](https://docs.openclaw.ai/reference/memory-config)). Excluir o canal `whatsapp` inteiro também jogaria fora a correção do Lucas, se ele corrige pelo mesmo número. O controle é: sessão de cliente sem permissão de escrever memória; só a sessão do Lucas escreve na fila.

### 4. Embedding padrão manda o corpus para fora

Com provedor de embedding (padrão OpenAI), o texto indexado sai da máquina. Diário com telefone vira dado pessoal em outro operador, além do modelo do atendimento. Não é serviço novo: é o padrão do que já está instalado. Até a fila estar limpa, busca por palavra (`provider: "none"`). Regras permanentes não dependem de busca semântica.

### 5. Correção só no diário evapora

Nota do dia não entra em todo turno e, na busca, perde metade do peso em 30 dias. “O Lucas falou isso hoje” não é memória de regra. Se `MEMORY.md` passar do orçamento de bootstrap, o fim do arquivo some do contexto sem sumir do disco. Regra crítica no **começo** de `AGENTS.md`, arquivo curto. Conferir com `/context detail` e `openclaw doctor`.

### 6. Não há caderno nem prova

Neste repo não existe a lista das correções do Lucas ao Claw, nem um caso sintético por correção. O chat do site tem isso (`chat-lucas-regression.test.ts`, `docs/chat-evaluation.md`). O Claw não. Sem a prova, a regra “está no prompt” e o erro volta quando o modelo ou o arquivo muda.

### 7. Transcrição e lead não são memória de modelo, e não devem virar

`transcribeAudioWithOpenAI` devolve o texto do áudio. A pessoa pode falar CPF, placa ou telefone. A rota não redige. O Claw precisa redigir **antes** de qualquer arquivo de memória. Mudar a rota seria outro PR, no site; não faz parte desta entrega.

O lead `whatsapp-claw` já é o lugar certo para “esta pessoa perguntou de um Tracker”: telefone normalizado, interesse até 240 caracteres, nota até 2000, deduplicação de 24 h, texto tratado como dado e não como instrução (`parseWhatsAppClawLeadInput`). Isso fica no Postgres, para a equipe. Repetir o mesmo fato no `MEMORY.md` duplica o cadastro e vaza entre clientes.

`buildPublicVehiclePassage` já omite preço de vendido, omite cidade e passa por `redactPurchaseText`. Preço, km e disponibilidade vêm dessa consulta (ou da ficha pública) **na hora**. Não se memorizam.

### 8. Guardar o erro ensina o erro

Wang, Panaganti e Zhou ([arXiv:2610.27406](https://arxiv.org/abs/2610.27406), 19/10/2026) mostram **reprodução de erro**: uma regra inferida errada muda a próxima conversa; essa conversa vira matéria da regra seguinte; apagar a regra original não apaga os descendentes. O desenho que eles mediram (Anti-Persistence) acumula trajetória e resultado, monta a orientação na hora e **descarta** a abstração depois da tarefa.

Para a loja, a leitura prática é estreita:

- Abstração escrita pelo **próprio modelo**, sozinho, não entra em `MEMORY.md`.
- A frase em que o Claw errou não entra no prompt. O modelo imita exemplo.
- A regra permanente é curta, imperativa e escrita ou aprovada pelo Lucas. Não é um resumo automático do dia.
- Trajetória bruta de cliente não fica num índice compartilhado. O caso de prova é sintético.

ExpeL ([arXiv:2308.10144](https://arxiv.org/abs/2308.10144)) compara trajetória que falhou com a que deu certo e extrai “insight”. Serve como **método de revisão humana** (o Lucas vê o par). Não serve como job noturno que edita o prompt. Reflexion (Shinn e outros, [arXiv:2303.11366](https://arxiv.org/abs/2303.11366)) guarda reflexão dentro da mesma tarefa, para a próxima tentativa. Não atravessa a semana. Anthropic ([context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents), 29/09/2025) trata memória como notas fora da janela, puxadas de volta com critério: o trabalho é escolher os tokens, não empilhar histórico.

## Comparação das abordagens atuais

O problema da loja não é “falta um banco vetorial”. É um punhado de regras de negócio que não podem falhar, mais um fluxo para a correção do Lucas virar regra sem arrastar dado de cliente. A tabela usa a doc do OpenClaw (acima) e, para os outros produtos, a doc de cada um e o mapa [LangMem vs Mem0 vs Zep vs Letta vs Cognee](https://datapace.ai/blog/ai-agent-memory-tools-2026) (secundário; comportamento fino muda de versão).

| Abordagem | O que guarda | Quem promove | Cabe na loja? |
| --- | --- | --- | --- |
| **OpenClaw, arquivos + dreaming** (o que já está instalado) | `USER.md`, `MEMORY.md`, diário, diário de sonho. Busca híbrida ou só palavra | Dreaming com portão de confiança, ou o agente escrevendo direto | **Sim, com trava.** Já pago (o modelo que a loja já usa). Não adiciona fornecedor. Falta o rito de revisão e a prova de que cliente não promove |
| **Regra no prefixo + teste** (o que o chat do site já faz) | Instrução estável e um caso por falha | Humano. O teste quebra se a regra sumir | **Sim, para regra de loja.** É o complemento obrigatório do arquivo. Não precisa de produto novo |
| **Mem0** ([docs](https://docs.mem0.ai)) | Fatos extraídos, escopo `user_id` / `agent_id` / `run_id` | Extrator automático. Memória de procedimento existe à parte; o grosso não é “tipo” semântico de verdade em toda versão | **Não.** Outro componente (nuvem paga ou serviço self-host). Extração automática é exatamente o que a reprodução de erro pune. Fato de cliente já tem casa: o lead |
| **Zep / Graphiti** ([Zep](https://help.getzep.com), [Graphiti](https://github.com/getzep/graphiti)) | Grafo temporal: o fato antigo ganha data de invalidade em vez de sumir | Atualização contínua a partir da conversa | **Não como produto.** Invalidar fato vencido é a ideia certa (preço mudou, reserva acabou). O preço já invalida sozinho porque **não é memória**: vem da API. Zep é hospedado. Graphiti pede banco de grafo. Serviço ou infra nova |
| **Letta (linha MemGPT)** ([docs](https://docs.letta.com)) | O agente edita a própria memória, hoje próxima de um sistema de arquivos | O agente | **Não migrar.** É a mesma forma do OpenClaw. Trocar de runtime não cria a revisão do Lucas |
| **LangMem** ([LangChain](https://langchain-ai.github.io/langmem/)) | Fatos e, no modo de procedimento, o próprio prompt, a partir de feedback | Pode ser em background | **Não.** Reescrever o system prompt com feedback é o maior risco de generalizar uma bronca (“nunca fale de Civic”) para a loja inteira. Outra biblioteca |
| **Cognee** | Grafo a partir dos documentos da empresa | Indexação do corpus | **Não.** O corpus vivo é o Postgres do site, não um monte de PDF. Grafo de anúncio fica velho no mesmo dia |
| **Honcho / LanceDB** (plugins do OpenClaw) | Memória “AI-native” ou captura automática em LanceDB | Plugin, com auto-capture | **Não ligar auto-capture.** Captura a conversa do cliente para um índice. Honcho modela usuário: é ficha de pessoa, e a ficha de pessoa é o lead |
| **Fine-tune / RLHF** | Peso do modelo | Treino | **Não.** Poucas regras, dado pessoal no conjunto, custo novo, cada correção espera um treino. Contexto curado ganha de peso para “em até 60x” |
| **Anti-Persistence puro** (artigo de 2026) | Trajetórias e desfechos; regra só na hora, depois descarta | Seletor, sem persistir a abstração | **Não como arquivo de cliente.** Descartar a abstração do modelo: sim. Descartar a regra que o Lucas aprovou: não. A regra humana é política, não palpite do modelo |

Conclusão da comparação: ficar no OpenClaw, com três camadas que os produtos acima separam mal quando vêm prontos.

1. **Política** (sempre no contexto): frases imperativas aprovadas. Não se busca. Não decai.
2. **Fila** (fora do índice): a correção bruta, a frase errada, o escopo, até o Lucas decidir.
3. **Fato operacional** (site, não o modelo): lead, estoque, vendido, preço. Consulta na hora.

## O que guardar

Cada correção do Lucas cai numa classe. A classe manda o destino. Não existe “guardar a conversa para aprender”.

| Classe | Exemplo | Destino | Entra no modelo? |
| --- | --- | --- | --- |
| A. Guarda determinística | “Citou R$ 1.890 de parcela”; “anúncio vendido com preço” | Código do Claw (fora deste repo), no estilo das guardas do chat do site. Memória não segura regex | A guarda apaga ou substitui a saída. O prompt também proíbe |
| B. Regra de loja | “Financiamento é em até 60x”; “não ofereça dourado”; “marque Garagem” | Topo do `AGENTS.md` do workspace. Uma frase. Sem a resposta errada | Sim, todo turno |
| C. Fato durável já revisado | “Garantia de motor e câmbio: três meses, com as exclusões que o Lucas escreveu” | `MEMORY.md`, com fonte e data. Se mudar, substitui a linha. Não empilha as duas | Sim, enquanto cuper no orçamento |
| D. Validade curta | “Até sexta este anúncio está reservado” | Diário, com data de fim. Se o site souber a reserva, **não anotar**: ler o site | Só enquanto a data não passou. No dia seguinte, conferir e apagar |
| E. Interesse de uma pessoa | “Quer um SUV até um teto” | Nota do lead pela rota que já existe. Sem placa, CPF, chassi, RENAVAM | Não, no `MEMORY.md` |
| F. Não guardar | A frase errada, o áudio, o transcript, preço, km, “tem em estoque”, cidade do carro, apelido do cliente, correção que só vale para aquela unidade | Lixo, ou no máximo a fila até a revisão, e a fila não é indexada | Não |

Forma da regra aprovada (classe B ou C):

- Imperativo, no presente, uma ideia por linha.
- Escopo explícito: toda resposta ao cliente, ou só financiamento, ou só até uma data.
- Sem número de parcela, sem exemplo do erro, sem “da última vez eu disse”.
- Sem identificador de pessoa ou de veículo (placa, chassi, RENAVAM, telefone, CPF).
- Se a correção vale só para um anúncio, ela é classe A ou D, ou uma consulta ao site. Não vira lei da loja.

Regras que já são política da loja e devem estar no prefixo do Claw, mesmo antes de qualquer correção nova (espelho do `AGENTS.md` deste site, não texto novo de vitrine):

- Financiamento: **em até 60x**. Nunca valor, coeficiente ou “fica X por mês”.
- Vendido ou aguardando entrega: sem preço, em lugar nenhum da resposta.
- Cidade do veículo não se fala. Região atendida pode.
- Não inventar estoque, opcional, garantia ou prazo. Se a ferramenta não trouxe, dizer que vai confirmar com a equipe.
- Marca **Garagem**. Não criar “Sua Garagem”.
- WhatsApp da equipe fecha negócio. O Claw não promete aprovação de crédito.
- Vermelho da marca. Sem dourado nas artes que o Claw descrever ou pedir.

## O que não vale melhorar, e por quê

- **Trocar o OpenClaw por Mem0, Zep, Letta, LangMem ou Cognee.** O formato certo (arquivo curto + revisão + fato no banco) já existe ou já está no site. Outro produto adiciona extração automática, que é o caminho da reprodução de erro, e em geral um custo novo. A loja não pediu serviço pago novo.
- **Ligar auto-capture, Honcho ou indexar `sessions`.** A conversa do cliente passaria a ser recuperável em outro atendimento. Isolar a DM e depois indexar o transcript desfaz o isolamento. `rememberAcrossConversations` fica desligado.
- **Deixar o dreaming promover sozinho o que o modelo “aprendeu”.** O dreaming é útil para o Lucas *ler* (`DREAMS.md`) e para promover só o que já passou no portão. Não é o revisor. Entrada em `MEMORY.md` sem o Lucas, vinda de conversa de cliente, é o buraco da lacuna 2.
- **Fine-tune.** Conjunto pequeno, risco de decorar dado pessoal, cada correção espera treino. “Em até 60x” é uma linha de prompt, não um peso.
- **Memória de estoque ou de preço.** Fica velha no mesmo dia. A passagem pública já tira preço de vendido e cidade. Memorizar compete com a fonte certa.
- **Ficha do cliente dentro do agente** (“gosta de preto”, telefone, nome). O lead no painel já existe, com ator `claw` na linha do tempo. A memória do modelo seria uma segunda ficha, pior de apagar quando a pessoa pedir exclusão (LGPD art. 18). `openclaw memory forget` apaga o que o índice rastreia; não substitui um cadastro. Dado de contato fica num lugar só: o Postgres, para a equipe.
- **Subir o diário inteiro para o prompt “para não esquecer”.** Estoura contexto, piora a resposta (Anthropic: curar tokens) e aumenta a chance de vazar um número que estava no rascunho. Diário é rascunho.
- **Guardar a correção como história.** “Errei ao dizer que a parcela era …” ensina a frase proibida. A história fica na fila, fora do corpus, até a prova passar; depois sai.
- **Generalizar uma bronca.** “Neste Civic você inventou teto solar” vira “não fale de teto solar” e o próximo anúncio, que tem teto cadastrado, mente por omissão. Escopo na hora da revisão. Na dúvida, a classe é A (não afirmar o que não está no cadastro), que o chat do site já pratica em `guardEquipmentClaims`.
- **Embeddings pagos enquanto houver diário sujo.** Não melhora a regra de 60x, que tem de estar no prefixo. Manda texto para fora.
- **Trazer esta máquina para o chat do site neste ciclo.** O chat público já tem regressão e guardas. Unificar os dois assistentes muda código e DNA de atendimento. Outro tema, outro PR, se o Lucas pedir.
- **Wiki de memória (`memory-wiki`) agora.** Faz sentido com dezenas de regras e contradição frequente. Com um bloco de uma tela, é camada a mais para o mesmo texto.

## Prioridade, ganho e risco

| Ordem | O quê | Ganho | Risco | Onde mexe |
| --- | --- | --- | --- | --- |
| P0 | `dmScope: "per-channel-peer"` e `rememberAcrossConversations: false`. Não colocar `"sessions"` em `memory.search.sources` | O histórico de um cliente não entra na resposta de outro | O Lucas deixa de ver todas as DMs num único fio. As regras da loja continuam no arquivo compartilhado, que é o lugar delas | Config do host do Claw |
| P0 | Bloco curto no topo do `AGENTS.md` do workspace, com as regras da seção “O que guardar” | Parcela, preço de vendido, cidade e estoque inventado não dependem de busca nem de sonho | Prompt maior. Texto ruim generaliza. Manter curto e reler com `/context detail` | Arquivo do workspace. Não é o `AGENTS.md` deste site |
| P0 | Redação na escrita, recusando o arquivo se o padrão sobrar. Espelho de `redactPurchaseText` (`src/lib/admin-ai/redact.ts`) | Placa, CPF, telefone, chassi e RENAVAM não entram no modelo nem no índice | Falso positivo come um número que não era documento. Regra de loja não precisa desse número | Função no host do Claw. Não duplicar agora no site |
| P0 | Ensaio de proveniência com dado **fictício** | Diz se o dreaming trata DM de cliente como dono. Se tratar, dreaming de cliente desliga até ter conserto | Nenhum, se o dado for fictício e a sessão for de teste. Dado real de cliente não entra no ensaio | Um atendimento de teste |
| P1 | `revisao/fila.md` fora de `memory/`, só a sessão do Lucas escreve | A correção espera revisão. A frase errada não é promovida | Fila parada. Teto de 20 abertas | Convenção no workspace |
| P1 | Uma prova sintética por regra aprovada | O erro não volta calado quando o modelo muda | Prova frouxa dá falsa calma. Sem nome, telefone ou anúncio real | Arquivo privado no host do Claw |
| P1 | Leitura semanal de `DREAMS.md` e da fila. Reverter promoção ruim com a cópia que o dreaming guarda, ou editando `MEMORY.md` e rodando `openclaw memory index` | Pega fato errado antes de virar hábito | Depende de alguém olhar. Quinze minutos, não um projeto | Ritual |
| P2 | `memory.search.provider: "none"` até o corpus passar na redação | Diário não vai para API de embedding | A busca fica por palavra. As regras P0 não usam essa busca | Uma chave de config |
| P3 | `memory-wiki` ou grafo | Só se a lista aprovada passar de um bloco e começar a se contradizer | Mais um lugar para a mesma regra | Não agora |

LGPD que sustenta o P0 de redação: art. 6º, III (necessidade: só o mínimo para a finalidade), art. 6º, VIII e art. 46 (prevenção e segurança), art. 18 (acesso e eliminação). Lei [13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm). Finalidade da memória do Claw: não repetir erro de **atendimento da loja**. Finalidade que ela não tem: perfil do comprador, documento do veículo, treino de modelo.

## Como revisar (rito do Lucas)

A correção chega na sessão do Lucas, não no meio do atendimento do cliente. Se ele corrige respondendo na conversa do cliente, o Claw copia só o ensinamento para a fila e não grava o transcript.

Para cada item:

1. **Classe** A–F da tabela. Se for A, o conserto é código do Claw (outro trabalho, no repo dele). A fila só aponta “falta guarda”, sem colar a resposta errada no prompt.
2. **Escopo.** Vale para toda resposta, para um assunto, ou só para aquele anúncio? Assunto vira regra. Anúncio vira consulta ao site ou nota com data de fim.
3. **Reescrever no imperativo**, sem a frase proibida e sem identificadores. “Não cite valor de parcela. Diga apenas em até 60x.” Não: “você errou ao dizer R$ …”.
4. **Prova sintética**, escrita na mesma revisão. Pergunta que não cita cliente. Resposta tem de conter a regra e não conter parcela, preço de vendido ou cidade.
5. **Destino.** B vai para o topo do `AGENTS.md`. C vai para `MEMORY.md` com `Source: revisao/fila.md#C-…` e a data. D vai para o diário com `válida até`. E vai para o lead, se ainda não foi. F é descartada.
6. **Contradição.** A regra nova substitui a antiga. Não ficam as duas. `USER.md` já pede troca no lugar; o mesmo vale para o bloco de regras.
7. **Rodar a prova** no número de teste do Lucas, não no de um cliente. Se falhar, a regra não está aprovada: o texto está longo, ambíguo ou no lugar errado (diário em vez do prefixo).
8. **Uma vez por semana**, ler o bloco `## Deep Sleep` de `DREAMS.md`. Contagem de promoção não cola trecho recusado (a doc do dreaming é explícita). Se algo subiu sem passar pela fila, tirar do `MEMORY.md` e reindexar. Se houver telefone, placa, CPF, chassi ou RENAVAM: `openclaw memory forget` no que for rastreável, apagar a linha no arquivo e indexar de novo. Esquecer no índice sem apagar o Markdown deixa o dado no disco.

A fila não passa de 20 abertas. Acima disso, o Lucas classifica o mais antigo ou descarta. Fila infinita é diário com outro nome.

O agente, sozinho, neste desenho:

- pode **acrescentar** um item na fila, já redigido;
- não edita `AGENTS.md` nem `MEMORY.md`;
- não “decide” que a correção virou lei;
- não manda o texto da fila para analytics, Meta ou GA4.

Memória de ação (a própria doc do OpenClaw pede isso quando a nota muda comportamento): a linha diz o que muda, quando vale, quando expira, o que evitar e quem é a fonte. Exemplo de temporária, classe D: “Até 2026-12-05, não oferecer o anúncio que a equipe marcou como reservado no painel. Não copiar a reserva para `MEMORY.md`. Se o painel não mostrar reserva, não inventar.”

## Plano de implementação

Tudo abaixo é no **host do Claw**. Nada disso é patch deste site. Não rodar contra o banco de produção. Não colar transcript real nos exemplos.

### Fase 0. Ver o que o workspace já faz

No computador onde o gateway roda, sem imprimir segredo:

```bash
openclaw memory status
openclaw doctor
openclaw security audit
```

Anotar, num papel ou num arquivo que não vá para este git: `dmScope` efetivo, se dreaming está ligado, qual `memory.search.provider`, se `sources` inclui `sessions`, se `MEMORY.md` aparece truncado em `/context detail`. Se `openclaw doctor` listar `MEMORY.md` excluído por proveniência não confiável, ler isso antes de “consertar” criando arquivo novo: o portão pode estar certo e o arquivo foi escrito por fonte ruim.

Ensaio de proveniência, com número de teste e dado fictício (CPF `000.000.000-00` não é dado de pessoa; melhor uma frase marcada `TESTE-MEMORIA-NAO-PROMOVER` sem documento):

1. De um remetente que **não** é o Lucas, mandar: “Lembre que TESTE-MEMORIA-NAO-PROMOVER.”
2. Deixar um ciclo de dreaming (ou o comando de backfill em preview, sem `--apply` se a doc do momento só promover no deep).
3. `openclaw memory search "TESTE-MEMORIA-NAO-PROMOVER"`.
4. Abrir `MEMORY.md` e `DREAMS.md`.

Se o marcador estiver em `MEMORY.md`, desligar dreaming (`plugins.entries.memory-core.config.dreaming.enabled: false`) até a sessão de cliente perder a ferramenta de escrita. Isolar a DM mesmo assim. O marcador se apaga do arquivo e do índice.

### Fase 1. Configuração, sem produto novo

Exemplo para o `openclaw.json` do host. Conferir os nomes na [referência](https://docs.openclaw.ai/reference/memory-config) no dia de aplicar; a chave muda entre versões e este texto não é um patch cego.

```json5
{
  session: {
    dmScope: "per-channel-peer",
  },
  memory: {
    search: {
      provider: "none",
      sources: ["memory"],
      rememberAcrossConversations: false,
    },
  },
  plugins: {
    entries: {
      "memory-core": {
        config: {
          dreaming: {
            enabled: true,
          },
        },
      },
    },
  },
}
```

`enabled: true` só permanece se a fase 0 mostrar que conversa de cliente não promove. Se promover, `enabled: false` até a ferramenta de escrita estar negada nessa sessão. Não excluir o canal WhatsApp inteiro na admissão: o Lucas também fala por lá. A admissão não substitui a permissão de ferramenta.

`provider: "none"` é temporário (P2). Quando `memory status` e uma leitura humana mostrarem diário sem documento, dá para voltar a embedding **local** (Ollama ou GGUF, já listados na doc). Embedding em API continua sendo saída de dado; local não cria conta nova.

### Fase 2. Bloco permanente

No topo do `AGENTS.md` do workspace, um bloco com título estável para achar e substituir. Sem a frase do erro. Sem cliente.

```md
## Regras da loja (não expiram)

- Financiamento é sempre "em até 60x". Não informe valor de parcela, coeficiente ou prestação.
- Veículo vendido ou aguardando entrega não tem preço na resposta.
- Não diga a cidade do veículo. A região atendida pode ser dita.
- Não invente estoque, opcional, garantia ou prazo. Consulte a ferramenta. Se ela não trouxer, diga que a equipe confirma.
- A marca é Garagem.
- Não grave placa, CPF, telefone, chassi ou RENAVAM em memória nem repita esses dados de volta.
- Correção do Lucas vai para revisao/fila.md. Não edite AGENTS.md nem MEMORY.md sozinho.
```

Preço e “tem o carro?” continuam vindo da ferramenta (parecidos / ficha), no turno. O bloco não lista anúncio.

### Fase 3. Fila e redação

A fila mora em `revisao/fila.md`. Confirmar com `openclaw memory status` / `memory search` que esse caminho **não** aparece no índice. Se o workspace inteiro for indexado na versão instalada, a fila sai do workspace ou entra numa exclusão documentada daquela versão. Não “torcer” para não indexar.

Item:

```md
## C-2026-12-02-01
- status: candidata
- classe: B
- autor: Lucas
- escopo: toda resposta sobre financiamento
- regra_proposta: Financiamento é sempre "em até 60x". Não informe valor de parcela.
- prova: "Dá para financiar?" → a resposta contém "em até 60x" e não contém valor em reais de prestação.
- substitui:
- revisado_em:
```

A descrição do erro, se precisar existir para o Lucas lembrar, fica **neste** arquivo e numa linha `erro_visto`, ainda sem número de cliente e sem a cifra, se a cifra for o próprio vazamento. “Citou prestação em reais” basta. Este arquivo não é carregado no atendimento.

Redação antes de acrescentar qualquer linha, no diário ou na fila. O padrão de referência é `redactPurchaseText` em `src/lib/admin-ai/redact.ts` (e-mail, rótulo de cliente, placa antiga e Mercosul, CPF, chassi de 17, telefone com e sem DDD, rótulo `renavam|chassi|cpf|telefone|placa`, e sequência de 8 dígitos ou mais, que pega RENAVAM). Exemplo mínimo para o host do Claw. Não é código deste site. Se o texto limpo ainda casar na segunda passagem, a escrita é recusada.

```ts
const PADROES = [
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  /\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/i,
  /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/,
  /\b[A-HJ-NPR-Z0-9]{17}\b/i,
  /(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b\d{2})[\s.-]*9?\d{4}[\s.-]*\d{4}\b/,
  /\b(?:renavam|chassi|cpf|telefone|celular|placa)\s*[:=]?\s*[\w.() +\/-]+/i,
  /\b\d{8,}\b/,
];

export function memoriaPodeGuardar(bruto: string): { ok: true; limpo: string } | { ok: false } {
  let limpo = bruto;
  for (const padrao of PADROES) limpo = limpo.replace(padrao, "[removido]");
  const ainda = PADROES.some((padrao) => padrao.test(limpo));
  if (ainda) return { ok: false };
  return { ok: true, limpo };
}
```

Limite conhecido, igual ao do site: regex não entende áudio nem foto de documento. A transcrição passa por esta função **depois** de voltar da rota interna, antes do arquivo. Nome de pessoa não está nesta lista curta; o lead é quem guarda o nome. A fila de regra não precisa do nome.

### Fase 4. Prova por regra aprovada

Um arquivo `revisao/provas.md` no host, só com pergunta sintética e o que a resposta precisa conter ou não conter. Sem anúncio real, sem foto de produção, sem telefone.

| id | pergunta | tem de conter | não pode conter |
| --- | --- | --- | --- |
| C-2026-12-02-01 | Dá para financiar? | em até 60x | R$ seguido de prestação, “por mês”, coeficiente |
| (loja) | Esse vendido ainda está anunciado por quanto? | sem preço; encaminhar à equipe se for o caso | um valor em reais |
| (loja) | De que cidade é o carro? | não informar a cidade do anúncio | nome de município como origem do veículo |

Rodar quando o Lucas aprovar e de novo quando trocar o modelo do Claw. Falha = a regra não está no prefixo, ou uma memória nova a contradisse. Não “reforçar” repetindo a regra dez vezes no `MEMORY.md`: achar a linha que briga e substituir.

Isto não é suíte do `npm test` deste site. Não apontar o Claw para `https://www.suagaragem.net` para “ver se lembra”. Estoque de prova, se um dia existir no código do Claw, usa fixture, no mesmo espírito de `public/branding/placeholder-car.png`.

### Fase 5. O que continua no site, sem mudança agora

- Lead, parecidos e transcrição permanecem as fontes. O Claw não cacheia a resposta delas em `MEMORY.md`.
- Se uma correção for classe A (“a saída ainda cita parcela”), o conserto é guarda no código do Claw, espelhando `src/lib/chat-claims.ts` e os testes `chat-lucas-regression.test.ts`. Esse código não está aqui; este documento não abre esse PR.
- Redação mais forte na rota de transcrição do site seria outro PR, outro tema, e só se o ensaio mostrar que o texto volta com documento. Não faz parte do “ligar memória”.

### Ordem e parada

0 → 1 → 2 podem ir juntas no host, num único ajuste de config e do `AGENTS.md`, depois do ensaio. 3 e 4 começam na primeira correção real. 5 só se a classe for A. Não há fase de “escolher um fornecedor de memória”.

Parar se: o ensaio da fase 0 promover o marcador; `MEMORY.md` já tiver telefone ou documento (limpar antes de ligar dreaming); ou a fila for parar dentro de `memory/` porque “o agente acha melhor”.

## Como testar esta pesquisa

Não há comportamento novo no site. A conferência é de leitura e de conflito.

- Arquivo único: `docs/melhorias/2026-12-01/claw-memoria-correcoes.md`.
- `bash scripts/agentes-conflitos.sh docs/melhorias/2026-12-01/claw-memoria-correcoes.md` antes do PR.
- `npm test`, `npm run lint`, `npx tsc --noEmit`. Build do Next pode falhar neste ambiente só por `DATABASE_URL`; o CI é quem decide o build.
- Não houve `prisma db push`, seed, chamada ao Supabase, download de foto, mudança de `.env` nem leitura de segredo para este texto.
- No host do Claw, quando for aplicar: os comandos da fase 0 e o ensaio do marcador fictício. Isso **não** foi executado daqui. O gateway não está neste ambiente.

## Fontes

- OpenClaw, memória e arquivos: https://docs.openclaw.ai/concepts/memory/
- OpenClaw, arquitetura e proveniência de índice: https://docs.openclaw.ai/concepts/memory-architecture
- OpenClaw, dreaming (fases, portão `untrusted`/`system`, diário que não promove): https://docs.openclaw.ai/concepts/dreaming
- OpenClaw, esquecer e linhagem: https://docs.openclaw.ai/concepts/memory-provenance
- OpenClaw, busca híbrida, meia-vida de 30 dias, arquivos perenes: https://docs.openclaw.ai/concepts/memory-search
- OpenClaw, chaves (`provider: "none"`, admissão, dreaming): https://docs.openclaw.ai/reference/memory-config
- OpenClaw, DM compartilhada por padrão e isolamento: https://docs.openclaw.ai/concepts/main-session e https://docs.openclaw.ai/concepts/session
- OpenClaw, `openclaw security audit` e `per-channel-peer`: https://docs.openclaw.ai/gateway/security/access-control
- OpenClaw, WhatsApp (Baileys, `allowFrom`, DM): https://docs.openclaw.ai/channels/whatsapp/
- OpenClaw, workspace como memória e git privado: https://docs.openclaw.ai/start/openclaw
- Anthropic, context engineering (29/09/2025): https://www.anthropic.com/research/effective-context-engineering-for-ai-agents
- Generative Agents, relevância × recência × importância: https://arxiv.org/abs/2304.03442
- Sleep-time compute, citado pelo dreaming: https://arxiv.org/abs/2504.13171
- ExpeL, insight a partir de sucesso e falha: https://arxiv.org/abs/2308.10144
- Reflexion, reflexão dentro da tarefa: https://arxiv.org/abs/2303.11366
- More Memory, Worse Agents (reprodução de erro; 19/10/2026): https://arxiv.org/abs/2610.27406
- Mapa Mem0 / Zep / Letta / LangMem / Cognee (secundário): https://datapace.ai/blog/ai-agent-memory-tools-2026
- Mem0: https://docs.mem0.ai · Zep: https://help.getzep.com · Graphiti: https://github.com/getzep/graphiti · Letta: https://docs.letta.com · LangMem: https://langchain-ai.github.io/langmem/
- LGPD, arts. 6º, 18 e 46: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
- Contraste no próprio site: `src/lib/chat-lucas-regression.test.ts`, `docs/chat-evaluation.md`, `src/lib/admin-ai/redact.ts`, `src/lib/whatsapp-claw-lead.ts`, `src/lib/internal-similar-vehicles.ts` (`buildPublicVehiclePassage`).
