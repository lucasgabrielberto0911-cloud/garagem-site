# Tela de leads no admin: status, filtros, histórico, próximo contato, CSV e LGPD

Pesquisa de 2026-12-02. Nenhum código do site foi alterado. A tela, os textos, o layout e os fluxos continuam como estão.

Escopo: o painel em `/admin/leads` (e o que ele já divide com `/admin/agenda`). Não é proposta de CRM novo, nem de serviço pago, nem de mudança visual.

PRs abertos conferidos antes de escrever: #515, #535, #536, #541, #577, #582 a #595. Nenhum cobre este diagnóstico. #593 trata de não enviar o texto do formulário para a Meta e o GA4: é outra frente e não deve ser duplicada. #535 e #536 mexem no wizard de veículo; um PR futuro desta pesquisa não pode editar esses arquivos.

## Resumo

A loja já tem a tela pedida. Status, busca, origem, histórico, próxima ação, agenda de retorno e CSV autenticado existem e, em vários pontos, estão melhores do que um CRM genérico de revenda. O que falta não é uma tela nova.

O que vale a pena, nesta ordem:

1. O CSV leva placa, telefone, e-mail (dentro das observações) e qualquer CPF, chassi ou RENAVAM que alguém tenha digitado, sem registro de quem baixou o arquivo.
2. O aviso de primeiro contato e o resumo de motivos de perda olham só os 20 leads da página atual. A lista ordena do mais novo para o mais antigo, então o lead novo mais antigo sai da primeira página e some do alerta.
3. O filtro de “próximo contato” vive só na agenda. Na lista de leads ele não combina com status e origem, e o botão “Exportar todo o filtro” ignora o recorte “Urgentes”.

Não vale a pena redesenhar a tela, mascarar o telefone no card, automatizar uma cadência de dezenas de toques, apagar lead sozinho ou trocar o funil de status.

## O que já está bom e é válido

Isto deve permanecer. Um PR futuro que “simplifique” algum destes pontos piora a loja.

### Funil de status já é o de uma revenda pequena

`LEAD_STATUSES` em `src/lib/leads.ts`: novo, contatado, conversa, visita marcada, visitou, avaliado, negociando, fechado, perdido. Bate com o funil que times de atendimento de concessionária descrevem (novo, em contato, visita marcada, compareceu, vendido, perdido), no tamanho desta loja, sem etapa de “confirmado na véspera” que só faz sentido com um BDC de várias pessoas.

Mudar o status grava uma linha em `LeadActivity` (`updateLeadStatus` em `src/app/admin/leads/actions.ts`). Fechado e perdido zeram `nextAction` e `nextActionAt`, para a agenda não continuar cobrando um retorno de negócio encerrado. Perdido pede motivo (`LEAD_LOSS_REASONS`) e o motivo entra no histórico com o prefixo `[perda:…]`.

O clique no WhatsApp do card registra o toque e, se o lead ainda é “novo”, passa a “contatado”. Isso distingue “abriu a conversa” de “só anotou um texto”, que é justamente o erro que playbooks de revenda apontam quando um CRM deixa de marcar o relógio só com uma nota interna.

### Filtros que já funcionam no servidor

A página (`src/app/admin/leads/page.tsx`) filtra de verdade, não só no navegador:

- status, com contagem por `groupBy`;
- origem (avaliação, chatbot, não encontrou, WhatsApp da loja, `whatsapp:<canal>`);
- busca por nome, veículo, observação, placa e telefone, inclusive com DDI 55 e `phoneNormalized` (`src/lib/admin-lead-search.ts`);
- paginação de 20 (`ADMIN_LEADS_PAGE_SIZE`);
- abertura direta de um lead (`?lead=`), usada pela agenda.

A busca trata coluna antiga ausente (`isMissingColumnError`) e refaz a consulta sem `phoneNormalized`. Isso é compatibilidade real com o banco, não enfeite.

### Próximo contato já existe, e a agenda já o opera

