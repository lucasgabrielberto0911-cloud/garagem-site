# Processo de vendas: do lead à entrega

**Data:** 2026-12-01 (entrega 2026-12-02)  
**Escopo desta entrega:** só pesquisa. Nenhum arquivo de código do site foi alterado. Visual, textos, layout e fluxos permanecem como estão.  
**Marca nas artes:** Garagem. Domínio: suagaragem.net. Instagram: @suagaragem1.  
**Área:** processo comercial (site + admin + Claw). Não é tela nova, não é CRM pago, não é mudança de DNA.  
**PRs abertos que esta frente não repete:** #619 (tela de leads, CSV e LGPD), #601 (formulários), #593 (texto de formulário fora da Meta/GA4), #583 (aviso de horário no WhatsApp da ficha), #577 e #630 (painel Windows), #627 (PDFs do Claw), #624 (placa), #625 (FIPE), #620 (busca web), #605 (IA do avaliador), #633 (relatório no Telegram), #614 (`/vender`).

## Resumo

A loja **já tem** o funil de uma revenda pequena: lead no banco, status, próxima ação, agenda, motivos de perda, modelos de WhatsApp, reserva com sinal, venda que tira o preço do site, e pós-venda em quatro datas. O Claw já grava a conversa inbound do WhatsApp da loja sem misturar com a avaliação de usado.

O que falta não é um CRM nem um robô que manda mensagem. É **disciplina de processo** em cima do que já existe, mais três furos de medida: a venda no caixa não fecha o lead; o funil da semana só enxerga WhatsApp de compra; o relógio do painel (segunda a sábado, 8h–18h, alerta aos 30 min) não é a mesma promessa pública (todos os dias, 8h–23h).

