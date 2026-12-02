# Conformidade LGPD do site e dos atendimentos

Pesquisa de 2026-12-02. Nenhum código do site foi alterado. Visual, textos publicados, layout e fluxos continuam como estão. Este arquivo não implementa a correção: descreve o que já vale, o que falta, o que não vale a pena mudar e o plano para PRs futuros.

Escopo: política de privacidade, consentimento, cookies e tecnologias parecidas, retenção e direitos do titular, no site público e no atendimento (formulários, assistente, WhatsApp). Não é CRM, nem CMP pago, nem mudança de paleta, fonte ou depoimento.

PRs abertos conferidos antes de escrever: #515, #535, #536, #541, #577, #582 a #628. Nenhum é esta frente. Não duplicar o que eles já cobrem:

- **#593** tira o texto digitado do formulário do evento de Lead da Meta e do GA4 (`searchString` em `SiteLeadHit`). No `main` de hoje, `WantedVehicleCta` ainda manda modelo e faixa (`"Corolla automático 2020 · Até R$ 50 mil"`) nesse evento. O conserto é aquele PR, não um segundo.
- **#587** troca o aviso de cookies de `role="dialog"` para região nomeada. Um PR futuro de consentimento não reabre esse arquivo só para acessibilidade.
- **#590** mexe em `src/lib/chat-http.ts`. A redação para IA, se for feita, entra no turno (`chat-turn.ts` / `chat-gemini.ts` / `chat-jev.ts`), não nesse arquivo, enquanto o #590 estiver aberto.
- **#601** é a qualidade dos formulários (rótulo, consentimento do pedido, sem texto no pixel). Não redesenha o formulário.
- **#619** é a tela de leads, o CSV e a retenção do `LeadVenda` no admin. O prazo de descarte e a auditoria do download ficam lá. Aqui só se registra que a política pública promete uma eliminação que aquele código ainda não faz.
- **#605** e **#624** tratam da IA do admin e da consulta de placa no Claw. A redação `redactPurchaseText` do avaliador de compra já existe e não é o buraco desta frente.
- **#608** pesquisa Core Web Vitals de campo. Qualquer coletor novo precisa respeitar a mesma régua de consentimento daqui, senão a telemetria nasce fora da política.

`bash scripts/agentes-conflitos.sh docs/melhorias/2026-12-01/lgpd-site-atendimento.md` não achou outro PR no mesmo arquivo.

## Resumo

A loja não está no zero. Há controlador identificado, página `/privacidade`, aviso com aceite e recusa, Google Analytics só depois do aceite, pixel fora da visita orgânica sem aceite, funil interno sem telefone, e o Jev (TypeSafe) recebe o texto com telefone, e-mail e CPF mascarados. Depoimentos continuam: o admin já pede relato real autorizado pelo cliente.

O que não fecha:

1. A política diz que o assistente manda o texto à TypeSafe já sem telefone, e-mail e documentos. O código manda a frase crua ao Gemini (Google) e, se os dois modelos Gemini falharem e houver chave, ao OpenRouter com o modelo DeepSeek. Placa, chassi e RENAVAM não saem nem no caminho do Jev.
2. "Só o essencial" não segura o Meta Pixel quando a visita vem de anúncio (`fbclid` ou `utm_source` de Meta/Instagram). A recusa fica escrita e o script carrega mesmo assim. O guia de cookies da ANPD trata publicidade de terceiro como caso de consentimento, não de aviso.
3. Não há como voltar atrás na escolha sem limpar o navegador, e a escolha não vence. A política também descreve armazenamento e operadores que não batem com o código (chat e rascunho no aparelho; placa e fotos no formulário de venda; Gemini e, no fallback, DeepSeek).

O que não vale: CMP pago, Consent Mode que dispara ping antes do aceite, portal do titular, apagar lead ou cliente sozinho, tirar depoimento, tirar AddToCart/Lead de quem aceitou, ou segundo nível de banner.

## O que já é válido

Isto permanece. Um PR que "simplifique" algum destes pontos piora a loja ou a campanha.

### A política existe e acerta o núcleo

`/privacidade` (`src/app/(site)/privacidade/page.tsx`, atualizada em outubro de 2026) informa:

- controlador: `site.legalName` e CNPJ (`Garagem Motorcycle Ltda`, `47.740.076/0001-17` em `src/lib/site.ts`); o nome público da marca na página é Garagem;
- contato pelos telefones do site (hoje um WhatsApp);
- o que o formulário de venda, o pedido de modelo e o assistente coletam;
- finalidades (atender, avisar modelo, proposta, obrigação legal, melhorar o site) e as bases do art. 7º (consentimento, contrato ou tratativa, obrigação legal, legítimo interesse);
- que dado não é vendido;
- a lista de direitos do art. 18 e um canal para exercê-los (WhatsApp), sem portal;
- favoritos só no aparelho;
- Google Analytics só com aceite; sem aceite o site, o assistente e o WhatsApp seguem.

O rodapé aponta para essa página (`SiteFooter`). O sitemap inclui `/privacidade`.