Cada lead tem `nextAction` e `nextActionAt`. O vendedor registra o texto do contato e o dia/hora em `LeadFollowUp`, pela rota autenticada `POST /api/admin/leads/[id]/activity`. A rota exige sessão, mesma origem e tamanho máximo (nota 2000, próxima ação 300). Se a data ou o texto mudam, grava também uma atividade `[retorno:…]`.

`/admin/agenda` já separa hoje, atrasados e próximos com `agendaWhere` (`src/lib/admin-agenda.ts`), em dia local de São Paulo, inclusive antes das 03:00 UTC. A agenda não dispara WhatsApp sozinha: o vendedor abre a conversa. Isso está alinhado a `docs/areas/admin-leads.md` (“sem disparo automático em massa”).

### Histórico já é uma linha do tempo, não um campo solto

`buildLeadTimeline` (`src/lib/lead-timeline.ts`) junta entrada, status, WhatsApp, Claw, contato, retorno, objeção, cadastro de cliente, venda e leads anteriores do mesmo telefone. A leitura é sob demanda, com no máximo 50 atividades do lead e 10 leads anteriores. Falha parcial avisa na tela em vez de inventar um histórico vazio.

A API não devolve o telefone como campo. Usa o telefone no servidor só para achar o cliente e os atendimentos anteriores. As notas continuam visíveis para quem está logado, porque são o registro do atendimento.

### CSV já tem o mínimo de segurança de arquivo

`GET /api/admin/export?type=leads`:

- exige sessão (`getSession`); o cookie é `httpOnly`, `secure` em produção e `SameSite=lax` (`src/lib/auth.ts`);
- responde `Cache-Control: private, no-store`;
- recusa acima de 10.000 linhas, sem arquivo parcial;
- lê em transação `RepeatableRead`, em lotes de 500, para a planilha não misturar páginas de momentos diferentes;
- gera CSV com BOM, separador `;` e aspas. `csvCell` (`src/lib/admin-csv.ts`) prefixa com apóstrofo a célula que começa com `=`, `+`, `@` ou `-`, que é o vetor de fórmula em planilha (OWASP, CWE-1236).

O mesmo gerador serve às vendas. Um PR de leads não deve reescrever o export de vendas.

### Alerta de primeira resposta já usa o horário da loja

`leadResponseUrgency` (`src/lib/lead-response-alert.ts`) só olha status `novo` e conta minutos úteis de segunda a sábado, 08h–18h, fuso `-03:00`. Alerta a partir de 30 minutos úteis e “atrasado” a partir de 2 horas úteis. Para uma loja em Linhares, com uma pessoa atendendo, isso é mais honesto do que um cronômetro de 5 minutos copiado de BDC americano. O problema está na abrangência (seção seguinte), não na régua.

### LGPD que já está no lugar certo

- A lista não é API pública, chat nem JSON-LD (`docs/areas/admin-leads.md`).
- Excluir lead grava `AdminAudit` com a ação `lead.delete` e sem o conteúdo do lead (`deleteLead`). O modelo `AdminAudit` está comentado como histórico sem senha, documento ou dado de contato.
- A política em `/privacidade` diz para que serve o contato, que o dado não é vendido, que o painel é restrito e que o titular pede acesso ou eliminação pelo WhatsApp.
- O texto digitado no formulário público não deve ir para a Meta nem para o GA4. Isso é a frente do PR #593, não desta tela. O CSV do admin é outro canal: arquivo do controlador, para o próprio atendimento, não pixel.
- A redação que tira placa, CPF, telefone, chassi e RENAVAM antes de chamar IA já existe em `redactPurchaseText` (`src/lib/admin-ai/redact.ts`). A tela de leads não precisa de IA.

## Lacunas

### 1. O CSV é a cópia portátil do dado pessoal, e ninguém registra o download

Colunas atuais do export de leads (`src/app/api/admin/export/route.ts`): nome, telefone, veículo, placa, km, status, origem, observações, recebido, próxima ação, data da próxima ação.

A placa identifica o veículo da pessoa. CPF, chassi e RENAVAM não têm coluna própria, mas as observações e a próxima ação são texto livre: o que foi digitado sai inteiro. No pedido “não encontrou o modelo”, o e-mail é gravado na observação (`E-mail:` em `src/lib/wanted-lead.ts`) e, por isso, viaja dentro da coluna Observações.

