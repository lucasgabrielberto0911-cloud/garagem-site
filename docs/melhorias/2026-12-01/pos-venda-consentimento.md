# Automações de pós-venda com consentimento

Data da pesquisa: 1–2 de dezembro de 2026.  
Escopo: **somente pesquisa**. Este arquivo não muda o DNA do site (visual, textos, layout, fluxos públicos). **Não implementa código.**  
Área: `admin` (vendas, agenda, clientes). Não duplica os PRs #577 e #582–#624: nenhum deles cobre consentimento granular de pós-venda, indicação ou aniversário da compra.

Marca nas mensagens: **Garagem**. O domínio `suagaragem.net` e o Instagram `@suagaragem1` são canais, não o nome da marca nas artes.

---

## Resumo executivo

A loja **já tem** um pós-venda de qualidade: ao registrar uma venda **com cliente**, o painel cria quatro tarefas na Agenda (entrega, satisfação/Google em 7 dias, documentação em 30 dias, revisão em 180 dias). O vendedor abre o WhatsApp com texto pronto e marca a tarefa como concluída. **Não há disparo automático.** Isso está alinhado com `docs/areas/admin-leads.md` (“sem disparo automático”) e com a política atual do WhatsApp (opt-in + qualidade).

O que **falta** para crescer sem piorar a LGPD:

1. **Prova de consentimento** (finalidade, texto, data, canal) para o que **não** é execução de contrato.
2. **Lista de supressão / opt-out** que o vendedor consulte antes de abrir a mensagem.
3. Ciclos que o produto **ainda não tem**: **indicação** e **aniversário da compra**.
4. Pedido de avaliação no Google **sem incentivo**, sem filtrar só cliente “feliz”, com link oficial — o texto de D+7 já pede avaliação, mas mistura satisfação (utilidade) com marketing.

**Não vale** nesta frente: Cloud API / disparo em massa, SMS pago, plataformas de review incentivado, publicar depoimento no site sem autorização, mandar CPF/placa/telefone/chassi/RENAVAM para IA, enviar o texto da conversa para Meta ou GA4, ou mudar a home/ficha.

Prioridade imediata de implementação futura (quando o Lucas autorizar um PR de código): **P1 consentimento + opt-out no cadastro da venda**, ainda **com envio humano**. Indicação e aniversário só depois disso.

---

## 1. O que já é válido no código