O aviso (`CookieConsent`) tem dois botões com o mesmo peso, "Aceitar" e "Só o essencial", sem caixa pré-marcada e sem tratar "continuar navegando" como aceite. A escolha fica em `localStorage` (`garagem_consent`) e o script no `<head>` (`consentBootstrapScript`) aplica a escolha antes da pintura, para o banner não piscar. Isso cobre o que o guia da ANPD manda evitar: botão único, opção pré-selecionada e consentimento tácito.

### Medição que já espera o aceite

- GA4 (`GoogleAnalytics`) só monta se `hasMarketingConsent` é verdadeiro. Sem o script, o stub do `dataLayer` não entrega evento ao Google.
- Visita orgânica sem aceite não carrega o Pixel (`shouldLoadMetaPixel`).
- O funil próprio (`recordSiteFunnel` → `POST /api/funil`) só grava com aceite de marketing. O corpo é evento (`visita` ou `whatsapp`), origem de uma lista fechada e id de veículo. Não vai URL livre, UTM livre, telefone nem IP. O IP entra só no limite de taxa, como hash SHA-256. A linha em `AdminAudit` leva `changes: {}`.
- `logChatTurn` registra tempo, modelo e contagens. O comentário e o objeto não incluem a frase do visitante nem o telefone.
- Clique de WhatsApp e Lead de ficha mandam id de catálogo, não o texto de um formulário. AddToCart e Lead no clique do WhatsApp da ficha estão decididos no ADR 0004 e não saem "por LGPD" sem substituto combinado com o Lucas.
- Os formulários de venda e de "não encontrou o modelo" chamam `trackLead` com `content_name` fixo ("Vender/Trocar", "Não encontrou o modelo"). O vazamento que resta no `main` é o `searchString` do `WantedVehicleCta`, já coberto pelo #593.

### Atendimento que já separa dado de anúncio

- O pedido de modelo (`MissingModelForm`) explica o uso, aponta a política e exige checkbox desmarcado: "Autorizo a Garagem a entrar em contato pelo telefone informado quando chegar um veículo compatível." A base aí é consentimento (art. 7º, I), porque o aviso futuro não é a resposta imediata ao pedido. O #601 já descreve esse fluxo; não se mexe no texto nem na ordem dos campos.
- A avaliação de `/vender` não tem esse checkbox. A pessoa pediu a avaliação: a base adequada é a tratativa preliminar (art. 7º, V), não um aceite genérico amarrado ao botão. Acrescentar checkbox obrigatório aí não melhora a base e pode viciar o consentimento (o guia da ANPD recusa aceite condicionado quando não há alternativa real).
- Placa, telefone e observação da avaliação ficam no `LeadVenda` e, por até 24 h, no rascunho do próprio navegador (`sessionStorage`, `garagem:vender:rascunho:v1`). Não vão para o pixel nesse fluxo.
- O Jev (`https://api.typesafe.ai/v1/systemone`, modelo `jev-1.13.0`) recebe `redactForJev`: CPF, RG, dado bancário, e-mail e sequência que parece telefone saem antes da chamada. A política acerta esse provedor no nome (TypeSafe) e acerta o espírito da redação. Não acerta a lista completa de documentos, e não é o único modelo chamado.
- No admin, `redactPurchaseText` tira placa, CPF, telefone, chassi, RENAVAM, e-mail e nome rotulado antes da IA de compra. Esse caminho não é o chat público.
- Depoimentos: a tela do admin diz para cadastrar só relato real autorizado pelo cliente. Não se tira a seção da home.
- Sessão do admin: cookie `session`, `httpOnly`, `SameSite=lax`, `secure` em produção, 7 dias. Visitante do site não recebe esse cookie.
- Banco no Supabase `sa-east-1` (dado em repouso no Brasil). Isso não dispensa operador nem transferência quando o texto sai para uma API fora.

### O que a pessoa consegue fazer hoje

Pedir acesso ou exclusão pelo WhatsApp, como a página descreve. No painel, dá para achar lead por telefone e cliente por telefone ou CPF, e excluir o lead. Venda, cliente e documento fiscal não devem ser apagados por um botão de "esquecer": o art. 16, I, mantém o dado exigido por lei. A página lista eliminação de dado desnecessário, que é o inciso certo, mas o item 5 promete eliminação ou anonimização depois do atendimento como se o prazo já estivesse operando. Não está. O #619 deixa o prazo para o Lucas e proíbe job de apagar `LeadVenda` antes disso. Concordo. Cliente e venda nem entram nessa conversa de job.

## Lacunas

### 1. O assistente manda a frase crua para o Gemini, e a política diz o contrário

`runChatTurn` guarda `visitorMessage = input.mensagem` e entrega esse texto, mais o histórico, a `generateChatReply` / `generateChatReplyStream`. `historyToGeminiContents` copia a frase sem passar por `sanitizeSensitiveText`. Essa função, por sua vez, tira CPF, RG, banco, PIX e cartão. Não tira telefone, placa, chassi nem RENAVAM. Ela só roda depois, nos argumentos do `criar_lead`, quando o modelo já viu o número.