Não há `recordAdminAudit` nesse caminho. Exclusão deixa rastro; o download da lista inteira, não. O art. 37 da LGPD pede registro das operações de tratamento. O art. 6º, X, pede que o controlador consiga demonstrar o que fez. O modelo simplificado da ANPD para agente de pequeno porte pede medidas de segurança e período de guarda, e manda registrar a categoria do dado, nunca o valor (não se anota o telefone nem a placa dentro do registro).

O botão diz “Exportar todo o filtro”. O filtro que o servidor aplica é status, origem, busca e, se houver, um único `lead`. O interruptor “Urgentes” é só no navegador (`onlyUrgent` em `LeadsTable`) e não entra na URL. Quem filtra urgentes e exporta leva a lista inteira daquele status, não os urgentes da tela.

A busca `q` vai na query string da página e do export. Se `q` for um telefone ou uma placa, esse valor pode parar em log de acesso da hospedagem. O cookie `SameSite=lax` dificulta outro site ler o CSV (o navegador não manda o cookie num `fetch` cruzado, e a resposta não é pública). O risco aqui não é CSRF clássico. É o próprio log e o arquivo baixado, que a pessoa pode encaminhar no WhatsApp sem perceber.

### 2. Alerta e motivos de perda mentem quando há mais de uma página

`summarizeUnansweredLeads(leads)` e `summarizeLeadLosses(leads)` recebem só a página corrente (`LeadsTable`). A página tem 20 linhas, da mais nova para a mais antiga (`findLeadVendas`, `orderBy: createdAt desc`).

Consequência: se houver 21 leads `novo`, o mais antigo não entra no aviso “Alerta de resposta” da primeira tela. É justo o que já passou da janela de 30 minutos e de 2 horas. O chip “Urgentes (n)” também conta só essa página, e o estado vazio diz “Nenhum lead urgente nesta página”, mas o chip não deixa isso óbvio.

O mesmo vale para “Principais motivos de perda”: com status `perdido` e várias páginas, o resumo é o da página, não o da base.

Os chips de status respeitam a origem, mas não a busca `q`. Durante uma busca, o número do chip continua sendo o total da origem.

### 3. Próximo contato não combina com o resto da lista

Quem quer “negociando e atrasado” precisa ir à agenda, que não tem o chip de status, ou abrir lead por lead. “Sem data de retorno” (ainda em aberto, sem `nextActionAt`) não é um filtro. A agenda só mostra quem já tem data.

Não é ausência de função. É a função partida em duas telas que não compartilham o recorte, mais um export que não enxerga o recorte de retorno.

### 4. A política promete descarte; o código só apaga na mão

A seção 5 de `/privacidade` diz que o contato fica pelo tempo do atendimento e, se houver negócio, pelo prazo fiscal e civil, e que depois o dado é eliminado ou anonimizado. No código, lead sai quando alguém clica em excluir. Não há prazo nem rotina. Isso é lacuna de governança, não de botão. Implementar exclusão automática sem o Lucas definir o prazo apaga atendimento que a loja ainda usa.

### 5. O alerta por webhook carrega placa e telefone para fora do painel

`buildLeadWebhookBody` (`src/lib/lead-notify.ts`) manda nome, telefone, placa, km e observações para `LEAD_WEBHOOK_URL` ou para o e-mail do Resend, se essas variáveis existirem. É o aviso “chegou lead”, útil para a loja. Não é a tela. Fica registrado aqui porque minimizar o CSV e continuar empurrando a placa para um webhook sem operador conhecido no registro de tratamento deixa o buraco do lado. Inventariar o destino (quem é o operador, qual a finalidade) é tarefa de registro, não de código desta tela. Não desligar o aviso.

## O que vale a pena melhorar

Nada abaixo muda paleta, fonte, card, chip ou o texto que o cliente vê. O card fechado continua com nome, interesse, status, próxima ação e WhatsApp. O acréscimo visual, se houver, é mais um chip no grupo que já existe e um diálogo de confirmação antes do download, no `ConfirmDialog` que o admin já usa.

