# Processo de financiamento: parceiros, documentação, simulação, aprovação e “em até 60x”

Pesquisa somente. Nenhum código do site foi alterado. Marca nas artes e no site: **Garagem**. Domínio: suagaragem.net. Instagram: @suagaragem1.

Escopo: o **processo** que o comprador entende (parceiros bancários, documentos, simulação, tempo de resposta, comunicação “em até 60x” sem valor de parcela). Não cobre layout da ficha, faixa de confiança, formulários de lead nem pixel — esses temas já têm PRs próprios.

Não é parecer jurídico. Antes de mudar texto que fale de crédito, o responsável da loja confirma as afirmações (prazo de resposta, “sem entrada”, bancos realmente parceiros).

---

## 1. O que já é válido

O site já trata financiamento como **serviço intermediado**, não como produto da loja com taxa própria. Isso está alinhado com o CDC (oferta de crédito exige CET, agente e totais **quando há oferta de parcela**) e com a decisão da Garagem de **não mostrar valor de parcela** em lugar nenhum.

### 1.1 Página `/financiamento`

Arquivo: `src/app/(site)/financiamento/page.tsx`. ISR `revalidate = 3600`. Sem `"use client"`. Canonical, breadcrumb JSON-LD e FAQ JSON-LD. Sitemap em `src/app/sitemap.ts`. Rodapé e `SERVICES` apontam para a rota (`src/lib/site.ts`).

Já entrega, com qualidade:

- Frase permitida **“em até 60x”** + **cartão em até 18x** + **usado na troca**, sempre com **análise de crédito**.
- Três opções de pagamento (bancos parceiros, cartão, troca) sem misturar prazos.
- Passo a passo visível (estoque → WhatsApp → análise nos bancos → documentação/entrega).
- Checklist de documentos (documento com foto, comprovante de residência, comprovante de renda, CRLV-e se houver troca).
- FAQ real na página (entrada, autônomo/MEI, troca, prazo da análise, combinação cartão+financiamento, sem compromisso).
- CTA principal no WhatsApp (`WHATSAPP_MESSAGES.finance`), secundário de troca e link para `/vender`.
- Grade de estoque real (`getFeaturedVehicles`), sem inventar condição por carro.
- Testes que **proíbem** simulador, a palavra “parcela(s)” e valores `R$` na página (`src/lib/paginas-apoio.test.ts`, `e2e/paginas-apoio.spec.ts`).

Isso já segue a régua certa: **prazo máximo + canal humano**, não **prestação em real**.

### 1.2 Guia editorial e páginas de apoio

- `/guia/financiamento-seminovos-linhares` (`src/lib/seo-guides.ts`): o que o banco olha, por que a análise não vive no site, documentos, troca como entrada. Sem taxa e sem simulação no texto.
- `/como-funciona`: encaixa o 60x no fluxo de compra, com “sujeito à análise de crédito”.
- Home: selo “Financiamos em até 60x” e FAQ institucional com a mesma regra.
- `/privacidade`: compartilhamento com instituições financeiras **somente quando o cliente pede financiamento**; assistente com redação de telefone/documentos antes de ir à IA.

### 1.3 Ficha, chat e operação (o que já existe e não se redesenha aqui)

- Ficha: atalho “Perguntar sobre financiamento” no WhatsApp (`VehicleQuickActions`), mensagem `quero saber sobre o financiamento`, sem parcela. Vendido sem preço (e sem financiar o vendido como se estivesse à venda).
- Chat: atalho `finance`; `CHAT_FINANCE_REPLY` e `CHAT_CARD_REPLY` separam 18x (cartão) de 60x (financiamento); prompt manda **nunca** inventar banco, taxa, entrada mínima, parcela ou “aprovado” (`src/lib/chat-prompt.ts`, `src/lib/chat-stock.ts`).
- Admin: simulação **interna** pela tabela Price, sem IOF/seguros/tarifas, portanto **não é CET** (`src/lib/admin-commercial.ts`; pesquisa `docs/pesquisas/2026-10-19-admin-comercial.md`). Status: simulação / enviada / aprovada / recusada. Não há consulta bancária automática.
- Modelo de WhatsApp da equipe: “bancos parceiros (em até 60x)” + pede entrada e prazo + “dependem da análise de crédito” (`src/lib/lead-whatsapp-templates.ts`).