O modelo padrão é `gemini-3.5-flash-lite`, com reserva `gemini-2.5-flash-lite` (`src/lib/chat-gemini.ts`). A chamada é do servidor para a API do Google: o Google vê o texto, não o IP do visitante. Isso já é melhor do que pixel no navegador. Não torna o texto anônimo.

Os termos adicionais da Gemini API (vigentes em 23/03/2026, lidos em 02/12/2026) separam cota não paga e serviço pago:

- na cota não paga, o Google usa o que foi enviado e a resposta para melhorar produtos, e revisor humano pode ler o material;
- no serviço pago (projeto com faturamento ativo), o Google não usa o prompt para melhorar produto, registra por um tempo para abuso e pode guardar esse registro em qualquer país em que a Google ou prepostos tenham instalação.

Não li chave nem faturamento. Não dá para afirmar em qual dos dois regimes a loja está. Dá para afirmar que os dois regimes recebem o texto, e que a política não cita o Google.

Se os dois Gemini falharem e `OPENROUTER_API_KEY` existir, `chat-openrouter.ts` manda o mesmo system prompt, o mesmo histórico e a mesma frase ao modelo `deepseek/deepseek-v4.1-flash`. A política de privacidade da OpenRouter diz que o input é transmitido ao provedor do modelo escolhido, e que o provedor pode reter e usar esse material conforme as regras dele. A política da plataforma aberta da DeepSeek (Hangzhou DeepSeek), seção 7, diz que, sem acordo escrito em contrário, entrada e saída podem ser usadas para treinar e melhorar o modelo, depois de tratamento de segurança e desidentificação. Não conferi se a conta da loja tem esse acordo escrito. Se a chave não estiver definida em produção, esse salto não acontece. O código está pronto para acontecer.

O Jev é o único trecho em que a frase é mascarada antes de sair. `redactForJev` não reconhece placa Mercosul (`ABC1D23`), chassi de 17 caracteres nem RENAVAM rotulado. O comentário do arquivo diz que nome também não vai; o código não tira nome. Nome no Jev é aceitável para a regra da loja (a regra fixa é placa, CPF, telefone, chassi e RENAVAM). Placa e chassi não são.

Consequência prática: a página pública descreve uma proteção que o atendimento principal não faz. Transparência errada é pior do que texto curto, porque o art. 6º, VI, e o art. 9º cobram informação verdadeira sobre com quem o dado é compartilhado.

### 2. A recusa de cookies não vence a visita de anúncio

`shouldLoadMetaPixel` devolve verdadeiro se a escolha é `accepted` ou se a aba é visita de anúncio (`fbclid`, ou `utm_source` meta/facebook/fb/ig/instagram, lembrada em `sessionStorage` na chave `garagem_ad_visit`). O teste `consent.test.ts` trava o contrário do que a recusa significa: `shouldLoadMetaPixel("essential", "?fbclid=abc")` é verdadeiro. Quem clicou "Só o essencial" e veio do anúncio recebe o Pixel, com PageView e, no WhatsApp da ficha, AddToCart e Lead.

O guia de cookies da ANPD (não é regulamento, é a leitura oficial da lei):

- cookie de publicidade, em especial de terceiro e ligado a perfil, em geral não passa no teste de legítimo interesse; a base apropriada é o consentimento;
- consentimento livre exige poder real de recusar, sem consequência que vicie a escolha;
- a revogação tem de ser gratuita e tão fácil quanto o aceite (art. 8º, § 5º);
- continuar navegando não é aceite. A loja já não faz isso. O carregamento do pixel antes de qualquer clique, só porque a URL tem `fbclid`, também não é aceite.

A seção 8 da política conta essa exceção. Contar não cria a base legal. O art. 6º, I, pede finalidade informada de verdade; o art. 7º pede uma hipótese, não um aviso.

O ADR 0004 impede tirar AddToCart e Lead "por LGPD" sem substituto combinado. O substituto possível, sem apagar o evento, é: o script só sobe com "Aceitar"; quem aceita continua gerando os dois eventos com `content_ids`. O clique no anúncio a Meta já mede do lado dela, antes da página. O que cai é o PageView e o AddToCart de quem recusou ou ainda não escolheu. Isso muda o volume que a campanha vê. É decisão do Lucas, não de um PR silencioso.

Enquanto a exceção existir, o botão "Só o essencial" não é a recusa que o texto anuncia.

### 3. A escolha não se revoga e não vence

`garagem_consent` guarda a string `accepted` ou `essential`, sem data. Não há botão na política para limpar essa chave. A página manda a pessoa limpar os dados do navegador, o que também apaga favoritos e rascunho. O guia pede procedimento parecido com o do aceite. Limpar o site inteiro não é esse procedimento.

Não há registro no servidor de quem aceitou. Montar esse registro (IP, data, user-agent) criaria dado pessoal novo para provar um cookie. Para esta loja, o registro no aparelho é o proporcional. A fraqueza de prova fica declarada; não se corrige com um log de IP.

### 4. A política descreve outro armazenamento e outros operadores