### P1. Registrar a exportação sem copiar o dado

Prioridade alta. Ganho: dá para responder “quem exportou, quando, quantas linhas, com qual recorte”, que é o que o art. 37 e o art. 6º, X, pedem na prática, e o que o modelo de registro da ANPD separa de “anotar o valor do dado”. Risco baixo, desde que o JSON da auditoria não leve `q`, telefone, placa, e-mail nem observação. Esforço pequeno: `recordAdminAudit` já existe e a exclusão já o usa. Não precisa de coluna nova nem de migração.

O registro cabe na transação que já gera o CSV, com ação `lead.export`, `entityId` fixo (por exemplo `leads`, porque o ato é da lista, não de um lead) e mudanças só nesta forma:

- `count` (número);
- `status` (valor do funil ou vazio);
- `origem` (valor já usado no filtro ou vazio);
- `retorno` (um dos filtros novos, ou vazio);
- `umLead` (booleano, quando a URL pede um id);
- `temBusca` (booleano; nunca a string buscada).

Fonte: Lei nº 13.709/2018, arts. 6º, X, e 37; ANPD, modelo de registro para agente de pequeno porte (registrar o tipo do dado, não o valor) e Resolução CD/ANPD nº 2/2022, art. 9º.

### P1. Enxugar o CSV e avisar antes de baixar

Prioridade alta. Ganho: o arquivo que sai do celular deixa de carregar placa e documento. Nome e telefone permanecem, porque a finalidade desta planilha, hoje, é o vendedor retomar o contato. Tirar o telefone por padrão obrigaria a abrir lead por lead e, para esta loja, é desproporcional (art. 6º, III, é mínimo necessário, não mínimo absoluto). E-mail, quando existir, vai para coluna própria em vez de ficar escondido no texto das observações. Risco: quem localizava o usado pela placa na planilha passa a abrir o lead no painel, onde a placa continua. É o lugar certo para a placa: sessão, não arquivo encaminhável.

O diálogo, antes do `exportAdminCsv`, diz em português claro: o arquivo tem nome e telefone e, se houver, e-mail; não tem placa, CPF, chassi nem RENAVAM; não se encaminha; o download fica registrado sem copiar o conteúdo.

No texto livre (observações e próxima ação), a redação é a de documento, não a de `redactPurchaseText`. Aquela função também apaga nome de pessoa e e-mail, e a nota do vendedor precisa continuar legível (“combinou de vir sábado com a esposa”). O que sai do texto:

- placa antiga e Mercosul;
- CPF com ou sem pontuação;
- chassi de 17 caracteres;
- RENAVAM e sequências de 11 dígitos soltas;
- rótulos `cpf`, `renavam`, `chassi`, `placa` com o valor ao lado;
- a linha `E-mail:`, porque o endereço, se ficar, fica na coluna.

Quilometragem, preço de teto e ano permanecem. São dados do carro pedido, não documento da pessoa.

Fonte: art. 6º, I a III e VII, e art. 46 da LGPD; Guia de segurança da informação da ANPD para agentes de pequeno porte (medidas técnicas desde a concepção, art. 46, § 2º). Placa, telefone, e-mail, CPF, chassi e RENAVAM são dados pessoais quando identificam alguém (art. 5º, I). Não são, por si, dado sensível do art. 5º, II. Tratar placa como “dado sensível” seria erro jurídico e não é a recomendação.

### P1. Filtro de retorno no servidor, e o alerta deixar de ser da página

Prioridade alta. Ganho operacional maior do que qualquer máscara visual. A pesquisa citada com mais cuidado (Oldroyd, McElheran e Elkington, Harvard Business Review, março de 2011, 1,25 milhão de leads em 42 empresas dos EUA) achou que tentar o contato em até uma hora qualificava o lead quase sete vezes mais do que tentar uma hora depois, e mais de 60 vezes mais do que esperar 24 horas. O coautor David Elkington vendia ferramenta de resposta a lead; o texto é curto e não mostra o teste estatístico. Serve como alerta de direção, não como meta de 5 minutos para a Garagem. O que a loja já mediu no código (30 minutos e 2 horas úteis) continua. O que muda é o alerta enxergar a base, não os 20 mais novos.