| Peça | Onde | Por que está certo |
| --- | --- | --- |
| Tarefas idempotentes na venda | `src/lib/after-sale.ts`, `scheduleAfterSale` nas actions de `vendas` e na API `vehicles/[id]/sell` | Cria as quatro tarefas na mesma transação; venda sem cliente **não** gera tarefa; edição reagenda só pendentes; exclusão da venda remove as tarefas (`onDelete: Cascade` em `AfterSaleTask`). |
| Calendário e textos | `AFTER_SALE` e `afterSaleMessage` em `src/lib/admin-commercial.ts` | Entrega D+0, satisfação/Google D+7, documentação D+30, revisão D+180. Marca **Garagem**, **sem preço** (veículo vendido). Link do Google só se `googleProfileUrl` for `https://`. |
| Agenda humana | `src/app/admin/agenda/page.tsx` | Botão “Abrir mensagem no WhatsApp” (`wa.me`) + “Marcar tarefa concluída”. Paginação, busca e contadores já auditados (pesquisa `docs/pesquisas/2026-11-01-admin-seguranca-dados.md`). |
| Google no site | `SiteSettings.googleRating`, `googleReviewCount`, `googleProfileUrl`; `src/lib/google-reviews.ts`; badge público | Nota e URL vêm do admin. Badge some se faltar dado. Não há raspagem de avaliações (bom: sem egress, sem API paga). |
| Depoimentos | `Testimonial`, `/admin/depoimentos`, home | Cadastro **humano** com aviso: “Cadastre somente relatos reais, **autorizados** pelo cliente.” A home **não** deve perder esse bloco. |
| Consentimento de **pedido** | `src/lib/wanted-lead.ts` (art. 7º, I) | Checkbox obrigatório para aviso de modelo desejado. Precedente de opt-in específico — **não** cobre o comprador pós-venda. |
| Política pública | `/privacidade` | Cita consentimento, contrato, obrigação legal e legítimo interesse; direitos do titular; cookies de medição. **Não descreve** o ciclo de pós-venda do admin. |
| Redação / IA | `src/lib/admin-ai/redact.ts`, regras do chat | Placa, CPF, telefone, chassi e RENAVAM não vão para modelo. Mensagens de pós-venda **não** passam por IA hoje (correto). |
| Eventos Meta/GA4 | Pixel só com consentimento de cookies; funil sem telefone | Texto digitado em formulário **não** deve ir para pixel (PR #593 na mesma onda). Pós-venda no admin **não** dispara pixel — manter assim. |
| Cron | Só `src/app/api/cron/reservas` | Hobby: um cron diário para reservas. Pós-venda **não** depende de cron, porque o envio é humano. |

Evidências de teste já existentes:

- `src/lib/admin-commercial.test.ts`: textos com Garagem, sem `R$`, link omitido se ausente.
- `e2e/admin-comercial.spec.ts`: quatro tarefas, `scheduleAfterSale` idempotente.
- `e2e/admin-vendas-recuperacao.spec.ts`: venda recuperada traz `afterSaleTasks` com comprimento 4.

Pesquisa irmã que **não** substitui este relatório: `docs/pesquisas/2026-10-19-admin-comercial.md` (descreve o desenho original: “não há envio automático”).

---

## 2. Lacunas (o que o código ainda não faz)

| Lacuna | Impacto | Detalhe |
| --- | --- | --- |
| `Customer` sem finalidades de comunicação | Alto | Schema (`prisma/schema.prisma`, model `Customer`) tem nome, CPF, RG, telefone, e-mail, endereço, notas. **Não** há `marketingConsentAt`, versão do texto aceito, canal, nem opt-out. |
| Tarefa sem checagem de finalidade | Alto | `AfterSaleTask` é `{ saleId, kind, dueAt, completedAt }`. A Agenda monta `wa.me` para **qualquer** cliente com telefone, inclusive D+7 com pedido de Google. |
| Satisfação misturada com Google | Médio | `kind: "satisfacao"` pergunta se está tudo certo **e** pede avaliação. Na LGPD e na política do WhatsApp, utilidade e marketing devem ser **separáveis**. Um titular pode querer o lembrete de revisão e recusar o pedido de review. |
| Indicação inexistente | Médio | Não há `kind`, texto, prazo nem fluxo de compartilhamento. Risco clássico: pedir a lista de amigos (tratamento de **terceiros** sem base legal). |
| Aniversário da compra inexistente | Médio | Não há tarefa em D+365. Sem consentimento, vira telemarketing ativo. |
| Opt-out sem registro | Alto | Se o cliente responder “não quero mais”, o vendedor só pode anotar em `notes`. A próxima tarefa **volta a oferecer** o `wa.me`. |
| Política de privacidade desatualizada para este uso | Médio | `/privacidade` fala de formulários públicos e cookies, não de WhatsApp de pós-venda, Google, indicação ou aniversário. |
| Prova do art. 8º, § 2º | Alto | “Cabe ao controlador o ônus da prova.” Hoje não há log imutável do texto exibido no momento do aceite. |
| Teste de balanceamento (ANPD) | Médio | Se alguém quiser usar **legítimo interesse** para D+7/D+365, o guia da ANPD (fev/2024) exige teste em três fases **por finalidade**, guardado. Não existe esse documento operacional. |
| Link Google genérico | Baixo | `googleProfileUrl` pode ser Maps (`?cid=`) em vez do link oficial **escrever avaliação**. O pedido funciona, mas rende menos e o cliente pode se perder no perfil. |

O que **não** é lacuna: falta de Cloud API, falta de e-mail transacional para o cliente, falta de NPS automático. Isso seria serviço pago e/ou spam — fora desta frente.

---

## 3. O que vale melhorar (com prioridade, ganho e risco)

Escala: P1 urgente de qualidade jurídica/operacional; P2 ganho comercial com risco controlado; P3 polimento.

### P1 — Consentimento granular na venda + lista de supressão

- **Ganho:** prova LGPD; o vendedor para de mandar o que o cliente recusou; textos de D+7/revisão continuam úteis.
- **Risco:** baixo se for **opt-in desmarcado**, cláusula destacada, e a recusa **não** bloquear a compra (consentimento livre, art. 8º, § 3º).
- **Onde:** admin de venda / cliente; **não** na ficha pública.
- **Não fazer:** um único “aceito tudo”; caixa pré-marcada; amarrar o contrato ao marketing.

Finalidades recomendadas (cada uma com checkbox próprio):

1. `posvenda_utilidade` — entrega, documentação, revisão, garantia. Base **preferencial:** execução de contrato (art. 7º, V). Ainda assim, registrar ciência e canal.
2. `avaliacao_google` — pedido de avaliação **honesta**, sem incentivo. Base: **consentimento** (art. 7º, I). Não usar “só se estiver satisfeito”.
3. `depoimento_site` — autorização para publicar nome, cidade, texto e foto na home/`/vendidos`. **Independente** do Google. Sem isso, o depoimento continua só no cadastro manual atual.
4. `indicacao` — convite para o **próprio** cliente indicar (ele encaminha o link). Não autoriza cadastrar telefone de terceiro.
5. `aniversario_compra` — uma mensagem por ano da data da venda, sem parcela, sem preço do carro vendido, sem oferta agressiva.

### P1 — Separar “está tudo certo?” do pedido Google

- **Ganho:** utilidade continua mesmo quem recusou review; qualidade da conversa sobe (menos bloqueio no WhatsApp).
- **Risco:** duas tarefas no D+7 se mal desenhado. Melhor: **uma** tarefa com dois botões (`wa.me` utilidade / `wa.me` Google), o segundo só se houver consentimento `avaliacao_google`.

### P2 — Indicação pelo cliente (não pela loja)

- **Ganho:** estoque novo com custo zero de mídia, alinhado ao Instagram `@suagaragem1`.
- **Risco:** alto se a loja pedir “me passa o WhatsApp do seu cunhado”. Tratamento de dado de quem **não** consentiu (art. 7º; art. 8º, § 5º do compartilhamento).
- **Desenho de qualidade:** mensagem só para o comprador, com um link canônico (`https://www.suagaragem.net/estoque` ou WhatsApp da loja **sem** UTM de texto livre no pixel). O cliente encaminha. Código de indicação **opcional** no admin (não no card público) só para o vendedor anotar “veio do João”, sem ranking público e sem prêmio que distorça review no Google.

### P2 — Aniversário da compra (D+365, uma vez ao ano)

- **Ganho:** recontato humano, troca, indicação.
- **Risco:** vira spam se automático, se citar valor da parcela, se oferecer “financiamento em Nx” com valor, ou se misturar ouro/dourado na arte. Regras fixas: vermelho da marca, financiamento só **“em até 60x”** sem valor de parcela, vendido **sem preço**.
- **Base legal:** consentimento específico `aniversario_compra`. Legítimo interesse só com teste ANPD **e** opt-out imediato — nesta loja, consentimento é mais seguro.

### P2 — Link oficial de escrever avaliação + QR na entrega

- **Ganho:** menos atrito no D+7; Google recomenda link/QR em recibo e no fim do chat.
- **Risco:** incentivo (“vale-brinde se avaliar”) = violação grave do Google Business Profile (reviews somem, perfil restrito). Pedir **só** 5 estrelas ou “não poste se for negativo” também é proibido.
- **Qualidade:** mesmo texto para todos os compradores que consentiram; responder avaliações no perfil (já possível fora do site); **não** importar review do Google para a home automaticamente.

### P3 — Atualizar `/privacidade` e o contrato/recibo

- **Ganho:** transparência (art. 6º, VI; art. 9º).
- **Risco:** texto novo “Sua Garagem” — **proibido** como ocorrência visível nova; usar **Garagem**. Mudança de política é PR próprio, combinado.

### P3 — Auditoria de envio (quem abriu o `wa.me`, quando)

- **Ganho:** ônus da prova + treino da equipe.
- **Risco:** não logar o telefone em texto aberto (seguir o padrão de auditoria de clientes: sem copiar contato para o log). Guardar `customerId`, `taskId`, `kind`, `adminId`, timestamp.

---

## 4. O que **não** vale melhorar (e por quê)

| Ideia | Por que recusar |
| --- | --- |
| Disparo automático via WhatsApp Cloud API / Z-API / disparo em massa | Serviço **pago** novo; Hobby + cota; política do WhatsApp (janela de 24 h, templates MARKETING cobrados, quality rating). A regra da área de leads **proíbe** spam automático. Qualidade do atendimento da Garagem é conversa humana. |
| E-mail em massa (Resend já existe só para **avisar a loja** de lead) | `RESEND_*` não é canal para o cliente. Ampliar para aniversário seria finalidade nova + custo + outro opt-in. |
| Plataformas de review com “gorjeta”, sorteio ou desconto | Google: incentivo é conteúdo falso/enganoso. [Help: Fake engagement / incentivos](https://support.google.com/contributionpolicy/answer/7400114). |
| Pedir review só para cliente satisfeito (filtro NPS → Google) | Google **proíbe** solicitar seletivamente reviews positivas. |
| Publicar no site o texto que o cliente mandou no WhatsApp, sem checkbox `depoimento_site` | Depoimento é dado pessoal + imagem. Home já tem fluxo autorizado. **Não tirar os depoimentos**; também não automatizar a publicação. |
| Bot de IA redigindo ou classificando o pós-venda com ficha completa | LGPD: não enviar placa, CPF, telefone, chassi, RENAVAM para IA. Texto de template **fixo** já existe e é testado. |
| Evento Meta/GA4 “ReviewRequested” com nome/telefone | Pixel não recebe texto de formulário nem dado de cliente. Conversão de review **não** precisa de CAPI. |
| Widget que baixa avaliações do Google/Maps | Egress, API, possível ToS. O badge estático do admin basta. |
| Mudar ficha, home, “Encontre seu próximo seminovo”, galeria, 404 | Fora do escopo. DNA do site permanece. |
| Cron a cada minuto para “não esquecer” D+7 | Vercel Hobby; o vendedor já vê a Agenda. No máximo, no futuro, **lembrete interno** no cron **já existente** de reservas (não criar serviço). |
| Programa de indicação com prêmio em dinheiro vinculado a nota no Google | Cruza duas proibições (incentivo de review + possível publicidade irregular). |
| Lista comprada, grupo de WhatsApp, extração de contatos | Art. 7º, § 5º; Migalhas e prática ANPD: origem ilegítima. |
| Pré-marcar consentimento no contrato de compra | Consentimento viciado (art. 8º, §§ 1º e 3º); cláusula precisa ser **destacada** e recusável. |

---

## 5. Bases legais por mensagem (mapa operacional)

Isto **não** é parecer jurídico. É o recorte que o código deve respeitar, com fontes oficiais. O responsável da loja confirma com assessoria antes de publicar política.

| Mensagem | Expectativa do titular | Base mais segura | Categoria WhatsApp (se um dia houver API) |
| --- | --- | --- | --- |
| Entrega (D+0) | “O carro saiu / obrigado” | Art. 7º, V (contrato) | Utility |
| Documentação (D+30) | Transferência, contrato, quitação | Art. 7º, V | Utility |
| Revisão (D+180) | Lembrete de manutenção do **veículo que ele comprou** | Art. 7º, V (pós-contratual razoável) **ou** consentimento se o texto virar oferta de serviço pago da loja | Utility se só lembrar o manual; Marketing se vender revisão |
| “Está tudo certo?” (D+7) | Continuidade do atendimento | Art. 7º, V | Utility |
| Pedido de avaliação Google | Publicidade da loja | Art. 7º, I consentimento | Marketing |
| Depoimento no site | Publicação | Art. 7º, I + (imagem) cuidado com direito de imagem | — |
| Indicação | Marketing | Art. 7º, I do **comprador**; o indicado só é tratado quando **ele** falar com a loja | Marketing |
| Aniversário da compra | Recontato comercial | Art. 7º, I | Marketing |
| Oferta de outro carro para quem não comprou | Telemarketing | Consentimento; IDEC trata telemarketing ativo como consentimento prévio | Marketing |

Legítimo interesse (art. 7º, IX + art. 10): o guia da ANPD (2/2/2024) exige teste **finalidade → necessidade → balanceamento/salvaguardas**, registro (art. 37) e oposição fácil (art. 18, § 2º). Serve, no máximo, para utilidade a cliente recente. **Não** use como desculpa para aniversário, indicação ou Google.

CDC art. 6º, IV: proteção contra método comercial coercitivo. Insistir depois do “não” é o anti-padrão.

---

## 6. Regras do Google e do WhatsApp (qualidade, não atalho)

**Google Business Profile / Maps UGC**

- Pode: lembrar o cliente de avaliar; link ou QR oficiais; responder no perfil; valorizar review honesta (inclusive negativa).
- Não pode: pagar, descontar, dar brinde, pedir para apagar nota baixa, pressionar no pátio, ditar o texto, pedir quantidade de reviews à equipe, filtrar só quem gostou.
- Sanção: reviews removidas, perfil sem notas por um período, aviso ao consumidor.  
  Fontes: [Tips to get more reviews](https://support.google.com/business/answer/3474122), [Create a Google link or QR code](https://support.google.com/business/answer/16816815), [Prohibited content](https://support.google.com/contributionpolicy/answer/7400114), [Restrictions](https://support.google.com/business/answer/14114287).

**WhatsApp Business Messaging Policy** (atualização nov/2024; página da policy set/2026)

- Precisa de número fornecido pelo titular **e** opt-in para mensagens seguintes.
- Opt-in pode não ser “específico do WhatsApp” na policy da Meta, **mas a LGPD brasileira continua exigindo finalidade determinada**. Na prática da Garagem: checkbox **por finalidade**, nome da loja **Garagem**, canal WhatsApp explícito.
- Respeitar opt-out em qualquer canal (WhatsApp, telefone, presencial).
- Marketing fora da janela de 24 h só com template aprovado — irrelevante enquanto o envio for `wa.me` manual; vira problema no dia em que alguém ligar Cloud API.  
  Fontes: [Get opt-in](https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in/), [Business Policy](https://www.whatsapp.com/legal/business-policy), [Send messages / CSW](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages).

---

## 7. Plano de implementação (quando houver PR de código — não é este)

Ordem obrigatória. Um PR por tema. Sem `prisma db push` em produção; migration só em `supabase/migrations` + rollback, aplicada pelo responsável.

### Etapa 0 — Decisão humana (sem código)

1. Assessor jurídico valida o mapa da seção 5.
2. Lucas confirma: continua **envio humano** (recomendado).
3. Texto dos checkboxes e das mensagens em português, marca Garagem, sem preço, sem parcela, financiamento só “em até 60x” se um dia entrar oferta — **no aniversário, preferir não falar de financiamento**.
4. Conferir `googleProfileUrl` no admin (HTTPS). Gerar o link “Get more reviews” no computador (QR não gera no celular, segundo o Help do Google).

### Etapa 1 — Modelo de consentimento (P1)

Eventos, não um booleano solto. Exemplo ilustrativo (**não aplicar neste PR**):

```ts
// Esboço — implementação futura em src/lib/after-sale-consent.ts
export const AFTER_SALE_PURPOSES = [
  "posvenda_utilidade",
  "avaliacao_google",
  "depoimento_site",
  "indicacao",
  "aniversario_compra",
] as const;

export type AfterSalePurpose = (typeof AFTER_SALE_PURPOSES)[number];

export type ConsentEvent = {
  customerId: string;
  purpose: AfterSalePurpose;
  granted: boolean; // false = recusa ou revogação
  channel: "venda_admin" | "whatsapp_resposta" | "presencial";
  textVersion: string; // hash ou id da cópia exibida
  at: Date;
  adminId?: string; // quem registrou; sem telefone no log
};

export function canMessage(events: ConsentEvent[], purpose: AfterSalePurpose): boolean {
  const last = [...events].reverse().find((e) => e.purpose === purpose);
  if (purpose === "posvenda_utilidade") {
    // Contrato cobre; recusa explícita ainda vence (art. 18)
    return last?.granted !== false;
  }
  return last?.granted === true;
}
```

Schema futuro (ideia): tabela `CustomerConsent` com `@@unique([customerId, purpose, at])` ou último estado materializado + histórico. RLS sem política pública. Auditoria **sem** CPF/telefone no JSON.

Na UI da venda (`SaleFlow` / `CommercialPanel`): checkboxes **desmarcados**, texto ao lado, link para `/privacidade`. Recusar marketing **não** impede gravar a venda.

`scheduleAfterSale` só cria `satisfacao_google`, `indicacao`, `aniversario` se `canMessage`. Utilidade continua.

Testes unitários obrigatórios: recusa vence aceite antigo; ausência de evento ≠ aceite para marketing; venda sem cliente continua sem tarefas.

### Etapa 2 — Agenda: opt-out e dois botões no D+7 (P1)

- Botão “Registrar que o cliente pediu para não receber” (finalidade ou todas).
- Se `canMessage` for falso, **não** renderizar o `wa.me` daquela finalidade; mostrar “cliente optou por não receber este aviso”.
- Completar tarefa sem envio deve ser possível (cliente recusou, número inválido, já avaliou).
- Mensagem Google **sem** “se puder deixa 5 estrelas”; **sem** brinde.

Esboço de texto (qualidade > atalho):

```text
Oi, {nome}! Tudo certo com o {marca} {modelo}? Se precisar de qualquer coisa, estou neste WhatsApp. — Garagem
```

```text
Oi, {nome}! Se quiser contar como foi comprar na Garagem, a avaliação no Google ajuda quem está pesquisando: {linkOficialEscreverAvaliacao}
Pode falar o que achar justo. Se preferir não receber este tipo de recado, responda NÃO. — Garagem
```

Link preferencial: o gerado em “Get more reviews” (Place ID / `writereview`), não um `cid` genérico, **desde que** o admin já tenha a URL HTTPS.

### Etapa 3 — Revisão D+180 (já existe; só endurecer)

Manter o texto atual (óleo, filtros, pneus, freios, fluidos, **manual como referência**). Não vender pacote pago. Não citar parcela. Se no futuro a loja oferecer revisão na casa: aí vira marketing e exige o purpose correspondente.

### Etapa 4 — Indicação (P2, PR separado)

Nova `kind: "indicacao"` em D+14 (depois da satisfação, antes da documentação). Só com consentimento.

```text
Oi, {nome}! Se alguém da família ou dos amigos estiver procurando seminovo em Linhares e região, você pode encaminhar o estoque: https://www.suagaragem.net/estoque
Ou o WhatsApp da loja. Não precisamos do número da pessoa — ela fala com a gente quando quiser. — Garagem
```

**Proibido:** formulário “cadastre 3 amigos”. O indicado, ao chegar, é lead novo com as regras já existentes (sem texto de formulário no pixel).

### Etapa 5 — Aniversário (P2, PR separado)

`kind: "aniversario"` com `dueAt = saleDate + 365 dias`. Recorrência: **não** criar em loop infinito no `createMany` atual (`@@unique([saleId, kind])` impede dois aniversários). Qualidade: ao concluir, o admin pode **reagendar +365** se o consentimento continuar válido — isso é um PR consciente, não um `while (true)` no cron.

Texto sem preço, sem parcela, sem “Sua Garagem”:

```text
Oi, {nome}! Faz um ano que o {marca} {modelo} foi para a sua garagem. Se quiser revisão, troca ou só um oi, estamos neste WhatsApp. — Garagem
```

### Etapa 6 — Depoimento (já existe; não automatizar)

No D+7, se houver `depoimento_site`, o vendedor pode **perguntar** se o cliente autoriza um texto na home. A publicação continua em `/admin/depoimentos`, com foto só se autorizada. **Não remover** o bloco da home.

### Etapa 7 — Privacidade e contrato (P3, PR próprio)

Atualizar `/privacidade` (data, finalidades de WhatsApp pós-venda, Google, indicação, direitos, revogação pelo próprio WhatsApp). Sem ocorrência nova de “Sua Garagem”. Cláusula destacada no contrato/recibo **só** para as finalidades de marketing, copiando o mesmo `textVersion`.

### Etapa 8 — O que o código de exemplo **não** deve fazer

```ts
// NÃO: disparo noturno
// await whatsappCloud.sendTemplate({ to: customer.phone, name: "aniversario" });

// NÃO: filtrar review
// if (nps >= 9) tasks.push("google");

// NÃO: IA
// await complete("posvenda", { cpf, placa, chat });

// NÃO: pixel
// fbq("trackCustom", "GoogleReviewAsk", { phone });
```

### Testes quando (e se) houver PR de código

- Unit: `canMessage`, textos sem `R$` / sem “Sua Garagem” / sem valor de parcela / com “em até 60x” só se a oferta existir e for institucional.
- Unit: `scheduleAfterSale` não cria marketing sem evento `granted: true`.
- E2E admin: checkboxes desmarcados; recusa esconde `wa.me` Google; utilidade permanece; depoimentos da home intactos.
- E2E: não chamar APIs externas; Playwright com notificações desligadas (já é regra se `RESEND_*` estiver setado).
- `npm test`, `npm run lint`, `tsc`. Build: CI. Sem comandos no banco de produção.

---

## 8. Fontes

**Lei e autoridade**

- [Lei 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) — arts. 6º, 7º, 8º, 9º, 10, 18, 37.
- [CDC](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm) — art. 6º, IV.
- [ANPD, Guia de legítimo interesse (02/02/2024)](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-lanca-guia-orientativo-sobre-legitimo-interesse) e [PDF](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_legitimo_interesse.pdf).
- [IDEC, nota técnica telemarketing abusivo (2023)](https://idec.org.br/sites/default/files/nota_tecnica_telemarketingabusivo_idec_2023.pdf) — telemarketing ativo e consentimento.

**Google**

- [Tips to get more reviews](https://support.google.com/business/answer/3474122)
- [Create a Google link or QR code](https://support.google.com/business/answer/16816815)
- [Maps UGC: prohibited content / incentivos](https://support.google.com/contributionpolicy/answer/7400114)
- [Business Profile restrictions](https://support.google.com/business/answer/14114287)

**WhatsApp / Meta**

- [Getting opt-in (nov/2024+)](https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in/)
- [WhatsApp Business Messaging Policy](https://www.whatsapp.com/legal/business-policy)
- [Cloud API: send messages, janela de 24 h, qualidade](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages)
- [Pricing / categorias Marketing vs Utility (jul/2025)](https://developers.facebook.com/docs/whatsapp/pricing/)

**Doutrina prática (contexto, não substitui a lei)**

- [Castro e Paranhos — WhatsApp marketing e LGPD](https://castroeparanhos.com.br/artigos/whatsapp-marketing-e-lgpd-disparo-em-massa-e-opt-out/)
- [Migalhas — Vendas por WhatsApp e LGPD](https://www.migalhas.com.br/depeso/411038/vendas-por-whatsapp-no-contexto-da-lgpd)

**Deste repositório**

- `src/lib/after-sale.ts`, `src/lib/admin-commercial.ts` (`AFTER_SALE`, `afterSaleMessage`)
- `src/app/admin/agenda/page.tsx`
- `docs/areas/admin-vendas.md`, `docs/areas/admin-leads.md`
- `docs/pesquisas/2026-10-19-admin-comercial.md`
- `src/app/(site)/privacidade/page.tsx`
- `src/lib/wanted-lead.ts` (precedente de checkbox art. 7º, I)
- `AGENTS.md` (marca, vendido sem preço, LGPD/IA, sem serviço pago novo, sem pixel de texto)

PRs abertos conferidos para não duplicar: #577 (painel WPF leitura), #582–#595 (performance/ficha/estoque/leads pixel), #596–#624 (pesquisas paralelas em `docs/melhorias/2026-12-01/`). Este arquivo é **só** `pos-venda-consentimento.md`.

---

## 9. Critério de pronto (definição de qualidade)

Um PR de código futuro só está pronto se:

1. Recusar marketing **não** impede fechar a venda.
2. Opt-out em um canal vale para a Agenda inteira naquela finalidade.
3. Google: mesmo convite para quem consentiu; zero incentivo; zero filtro NPS.
4. Indicação não grava telefone de terceiro.
5. Aniversário no máximo uma mensagem por ano, texto sem preço/parcela.
6. Depoimentos da home permanecem; publicação continua manual e autorizada.
7. Nenhuma chave nova paga; nenhum cron de disparo ao cliente; nenhum dado de documento na IA; nenhum texto de conversa no pixel.
8. `npm test`, lint e tsc verdes; e2e da agenda e da home (depoimentos) passam.

Até lá, o fluxo atual (Agenda + `wa.me` + quatro tarefas) **já é o desenho certo**. A melhoria real é **provar consentimento e não mandar o que não foi pedido** — não “automatizar mais”.