Além do Gemini e do DeepSeek, o texto diverge do código nestes pontos:

- Seção 8: "O chat não grava o texto da conversa em analytics nem no armazenamento local." Analytics, correto. Armazenamento local, não. `garagem_site_chat_history_v3` fica no `sessionStorage` (até 24 mensagens, TTL de 24 h, some ao fechar a aba). É continuidade do papo que a pessoa começou, no aparelho dela. Deve ser dito, não negado. Não se apaga a função.
- Seção 2 descreve a avaliação como nome, telefone, marca, modelo, ano, km e observações. O formulário também pede placa opcional e fotos, guardadas em referência privada (`photoUrls`). Placa identifica o veículo da pessoa. A foto pode mostrar placa ou alguém ao lado do carro. Isso é dado da tratativa, não de anúncio, e a política omite.
- Seção 8 cita Vercel Analytics e Speed Insights como medição técnica, sem dizer a base. Os dois sobem em produção sem olhar o consentimento (`DeferredMarketing`). A documentação da Vercel (lida em 02/12/2026) diz que não usam cookie de terceiro, que o visitante vira um hash do pedido descartado em cerca de 24 h, e que o ponto guardado não fica amarrado a uma pessoa ou a um IP. O guia da ANPD, no exemplo da livraria/autarquia, admite legítimo interesse para estatística própria, não compartilhada e não cruzada com perfil. Esse encaixe é razoável para a telemetria da hospedagem. Não serve para o GA4 nem para o Pixel. Falta a frase que separa as bases. Falta também tirar a query string antes do envio: a própria Vercel documenta `beforeSend` porque a URL pode carregar dado pessoal. Hoje o componente sobe sem `beforeSend`.
- Seção 4 fala em instituições financeiras "quando você solicita financiamento". O site não envia ficha a banco. O financiamento, no site, é conversa de WhatsApp. A frase passa a impressão de um repasse automático. Ou a loja faz esse repasse na mão, e a frase precisa dizer "na conversa, se você pedir", ou a frase sai.
- Seção 5 não distingue lead de atendimento de cadastro fiscal de venda. Os dois têm prazos diferentes, e nenhum dos dois tem rotina de descarte no código.
- Seção 7 diz "prazo previsto na LGPD" sem o número. O art. 19, II, dá 15 dias para a declaração completa. O formato simples é imediato. O canal já existe; o número é que falta.
- Não há encarregado nomeado. A Resolução CD/ANPD nº 2/2022 dispensa o encarregado para agente de pequeno porte, desde que exista canal com o titular. Não confirmei o enquadramento da sociedade (ME, EPP ou outro). Não se escreve "somos dispensados" na página sem o Lucas confirmar. O canal de WhatsApp já cumpre a parte do canal, se o enquadramento for esse.

### 5. Retenção prometida e retenção real

| Dado | Onde | Prazo no código | O que a política sugere |
| --- | --- | --- | --- |
| Lead de venda, pedido, chat e WhatsApp | `LeadVenda`, notas, fotos privadas | até alguém excluir | "pelo tempo do atendimento" e depois eliminação |
| Cliente, venda, contrato, promissória | `Customer`, `Sale`, documento | sem prazo | obrigação fiscal e civil, art. 16, I |
| Conversa do assistente sem lead | `sessionStorage` no aparelho | aba aberta, no máximo 24 h | o texto diz que não grava |
| Rascunho de `/vender` e do pedido | `sessionStorage` | 24 h | não mencionado |
| Escolha de cookies | `localStorage` | sem vencimento | mencionada, sem revogação |
| Funil do site | `AdminAudit` (`site:visita`, `site:whatsapp`) | sem prazo; sem telefone | não mencionado; auditoria pode ficar |
| Tentativa de login | `AdminLoginAttempt` | expira | não é dado de cliente |

O #619 já pede ao Lucas o prazo do lead perdido sem venda, e pede para não apagar lead convertido como se fosse a ficha fiscal. Este documento não repete o desenho do CSV nem do filtro. Só completa o mapa: cliente e venda ficam de fora de qualquer job; o funil em `AdminAudit` não carrega telefone e não é o alvo de uma limpeza apressada (art. 37: registrar a operação).

Transferência internacional (art. 33 e Resolução CD/ANPD nº 19/2024): o prazo para incorporar as cláusulas-padrão, quando a transferência se apoia nelas, acabou em 23/08/2025. Gemini, Meta, Vercel, TypeSafe e, no fallback, OpenRouter/DeepSeek são chamadas para fora do banco de São Paulo. Um PR de código não assina cláusula. O que o código pode fazer é parar de mandar identificador. O que o Lucas confere, fora do repositório, é se o contrato do Gemini pago, da Vercel e da Meta cobre a transferência. Sem isso, a política pelo menos nomeia o operador e a finalidade, que é o mínimo do art. 9º e do art. 18, V e VII.

## O que vale a pena melhorar

Nada abaixo troca cor, fonte, card, depoimento ou o texto de venda. Financiamento continua "em até 60x" onde o site já diz isso; esta frente não mexe em parcela. A página de privacidade ganha frase, não layout novo: os blocos numerados continuam.