Comportamento proposto, sem tela nova:

- Chip ou seleção “Retorno”: todos, atrasados, hoje, próximos, sem retorno. Reusa a janela de `agendaWhere` só na data (`nextActionAt`), sem copiar o `status: { notIn: ["fechado", "perdido"] }` quando a pessoa já escolheu um status. Sem status escolhido, atrasados, hoje e próximos continuam fora de fechado e perdido, como a agenda. “Sem retorno” é `nextActionAt` nulo e, sem status na URL, também fora de fechado e perdido.
- A página, a contagem e o CSV usam o mesmo `where`. “Exportar todo o filtro” passa a ser verdade.
- O aviso de primeiro contato consulta só `id` e `createdAt` dos leads `novo` do mesmo recorte (sem telefone, sem placa, sem nota), e aplica `leadResponseUrgency` nessa lista. O volume de uma loja deste tamanho cabe. Se um dia passar de um teto explícito (por exemplo 2.000), a tela diz “mais de 2.000 novos; refine o filtro” em vez de varrer a tabela inteira para o navegador.
- Motivos de perda: agregar `lostReason` no banco quando o filtro é `perdido`, não na página de 20. Manter o fallback de coluna ausente que a página já tem.

Risco médio e localizado: a composição do `where` com o da agenda. Teste de unidade no mesmo estilo de `src/lib/admin-agenda.test.ts` e `src/lib/lead-funnel.test.ts`. Não fundir as duas páginas. A agenda segue para o dia do vendedor; a lista segue para o funil.

Fonte: o estudo da HBR acima, com a ressalva; o código atual de `agendaWhere` e de `leadResponseUrgency`.

### P2. Chip de status honesto durante a busca

Prioridade média. Ganho: o número entre parênteses deixa de contradizer a lista quando há `q`. Risco baixo. O `groupBy` passa a usar o mesmo `where` da lista, menos o próprio status, para cada chip continuar sendo “quantos deste status dentro da busca e da origem”. Não é P1 porque não esconde lead atrasado; só confunde a contagem.

### P2. Busca e export sem telefone na URL

Prioridade média. Ganho: telefone e placa deixam de ir parar na query string que a plataforma de hospedagem registra. Risco médio, porque hoje o filtro é `searchParams` e o export é GET. Não é urgente por CSRF: o cookie já é `httpOnly` e `SameSite=lax`, e um site de fora não lê a resposta. O desenho proporcional, quando for feito, é o export em POST com checagem de mesma origem (a rota de atividade já tem `isSameOriginRequest`), corpo com o filtro, e auditoria sem o texto da busca. A página pode continuar com `q` na URL até lá; trocar a busca de lugar é mais atrito do que ganho, e não entra neste corte.

Fonte: art. 6º, III e VII, e art. 46; OWASP, CSV Injection (o arquivo em si é o P3 abaixo).

### P3. Fórmula de planilha, só como endurecimento

Prioridade baixa. O apóstrofo que `csvCell` coloca já cobre o caso comum. A OWASP registra que o Excel pode, ao salvar e reabrir o CSV, tirar aspas e o apóstrofo e voltar a executar a fórmula, e que prefixar com tab (`0x09`) dentro das aspas resiste melhor nesse produto, com o custo de o tab ir junto se alguém reimportar o arquivo. Não há mitigação universal (CWE-1236). Só vale mexer se o PR do CSV já estiver aberto, e sem prometer que “fechou” injeção de fórmula. Não é o problema de LGPD desta loja: o atacante precisaria gravar a fórmula num lead e o vendedor abrir o CSV.

Fonte: OWASP, CSV Injection; OWASP WSTG, Testing for CSV Injection; CWE-1236.

### Decisão do Lucas, antes de qualquer código de descarte

Prioridade de governança, não de sprint de tela. Definir, por escrito, quanto tempo o lead perdido sem venda permanece, e que o lead convertido a cliente não é a ficha fiscal (a venda e o cliente é que cumprem o prazo civil e tributário). Enquanto isso não existir, não criar job que apague `LeadVenda`. Quando existir, a eliminação entra num PR próprio, com o texto de `/privacidade` ajustado para o prazo real, no mesmo PR ou logo em seguida, para a página não prometer uma coisa e o banco fazer outra.