### 1.4 O que a pesquisa de mercado recomenda e a Garagem **já faz melhor** do que copiar o padrão americano

Sites de concessionária nos EUA empurram **calculadora de parcela**, “shop by payment” e **pré-aprovação instantânea** (Dealer Inspire / Cars Commerce; CarMax pre-qualify; guias de UX automotiva). No Brasil, mostrar “parcela de R$ X” **sem** CET, agente financiador e totais vira oferta incompleta (CDC arts. 52 e 54-B §3º; Decreto 5.903/2006). A Garagem **recusa esse padrão de propósito**. Qualidade, aqui, é **transparência do processo**, não um número de prestação genérico.

---

## 2. Lacunas (o processo, não o DNA visual)

Nenhuma dessas lacunas pede simulador, parcela em real, serviço pago novo ou coleta de CPF no site.

### 2.1 Texto do atalho do chat não cita “em até 60x”

`CHAT_FINANCE_REPLY` hoje:

> Trabalhamos com os principais bancos, com ou sem entrada, sujeito à análise de crédito…

O restante do site (página, home, `/como-funciona`, cartão vs financiamento no chat, template da equipe) fala **60x**. Quem pergunta “vocês financiam?” no atalho **não** ouve o prazo máximo. “Principais bancos” também é ranking vazio; o resto do site usa **parceiros**.

### 2.2 “Aprovação rápida” vs o que a lei deixa dizer

A FAQ da página: “Na maioria dos casos, a resposta dos bancos sai no mesmo dia em horário comercial”. Isso é **SLA de resposta da análise**, não “aprovado na hora”. O CDC art. 54-C, II, veda indicar que o crédito sai **sem** consulta a cadastro ou **sem** avaliar a situação financeira. CONAR, Anexo F, condena “facilidades exageradas” na abertura de crédito.

Lacuna: o vocabulário mistura “aprovação definida” (passo 4 do hero copy: “sem você precisar sair de casa antes de ter a aprovação definida”) com “resposta da análise”. O visitante pode ler **aprovado**, não **respondido**.

### 2.3 Parceiros bancários sem lista, logo nem contrato visível

A página fala em “bancos e financeiras parceiras” sem nomear. Isso é **correto** enquanto a loja não quiser fazer **oferta** de um agente específico (CDC 54-B §3º exige o nome do agente **na oferta de crédito**). Lacuna de confiança, não de compliance: o visitante não sabe se é banco de varejo, financeira de veículos ou os dois.

O que falta é um parágrafo **processual** (“consultamos mais de um banco parceiro; a proposta que vale é a do banco que aprovar o seu caso”), **não** um wall de logos. Logo de banco sem autorização e sem CET vira publicidade de crédito incompleta e risco de marca de terceiro.

### 2.4 Documentação: boa, mas heterogênea entre superfícies

| Superfície | O que pede |
| --- | --- |
| `/financiamento` | CNH ou RG+CPF; residência; renda (holerite, extrato ou IR); CRLV-e + fotos se troca |
| Guia | “documento com foto e CPF”; residência; renda “quando solicitado”; CRLV-e |
| Chat / WhatsApp da ficha | Nada além de “quero saber sobre o financiamento” |
| Autônomo/MEI (só na FAQ) | Movimentação, extrato, faturamento ou IR |

Lacuna: o guia suaviza a renda (“quando solicitado”); a página lista renda como item padrão. Autônomo está só no FAQ. Não há menção a **cônjuge/fiador**, **comprovante de estado civil** ou **documento do veículo financiado** (CRLV do seminovo fica com a loja). Nenhuma dessas linhas precisa virar formulário.

### 2.5 “Simulação” existe, mas no lugar certo — o público não entende isso

No mercado, “simular” = ver parcela. Na Garagem:

- **Público:** consulta no WhatsApp; o site não simula (e o e2e trava a palavra).
- **Admin:** Price sem CET. Serve para o vendedor **não** mandar um número irreal, mas **não** pode ir para a ficha, o chat, o JSON-LD nem o WhatsApp automático.