### P1. Redigir identificadores antes de qualquer modelo, e montar o lead no servidor

Prioridade alta. Ganho: a regra da loja (não mandar placa, CPF, telefone, chassi ou RENAVAM para IA) passa a valer no atendimento que o cliente usa, e a política deixa de prometer uma redação que só o Jev faz pela metade. Risco médio e localizado no chat: o modelo deixa de "ler" a placa para comentar o usado. A placa continua no formulário de `/vender`, que é o lugar da avaliação. O telefone do lead deixa de ser o que o modelo devolveu (hoje ele pode repetir ou inventar) e passa a ser o que a regex da loja já extrai.

O ponto único de corte é o começo de `runChatTurn`, antes de `readChatIntent` e de `generate`. Não editar `chat-http.ts` enquanto o #590 estiver aberto.

Não usar `redactPurchaseText` aqui. Ela também apaga nome e come contexto de preço que o Jev e o Gemini precisam para entender "até 60 mil" e "HB20 2020". A redação do chat é só documento e telefone.

Comportamento que o teste trava, com dado fictício:

- `ABC1D23`, `ABC-1234`, CPF `123.456.789-09`, chassi `9BWZZZ377VT004251`, RENAVAM rotulado e telefone `(27) 99999-0000` não aparecem na string que sai para o modelo;
- "HB20 2020, 45.000 km, em até 60x" permanece;
- o lead só nasce se `normalizeBrazilPhone` achar telefone na frase original e houver nome com pelo menos 3 letras na frase original;
- argumento `telefone` devolvido pelo modelo é ignorado.

Esboço, não o código definitivo:

```ts
const PLACA = /\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/gi;
const CPF = /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g;
const CHASSI = /\b[A-HJ-NPR-Z0-9]{17}\b/gi;
const FONE =
  /(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b\d{2})[\s.-]*9?\d{4}[\s.-]*\d{4}\b/g;

export function redactChatForModel(value: string): string {
  return value
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[e-mail]")
    .replace(PLACA, "[placa]")
    .replace(CPF, "[documento]")
    .replace(CHASSI, "[chassi]")
    .replace(FONE, "[telefone]")
    .replace(/\b(?:renavam|chassi|cpf|placa)\s*[:=]?\s*[\w.()/-]+/gi, "[documento]")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
```

O system prompt ganha uma linha fixa, sem o número: se `leadLocal.phone` existir, "o servidor já guardou o telefone; não peça de novo e não invente dígitos". A ferramenta `criar_lead` deixa de receber telefone. O servidor grava o telefone extraído da frase original.

No mesmo PR, os parágrafos 2 e 4 da política passam a dizer a verdade: o texto, já sem telefone, e-mail, placa, CPF, chassi e RENAVAM, vai ao Google (Gemini) para responder; a leitura de intenção vai à TypeSafe (Jev) com a mesma redação; nome e o assunto do carro podem seguir, porque sem isso não há atendimento. A data no topo da página muda no dia em que o texto mudar.

### P1. Não usar DeepSeek no chat público sem contrato que impeça treino

Prioridade alta, decisão do Lucas, pouco código. Ganho: o papo do cliente não entra em modelo cuja política admite treino com a entrada, no salto que a página nem menciona. Risco: se o Gemini 3.5 e o 2.5 caírem juntos, a resposta volta ao que o chat já faz sem rede (resposta local de estoque ou o convite de WhatsApp em `CHAT_FALLBACK_REPLY`). Não é modelo novo e não é serviço pago novo. É deixar de chamar o terceiro salto enquanto não houver o acordo escrito que a própria política da DeepSeek exige para não treinar.

Se a chave da OpenRouter não estiver em produção, o ganho é travar o código para ninguém ligar essa chave no chat do visitante sem o contrato. O admin de compra não usa esse módulo.

### P1. O pixel só sobe com "Aceitar"

Prioridade alta, condicionada ao Lucas por causa do ADR 0004. Ganho: "Só o essencial" e o silêncio passam a ser recusa de publicidade, que é a leitura do guia da ANPD para cookie de anúncio de terceiro. Risco de campanha: cai o PageView e o AddToCart de quem veio do anúncio e não aceitou. O evento de quem aceita não muda: mesmos `content_ids`, mesmo `content_type=vehicle`, mesma otimização em AddToCart.

```ts
export function shouldLoadMetaPixel(choice: ConsentChoice | null) {
  return choice === "accepted";
}
```

`rememberAdVisit` deixa de ligar o script. A origem do WhatsApp continua em `WhatsAppOrigin`, que já exige `hasMarketingConsent` e não manda telefone. Os testes de `consent.test.ts` que hoje exigem pixel com `essential` + `fbclid` invertem a expectativa. E2E de cookies ("já aceitos" / "só o essencial") precisa continuar verde, inclusive em visita com `fbclid` fictício: essencial não dispara `fbevents.js`.

A seção 8 perde a frase de que o pixel carrega na visita de anúncio mesmo com "só o essencial". Fica: o Pixel e o Google Analytics só entram com "Aceitar"; sem isso o anúncio não é medido nesta página, e o site funciona igual.