Fonte: arts. 15 e 16 da LGPD (término e eliminação); seção “período de armazenamento” do modelo de registro da ANPD.

## O que não vale a pena, e por quê

- **Reconstruir a tela de leads.** Status, filtro, histórico, próximo contato e CSV já estão. Uma tela paralela divide o atendimento e contradiz a regra de uma área por vez.
- **Redesenhar card, cor, chip ou cópia.** O DNA do admin fica. Vermelho da marca, sem dourado, sem parcela, financiamento só como “em até 60x” onde o site já fala disso. Esta frente não mexe em texto público.
- **Mascarar o telefone no card fechado.** Com um painel e quem atende é o controlador, o telefone mascarado soma um toque a cada ligação e não reduz quem enxerga o dado. A ANPD, no guia de pequeno porte, pede controle de acesso, não ofuscação dentro da ferramenta de quem já está autorizado. Reabrir este ponto só se mais gente, fora de quem vende, passar a usar o mesmo login.
- **CRM pago, BDC, discador ou “SLA de 5 minutos” no código.** Playbooks de revenda grande (cadência de 12 a 15 toques, roteamento automático, vídeo em 30 minutos) presumem equipe e ferramenta que esta loja não tem, e vários números de “100 vezes mais conversão em 5 minutos” circulam em blog de fornecedor, não no texto da HBR de 2011. Serviço pago novo está fora. Disparo automático de WhatsApp em massa está fora por regra do repositório e porque mensagem em massa sem a pessoa na conversa é o oposto do atendimento desta loja.
- **Portal do titular, exportação “os meus dados” e anonimização em um clique.** O art. 18 se cumpre, hoje, pelo WhatsApp, como a própria política descreve. Dá para achar a pessoa pela busca, abrir o histórico e excluir o lead. Um self-service é produto novo, com autenticação do titular, e o risco de entregar o dossiê à pessoa errada é maior do que o ganho.
- **Mandar a ficha do lead para IA “para resumir o histórico”.** A regra da loja é não enviar placa, CPF, telefone, chassi ou RENAVAM a modelo nenhum. O histórico tem exatamente esse tipo de texto. Resumo por IA aqui não tem ganho que pague o risco. O vendedor lê cinquenta linhas.
- **Unificar agenda e leads numa página só.** As duas tarefas são diferentes: a agenda é o dia; a lista é o funil. O ganho está em compartilhar o filtro, não em fundir o layout.
- **Trocar os status atuais** por um funil de sete etapas de BDC (“confirmed”, “shown”). Perde o “avaliado”, que nesta loja é a avaliação do usado, e obriga migração de dado sem melhora de atendimento.
- **Tirar o telefone do CSV por padrão.** Ver P1. O mínimo necessário da planilha de retorno inclui o telefone. O que não é necessário é a placa e o documento.
- **Apagar ou anonimizar lead em job noturno** antes do prazo definido pelo Lucas. Pode apagar prova de um atendimento que virou venda, ou alguém que pediu para ser avisado quando o modelo chegar.
- **Auditar cada “mostrar telefone” ou cada abertura de card.** O volume vira ruído e o `AdminAudit` passa a guardar trilha demais sem responder a pergunta que importa, que é quem levou a lista para fora.
- **Mexer no export de vendas, no webhook ou no pixel** dentro do mesmo PR. Vendas têm outra finalidade (caixa e contrato). Webhook é inventário de operador. Pixel é o PR #593. Um tema por PR.
- **Colar `redactPurchaseText` no CSV.** Apaga nome e e-mail da nota e estraga o histórico que o vendedor precisa ler na planilha. A redação do CSV é só documento e placa.

## Plano de implementação para um PR futuro

Um PR, rascunho, área admin (leads). Sem migração, sem `prisma db push`, sem variável nova, sem dependência, sem label `preview` até o Lucas pedir a tela no ar. Arquivos previstos:

- `src/lib/lead-export-privacy.ts` e `src/lib/lead-export-privacy.test.ts` (novos);
- `src/lib/lead-follow-up-filter.ts` e teste, ou o filtro ao lado de `agendaWhere` se couber sem emaranhar a agenda;
- `src/lib/admin-lead-search.ts` para compor o `where` único;
- `src/app/admin/leads/page.tsx` e `src/components/admin/LeadsTable.tsx` (filtro, contagens, diálogo, URL do export);
- `src/app/api/admin/export/route.ts` só no ramo `type=leads`;
- `e2e/admin-leads-fluxo.spec.ts` se o fluxo de export ou de retorno já for coberto; senão, teste de unidade do `where` e da redação, que não precisa de banco.

Não editar: wizard e prévia de anúncio (#535, #536), pixel (#593), `schema.prisma`, `package.json`, layout, `globals.css`.

### Filtro de retorno

```ts
import type { Prisma } from "@prisma/client";
import { agendaWhere, type AgendaPeriod } from "@/lib/admin-agenda";

export const LEAD_FOLLOW_UPS = ["atrasados", "hoje", "proximos", "sem-retorno"] as const;
export type LeadFollowUp = (typeof LEAD_FOLLOW_UPS)[number];

export function parseLeadFollowUp(value?: string | null): LeadFollowUp | "" {
  return (LEAD_FOLLOW_UPS as readonly string[]).includes(value || "")
    ? (value as LeadFollowUp)
    : "";
}

/** Só a data. O status fica com o chip da lista, para não brigar com a agenda. */
export function leadFollowUpWhere(
  followUp: LeadFollowUp | "",
  now = new Date(),
): Prisma.LeadVendaWhereInput {
  if (!followUp) return {};
  if (followUp === "sem-retorno") return { nextActionAt: null };
  const period: AgendaPeriod = followUp;
  return { nextActionAt: agendaWhere(period, now).nextActionAt };
}
```

Quando a URL não traz status e o retorno é atrasados, hoje, próximos ou sem retorno, o `where` da lista acrescenta `status: { notIn: ["fechado", "perdido"] }`. Quando a URL traz status, esse `notIn` não entra.

O export chama a mesma função. Um `retorno` desconhecido é ignorado, como a origem desconhecida já é ignorada em `leadSearchWhere`.

### Redação do texto que vai para o arquivo

Exemplo de comportamento, com dado fictício. Não é o código definitivo; o teste precisa travar estes casos e mais os da placa com hífen, CPF com ponto e RENAVAM com máscara.

```ts
const PLACA = /\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/gi;
const CPF = /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g;
const CHASSI = /\b[A-HJ-NPR-Z0-9]{17}\b/gi;

export function redactLeadExportText(value: string): string {
  return value
    .replace(/^E-mail:\s*\S+/gim, "")
    .replace(/\b(?:renavam|chassi|cpf|placa)\s*[:=]?\s*[\w.()/-]+/gi, "[documento omitido]")
    .replace(PLACA, "[placa omitida]")
    .replace(CPF, "[documento omitido]")
    .replace(CHASSI, "[chassi omitido]")
    .replace(/\b\d{11}\b/g, "[documento omitido]")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}
```

Colunas do CSV de leads, nesta ordem: Nome, Telefone, E-mail, Veículo, KM, Status, Origem, Observações, Recebido, Próxima ação, Data da próxima ação. Sem coluna Placa. “Placa informada” sim/não também fica de fora: é dado a mais sem servir para ligar. E-mail vazio quando a observação não tiver a linha `E-mail:`.

O telefone da coluna Telefone não passa pela redação. O telefone que alguém colou no meio da observação pode continuar, porque o vendedor anotou o número de um terceiro ou repetiu o do lead. CPF, chassi, RENAVAM e placa não têm essa desculpa. Se no teste aparecer telefone de terceiro misturado com documento, a redação de documento ganha; não se tenta “limpar telefone” com a regex larga de `redactPurchaseText`, que come número de preço.

### Auditoria dentro da transação que já existe

```ts
await recordAdminAudit(tx, session.adminId, "leads", "lead.export", {
  count,
  status: statusFiltrado,
  origem: origemFiltrada,
  retorno: retornoFiltrado,
  umLead: Boolean(leadId),
  temBusca: Boolean(q),
});
```

`session` passa a ser a sessão já lida no início do `GET`, não só um booleano. Se a transação falhar, não há arquivo e não há auditoria. Se passar do limite de 10.000, a resposta de erro continua sem CSV e sem linha de auditoria de sucesso.

### Alerta fora da página

Na página, uma consulta paralela:

```ts
const novos = await prisma.leadVenda.findMany({
  where: { AND: [whereSemStatus, { status: "novo" }] },
  select: { id: true, createdAt: true, status: true },
  take: 2001,
});
```

`summarizeUnansweredLeads` roda em `novos`. Acima de 2000, a faixa diz que há mais de 2000 novos e pede para refinar, em vez de contar errado em silêncio. O chip “Urgentes” deixa de ser um filtro só do navegador: ou vira o filtro de servidor `fila=primeiro-contato` (status novo e já na janela de alerta), ou sai. Dois filtros de “atrasado” com significados diferentes (retorno do dia anterior versus primeira resposta) precisam de rótulo explícito: “Retorno atrasado” e “Sem primeira resposta”.

### Testes que travam a regra

- Placa `ABC1D23` e `ABC-1234`, CPF `123.456.789-09`, chassi `9BWZZZ377VT004251` e RENAVAM `12345678901` não aparecem no texto exportado. Nome e “vir sábado” permanecem. Ano `2020` e preço `85000` permanecem.
- `leadFollowUpWhere("hoje")` não impõe status; a composição “sem status na URL” é que acrescenta `notIn`.
- O objeto de auditoria não tem chave `q`, `phone`, `plate` nem `notes`.
- O ramo de vendas do export não muda de coluna (teste de snapshot ou de lista de cabeçalhos, se já existir; se não existir, um teste pequeno do cabeçalho de leads basta, sem banco).

### Como validar no PR de código

`npm test`, `npm run lint` e, se a tela do admin entrar no build, `npm run build`. Se o build local falhar só por `DATABASE_URL`, o CI decide. E2E do admin só com banco local, nunca produção. Sem download de foto. Sem `[preview]` até o teste final pedido pelo Lucas.

## Fontes

- Lei nº 13.709/2018 (LGPD), arts. 5º, I e II, 6º, 7º, 15, 16, 18, 37 e 46. Texto: <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>
- ANPD. Guia orientativo sobre segurança da informação para agentes de tratamento de pequeno porte, e o checklist de medidas. <https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte>
- ANPD. Resolução CD/ANPD nº 2, de 27 de janeiro de 2022, art. 9º (registro simplificado para agente de pequeno porte). <https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022>
- ANPD. Modelo de registro das operações de tratamento para agentes de pequeno porte, publicado em 14/06/2023. <https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-divulga-modelo-de-registro-simplificado-de-operacoes-com-dados-pessoais-para-agentes-de-tratamento-de-pequeno-porte-atpp>
- James B. Oldroyd, Kristina McElheran e David Elkington. “The Short Life of Online Sales Leads”. Harvard Business Review, março de 2011. <https://hbr.org/2011/03/the-short-life-of-online-sales-leads>. Usado com ressalva: um coautor comercializava ferramenta de resposta a lead, e o artigo não publica o teste estatístico.
- OWASP. CSV Injection. <https://owasp.org/www-community/attacks/CSV_Injection> e <https://community.owasp.org/attacks/CSV_Injection>
- OWASP WSTG. Testing for CSV Injection (11.20). <https://wstg.owasp.org/latest/11-Injection/20-CSV_Injection/>
- CWE-1236: Improper Neutralization of Formula Elements in a CSV File. <https://cwe.mitre.org/data/definitions/1236.html>

Playbooks de BDC (cadência de 12 a 15 toques, meta de 5 minutos, roteamento automático) foram lidos e não entram como recomendação. Presumem equipe e produto que esta loja não usa, e repetem estatística de fornecedor mais forte do que a da HBR.