Não vale colocar alarme de 5 minutos no código, disparar cadência automática, mostrar parcela, nem mandar placa, CPF, telefone, chassi ou RENAVAM para IA. O estudo que sustenta “5 minutos” mede chance de **contato** em lead web americano de 2007, não taxa de venda de seminovo em Linhares. A pesquisa da tela de leads (#619) já cravou: o alarme do painel continua 30 minutos e 2 horas. Este documento não reabre isso.

---

## O funil real (o que o código faz hoje)

Há dois negócios na mesma tabela `LeadVenda`. Eles não se misturam, e não devem se misturar.

| Caminho | Como entra | Origem | Status que o vendedor vê | Onde termina |
|---|---|---|---|---|
| Compra no WhatsApp (site, Instagram, OLX, direto, Claw) | Clique que abre `wa.me`, ou `POST /api/internal/leads/whatsapp` | `whatsapp:<canal>` ou `whatsapp-claw` | Funil curto: novo, conversa, visita marcada, visitou, fechado, perdido (`PURCHASE_STATUSES`) | Lead manual em “fechado”. A **venda** é outro registro (`Sale`) |
| Chat do site | Ferramenta do assistente, só nome e telefone | `chatbot-site` | Funil longo (`LEAD_STATUSES`, inclui contatado, avaliado, negociando) | Idem |
| Não encontrou o modelo | Formulário embaixo dos carros da mesma faixa / `/pedido` | `nao-encontrou` | Funil longo | Aviso humano quando chegar o carro. Não é venda |
| Quer vender o usado | `/vender` | `vender` | Funil longo. Placa, km e fotos privadas | Avaliação presencial. **Não** entra no funil semanal de compra |
| Troca pelo wizard | Abre WhatsApp; **não** grava lead | — | — | O vendedor cria a conversa se quiser histórico |

O Claw (`upsertWhatsAppClawLead`) deduplica por `waChatId` e por telefone de lead de compra ainda aberto. Lead `fechado` ou `perdido` libera o chat para um lead novo. Lead `vender` **nunca** é fundido com compra. A nota do Claw vira `LeadActivity` com `actor: "claw"`, no máximo uma vez a cada 24 h se o texto for igual. O Claw **não** muda o status.

Registrar a venda (`src/app/admin/vendas/actions.ts`) cria `Sale`, marca o veículo `vendido` (some o preço no site), converte a reserva e, se houver cliente, cria tarefas de pós-venda. **Não** procura o lead e **não** passa o status para fechado.

---

## O que já é válido e deve permanecer

### 1. O atendimento é humano, no WhatsApp, com texto pronto

`src/lib/lead-whatsapp-templates.ts` já cobre o que um playbook de revenda pede, sem preço (o carro pode ter sido vendido no meio da conversa):

- carro ainda disponível e convite à visita;
- fotos e detalhes;
- confirmar o horário da visita;
- retomar quem sumiu, oferecendo outro carro do estoque;
- financiamento **em até 60x**, pedindo entrada e prazo, com a frase de que a aprovação depende do banco;
- troca, pedindo fotos, ano, km e pendências (a placa fica para o cadastro, não para o anúncio);
- carro vendido, oferecer parecido;
- agradecer a visita no mesmo dia;
- avaliação: pedir dados ou chamar para ver o usado de perto.

Abrir o WhatsApp do card, com o lead ainda `novo`, grava a atividade e passa para `contatado` (`updateLeadStatus` / ações em `src/app/admin/leads/actions.ts`). Nota interna **não** para o relógio. Isso é o certo: o relógio mede tentativa de contato, não “escrevi um lembrete para mim”.

Não há disparo em massa. `docs/areas/admin-leads.md` proíbe. Continua proibido.

### 2. Próxima ação e agenda já são o follow-up

`nextAction` + `nextActionAt`. Fechado e perdido zeram os dois, para a agenda não cobrar defunto. A agenda separa hoje, atrasados e próximos no fuso de São Paulo. O pós-venda mora na mesma agenda: entrega no dia da venda, satisfação e Google em 7 dias, documentação em 30, revisão em 180 (`AFTER_SALE` em `src/lib/admin-commercial.ts`). A mensagem sai pronta (`afterSaleMessage`); a pessoa abre o WhatsApp e só então marca a tarefa concluída.

Motivos de perda já existem: preço, financiamento, avaliação da troca, documentação, comprou outro, desistiu, sem resposta, outro. Perdido sem motivo é buraco de processo, não de campo.

### 3. Reserva, venda e vitrine já se falam

- Reserva exige cliente, sinal e prazo. Índice impede duas reservas ativas. Cron diário às 6h de Brasília (e o painel aberto, a cada minuto) devolve o carro a disponível se a reserva venceu e não há venda. Cancelar **não** devolve o dinheiro sozinho.
- Venda exige soma dos pagamentos = valor negociado, comprador com nome e telefone, CPF só se for válido. Sinal da reserva entra no total, sem somar duas vezes.
- Vendido no site = sem preço (ficha, card, JSON-LD, WhatsApp, chat). `aguardando_entrega` também esconde preço e mostra o selo “Vendido, aguardando entrega”.
- Estoque parado: `STALE_DAYS = 60` em `src/lib/stock-quality.ts`. A Central já mostra idade e capital do estoque, vendas do mês e a meta cadastrada no código.

### 4. O que o Claw já pode fazer sem inventar serviço

| Rota interna (Bearer) | Serve ao processo? | Limite que já está certo |
|---|---|---|
| `POST /api/internal/leads/whatsapp` | Sim. Abre ou atualiza o lead e a `lastInboundAt` | Não muda status. Não manda mensagem. Não manda dado a IA |
| `POST /api/internal/estoque/parecidos` | Sim, quando o carro acabou ou não serve | `sanitizePublicSearchText` passa em `redactPurchaseText` antes da NVIDIA: tira e-mail, placa, CPF, chassi, telefone, RENAVAM. A resposta é anúncio público |
| `POST /api/internal/audio/transcrever` | **Não** para qualificar lead | O áudio vai inteiro ao Whisper da OpenAI. Áudio de cliente fala placa, CPF e telefone. Fora do funil |

### 5. Medida que já dá para ler, sem planilha nova

- Funil da semana em `/admin/leads`: volume de conversas de WhatsApp de compra, visitas marcadas, visitas feitas, vendas **marcadas no lead**. O texto da tela já avisa: segunda a domingo, uma vez por conversa, venda não presume visita, só WhatsApp de compra, sem os filtros da lista (`LeadWeeklySummary`).
- Acessos e cliques do site (`site:visita`, `site:whatsapp`) entram no funil de tráfego do admin. São contagens, não pessoas. Já está escrito em `docs/pesquisas/2026-10-19-seo-modelos-medicao.md`. Não provam venda.
- Alerta de primeiro contato: só status `novo`, minutos úteis segunda–sábado 8h–18h, amarelo aos 30, vermelho às 2 h (`lead-response-alert.ts`).
- Central: vendas do mês, ticket, meta. **Não** consulta leads (`admin-stats.ts` diz isso de propósito).
- Meta e GA4: o clique de WhatsApp continua com `AddToCart` e `Lead` sem o texto digitado. Não usar o pixel para “completar” este funil.

Os padrões numéricos da meta (`DEFAULT_SALES_GOAL_UNITS = 10`, `DEFAULT_SALES_GOAL_REVENUE = 500_000`, comissão 1,5% em `sales-goals.ts`) são **fallback de código**, não meta comercial pesquisada. Só gerem a loja por eles se o Lucas confirmar que são os números dele.

---

## O que tem lacuna

### 1. Dois relógios de horário

O site, o chat e a copy pública dizem atendimento **todos os dias, das 8h às 23h** (`src/lib/chat-replies.ts` e o restante do chat). O alerta de lead conta **segunda a sábado, 8h–18h**.

Efeito prático: mensagem de domingo às 19h fica “ok” no painel até segunda às 8h30 (aí vira alerta) e até segunda às 10h (aí vira atrasado), mesmo com a frase pública prometendo resposta naquela noite. O PR #583 coloca “Atendemos agora” junto ao WhatsApp da ficha — o cliente lê a promessa das 8h às 23h.

A pesquisa #619 defende o relógio 8h–18h como honesto para **uma pessoa**. As duas coisas podem ser verdade ao mesmo tempo: o código não deve pintar a tela de vermelho num domingo à noite se ninguém está de plantão, e a frase pública não pode prometer um plantão que não existe. **Mudar a frase é mudança de texto (DNA), fora desta entrega.** Mudar a constante do alerta é a frente da #619, não desta. A lacuna fica registrada para o Lucas decidir qual dos dois relógios é o da loja.

### 2. “Vendeu” no funil não é a venda do caixa

`weeklyLeadSummary` soma `vendas` quando o status ou uma atividade tem `fechado`. `Sale` não escreve isso. Dá para ter carro vendido no site e lead ainda em “visita marcada”, e dá para marcar o lead fechado sem existir `Sale`.

A coluna “Conversas” do resumo semanal também não é a etapa “conversa”: **todo** lead de WhatsApp da semana entra nela, inclusive o que ainda está `novo`. O rótulo é volume, não estágio. O texto de ajuda da tela já diz “uma vez por conversa”; quem lê só o número compara coisa diferente com a Central.

Chat do site e “não encontrou o modelo” são compra e **não** entram nesse resumo (`isPurchaseWhatsAppSource` exige `whatsapp:` ou `whatsapp-claw`). Avaliação `vender` ficar de fora está certo.

### 3. Funil curto no WhatsApp esconde “negociando”

Lead de WhatsApp (inclusive Claw) não oferece no select as etapas `contatado`, `avaliado` e `negociando` (`statusOptions` em `LeadsTable.tsx`). `contatado` ainda acontece pelo clique no WhatsApp, e o rótulo cai no nome longo. “Negociando” e “avaliado”, não. A negociação e a troca ficam na cabeça ou na nota. A semana não tem coluna de proposta nem de no-show: no-show só aparece se a visita estava marcada e o status **não** virou `visitou`.

Para uma pessoa, cinco etapas chegam. A lacuna é operacional: sem “visita marcada” e “visitou” preenchidos, a loja não tem comparecimento. Sem motivo ao marcar perdido, a segunda-feira não diz se o problema foi preço, crédito ou silêncio.

### 4. Entrega não é uma etapa do lead nem um efeito automático da venda

A venda grava `status: "vendido"` na hora. `aguardando_entrega` existe e a vitrine já trata (sem preço, selo, fora do catálogo da Meta), mas **a action de venda não usa esse status**. Se o dinheiro fechou e o carro continua no pátio (documento, despachante, financiamento do banco), o site já diz vendido.

A tarefa “entrega” nasce no dia da `saleDate`, com a mensagem de parabéns, mesmo que as chaves não tenham saído. Não há checklist de km, chave reserva, manual e avaria no código. O termo de entrega em PDF é lacuna do Claw, já especificada no #627 — este processo só diz **quando** usar.

Venda sem `customerId` apaga tarefas de pós-venda pendentes (`scheduleAfterSale`). Venda histórica ou sem cadastro de cliente não gera D+7, D+30 nem D+180.

### 5. O Claw marca a chegada da mensagem, não a resposta humana

`lastInboundAt` atualiza a cada inbound. Não existe `firstHumanResponseAt` nem nota de saída. O relógio do painel para quando o status sai de `novo`. Abrir o `wa.me` e não enviar a mensagem já faz isso. Não há como o admin calcular mediana de resposta da semana sem ler o WhatsApp.

A nota do Claw aceita até 2.000 caracteres do que o cliente escreveu. Se essa nota for colada num modelo, placa e CPF viajam juntos. O endpoint de áudio, se o Claw usar para “entender o lead”, manda a voz inteira para fora.

### 6. O que não está no sistema, e não precisa de integração para o processo funcionar

- Instagram (@suagaragem1) não entra sozinho. Vira lead quando a pessoa cai no WhatsApp do site (origem `instagram`) ou quando o vendedor abre a conversa no admin.
- OLX, Webmotors e telefone: idem. Sem conector de portal.
- Ligações não geram lead. Se a ligação é de compra, o registro é manual.
- Depoimento no site não nasce do D+7. A tarefa pede avaliação no Google, se houver URL `https://` em Dados do site. Publicar depoimento continua curadoria humana. **Não tirar os depoimentos.**

---

## O que vale a pena melhorar

Prioridade = o que muda venda ou retrabalho nesta loja, com uma pessoa, sem serviço pago. Ganho é qualitativo (menos lead esquecido, número que dá para acreditar). Não há meta de conversão inventada.

### P0 — Ritual de segunda, 15 minutos, zero código

**O quê.** Uma folha (papel ou nota) com oito linhas, lidas nas telas que já existem. Sem copiar telefone, placa ou CPF para chat de IA.

| Linha | Onde olhar | O que anotar |
|---|---|---|
| Leads `novo` ainda no alerta | `/admin/leads`, e a página 2 se houver (o chip da primeira página mente quando passa de 20 — isso é a #619) | Quantos |
| Retornos atrasados | `/admin/agenda` | Quantos, e o próximo horário de cada um |
| Funil da semana | O `<details>` “Funil das conversas iniciadas nesta semana” | Volume, marcadas, visitou, vendeu **no lead** |
| Vendas do mês | Central | Quantidade e se a meta da tela é a meta real |
| Estoque ≥ 60 dias | Central | Quais carros puxar no follow-up de “parecido” |
| Pós-venda vencido | Agenda, tarefas | Entrega, D+7, D+30, D+180 abertos |
| Motivo de perda | Lista, status perdido | O motivo que mais se repetiu (página atual; a #619 corrige o recorte) |
| Amostra de resposta | Últimas 10 conversas no WhatsApp da loja, no próprio app | Minutos até a **primeira frase humana**. Mediana. Sem colar o chat em IA |

**Ganho.** A loja passa a ver se o furo é resposta, visita ou fechamento, em vez de “o mês foi fraco”.  
**Risco.** Nenhum no site. O risco é tratar a coluna “Conversas” como etapa ou a meta 10 / R$ 500 mil como verdade sem o Lucas confirmar.  
**Não tocar.** Código, pixel, textos públicos.

### P0 — Cadência curta, humana, com as mensagens que já existem

Enquanto o lead não está fechado nem perdido, **sempre** há próxima ação com data. Quatro toques no máximo. Cada toque traz fato (foto, horário, carro parecido, “foi vendido”). “Oi, tudo bem?” e “última chance” não entram. Se a pessoa responder, a régua para e o vendedor conduz.

| Momento | Situação | Modelo já pronto | Próxima ação que se grava |
|---|---|---|---|
| Assim que der, dentro do horário em que **alguém está** | Primeira resposta | “Carro ainda disponível” ou continuação da conversa | Status sai de `novo` pelo clique no WhatsApp. Data do próximo passo |
| Mesmo dia, se não respondeu | Segundo toque com gancho | “Enviei as fotos” ou um parecido (rota do Claw, dado público) | Amanhã |
| D+1 | Terceiro toque | “Retomar contato” | D+3 |
| D+3 | Convite objetivo | “Confirmar visita” com **dois** horários, não “quando puder” | Data da visita ou D+7 |
| D+7 | Porta aberta | “Carro vendido, oferecer outros” **só se** vendeu; senão o de retomar, uma vez | Perdido, motivo `sem-resposta`, se continuar mudo |
| Véspera da visita | Confirmação | “Confirmar visita” | Horário |
| No-show | Um toque | “Confirmar visita” de novo, ou retomar | Perdido `desistiu` se não remarcar |
| Mesmo dia da visita | Depois que foi | “Agradecer a visita” | Data da decisão (proposta ou documentos) |
| Reserva | Sinal combinado | Recibo do admin / Claw (#627). Prazo = `expiresAt` | Data de vencimento da reserva |
| Fecha | Caixa | Registrar `Sale` **e** marcar o lead `fechado` | — |
| Não fecha | — | Motivo obrigatório | `perdido` |

Financiamento, em qualquer linha: a frase do modelo “Opções de financiamento”. **Sem valor de parcela.** A simulação Price do admin (`simulateFinancing`) é conta interna, não é CET, aceita até 120 meses no código e **não sai** no WhatsApp. No cliente, o teto anunciado é **em até 60x**.

Troca: lead `vender` separado. Avaliação de perto com o modelo “Convidar para avaliação”. Placa e documento ficam no cadastro do admin, digitados pela pessoa da loja. Não vão para o Claw-modelo, para o Whisper nem para o parecidos.

**Ganho.** Follow-up deixa de depender da memória do celular. Quatro toques são o que uma pessoa consegue cumprir; oito a doze toques de BDC americano viram spam e bloqueio no WhatsApp.  
**Risco.** Baixo se continuar manual. Alto se alguém automatizar a régua: a loja deixaria de cumprir a regra de não disparar em massa, e uma mensagem de “ainda disponível” em carro que vendeu no mesmo dia quebra a regra do vendido sem preço.  
**Fonte de forma, não de número:** playbooks brasileiros de revenda (Dimus, Rodata, Syonet, 2026) convergem em régua curta com gancho e parada quando o cliente responde. Os percentuais de “recuperação” desses textos são estimativa de quem escreve o blog. Não entram como meta.

### P0 — O que o Claw faz neste processo (fora do repositório do site)

O OpenClaw **não** vende. Ele registra, cobra o humano e sugere carro público.

1. Na primeira mensagem inbound do número da loja, chama o `POST` de lead com telefone, nome do perfil se houver, `waChatId`, veículo só se a mensagem tiver slug ou id público, e nota curta. A nota **não** copia placa, CPF, chassi, RENAVAM nem o áudio transcrito. O telefone vai no campo `phone`, que é o cadastro, não num prompt.
2. Não altera status, não marca `contatado`, não cria próxima ação sozinho (não há campo para o Claw fazer isso hoje, e não deve improvisar nota com `[funil:…]`).
3. Não envia WhatsApp sozinho. Nem “recebemos sua mensagem”, nem D+1. Mensagem automática não conta como primeira resposta humana (o próprio mercado de concessionária separa auto-reply de conversa) e, fora do horário, uma frase genérica não cumpre a promessa das 8h às 23h. Quem responde é a pessoa.
4. Se o cliente pede outro carro, ou o anúncio está vendido, chama `parecidos` com marca, modelo, ano ou faixa — texto já redactado pela rota. Entrega **até dois** links públicos ao vendedor, para ele usar o modelo “oferecer outros”. Não calcula parcela. Não cita preço de carro vendido.
5. Não chama `audio/transcrever` para qualificar, resumir ou extrair documento. Áudio fica no WhatsApp, para o humano ouvir.
6. Não consulta placa nem FIPE neste fluxo. Isso é #624 e #625. Não pesquisa a web da conversa. Isso é #620. Não gera PDF. Isso é #627: proposta antes de segurar o carro, recibo no sinal, contrato na venda, termo de entrega quando as chaves saem, termo de garantia na entrega. O Claw só lembra a ordem; não redige cláusula.
7. Não manda o texto da conversa para Meta nem GA4.

**Ganho.** O lead do WhatsApp da loja nasce sozinho (já nasce) e o Claw para de ser um segundo vendedor sem regra.  
**Risco.** Médio se o prompt do Claw hoje cola a conversa inteira no modelo. A correção é de prompt no OpenClaw, não de layout do site. Enquanto o prompt não estiver assim, o Claw não deve “resumir o cliente”.

### P1 — Na hora de registrar a venda, lembrar o lead aberto (código futuro, outro PR)

**O quê.** Na action de venda, depois de resolver o telefone do comprador, buscar leads de compra ainda abertos com o mesmo `phoneNormalized` e devolver os ids para o vendedor **confirmar** “marcar estes como fechado”. Não fechar sozinho: a mesma pessoa pode ter dois interesses, e a avaliação `vender` não entra na busca.

**Ganho.** O funil semanal e o caixa passam a poder ser comparados. Hoje a diferença é esquecimento, não conversão.  
**Risco.** Médio. Telefone duplicado ou cliente da reserva diferente do lead. Por isso a confirmação é humana. Sem migração se reusar `status` e a atividade `[funil:fechado]` que `updateLeadStatus` já grava. Não colocar `leadId` em `Sale` nesta leva (isso seria migration; o Lucas autoriza schema).  
**Não fazer no mesmo PR** da #619 (ela mexe na lista e no CSV). Área `admin`, arquivos `vendas/actions.ts` e um helper puro testável. Não muda a vitrine.

### P2 — Entrega combinada para outro dia (só se o Lucas pedir)

**O quê.** Na venda, a opção explícita “as chaves saem agora” (padrão de hoje: `vendido`) ou “entrega combinada” (`aguardando_entrega`, `Sale` criada, tarefa de entrega na data combinada em vez do instante da venda). Os dois status já escondem preço.

**Ganho.** O pátio não anuncia “vendido” enquanto o carro está na loja por documento, e o D+7 conta da entrega, não do depósito.  
**Risco.** Médio-alto de fluxo. Muda o momento em que a ficha vira vendida, o título e o selo. É mudança de comportamento público, mesmo sem layout novo. **Não fazer enquanto o DNA estiver congelado.** Até lá, o contorno operacional é: só registrar a `Sale` quando o carro sai; antes disso, reserva com sinal e prazo. A desvantagem (sem tarefas de pós-venda até a `Sale`) é aceitável porque a reserva já segura o estoque.

### P3 — Mediana de resposta guardada (só se a amostra de papel ficar impossível)

Coluna `firstHumanResponseAt`, preenchida uma vez, no mesmo ponto em que o clique do WhatsApp tira o lead de `novo`. Não muda os limiares 30 min / 2 h. Não conta nota do Claw nem áudio.

**Ganho.** A segunda-feira deixa de depender de abrir dez chats.  
**Risco.** Migration. Para o volume de uma loja em Linhares, a amostra de dez chats é proporcional. Não fazer por vaidade de dashboard. Não colocar esse número no painel Windows (#577 / #630) nem num bot de Telegram (#633) até o número existir de verdade.

### P3 — Incluir chat e “não encontrou” no resumo semanal de compra

`weeklyLeadSummary` hoje exige origem WhatsApp. Chat e pedido também são compra (`isPurchaseFunnelSource`). Avaliação continua de fora.

**Ganho.** Um interessado que veio do assistente não some da semana.  
**Risco.** Baixo se a mudança for só o filtro da função e o teste em `lead-funnel.test.ts`. Médio se mexer na tabela da tela ao mesmo tempo que a #619. Esperar a #619 ou limitar o PR ao `src/lib/lead-funnel.ts`. O rótulo “Conversas” deve continuar significando “leads de compra da semana”, com uma linha de ajuda — **não** renomear a coluna agora (é texto de admin; pequeno, mas é cópia).

---

## O que não vale melhorar, e por quê

1. **Alarme de 5 minutos no painel.** O dado primário (Oldroyd, estudo Lead Response Management com a InsideSales, associado ao MIT, 2007) diz que tentar o contato em até 5 minutos, contra 30, multiplicou por cerca de 100 a chance de **falar** com o lead e por cerca de 21 a chance de **qualificar**, em lead de formulário web nos EUA, por telefone. Não é taxa de carro vendido, não é WhatsApp brasileiro, não é 2026. O artigo da Harvard Business Review de março de 2011 (*The Short Life of Online Sales Leads*, Oldroyd, McElheran e Elkington) é **outro** estudo: resposta lenta das empresas, na escala de horas. Blogs juntam os dois e ainda atribuem à Cox Automotive uma conversão de 25–32% em 5 minutos. Essa faixa **não** apareceu em fonte primária da Cox nesta pesquisa; o que a Cox publica em conversa (Driving Impact, episódio 2) é uma fala de executivo: responder em menos de 5 minutos aumentaria em 60–70% a chance de uma conversa de venda, sem metodologia aberta. A #619 já recusou o alarme de 5 minutos para esta loja. Repetir no código só gera selo vermelho que ninguém consegue zerar.
2. **Cadência automática de 8, 12 ou 15 toques, discador, BDC, CRM pago, API oficial do WhatsApp, conector de OLX/Webmotors.** Serviço novo, em geral pago, e o oposto da regra “sem disparo em massa”. O WhatsApp da loja já é o canal. Cloud API mudaria a janela de 24 h e a política de template da Meta; não é esta frente.
3. **Mensagem automática “já respondemos” contando como primeiro contato.** Esfria o número e mente para o relógio. Fora do horário, silêncio honesto (a pessoa responde quando entra) é melhor do que um bot que finge ser a loja. Se um dia existir aviso automático, ele diz que é aviso e **não** grava `contatado`. Não é prioridade.
4. **Mostrar parcela, CET ou “cabe em Nx de R$ …”** no site, no Claw, no WhatsApp ou no PDF de proposta. Regra da loja: financiamento é **em até 60x**. O simulador interno não é CET (sem IOF, seguro e tarifa) e não vai para o cliente.
5. **Mandar texto de formulário, nota do Claw ou transcrição para Meta ou GA4.** #593 e a regra da loja. O funil de eventos do site guarda origem fechada e id do veículo, não o que a pessoa digitou.
6. **Mandar placa, CPF, telefone, chassi ou RENAVAM para IA** (Whisper, NVIDIA, resumo de histórico, “qualificar o lead”). LGPD: o telefone no cadastro, para responder quem chamou, é o tratamento do atendimento. O mesmo dado num provedor de modelo é outra finalidade. A rota de parecidos já redacta; a de áudio, não — por isso a de áudio fica fora do funil. Não criar um terceiro modelo “só para ler o chat”.
7. **Unificar `vender` com a compra, ou fundir os nove status num funil de BDC** (“confirmado na véspera”, “shown”). A avaliação do usado é outro negócio. Os nove status servem chat, pedido e `/vender`. O WhatsApp usa cinco de propósito. A #619 já recusou trocar a lista.
8. **Dashboard novo, card no painel Windows, bot no Telegram, meta de conversão 8–12%.** Os 2–4% e 8–12% que circulam em blog de revenda (Dimus, 2026) são estimativa do autor, não censo Fenauto nem auditoria desta loja. Publicar isso na Central empurra a loja a otimizar um número que ela ainda não mede direito (item 2 das lacunas). Primeiro o ritual de segunda. O painel Windows é somente leitura e já tem dono (#577, #630).
9. **Reescrever home, ficha, estoque, formulários, 404, depoimentos, bloco “Encontre seu próximo seminovo”.** O formulário de pedido **fica** embaixo dos carros da mesma faixa. Depoimentos ficam. 404 personalizada fica. Fotos continuam preenchendo o visor; preto só no lightbox. Nada disso vende mais carro por mudar de lugar nesta entrega.
10. **Cidade do veículo no discurso de venda do site ou do Claw.** Cidade só no admin. A região (Linhares, Aracruz, Grande Vitória) continua como já está no chat.
11. **Ocorrência nova de “Sua Garagem”** em script, PDF ou mensagem. A marca na conversa já é Garagem (`buildLeadWhatsAppUrl`).
12. **Dourado, gradiente de fundo, chip grande.** Fora do assunto e fora da marca.
13. **Publicar depoimento sozinho a partir do D+7, ou apagar depoimento “para limpar a home”.** O D+7 pede avaliação no Google. O que entra no site passa pelo admin, como hoje.
14. **Tratar abertura do `wa.me` como prova de que o cliente foi respondido**, e construir KPI em cima disso. O clique para o relógio (já existe) é o melhor proxy sem API da Meta. A mediana semanal continua sendo a amostra no aplicativo, até existir coluna (P3). Não comprar a API para “ter o KPI certo”.
15. **Mexer no relógio 8h–18h ou no limiar de 30 minutos neste tema.** Dono: #619. Este documento só mostra o conflito com a frase das 8h às 23h, para o Lucas escolher. Trocar a frase pública agora violaria o congelamento de texto.

---

## Fontes

Estudos (não misturar):

- James B. Oldroyd, estudo Lead Response Management, InsideSales.com, associado ao MIT, 2007. Chance de contato cerca de 100 vezes maior, e de qualificação cerca de 21 vezes maior, ao tentar em 5 minutos em vez de 30. Lead web, telefone, EUA. Citado no relatório anual de 2014 da InsideSales, que também mediu mediana de **3 h 08 min** até a primeira ligação entre as empresas americanas que chegaram a ligar (amostra de auditoria de 2013). PDF: <https://resources.insidesales.com/wp-content/uploads/2019/11/2014-Lead-Response-Report.pdf>. Rastreio que separa este estudo do da HBR: <https://contexttheory.co/provenance/five-minute-rule/>.
- James B. Oldroyd, Kristina McElheran e David Elkington. “The Short Life of Online Sales Leads”. Harvard Business Review, março de 2011. <https://hbr.org/2011/03/the-short-life-of-online-sales-leads>. Resposta de empresas na escala de horas. Não é o dado dos 5 minutos. Um coautor vendia ferramenta de resposta. A #619 usa este artigo com a mesma ressalva.
- DAS Technology, Automotive Lead Response Study, apresentado na NADA em janeiro de 2025 (mystery shop em 1.700 concessionárias dos EUA, VDP, 3º–4º trimestre de 2024): 61% responderam em até 15 minutos; 19% levaram mais de uma hora. Concessionária de marca nos EUA, não revenda de seminovos no Brasil. <https://www.businesswire.com/news/home/20250124160832/en/DAS-Technology-Unveils-Comprehensive-Automotive-Dealership-Lead-Response-Study-at-NADA-2025>.
- Cox Automotive, *Driving Impact* episódio 2, fala de Noah Lee: engajar em menos de 5 minutos aumentaria em 60–70% ou mais a chance de uma conversa de venda. É declaração, não paper. <https://www.coxautoinc.com/retail/resources/driving-impact-episode-2-ai-driven-shoppers/>. A faixa “25–32% de conversão” **não** foi encontrada em página da Cox; fica de fora.

Prática de revenda no Brasil (orientação de processo; os percentuais são estimativa dos próprios textos, não meta da Garagem):

- Dimus, “SLA de resposta por canal nas revendas” (25 jul. 2026). Recomenda WhatsApp em poucos minutos e formulário com folga maior, e avisa que a tabela de contato é estimativa de varejo. Também atribui os 5 minutos à HBR — essa atribuição está errada; ver os estudos acima. <https://blog.dimus.com.br/posts/tempo-de-resposta-ao-lead/>.
- Dimus, “KPIs de vendas para revenda de seminovos” e “Funil de vendas automotivo”. Lista o que medir (tempo de primeira resposta humana, contato, qualificação, lead→venda) e repete benchmarks de mercado sem censo. Úteis como **lista**, não como número-alvo. <https://blog.dimus.com.br/posts/kpis-venda-seminovos-revenda/>, <https://blog.dimus.com.br/posts/funil-de-vendas-automotivo/>.
- Dimus, “Leads não respondem? Protocolo de 3 tentativas”. A forma (segundo toque cedo, gancho novo, parar) combina com a cadência P0. As probabilidades de recuperação são “estimativas de mercado BR” do próprio post. <https://blog.dimus.com.br/posts/leads-nao-respondem-protocolo-reengajamento/>.
- Rodata, atendimento de revenda no WhatsApp: visita com dois horários, follow-up com motivo, CRM com próxima ação. <https://rodata.com.br/blog/whatsapp-para-revenda-de-veiculos>.
- Syonet, “Guia do funil de vendas em concessionária para 2026”: medir tempo até a primeira resposta e a taxa de cada etapa. Fornecedor de CRM; a lista de métricas serve, o produto não entra. <https://blog.syonet.com/guia-do-funil-de-vendas-em-concession%C3%A1ria-para-2026>.
- Moovyi, WhatsApp em revenda (2026): resposta humana em poucos minutos no expediente; o restante responde “quando dá”. <https://moovyi.com/pt/blog/whatsapp-business-revenda-veiculos-2026>.

Lei e regra da loja:

- Lei nº 13.709/2018 (LGPD), arts. 6º e 7º. Atender quem chamou é uma finalidade; enviar o documento a um modelo é outra. <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>.
- CDC, Lei 8.078/1990, arts. 31 e 37: oferta clara. Parcela que o simulador interno não fecha como CET não pode aparecer como condição. Texto: <https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm>.
- Código deste repositório, lido em 2026-12-02: `src/lib/leads.ts`, `lead-funnel.ts`, `lead-response-alert.ts`, `lead-whatsapp-templates.ts`, `whatsapp-claw-lead.ts`, `after-sale.ts`, `admin-commercial.ts` (`AFTER_SALE`, `afterSaleMessage`), `sale-flow.ts`, `sales-goals.ts`, `stock-quality.ts` (`STALE_DAYS`), `admin-stats.ts`, `src/app/admin/vendas/actions.ts`, `src/app/admin/agenda/page.tsx`, `src/components/admin/LeadsTable.tsx` (`statusOptions`), `src/app/api/internal/leads/whatsapp/route.ts`, `src/lib/internal-similar-vehicles.ts`, `src/lib/admin-ai/redact.ts`.

---

## Plano de implementação

Duas camadas. A primeira é o trabalho da loja e do Claw **sem PR de código**. A segunda só começa com ok do Lucas, um tema por PR, sempre draft, sem `prisma db push`, sem produção, sem label `preview` até o teste final.

### Camada A — amanhã, sem deploy

1. Confirmar com o Lucas se a meta 10 carros / R$ 500 mil é a meta dele ou só o fallback. Se não for, anotar a meta real na folha de segunda. Não editar a constante “para ficar redondo”.
2. Confirmar qual relógio vale: a frase pública (8h–23h, todos os dias) ou o alerta (segunda–sábado, 8h–18h). Enquanto os dois coexistirem, quem está na loja responde no horário em que de fato está, e a segunda-feira olha o alerta do painel **e** a amostra dos dez chats. Não alterar `chat-replies.ts` nem `LEAD_RESPONSE_ALERT_MINUTES` por esta pesquisa.
3. Colar a tabela da cadência P0 num lugar que o vendedor já abre (nota da loja, não um bloco novo no site). Usar só os modelos de `lead-whatsapp-templates.ts`.
4. Combinado de boca: toda `Sale` no mesmo dia ganha o lead correspondente em `fechado`. Toda perda ganha motivo. Visita só existe se o status passou por `visita-marcada` e, se a pessoa foi, por `visitou`.
5. No Claw (repo dele, não este): o prompt segue os sete itens do P0. Teste de aceitação do Claw, com conversa fictícia: a tool de lead é chamada; a tool de áudio **não** é; a nota enviada não contém `ABC1D23`, CPF nem 17 caracteres de chassi; a resposta ao vendedor não contém “x de R$” nem “Sua Garagem”; carro vendido não leva preço.
6. Segunda-feira: as oito linhas. Guardar a folha. Não mandar a folha com nome e telefone para um modelo.

### Camada B — P1, PR futuro “venda sugere fechar o lead”

Área `admin`. Não editar `LeadsTable`, export CSV nem `lead-response-alert.ts` (frente #619). Não editar `schema.prisma`.

Helper puro, ao lado de `sale-flow.ts` ou em `src/lib/lead-venda-close.ts`, com teste em memória:

```ts
export type OpenPurchaseLead = {
  id: string;
  source: string | null;
  status: string;
  phoneNormalized: string | null;
};

const CLOSED = new Set(["fechado", "perdido"]);

/** Compra ainda aberta, mesmo telefone. Avaliação (`vender`) fica de fora. */
export function suggestLeadsToClose(
  leads: OpenPurchaseLead[],
  buyerPhoneNormalized: string,
): string[] {
  if (!buyerPhoneNormalized) return [];
  return leads
    .filter((lead) => lead.phoneNormalized === buyerPhoneNormalized)
    .filter((lead) => lead.source !== "vender")
    .filter((lead) => !CLOSED.has(lead.status))
    .filter((lead) =>
      lead.source === "chatbot-site" ||
      lead.source === "nao-encontrou" ||
      lead.source === "whatsapp-claw" ||
      (lead.source ?? "").startsWith("whatsapp:"),
    )
    .map((lead) => lead.id);
}
```

A action de venda, **depois** de gravar a `Sale` e só se o vendedor marcou a confirmação no formulário, chama o mesmo efeito de `updateLeadStatus(id, "fechado")` para cada id devolvido. Sem confirmação, a venda segue como hoje e a mensagem de sucesso pode dizer “há conversa em aberto com este telefone” — isso é uma frase a mais no **admin**, não no site. Se a #619 ainda estiver mexendo em cópia do admin de leads, esta frase espera.

Testes: telefone vazio devolve `[]`; `vender` não entra; `fechado` não entra; `whatsapp-claw` e `chatbot-site` entram; dois leads abertos devolvem os dois ids (a UI confirma, não fecha no escuro).

`npm test`, `npm run lint`, `npx tsc --noEmit`. E2E de venda só com banco local, se o spec `e2e/admin-vendas-promissorias.spec.ts` já cobrir o registro — não ampliar o spec para exigir o novo checkbox enquanto ele for opcional.

### Camada B — P3 do funil semanal, outro PR, se o P1 não bastar

Em `weeklyLeadSummary`, trocar o filtro `isPurchaseWhatsAppSource` por `isPurchaseFunnelSource` **somente** se o Lucas quiser chat e pedido na mesma semana. Manter `vender` de fora (`isPurchaseFunnelSource` já deixa `vender` de fora). Atualizar `lead-funnel.test.ts`, que hoje fixa a exclusão de não-WhatsApp. Não renomear colunas.

### Camada B — o que não entra em PR nenhum desta frente

Migration de `firstHumanResponseAt`, status `aguardando_entrega` automático, alerta de 5 minutos, janela 8h–23h no `businessMinutesElapsed`, WhatsApp automático, Whisper no funil, parcela, pixel com texto, PDF (isso é #627 no repo do Claw).

### Como testar o PR de código, quando existir

- Registrar uma venda de teste no banco local com telefone igual a um lead `whatsapp-claw` aberto: sem o checkbox, o lead continua aberto; com o checkbox, fica `fechado` e a atividade `[funil:fechado]` aparece.
- Lead `vender` com o mesmo telefone não muda.
- Carro vendido segue sem preço na ficha (regra atual, `revalidatePublicStock`).
- Nenhum log de teste imprime CPF, placa ou o Bearer do Claw.
- Sem foto de produção. Sem `prisma db push`.

---

## Como testar esta pesquisa (não há código novo)

```bash
rg -n "PURCHASE_STATUSES|LEAD_RESPONSE_ALERT_MINUTES|AFTER_SALE|whatsapp-claw" src/lib src/app/admin src/app/api/internal
npm test
npm run lint
npx tsc --noEmit
```

`npm run build` neste ambiente pode falhar só por `DATABASE_URL`. O CI decide. Sem label `preview`. Sem download de foto.

---

## Conclusão

O processo de venda da Garagem cabe no que o admin e o Claw já fazem: responder no WhatsApp, marcar a próxima ação, passar a visita para o status, registrar a venda (e o lead junto), cumprir a agenda de 0, 7, 30 e 180 dias. O ganho está em usar isso toda semana e em impedir que o Claw vire um atendente automático com documento de cliente dentro do modelo.

O que os blogs chamam de funil de revenda de 2026 — SLA de 3 minutos, oito toques, CRM, meta de 8% — não é o próximo passo desta loja. Parte não tem fonte primária. Parte exige equipe e produto que a regra do repositório proíbe. A tela de leads, o CSV e o alarme de 30 minutos continuam na #619. Os papéis da entrega continuam na #627.