Não fazer este item no mesmo PR da redação da IA. São áreas diferentes (chat e `api/meta`) e o segundo espera o ok do Lucas.

### P1. Política honesta no que não depende de código novo

Prioridade alta, página só de texto, no bloco que já existe. Pode ir junto do P1 da IA nos parágrafos do assistente, para não publicar a promessa antes da redação. O resto pode ser o mesmo PR se continuar sendo só `privacidade/page.tsx` e o teste de cópia, porque é um tema: a página dizer o que o sistema faz.

Texto a acrescentar, em português claro, sem layout novo:

- avaliação também pode incluir placa, km e fotos do veículo, só para a avaliação pedida, visíveis no painel, sem ir para anúncio nem para IA;
- o assistente guarda o papo nesta aba (some ao fechar, no máximo 24 h) para a pessoa não recomeçar do zero; isso não vai para o Google Analytics nem para a Meta;
- o rascunho de `/vender` e do pedido fica nesta aba por até 24 h, com o que a pessoa digitou, inclusive telefone e placa se ela preencheu;
- operadores: hospedagem e telemetria técnica na Vercel (legítimo interesse, sem cookie de anúncio, estatística agregada); banco em São Paulo (Supabase); medição de visita e anúncio no Google Analytics e na Meta, só com aceite; mensagem de WhatsApp na Meta, porque a pessoa abre a conversa; assistente no Google e leitura na TypeSafe, com a redação do P1;
- financiamento não envia cadastro a banco pelo site; se a pessoa pedir, a conversa segue no WhatsApp;
- resposta ao pedido de acesso: confirmação simples na hora em que a loja vê a mensagem, e declaração completa em até 15 dias (art. 19);
- eliminação não alcança nota fiscal, contrato e dado que a lei manda guardar; lead de atendimento que não virou negócio pode ser apagado a pedido, pelo WhatsApp, como já é possível no painel;
- depoimento publicado tem autorização de quem falou e sai do ar se a pessoa pedir. A seção da home não é removida;
- enquanto o Lucas não definir o prazo, a página não diz que o dado "é eliminado depois" como se a rotina existisse. Diz que o contato fica enquanto o atendimento estiver aberto e, se houver negócio, pelo prazo legal, e que a pessoa pode pedir a exclusão do que não for obrigatório.

Risco baixo. O risco real é publicar a frase do assistente antes de a redação existir. Por isso o parágrafo do modelo sai no mesmo PR do código da redação.

### P2. Revogar a escolha na própria política, e datar o aceite

Prioridade média. Ganho: art. 8º, § 5º, sem CMP e sem mexer no banner que o #587 está alterando. Um link "Mudar escolha de cookies" na `/privacidade` apaga `garagem_consent` e recarrega. O `CookieConsent` já lê a chave ao montar; com a chave ausente, o aviso volta. Não é obrigatório editar `CookieConsent.tsx`.

Vencimento: 12 meses, contados do próximo aceite, não da instalação antiga. Quem já tem a string `accepted` sem data não é expirado no dia do deploy (isso reabriria o banner para a base inteira e chocaria a campanha sem necessidade). Na primeira leitura, a string antiga ganha a data de hoje; daqui a 12 meses o aviso volta. Doze meses não são um número da ANPD. São o prazo proporcional para não guardar a escolha para sempre, que o guia desaconselha quando a premissa muda, sem repetir o banner a cada visita. Se o Lucas preferir outro prazo, é uma constante.

```ts
const CONSENT_MAX_AGE_MS = 366 * 24 * 60 * 60 * 1000;

export function readStoredConsent(now = Date.now()): ConsentChoice | null {
  const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  if (raw === "accepted" || raw === "essential") {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, `${raw}:${now}`);
    return raw;
  }
  const [choice, stamp] = (raw ?? "").split(":");
  if ((choice !== "accepted" && choice !== "essential") || !/^\d+$/.test(stamp)) return null;
  if (now - Number(stamp) > CONSENT_MAX_AGE_MS) return null;
  return choice;
}
```

O script do `<head>` precisa da mesma regra, senão a primeira pintura e o React discordam. Risco baixo, fora o banner daqui a um ano.

### P2. Telemetria da Vercel sem query string

Prioridade média. Ganho: telefone ou texto de busca que tenha ido parar na URL não segue para o painel da Vercel. Risco baixo. Não se coloca Analytics e Speed Insights atrás do banner de anúncio: a base deles, se a documentação da Vercel se mantiver, é legítimo interesse de estatística própria, e escondê-los atrás do aceite mistura duas bases e corta a medição de desempenho de quem recusou o anúncio. O `beforeSend` devolve o evento sem `search`, e devolve `null` em `/admin`. O #608, se criar outro coletor de Web Vitals, usa a mesma função em vez de um segundo envio paralelo.

### P3. Nada além disso nesta frente

Uma frase na política sobre depoimento cabe no P1 de texto. Não há P3 de código que valha um PR só.

## O que não vale a pena, e por quê

