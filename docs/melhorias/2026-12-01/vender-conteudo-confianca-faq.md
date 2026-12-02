# Qualidade da página `/vender` (compramos seu carro)

Pesquisa de 2026-12-02. **Nada deste arquivo foi aplicado no site.** Visual, textos, layout e fluxos de `/vender` continuam como estão.

Marca pública no site: **Garagem**. `suagaragem.net` é o domínio. Instagram: `@suagaragem1`.

## Escopo

A pergunta é se a página de avaliação (venda ou troca) precisa de mais conteúdo, confiança, passo a passo, FAQ e dados estruturados.

Este documento olha o código em `main` e páginas de referência do mesmo tipo (loja que compra o usado, não classificado que só anuncia). Não mede impressões: a API do Search Console não estava habilitada neste ambiente, então nenhum ganho de SEO abaixo é um número de cliques.

Não duplica:

- [#541](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/541) — polimento visual e de usabilidade do formulário. Mexe em `src/app/(site)/vender/page.tsx` e `SellForm.tsx`. Qualquer PR futuro de conteúdo espera esse draft ou combina o encaixe.
- [#601](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/601) — qualidade dos formulários de lead (atributos, WCAG, o que não mudar no DNA). O formulário em si fica naquele texto.
- [#591](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/591) — Origin e `Retry-After` no upload de fotos. Segurança da rota, não copy.
- [#593](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/593) — texto digitado fora do pixel da Meta e do GA4.
- [#586](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/586) — `HowTo` em `/como-funciona` e `Article` nos guias. Não é a página de venda.

## O que a página é hoje

Rota pública, `revalidate = 3600`, no sitemap com prioridade 0,8 (`src/app/sitemap.ts`).

| Peça | Onde | O que o visitante vê |
| --- | --- | --- |
| Título e description | `src/app/(site)/vender/page.tsx` | Avaliação sem compromisso; compra do usado e troca na região já cadastrada em `site.region`. |
| Breadcrumb | `breadcrumbJsonLd` | Início → Vender ou trocar. Só isso de JSON-LD. |
| Promessa | `PageHeader` | Compramos o usado e aceitamos na troca. Retorno no WhatsApp, 8h às 23h, sem taxa e sem compromisso. |
| Passos | constante `STEPS` | 1. Você manda os dados. 2. A gente avalia (tabela, histórico, conservação). 3. Fechamos: venda direta ou troca. |
| Atalho | um `WhatsAppButton` antes do formulário | Mensagem pronta em `WHATSAPP_MESSAGES.sell`. |
| Formulário | `SellForm` | Nome, telefone, marca, modelo e ano obrigatórios. Placa, km, observações e fotos atrás de “Complementar com placa, km ou fotos (opcional)”. |
| Troca a partir de um anúncio | `?interesse=` | Mostra o veículo do estoque e grava `interestVehicleId` se o id for válido. |
| Recibo | `#sell-form-receipt-heading` | Três linhas: dados recebidos, avaliação sem taxa, retorno das 8h às 23h. |
| Outro caminho | `/troca` | Wizard que abre o WhatsApp, sem cadastro e sem foto. Não é esta página. |

O teste `src/lib/public-contact-pages.test.ts` trava, no arquivo da página: um único `WhatsAppButton`, esse botão antes de `<SellForm>`, os três títulos dos passos e a frase “retornamos no WhatsApp, das 8h às 23h, sem taxa e sem compromisso”. O e2e `e2e/site-melhorias.spec.ts` clica no texto exato do complemento opcional de placa, km ou fotos.

Fatos já publicados em outras páginas e que a `/vender` pode repetir sem inventar nada:

- Não há showroom físico. O atendimento se combina pelo WhatsApp (`src/app/(site)/contato/page.tsx`).
- Área: Linhares, Aracruz e Grande Vitória. Horário: todos os dias, 8h às 23h (`src/lib/site.ts`, FAQ em `src/lib/faq.ts`).
- Carro e moto entram na compra ou na troca (`CHAT_SELL_REPLY` em `src/lib/chat-stock.ts`; FAQ “Posso colocar meu veículo na troca?”).
- Financiamento do próximo seminovo, quando for o caso, é “em até 60x”, com cartão em até 18x. Sem valor de parcela.
- CRLV-e e dados do proprietário ajudam na troca; transferência e custos de Detran se combinam no atendimento, sem taxa padronizada no site (`src/lib/seo-guides.ts`, FAQ de documentação).
- A política de privacidade já descreve o formulário, as bases legais e o compartilhamento (`src/app/(site)/privacidade/page.tsx`).
- CNPJ `47.740.076/0001-17` (Garagem Motorcycle Ltda) já aparece no rodapé, em `/sobre` e em `/contato`.

## O que já está bom e deve permanecer

1. **A promessa cabe no que a loja faz.** Avaliação humana, sem taxa e sem compromisso, retorno no horário real. Não há preço, prazo de oferta nem “pagamento na hora”. Isso está alinhado a `docs/areas/site-institucional.md` (“não prometer laudo, preço ou prazo inventado”) e ao art. 37 do Código de Defesa do Consumidor (publicidade enganosa).
2. **O passo a passo é verdadeiro e curto.** Três etapas batem com o fluxo real: formulário ou WhatsApp, consultor avalia, a pessoa decide entre venda e troca. Não copia a jornada de marketplace (app, leilão de lojistas, oferta em 24 horas).
3. **O formulário pede pouco para começar.** Obrigatórios: nome, telefone, marca, modelo, ano. Placa, km e fotos ficam no segundo nível. Isso é divulgação progressiva: o essencial na frente, o resto sob pedido ([NN/g, Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/); [NN/g, carga cognitiva em formulários](https://www.nngroup.com/articles/4-principles-reduce-cognitive-load/)). Tornar a placa obrigatória pioraria a página.
4. **A placa é opcional, validada se vier, e não vai para anúncio nem para pixel.** O envio chama `trackLead` só com `content_ids: []` e `content_name: "Vender/Trocar"` (`SellForm.tsx`). O texto digitado não entra nesse evento. Fotos vão para caminho privado `vender/…`. O rascunho local dura 24 horas e a fila offline guarda o envio sem rede.
5. **Há dois jeitos de começar, sem esconder o formulário.** WhatsApp acima do formulário, e de novo no rodapé do próprio formulário. O teste impede um segundo botão na página. O interesse vindo da ficha (`?interesse=`) já amarra a troca a um anúncio real.
6. **O recibo explica o depois sem inventar SLA.** “Entraremos em contato” vira três fatos: o que chegou, que a avaliação não tem taxa, e que o retorno é no telefone informado, das 8h às 23h.
7. **SEO básico já existe.** Metadata com canonical via `buildPageMetadata`, breadcrumb em JSON-LD, URL no sitemap. Não falta “uma página indexável”. Falta resposta às objeções, não uma URL nova.
8. **Identidade da loja já está no site.** CNPJ, horário, região e política de privacidade existem. A `/vender` não precisa de um bloco “quem somos” repetindo `/sobre`.

## Lacunas

São buracos de conteúdo e de coerência. Não são defeito de layout.

1. **A página não responde às perguntas que travam a venda do usado.** Quem compara com InstaCarro ou Webmotors pergunta: tem custo? compram ou só trocam? moto entra? placa é agora? financiado ou com débito ainda conversa? onde vejo o carro? quais documentos? o que acontece com meus dados? Nenhuma dessas respostas está na `/vender`. Parte está no chat, no FAQ geral ou na política, longe do formulário. A NN/g trata FAQ como o lugar em que a pessoa procura prazo, custo e condição antes de entregar dados ([Trustworthiness in Web Design](https://www.nngroup.com/articles/trustworthy-design/)).
2. **Não há FAQ visível nem `FAQPage`.** `/faq`, `/financiamento` e as landings de cidade usam `faqJsonLd` (`src/lib/seo.ts`) em cima de perguntas que estão na tela. A `/vender` só tem o breadcrumb.
3. **A frase de privacidade do formulário é mais forte do que a política.** O formulário diz: “Não enviamos spam nem compartilhamos com terceiros.” A política, seção 4, diz que os dados podem ir a instituição financeira quando a pessoa pede financiamento, a prestadores que hospedam o site e o banco, e a autoridade quando a lei exige. Também diz que a loja não vende dados pessoais. As duas frases não dizem a mesma coisa.
4. **A política não lista tudo o que este formulário coleta.** A seção 2 cita nome, telefone, marca, modelo, ano, quilometragem e observações. O formulário também pede placa (opcional) e fotos. A LGPD (art. 6º, VI, e art. 9º) pede informação clara sobre os dados tratados. O buraco está em `/privacidade`, mas nasce neste formulário.
5. **“Veículo” esconde carro e moto para quem só lê esta URL.** O chat e o FAQ geral já dizem os dois. Quem cai direto em `/vender` não vê “moto”.
6. **Não há o que a pessoa deve separar antes de chamar.** A NN/g recomenda dizer, antes do formulário longo, o que ter à mão. Aqui o formulário é curto, então a lista não deve ir para a primeira dobra. O gap é uma resposta de FAQ (“CRLV-e ajuda; a lista final se combina no WhatsApp”), não um checklist visual de concessionária.
7. **Débito e financiamento do usado não têm frase.** O chat fala de débito dos carros do estoque, não do carro de quem vende. A página não diz nem “conte a situação” nem “nós quitamos”. O silêncio empurra a pessoa a assumir o modelo da InstaCarro (eles pagam e resolvem o financiamento). Isso não está escrito em lugar nenhum da Garagem.

## O que vale a pena melhorar

Tudo abaixo é para um PR futuro, com ok para acrescentar texto. Não muda hero, passos, formulário, cores nem o WhatsApp de cima. O acréscimo fica **depois** do formulário, na mesma voz da loja.

Nenhum item promete rich result. Desde 8 de agosto de 2023 o Google restringiu o rich result de FAQ a sites de governo e saúde e, em 13 de setembro de 2023, aposentou o de HowTo ([post do Search Central](https://developers.google.com/search/blog/2023/08/howto-faq-changes)). Em 7 de maio de 2026 o FAQ saiu do Google Search para todo mundo; em 15 de junho de 2026 a documentação desse rich result foi removida ([changelog](https://developers.google.com/search/updates)). O texto visível continua valendo porque é conteúdo da página. O JSON-LD sozinho não devolve destaque.

### P1 — FAQ visível abaixo do formulário

| | |
| --- | --- |
| Ganho | A pessoa tira a objeção sem sair da página e sem um segundo fluxo. O texto passa a existir para busca e para assistentes como prosa normal, não como selo. É o mesmo papel do FAQ que a InstaCarro e a Webmotors colocam na página de venda, com respostas da Garagem, não as deles. |
| Risco | Alto se a resposta inventar prazo, PIX, laudo, “qualquer estado” ou valor. Baixo se cada frase já existir no chat, no FAQ geral, na política ou no recibo. Também baixo de layout: `details`/`summary` como em `/financiamento`, abaixo da dobra, sem segundo `WhatsAppButton` em `page.tsx`. |
| Fontes | [NN/g, confiança](https://www.nngroup.com/articles/trustworthy-design/); [NN/g, divulgação progressiva](https://www.nngroup.com/articles/progressive-disclosure/); [Google, conteúdo útil](https://developers.google.com/search/docs/fundamentals/creating-helpful-content); páginas [InstaCarro](https://lp.instacarro.com/) e [Webmotors “quanto vale”](https://www.webmotors.com.br/vender-carro/lp/quanto-meu-carro-vale/) como contraste, não como texto a copiar. |
| Não fazer | Subir o FAQ para cima do formulário. Encompridar os três passos até eles virarem a FAQ. Abrir as respostas todas de uma vez no celular. |

Perguntas que fecham lacuna de verdade (proposta de copy, ainda não publicada):

1. **A avaliação tem custo ou eu fico obrigado a vender?** Não. A avaliação para venda ou troca é sem taxa e sem compromisso. O retorno sai no WhatsApp, das 8h às 23h, todos os dias. Você só segue se a proposta fizer sentido.
2. **Vocês compram o veículo ou só aceitam na troca? Moto entra?** Compramos o usado e também aceitamos na troca por um veículo do estoque. Vale para carro e para moto. Os dados podem ir pelo formulário ou pelo WhatsApp.
3. **Preciso informar a placa agora?** Não. Marca, modelo e ano bastam para o contato. Placa, quilometragem e fotos são opcionais e podem ser combinadas depois. A placa não é publicada no site.
4. **Em quanto tempo sai a proposta e como é o pagamento?** Não publicamos prazo de oferta nem forma de pagamento fechada nesta página. O consultor olha tabela, histórico e conservação e combina a proposta no WhatsApp, das 8h às 23h. Não há laudo nem valor nesta página.
5. **O veículo está financiado ou tem débito. Ainda dá para conversar?** Dá para contar isso nas observações ou no WhatsApp. A proposta leva em conta o que você informar. Esta página não promete quitar financiamento nem abater débito; o consultor explica o caso antes de você decidir.
6. **Preciso levar o veículo a uma loja?** Não temos showroom físico. O atendimento se combina pelo WhatsApp. Atendemos Linhares, Aracruz e Grande Vitória.
7. **Que documento ajuda?** Para adiantar a conversa, tenha o CRLV-e e um documento com foto do proprietário. A lista final e a transferência se combinam no atendimento. O formulário não pede CPF, senha nem dado bancário.
8. **O que acontece com os dados que eu envio?** Eles servem para o contato da avaliação. A [política de privacidade](/privacidade) diz o uso, o prazo e com quem pode haver compartilhamento (financeira só se você pedir financiamento do próximo veículo; a loja não vende dados pessoais).

Cada resposta começa pelo fato, em uma ou duas frases, e repete o assunto da pergunta para poder ser lida sozinha. Esse jeito de escrever é o que guias de FAQ de concessionária recomendam quando o texto pode ser citado fora da página (por exemplo [Autolander, FAQ que um assistente consegue citar](https://autolander.ai/aeo-geo/car-dealership-faq-page/)). O guia não é fonte de ranking; a fonte de ranking continua sendo o Google, acima, e ela não promete destaque.

### P2 — Uma frase do formulário alinhada à política, e a política listando placa e foto

| | |
| --- | --- |
| Ganho | Some a contradição “não compartilhamos com terceiros” versus a seção 4 da política. Placa e foto passam a estar nomeadas onde a LGPD pede a informação. Confiança sobe porque a frase fica verdadeira, não porque fica maior. |
| Risco | É mudança de texto visível. Por isso não entra num polimento visual e não entra “no escuro”. Uma frase no bloco que já existe em `SellForm` (por volta do aviso “Seus dados são usados apenas para o contato da avaliação”) mais um item na seção 2 de `/privacidade`. Sem campo novo, sem fluxo novo. O [#601](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/601) já separou troca de copy do DNA do formulário: isto aqui é correção de exatidão, não reescrita de tom. |
| Fontes | Lei 13.709/2018, art. 6º, VI, e art. 9º; texto atual da política, seções 2 e 4; [NN/g, confiança e divulgação antecipada](https://www.nngroup.com/articles/trustworthy-design/). |
| Não fazer | Citar Meta, GA4 ou pixel na página pública. O fato técnico (o texto do formulário não vai nesses eventos) fica no código e no PR [#593](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/593). A página aponta para a política. |

Direção da frase, não texto final obrigatório: os dados são usados para retornar a avaliação; a loja não vende dados pessoais; financiamento só compartilha com a financeira se você pedir; o detalhe está na política. Link de texto para `/privacidade`, no padrão que `MissingModelForm` já usa.

### P3 — `FAQPage` idêntico ao FAQ visível

| | |
| --- | --- |
| Ganho | O mesmo helper `faqJsonLd` de `/faq` e `/financiamento`. O marcado fica igual ao que está na tela, que é a regra geral de dados estruturados do Google ([sd-policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies)). Ganho de rich result: nenhum, pelo changelog de maio e junho de 2026. |
| Risco | Marcar pergunta que não está visível, ou resumir a resposta no JSON e deixar outra na tela. Os dois quebram a diretriz. Risco de manutenção: duas cópias. A implementação usa um único array para o HTML e para o `JsonLd`. |
| Fontes | [schema.org/FAQPage](https://schema.org/FAQPage); [changelog do Google, 15 de junho de 2026](https://developers.google.com/search/updates); [post de 8 de agosto de 2023](https://developers.google.com/search/blog/2023/08/howto-faq-changes). |
| Não fazer | `QAPage`. A documentação atual do Google diz que FAQ escrito pelo site, sem resposta de outros usuários, é uso inválido de `QAPage` ([QAPage](https://developers.google.com/search/docs/appearance/structured-data/qapage)). |

`HowTo` não entra neste P3. Ver a seção seguinte.

### P4 — Três links de texto depois do FAQ

| | |
| --- | --- |
| Ganho | Quem veio vender e pode trocar acha o estoque e o financiamento sem voltar ao menu. Financiamento continua “em até 60x”, sem parcela. O terceiro link é a política, se o P2 não a colocar no formulário. |
| Risco | Baixo se forem `<Link>`, não `WhatsAppButton`. Um botão a mais em `page.tsx` quebra `public-contact-pages.test.ts`. |
| Fontes | Mesma regra de um WhatsApp antes do formulário já testada no repositório; [NN/g](https://www.nngroup.com/articles/progressive-disclosure/) sobre não competir com a ação principal. |

## O que não vale a pena, e por quê

1. **Avaliação instantânea, Tabela FIPE na página ou faixa de preço.** A Webmotors mostra referência de mercado porque o produto dela é anunciar e comparar ([quanto meu carro vale](https://www.webmotors.com.br/vender-carro/lp/quanto-meu-carro-vale/)). A InstaCarro mostra intervalo porque o produto dela é oferta de rede de lojistas. A Garagem avalia caso a caso e a regra do site é não publicar preço inventado. Um número na página vira a proposta antes do consultor ver conservação, débito e fotos. Também não se cria serviço pago novo (API de tabela, modelo de precificação).
2. **“Pagamos na hora”, PIX garantido, oferta em 24 horas, busca em casa, “compramos qualquer estado”.** A InstaCarro escreve isso porque a operação dela é essa ([venda rápida](https://venda.instacarro.com/vender-carro-rapido-online); [jornada em quatro passos](https://lp.instacarro.com/)). A We Buy Any Car também: pagamento na visita, busca móvel, carro que não anda ([webuyanycarusa.com](https://www.webuyanycarusa.com/)). Nenhuma dessas frases existe na Garagem. Publicar seria publicidade enganosa (CDC, art. 37) e contradiz “não temos showroom” e “combinamos pelo WhatsApp”.
3. **Laudo, vistoria cautelar ou “certificamos o seu usado” na página de quem vende.** `/como-funciona` fala de vistoria do carro que entra no estoque da loja, não de um laudo entregue a quem está vendendo o próprio carro. A área institucional proíbe prometer laudo.
4. **HowTo em JSON-LD para ganhar destaque.** O rich result de HowTo foi aposentado em 13 de setembro de 2023, nos dois tipos de aparelho, e a documentação saiu do Search Central ([mesmo post](https://developers.google.com/search/blog/2023/08/howto-faq-changes); entrada correspondente no [changelog](https://developers.google.com/search/updates)). Os três passos já estão visíveis. Manter um `HowTo` paralelo só duplica o texto. O PR #586 em `/como-funciona` não muda essa conta para `/vender`: lá o processo de compra é outro.
5. **Contador de carros comprados, estrelas sem fonte, depoimento de exemplo.** Blogs de conversão citam selo, nota e “X mil carros” como alavanca (o número não é da Garagem e não se transfere). `getTestimonials` cai em `testimonials-seed.ts` quando não há depoimento publicado, e o próprio arquivo diz que aquilo é exemplo até o painel ter texto real. `localBusinessJsonLd` já exclui esse seed do JSON-LD. Colocar o seed na `/vender` apresentaria cliente fictício ao lado de um formulário que pede telefone. Depoimento real, se um dia for para esta página, só com item publicado no painel, sem o fallback, e sem tirar o bloco da home.
6. **Redesenhar a primeira dobra no estilo de `/financiamento` ou de landing de marketplace.** Hero com selos, três CTAs e vídeo empurra o formulário para baixo. A NN/g trata informação demais antes do valor como custo, e o teste do repositório existe justamente para manter um WhatsApp e o formulário no topo, sem carrossel. O PR #541 mexe nessa dobra; este diagnóstico não pede outro visual em cima.
7. **Fundir `/vender` e `/troca`, ou colocar um atalho grande de uma para a outra.** São fluxos diferentes de propósito: um grava lead com foto opcional; o outro monta a mensagem no WhatsApp sem cadastro. O #601 já marca os dois como fluxos cuidados. Unificar muda o caminho de quem só quer chamar no WhatsApp.
8. **Placa, CPF, telefone, chassi ou RENAVAM obrigatórios, ou enviados a um modelo de IA para “precificar”.** Minimização e a regra da loja. O formulário não pede CPF nem dado bancário, e a política diz isso. Precificação por IA seria serviço novo e dado de identificação fora do atendimento humano.
9. **Mandar o que foi digitado para a Meta ou para o GA4.** Já não vai. `trackLead` na avaliação não recebe nome, telefone, placa, km nem observações. Mudar isso para “melhorar a campanha” quebra a regra e o PR #593.
10. **Reescrever título, description ou os três títulos dos passos sem uma medição.** O título já diz a ação. A description já diz gratuidade, compra e troca na região. Os títulos dos passos estão no teste e descrevem o fluxo real. Trocar palavra por sinônimo de busca não melhora a página e ainda cria conflito com o #541.
11. **`Service` ou `Offer` com preço.** Não há preço público desta avaliação. Oferta monetária no JSON-LD inventaria um valor. Sem preço, o tipo não acrescenta o que o FAQ visível já diria.
12. **Checklist longo de documentos na primeira dobra, no estilo “leve CNH, comprovante, ATPV-e e quitações”.** Essa lista é de plataforma que fecha a transferência no produto (texto de blog da InstaCarro). Na Garagem a transferência se combina no atendimento e não há taxa de despachante publicada. Um checklist rígido ou assusta ou mente. Uma resposta curta no FAQ (item 7 do P1) basta.

## Como implementar depois, sem mudar o DNA

Só quando o Lucas autorizar texto novo e o #541 não estiver editando os mesmos arquivos (`bash scripts/agentes-conflitos.sh src/app/(site)/vender`).

Arquivos previstos:

- `src/lib/vender-faq.ts` — o array único de perguntas e respostas. Sem placa, telefone ou documento de exemplo.
- `src/app/(site)/vender/page.tsx` — uma seção **depois** do grid do formulário, mais `<JsonLd data={faqJsonLd(VENDER_FAQ)} />`. Não alterar `STEPS`, o `PageHeader` nem o `WhatsAppButton`.
- `SellForm.tsx` e `privacidade/page.tsx` — só a frase do P2, se esse item for junto. Se o #541 ainda estiver aberto, o P2 espera.
- `src/lib/vender-faq.test.ts` — as oito perguntas existem, nenhuma resposta cita prazo em horas, PIX, laudo, parcela, “Sua Garagem”, showroom para visitar, nem valor em reais. O JSON-LD gerado repete `question` e `answer` iguais ao array.

Esboço, não patch:

```tsx
const VENDER_FAQ = [
  {
    question: "A avaliação tem custo ou eu fico obrigado a vender?",
    answer:
      "Não. A avaliação para venda ou troca é sem taxa e sem compromisso. O retorno sai no WhatsApp, das 8h às 23h, todos os dias. Você só segue se a proposta fizer sentido.",
  },
] as const;

<JsonLd data={faqJsonLd([...VENDER_FAQ])} />
```

O HTML usa o mesmo array em `<details>`, com `<summary>` de pelo menos 48px de altura, no padrão já usado em `src/app/(site)/financiamento/page.tsx`. Filete `bg-brand` ou `bg-brand-gradient` só na borda de 2px, nunca em fundo de seção.

O que o PR futuro precisa continuar passando:

- `src/lib/public-contact-pages.test.ts`: um `WhatsAppButton` na página, antes de `<SellForm>`, três títulos dos passos, a frase das 8h às 23h.
- `e2e/site-melhorias.spec.ts`: o rótulo “Complementar com placa, km ou fotos (opcional)” intacto.
- `npm test`, `npm run lint` e o typecheck. Build de página pode depender de `DATABASE_URL`; o CI é quem decide se o ambiente local não tiver banco.

Não entra nesse PR: pixel, upload de fotos, `/troca`, depoimentos da home, HowTo, FIPE, hero novo.

## Fontes

- Google Search Central, [Changes to HowTo and FAQ rich results](https://developers.google.com/search/blog/2023/08/howto-faq-changes) (8 de agosto de 2023; atualização de 14 de setembro de 2023 sobre HowTo no desktop).
- Google Search Central, [Latest documentation updates](https://developers.google.com/search/updates): 8 de maio de 2026 (FAQ deixa de aparecer a partir de 7 de maio de 2026) e 15 de junho de 2026 (documentação do rich result de FAQ removida).
- Google, [Structured data general guidelines](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) e [Creating helpful, reliable, people-first content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content).
- Google, [QAPage](https://developers.google.com/search/docs/appearance/structured-data/qapage): FAQ escrito pelo site não é `QAPage`.
- [schema.org/FAQPage](https://schema.org/FAQPage) e [schema.org/HowTo](https://schema.org/HowTo). O vocabulário continua válido; o rich result no Google, não.
- NN/g, [Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/), [4 Principles to Reduce Cognitive Load in Forms](https://www.nngroup.com/articles/4-principles-reduce-cognitive-load/) e [Trustworthiness in Web Design](https://www.nngroup.com/articles/trustworthy-design/).
- Lei 8.078/1990 (CDC), art. 6º, III, e art. 37. Lei 13.709/2018 (LGPD), art. 6º, VI, e art. 9º.
- Contraste de mercado, não modelo de copy: [InstaCarro, landing](https://lp.instacarro.com/), [InstaCarro, venda rápida](https://venda.instacarro.com/vender-carro-rapido-online), [Webmotors, vender](https://www.webmotors.com.br/vender-carro), [Webmotors, quanto meu carro vale](https://www.webmotors.com.br/vender-carro/lp/quanto-meu-carro-vale/), [We Buy Any Car EUA](https://www.webuyanycarusa.com/).
- Código da própria loja, citado nas seções acima: `vender/page.tsx`, `SellForm.tsx`, `sell-receipt.ts`, `faq.ts`, `seo.ts`, `site.ts`, `privacidade/page.tsx`, `contato/page.tsx`, `chat-stock.ts` (`CHAT_SELL_REPLY`), `public-contact-pages.test.ts`.