Lacuna de comunicação: o passo 2 diz “envie os dados básicos” sem dizer **quais** (nome, renda aproximada, entrada pretendida, prazo desejado — **sem** pedir CPF no site). O template interno já pede entrada e prazo; a página pública não.

### 2.6 Três URLs contam o mesmo processo com ênfases diferentes

`/financiamento` (conversão), `/guia/financiamento-seminovos-linhares` (SEO local), `/como-funciona` (jornada completa), `/faq` (CMS). Risco de **divergir** “60x”, “mesmo dia”, “sem entrada”. Não unificar layout; unificar **fonte da verdade** dos fatos.

### 2.7 Schema HowTo na página de processo

Hoje: `BreadcrumbList` + `FAQPage`. Não há `HowTo` em `src/` (o PR #586 trata HowTo em `/como-funciona`). Google **aposentou** rich results de HowTo (2023) e restringiu FAQ a sites governamentais/saúde. Markup ainda descreve a página para buscadores e IAs, desde que **repita o texto visível**. Não é alavanca de clique.

### 2.8 Mensagem de WhatsApp da ficha é genérica

`Oi! Vi o [carro] por [preço] … e quero saber sobre o financiamento.` Não cita 60x nem “análise de crédito”. Quem chega no WhatsApp ainda pode perguntar “qual a parcela?”. Um acréscimo **sem valor** (“em até 60x, sujeito à análise”) reduz ida e volta — sem mudar o visual da ficha (tema do #621).

---

## 3. O que vale melhorar (prioridade × ganho × risco)

Implementação **só depois** deste PR, com ok do Lucas, em PRs próprios. Sem mudar DNA visual.

| ID | Melhoria | Prioridade | Ganho | Risco | Onde |
| --- | --- | --- | --- | --- | --- |
| A | Alinhar `CHAT_FINANCE_REPLY` a “bancos parceiros”, “em até 60x” e “resposta da análise” (sem começar a conversa com jargão 60x — o prompt já pede isso na saudação, não no atalho de financiamento) | Alta | Consistência com a página e com `CHAT_CARD_REPLY` | Baixo se o teste de atalho for atualizado | `src/lib/chat-stock.ts` + testes `chat-guard` / `chat-customer-batch` |
| B | Trocar, na página e no guia, “aprovação definida / aprovação rápida” por **“resposta da análise”** e deixar o “mesmo dia” como **meta de retorno**, não de crédito aprovado | Alta | CDC 54-C, CONAR Anexo F, honestidade | Médio: o Lucas precisa confirmar se o SLA de “mesmo dia em horário comercial” ainda é verdade | `financiamento/page.tsx`, `seo-guides.ts`, FAQ |
| C | Um bloco curto “o que você nos manda no WhatsApp” (carro, entrada pretendida, prazo, se tem usado) **sem** CPF, telefone extra nem upload | Alta | Nielsen: dizer o que precisa antes; reduz fricção | Baixo se for texto, não formulário novo | `/financiamento` passo 2 |
| D | Parágrafo de parceiros: “consultamos bancos e financeiras parceiras; a proposta é a do banco que analisar o seu caso; condições variam” | Média | Confiança sem logo | Médio se nomear banco sem contrato | Só depois que a loja listar (ou não) os nomes **por escrito** |
| E | Harmonizar checklist: renda “em geral pedida; o banco pode dispensar ou pedir extra”; item MEI/autônomo no checklist, não só no FAQ | Média | Menos surpresa na análise | Baixo | Página + guia |
| F | Mensagem WhatsApp da ficha: acrescentar “em até 60x, sujeito à análise de crédito” | Média | Lead já chega no tom certo | Baixo; não duplicar o trabalho visual do #594/#621 | `src/lib/site.ts` intent `finance` + testes de mensagem |
| G | Fonte única dos fatos (60x, 18x, análise, documentos, SLA) consumida por página, guia e chat | Média | Evita drift | Médio (vários testes de snapshot de texto) | Novo módulo `src/lib/finance-copy.ts` **só se** o Lucas quiser um PR de copy |
| H | `HowTo` JSON-LD espelhando os 4 passos visíveis, **depois** do #586 | Baixa | Clareza para crawler/IA; **zero** rich result Google | Baixo se o texto for idêntico ao HTML | `seo.ts` + `/financiamento` |
| I | No admin, aviso visível de que a simulação Price **não é CET** e **não vai para o site** | Baixa | Impede o vendedor de colar parcela no anúncio | Baixo | `CommercialPanel` — PR de admin, não desta frente pública |

---

## 4. O que **não** vale melhorar — e por quê

| Ideia comum no mercado | Por que não |
| --- | --- |
| Calculadora / “parcela a partir de R$ …” na ficha, card, JSON-LD, chat, WhatsApp, Meta, GA4 | Regra da loja + CDC 52 / 54-B §3º + Decreto 5.903/2006 (parcela só com juros, CET, número, valor, agente, total com e sem financiamento). A simulação do admin **não** tem IOF, seguro nem tarifa: **não é CET** (Resolução CMN 4.881/2020 arts. 3º e 7º). |
| “Shop by payment”, filtro por prestação, digital retailing tipo Dealer Inspire | Exige parcela. Quebra ISR/query do estoque (ver PR #600). Fora do DNA. |
| Pré-aprovação online, soft pull, Credere, APIs de banco, 700Credit, Webmotors Finance | Serviço pago novo (proibido neste pedido). CPF/renda no site. LGPD (bases distintas para marketing vs crédito; DPOnet). CDC 54-C se o copy soar “já aprovado”. Meta: anúncio de crédito não pode pedir PII no criativo. |
| Logos / nomes de banco sem confirmação da loja | Marca de terceiro + oferta de crédito com agente (54-B §3º) sem o restante da oferta. |
| “Aprovado mesmo negativado”, “sem consulta ao SPC”, “100% aprovado”, “financia todo mundo” | CDC 54-C II. CONAR Anexo F item 5. |
| Formulário de financiamento no site (CPF, renda, endereço) | LGPD: CPF não vai para IA; formulário novo muda o fluxo WhatsApp; texto digitado não pode ir para Meta/GA4 (PR #593). |
| Mandar placa, CPF, telefone, chassi, RENAVAM para o assistente | Regra LGPD do repo. O chat já redige; não relaxar. |
| JSON-LD `LoanOrCredit` / `MonetaryAmount` de prestação | Seria oferta estruturada de crédito sem CET. |
| HowTo/FAQ como “ganho de rich snippet” | Google aposentou HowTo (ago/set 2023) e restringiu FAQ. Manter markup só se o conteúdo visível existir. |
| Mudar visual, cores (dourado), tirar depoimentos, bloco “Encontre seu próximo seminovo”, fotos com faixa preta | Fora desta frente e contra as regras fixas. |
| `revalidatePath("/estoque/[id]")`, prisma em produção, serviço de crédito pago | Regras do repo. |
| Espelhar a simulação do admin no público “só internamente, com taxa 0” | Continua sendo parcela. O teste de `/financiamento` quebra se aparecer “parcela”. |

A qualidade aqui **não** é copiar CarMax. É recusar o número fácil e deixar o processo honesto.

---

## 5. Fontes

### 5.1 Direito brasileiro (oferta de crédito e preço)

- CDC, arts. 37, 52, 54-B, 54-C e 54-D (Lei 14.181/2021): [texto compilado](https://precedentes.com.br/lei/cdc/54-B); PDF Procon-SP CDC 2026: <https://www.procon.sp.gov.br/wp-content/uploads/2026/01/CDC-2026-site.pdf>; Lei 14.181: <https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14181.htm>
- Decreto 5.903/2006, art. 3º (à vista +, se houver crédito, total, número e valor das prestações): <https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/decreto/d5903.htm>
- Resolução CMN 4.881/2020 (CET, demonstrativo antes da contratação): <https://www.bcb.gov.br/content/estabilidadefinanceira/especialnor/Resolu%C3%A7%C3%A3o4881.pdf>
- Resolução CMN 4.949/2021 (informação clara na pré-contratação): <https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=4949&tipo=Resolu%C3%A7%C3%A3o+CMN>
- CONAR, Código 2024, art. 27 §3º (entrada, prestações, taxas) e Anexo F (varejo a crédito; vedação a facilidade exagerada): código em circulação 2024
- Síntese operacional (não substitui a lei): <https://sidebase.app/regras/anuncio-de-veiculos-cdc> (atualizado 12/10/2026)

### 5.2 LGPD e concessionária

- LGPD Lei 13.709/2018, art. 7º, V (procedimentos preliminares a contrato a pedido do titular) e X (proteção ao crédito)
- Coleta em simulação de financiamento na concessionária, papéis controlador/operador: <https://dponet.com.br/blog/test-drive-e-simulacao-de-financiamento-os-pontos-de-coleta-de-dados-menos-obvios-na-concessionaria/>
- Política da loja já publicada: `src/app/(site)/privacidade/page.tsx` (compartilhamento só sob pedido de financiamento)

### 5.3 UX / SEO / ads (usar com filtro brasileiro)

- Nielsen Norman, service blueprint ( palco vs bastidor; o banco é bastidor): <https://www.nngroup.com/articles/service-blueprinting-faq/>
- Google Search Central, FAQ/HowTo rich results (ago/set 2023): <https://developers.google.com/search/blog/2023/08/howto-faq-changes>
- schema.org `HowTo` e `FAQPage`: <https://schema.org/HowTo>, <https://schema.org/FAQPage>
- Dealer Inspire / Cars Commerce (o que **não** copiar: shop by payment, instant financing): resumo de produto 2026 em vendor directories; playbook de merchandising DealerOn: <https://www.dealeron.com/blog/optimizing-inventory-merchandising-to-boost-engagement-and-sales/>
- Meta, Financial products (18+, verificação, **não pedir PII no anúncio**): <https://transparency.meta.com/en-us/policies/ad-standards/restricted-goods-services/financial-services/>
- Google Ads, Financial products and services (divulgações visíveis, leis locais): <https://support.google.com/adspolicy/answer/2464998>

### 5.4 Evidência no repo (linhas de âncora)

- Página: `src/app/(site)/financiamento/page.tsx` (badges 60x/18x, `HOW_IT_WORKS`, `DOCUMENTS`, `FINANCIAMENTO_FAQ`)
- Guia: `src/lib/seo-guides.ts` (slug `financiamento-seminovos-linhares`)
- Chat: `CHAT_FINANCE_REPLY` / `CHAT_CARD_REPLY` em `src/lib/chat-stock.ts`; política em `src/lib/chat-prompt.ts`
- Admin Price ≠ CET: `simulateFinancing` em `src/lib/admin-commercial.ts`; `docs/pesquisas/2026-10-19-admin-comercial.md`
- Trava de qualidade: `src/lib/paginas-apoio.test.ts` (sem `simul*`, sem `parcela`, sem `R$`); `e2e/paginas-apoio.spec.ts`

---

## 6. PRs abertos — não duplicar

| PR | Relação |
| --- | --- |
| **#594** | Implementa “Financiamos em até 60x” na faixa de confiança da **ficha**. Esta pesquisa não mexe em `VehicleTrustNotes`. |
| **#621** | Pesquisa do bloco “Próximos passos” **na ficha**. Citou CDC 54-B/C. Aqui o objeto é o **processo** (`/financiamento`, chat, docs, admin). |
| **#586** | JSON-LD HowTo em `/como-funciona`. HowTo de `/financiamento` só depois, se o Lucas quiser, e sem competir com esse PR. |
| **#593** | Lead sem texto de formulário no pixel. Qualquer formulário futuro de crédito herdaria essa regra; **não** criar o formulário. |
| **#601** | Qualidade dos formulários de lead. Financiamento continua no WhatsApp, não num form novo. |
| **#515, #582, #583** | Ficha sticky / content-visibility / horário no WhatsApp. Não editar `page.tsx` da ficha nesta frente. |
| **#600** | Filtros de estoque. Não criar filtro por parcela. |
| Demais #577, #582–#595 e pesquisas 596–625 | Pastas `docs/melhorias/2026-12-01/*.md` de **outros temas**. Este arquivo é só `processo-financiamento.md`. |

Área sugerida no quadro: `docs` (tema financiamento / site institucional). Não sobrepõe `ficha` do #594.

---

## 7. Plano de implementação (quando o Lucas autorizar código)

Ordem: **A → B → C → E → F**. D só com lista de bancos confirmada. G/H/I em PRs separados.

### 7.1 Princípios

1. Um PR por tema. Copy de chat ≠ HowTo ≠ admin.
2. Continua **proibido**: valor de parcela, simulador público, CPF no site, serviço pago, dourado, texto de form no pixel, IA com documento.
3. Toda frase de crédito leva **“sujeito à análise de crédito”**.
4. Teste de regressão em `paginas-apoio.test.ts` e e2e: a página **não** pode passar a conter `parcela` nem `R$`.
5. WhatsApp continua o CTA. Eventos `Lead` / `AddToCart` na ficha não saem.

### 7.2 Fase 1 — consistência do fato “60x + análise” (item A)

Arquivos: `src/lib/chat-stock.ts`, testes do atalho.

Exemplo (não aplicar neste PR):

```ts
// src/lib/chat-stock.ts
export const CHAT_FINANCE_REPLY =
  `Trabalhamos com bancos e financeiras parceiras. Financiamento em até 60x, com ou sem entrada, sempre sujeito à análise de crédito. O consultor confirma as condições pelo WhatsApp: ${CHAT_WHATSAPP_URL}`;
```

Por que essa redação: iguala o prazo ao `CHAT_CARD_REPLY` (“no financiamento, em até 60 vezes”), troca “principais bancos” por “parceiras”, mantém análise. Não calcula parcela. Não diz “aprovado”.

Testes a atualizar (hoje batem o texto antigo): `src/lib/chat-guard.test.ts`, `src/lib/chat-customer-batch.test.ts`. Incluir `assert.match(reply, /60x|60 vezes/)` e `assert.doesNotMatch(reply, /parcela de R\$/)`.

### 7.3 Fase 2 — vocabulário de aprovação (item B)

Na página, preferir o léxico da FAQ boa (“resposta da análise”) ao do parágrafo do passo a passo (“aprovação definida”).

Substituições seguras (exemplos):

- “antes de ter a **aprovação definida**” → “antes de ter a **resposta da análise**”
- Passo 4: “Com a aprovação confirmada” → “Com a **proposta do banco em mãos**” (ainda pode recusar)
- FAQ “Quanto tempo leva a análise”: manter “mesmo dia em horário comercial” **somente** se a loja confirmar; senão “em horário comercial, em geral no mesmo dia; se o banco pedir documento extra, avisamos no WhatsApp”

Não usar: “aprovação imediata”, “aprovação garantida”, “sem consulta”.

### 7.4 Fase 3 — o que mandar no WhatsApp (item C) e checklist (item E)

Ampliar o passo 2 com uma lista **curta**, visível, sem input:

1. Qual seminovo (link da ficha ou nome).
2. Se pretende entrada, e em que ordem de valor (sem campo numérico no site).
3. Se tem usado na troca.
4. Se é CLT, autônomo/MEI ou outro.

Documentos continuam no aside. Ajuste fino: renda “em geral pedida”. Uma linha no checklist: “Autônomo ou MEI: extratos ou declaração de IR, conforme o banco.”

Sem `<form>`. Sem `input type="tel"`. Sem upload.

### 7.5 Fase 4 — mensagem da ficha (item F), sem mexer no layout

Em `formatCustomerVehicleWhatsAppText`, intent `finance`:

```ts
return `Oi! ${seen} e quero saber sobre o financiamento em até 60x (sujeito à análise de crédito).`;
```

Vendido/reservado: **não** financiar o anúncio encerrado; os branches atuais de vendido/reservado já desviam. Conferir testes em `src/lib/site.test.ts` / auditoria de CTA.

Não alterar `VehicleQuickActions` visual (área ficha ocupada).

### 7.6 Fase 5 — HowTo JSON-LD (item H), opcional e depois do #586

Só se os quatro passos visíveis permanecerem. Google não mostra rich result; o valor é descrição.

```ts
// esboço — textos = HOW_IT_WORKS visível
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "Como funciona o financiamento na Garagem",
  description:
    "Consulta pelo WhatsApp, análise nos bancos parceiros, em até 60x, sujeito à análise de crédito.",
  step: HOW_IT_WORKS.map((item, i) => ({
    "@type": "HowToStep",
    position: i + 1,
    name: item.title,
    text: item.text,
  })),
}
```

Não preencher `estimatedCost`, `totalTime` inventado nem parcela. Não marcar `performTime` “PT5M” de “aprovação”.

FAQ JSON-LD já existe: manter 1:1 com o `<details>` visível ([FAQPage](https://schema.org/FAQPage); Google [ainda permite o markup](https://developers.google.com/search/blog/2023/08/howto-faq-changes) mesmo sem snippet).

### 7.7 Fase 6 — admin (item I), PR de `admin`

Um aviso no card “Histórico de simulações”: “Cálculo interno (tabela Price). Sem IOF, seguro ou tarifa — não é CET. Não publicar parcela no site.” A função `simulateFinancing` permanece privada. Nada de `revalidatePublicStock` por causa disso.

### 7.8 Parceiros (item D) — decisão de negócio, não de front

Antes de nomear banco na página:

1. Lista escrita dos parceiros atuais (sem inventar Itaú/Santander porque o PDF de teste usa esses nomes).
2. Se for **só menção institucional** (“trabalhamos com X, Y e Z”), ainda assim: “condições e aprovação são de cada instituição”.
3. Se for **oferta** (“financiamento Banco X em N vezes de R$…”): aí entram CET, agente, totais — e a loja **escolheu não fazer isso**. Logo, nomes no máximo como **parceiros de análise**, nunca como anúncio de prestação.
4. Sem wall de logo (peso, marca, dourado de banco).

### 7.9 Blueprint do serviço (para a equipe, não para a home)

| Palco (cliente vê) | Bastidor (loja) | Apoio |
| --- | --- | --- |
| Estoque + “até 60x” | Consultor no WhatsApp | ISR 1 h, sem parcela no HTML |
| Envio de dados básicos | Encaminha ao banco/financeira | Admin: status enviada/aprovada/recusada |
| Resposta da análise | Proposta **do banco**, com CET na via do banco | Simulação Price só internamente |
| Documentação e entrega | Contrato do banco + transferência | Pós-venda já existente |

Isso é o mapa da NN/g: o site não precisa **ser** o banco; precisa **explicar a linha de palco**.

### 7.10 Validação de um PR futuro de copy

```bash
bash scripts/agentes-conflitos.sh src/lib/chat-stock.ts src/app/(site)/financiamento/page.tsx
npm run test:one -- src/lib/paginas-apoio.test.ts
npm run test:one -- src/lib/chat-guard.test.ts
npx playwright test e2e/paginas-apoio.spec.ts e2e/ficha-itens.spec.ts --project=mobile
npm run lint && npx tsc --noEmit
```

Conferir à mão: nenhum `R$` de prestação; vendido sem 60x de oferta; chat “qual a parcela?” continua mandando ao WhatsApp sem inventar número; formulário nenhum novo no pixel.

---

## 8. Resumo executivo

O processo de financiamento da Garagem **já está no padrão certo para o Brasil**: prazo máximo **em até 60x**, cartão **18x**, troca, análise de crédito, documentos, WhatsApp, sem parcela e sem simulador. O que falta é **afinar a fala** (60x também no atalho do chat, “resposta” em vez de “aprovação pronta”, o que mandar no WhatsApp, checklist alinhado) — não importar pré-aprovação americana, logo de banco nem CET incompleto do admin para o site.

Ganho real: menos gente perguntando “qual a parcela?” no escuro e menos risco de copy que o CDC/CONAR leem como crédito fácil. Risco de **não** fazer as fases 1–3: drift entre chat, guia e página. Risco de **fazer** calculadora: jurídico + quebra dos testes que a loja já escreveu de propósito.