- **CMP pago (Cookiebot, OneTrust, Iubenda ou equivalente).** Dois botões e uma página já informam. Serviço pago novo está fora. Um pacote a mais no banner da ficha compete com o WhatsApp, que o time já cuidou para não acontecer.
- **Banner de segundo nível, com GA separado da Meta.** O guia mostra esse desenho para quem tem várias categorias. Aqui são duas medições que o "Aceitar" liga juntas e o "Só o essencial" desliga juntas. Quase ninguém vai querer uma sem a outra, e o banner da ficha já tem lugar medido. O ganho jurídico restante está em fazer a recusa valer (P1 do pixel), não em mais um painel.
- **Google Consent Mode avançado, com ping sem cookie antes do aceite.** O modo avançado manda sinal ao Google mesmo negado, para modelagem. Isso é o oposto do que o site faz hoje de certo (não carregar o script). O Brasil não está no regime europeu que empurrou o Consent Mode v2. Não trocar o desenho atual por um ping "anônimo" que ainda sai do aparelho.
- **Carregar o GA4 no legítimo interesse.** O guia lista cookie analítico de medição entre os não necessários. O GA4 usa cookie e identifica retorno. A base que a página já declara (consentimento) está certa. Não afrouxar.
- **Log de consentimento no servidor, com IP.** Prova um pouco melhor e cria o dado que a loja não precisa guardar. O art. 6º, III, pede o mínimo. O registro no aparelho basta.
- **Portal do titular, exportação "os meus dados" e exclusão em um clique.** O #619 já recusou isso na tela de leads, pelo mesmo motivo: autenticar o titular por telefone, sem errar a pessoa, é um produto. O art. 18 se cumpre pelo WhatsApp. Vale um lembrete interno (procurar `LeadVenda` e `Customer` pelo telefone, não apagar venda), em `docs/`, não uma tela nova.
- **Job que apaga lead, cliente ou venda.** Sem o prazo do Lucas, apaga atendimento aberto ou prova fiscal. Cliente e contrato ficam pelo art. 16, I. O texto da política é que precisa parar de sugerir que a eliminação já é automática.
- **Tirar AddToCart e Lead de quem aceitou, ou o pixel inteiro.** Quebra a campanha (ADR 0004) sem ser necessário para a recusa funcionar.
- **Tirar depoimentos, ou a frase de financiamento.** Regra da loja. A autorização do depoimento já está escrita no admin.
- **Mascarar o telefone no chat para o visitante, ou impedir que ele digite a placa.** Ele pode informar o que quiser. O corte é na saída para o modelo, não na boca de quem fala. O lead e o formulário de avaliação continuam com o telefone e a placa, porque o atendimento humano precisa deles (art. 6º, III, é o mínimo para a finalidade, não a ausência do dado).
- **Aplicar `redactPurchaseText` no chat.** Apaga nome e estraga preço e modelo. A redação do chat é a lista curta acima.
- **Bloquear a Vercel Analytics atrás do banner.** Mistura estatística da hospedagem com anúncio e piora a leitura de desempenho de quem recusou o pixel, que é justamente quem o guia quer proteger sem tirar o serviço.
- **Reescrever o aviso de cookies** (texto longo, três botões, modal). O #587 já mexe no papel acessível desse bloco. Mais texto no banner da ficha empurra o WhatsApp. O detalhe fica na política, que o banner já aponta.
- **Nomear encarregado ou declarar dispensa** sem o Lucas confirmar o porte. Canal errado na página é informação falsa.
- **Assinar cláusulas-padrão dentro de um PR.** Isso é contrato com Google, Meta, Vercel e TypeSafe, não diff.

## Plano de implementação

Três PRs futuros, todos rascunho, nenhum com `[preview]` até o Lucas pedir a página no ar. Sem migração, sem `prisma db push`, sem variável nova, sem dependência, sem serviço pago.

Antes de cada um: `bash scripts/agentes-conflitos.sh` nos arquivos da lista. Se o #590 ainda editar `chat-http.ts`, o PR da IA não toca nele. Se o #587 ainda editar `CookieConsent.tsx`, o PR dos cookies não toca nele (a revogação é na página de privacidade). Se o #593 ainda não tiver entrado, não reabrir o `searchString`.

### PR A. Chat: redação e política do assistente

Área: `chat`. Arquivos previstos:

- `src/lib/chat-redact.ts` e `src/lib/chat-redact.test.ts` (novos);
- `src/lib/chat-turn.ts` (aplicar a redação antes do Jev e do Gemini; lead com telefone local);
- `src/lib/chat-gemini.ts` (a ferramenta `criar_lead` sem campo telefone; o histórico já chega limpo);
- `src/lib/chat-openrouter.ts` só se o Lucas confirmar que o fallback DeepSeek sai: não chamar a rede no chat público;
- `src/app/(site)/privacidade/page.tsx` nos parágrafos do assistente e na data;
- testes de turno que hoje esperam o modelo receber o telefone (`chat-gemini.test.ts`, `chat-lead.test.ts`) atualizados para a frase mascarada e o telefone só no registro do lead.

Como validar: `npm test`, `npm run lint`, `npx tsc --noEmit`. E2E de chat só se o fluxo de "deixa o telefone" já existir; o teste de unidade da redação não precisa de banco. Sem foto de produção. Sem chave real no teste: o mock de `fetch` já usado no chat basta.

### PR B. Pixel só com aceite

Área: `api/meta`. Só depois do ok do Lucas, por causa do ADR 0004. Arquivos previstos:

- `src/lib/consent.ts` e `src/lib/consent.test.ts`;
- `src/components/MarketingScripts.tsx` (deixa de passar a visita de anúncio como motivo);
- `src/app/(site)/privacidade/page.tsx`, seção 8, a frase da exceção;
- e2e que abre o pixel com `fbclid` e "só o essencial", se houver; o caso novo é o script ausente.

Não remover `trackAddToCart` nem `trackLead`. Não editar o feed CSV.

Como validar: os testes de consentimento, mais um teste que importa o HTML do banner e garante os dois botões. Build se a página pública entrar no pacote. Se o build local falhar só por `DATABASE_URL`, o CI decide.

### PR C. Texto restante da política, revogação e query da Vercel

Área: `seo` (página institucional). Pode juntar os três porque é um tema só, a declaração pública e a telemetria que ela descreve:

- `privacidade/page.tsx`: placa e fotos, rascunho, papo na aba, operadores, 15 dias, eliminação que não é automática, depoimento, financiamento sem repasse automático, base da Vercel;
- componente mínimo na própria página para "Mudar escolha de cookies" (apaga a chave e recarrega);
- `consent.ts`: data no valor, se o PR B ainda não tiver mexido no leitor; se já tiver, este PR só acrescenta o vencimento;
- `DeferredMarketing.tsx`: `beforeSend` sem query e sem `/admin`.

Não juntar o PR C com o PR B se o Lucas ainda não tiver autorizado o pixel. O texto da seção 8 tem de descrever o comportamento que está em produção no momento do merge. Publicar "o pixel só entra com aceite" antes do código é o mesmo erro de hoje, invertido.

Como validar: teste de unidade do leitor de consentimento (string antiga ganha data e não expira no mesmo dia; string com 13 meses expira) e do `beforeSend` (URL com `?telefone=` sai sem query). Lint e `tsc`. A página é texto estático: conferir no teste que as frases novas existem e que "Sua Garagem" não foi introduzida. E2E leve de cookies, se o PR B não tiver coberto o reload da escolha.

## Fontes

- Lei nº 13.709/2018, arts. 5º, I e II, 6º, 7º, 8º, § 5º, 9º, 15, 16, 18, 19, 33, 37, 41 e 46. <https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm>
- ANPD. Guia orientativo "Cookies e proteção de dados pessoais" (leitura da lei, não regulamento): consentimento livre, informado e inequívoco; recusa real; revogação fácil; publicidade de terceiro em geral fora do legítimo interesse; cookie analítico como não necessário; estatística própria não compartilhada como exemplo em que o legítimo interesse pode caber; o que evitar no banner (botão único, pré-seleção, consentimento tácito). <https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf>
- ANPD. Resolução CD/ANPD nº 2, de 27 de janeiro de 2022 (agente de pequeno porte e canal com o titular no lugar do encarregado, quando o enquadramento se aplica). <https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022>
- ANPD. Resolução CD/ANPD nº 19, de 23 de agosto de 2024 (transferência internacional e cláusulas-padrão; prazo de adequação de 12 meses, encerrado em 23/08/2025). <https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024>
- Google. Gemini API Additional Terms of Service, efetivos em 23/03/2026: cota não paga pode ser usada para melhorar produto e lida por revisor; serviço pago não é usado para melhorar produto, fica em log de abuso e pode ser armazenado em qualquer país com instalação da Google. <https://aistudio.google.com/docs/terms>
- OpenRouter. Privacy Policy: o input é transmitido ao provedor do modelo, que pode reter e usar o material pelas regras dele. <https://openrouter.ai/privacy>
- DeepSeek. Política da plataforma aberta, seções 6 e 7: a API não exige dado pessoal no input; sem acordo escrito em contrário, entrada e saída podem ser usadas para treino depois de desidentificação. <https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-privacy-policy.html>
- Vercel. Web Analytics Privacy and Compliance, e Speed Insights Privacy and Compliance: sem cookie de terceiro, hash do pedido descartado em cerca de 24 h, ponto não amarrado a pessoa ou IP. `beforeSend` para tirar query e para não enviar um evento. <https://vercel.com/docs/analytics/privacy-policy> · <https://vercel.com/docs/speed-insights/privacy-policy> · <https://vercel.com/docs/analytics/redacting-sensitive-data>
- ADR interno 0004: AddToCart e Lead no WhatsApp da ficha permanecem; não se removem por LGPD sem substituto combinado. `docs/decisions/0004-meta-addtocart-whatsapp.md`

Não usei blog de CMP nem "checklist LGPD de 12 itens" de fornecedor. O guia da ANPD e a lei bastam para o que esta loja precisa decidir.
