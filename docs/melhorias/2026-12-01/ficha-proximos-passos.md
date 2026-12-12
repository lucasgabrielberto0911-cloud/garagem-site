# Próximos passos na ficha, perto do preço — pesquisa (sem mudança de DNA)

**Data:** 2026-12-01 (entrega 2026-12-02)  
**Área:** ficha  
**Escopo autorizado:** só pesquisa. Visual, textos, layout e fluxos da ficha **não** mudam neste PR.  
**Loja:** Garagem (domínio suagaragem.net).  
**Pedido original:** na ficha, um bloco “Próximos passos” (vídeo, financiamento em até 60x, troca, visita) perto do preço, bem desenhado e acessível, sem mostrar parcela.

Este documento descreve o que o código **já faz bem**, onde há **lacuna real**, o que **vale** melhorar depois (com prioridade, ganho, risco e fontes) e o que **não vale**. Não há patch no site. Nenhum arquivo de `src/` foi alterado.

PRs abertos que encostam na ficha e **não** devem ser duplicados nem editados em paralelo:

| PR | Por quê importa aqui |
|---|---|
| #594 `cursor/ficha-confianca-60x-25a8` | Quer colocar “Financiamos em até 60x” na faixa de confiança (`VehicleTrustNotes`), logo abaixo do preço no celular. É o lugar certo da **frase**, sem valor de parcela. Este tema não deve repetir o selo. |
| #515 `reserva/ficha-sticky` | Muda `page.tsx`, `globals.css` e `src/lib/ficha-cta.test.ts` (sticky do card no desktop). O teste de ordem dos `h2` da ficha mora nesse arquivo. |
| #583 `reserva/aviso-horario-whatsapp` | Muda `page.tsx` e `VehicleMobileBar` (horário junto ao WhatsApp). |
| #592 `cursor/ficha-lcp-preview-800-4940` | Galeria / capa. Fora deste tema. |
| #582 `reserva/content-visibility-abaixo-da-dobra` | `globals.css`. Não usar ordem visual por CSS para “subir” o bloco. |
| #599 `cursor/videos-reels-site-276e` | Pesquisa de vídeo. A ficha **não publica** o vídeo; o visitante pede pelo WhatsApp. Não propor player nem Reels aqui. |

Arquivos atuais (leitura, sem edição): `src/app/(vehicle)/estoque/[id]/page.tsx`, `src/components/site/VehicleQuickActions.tsx`, `src/components/site/VehicleMobileDossier.tsx`, `src/components/site/VehicleTrustNotes.tsx`, `src/components/site/VehicleMobileBar.tsx`, `src/components/site/TrackedWhatsAppLink.tsx`, `src/lib/site.ts`, `src/lib/vehicle-display.ts`, `src/app/globals.css`, `src/lib/ficha-cta.test.ts`, `e2e/ficha-itens.spec.ts`, `e2e/melhorias-conversao-3.spec.ts`.

---

## 1. O que já está bom e é válido

O bloco pedido **já existe em substância**. Não é uma tela em branco. O que falta é posição no celular, um nome de seção no desktop e um nome acessível fiel ao texto visível. O desenho atual (um WhatsApp verde principal, o resto mais quieto, sem parcela) é o DNA e deve permanecer.

### 1.1 Quatro intenções de verdade, não quatro botões iguais por baixo

Cada caminho abre o WhatsApp com uma frase própria, montada no servidor, com marca **Garagem**, modelo, ano e preço à vista. Vendido não leva preço. A mensagem não é texto que a pessoa digitou num formulário.

| Caminho | Rótulo visível | Mensagem (trecho) | Onde |
|---|---|---|---|
| Financiamento | “Perguntar sobre financiamento” | “quero saber sobre o financiamento” | `formatCustomerVehicleWhatsAppText`, intent `finance` |
| Troca | “Tenho um usado para trocar” | “quero avaliar uma troca” | intent `trade` |
| Vídeo | “Pedir vídeo”, ou “Ver vídeo no WhatsApp” se `hasVideo` | “queria um vídeo dele/dela” | intent `video` |
| Visita | “Agendar visita” | “Quero agendar uma visita… Qual o melhor dia e horário?” | intent `visit` |

Origem da frase: `src/lib/site.ts` (intents) e `buildWhatsAppCarMessage` em `src/lib/vehicle-display.ts`. A ficha passa `intent` separado para interesse, barra fixa, vídeo, financiamento, visita, troca e mesma faixa (`page.tsx`).

Isso já responde “o que eu faço agora?” sem formulário novo, sem simulador e sem serviço pago. O clique continua com `trackingLabel` próprio (`ficha-finance`, `ficha-trade`, `ficha-video`, `ficha-visit`, `ficha-agendar`). Dá para medir depois sem pixel novo e sem mandar texto livre para a Meta ou o GA4.

### 1.2 Hierarquia: um principal, o resto secundário

No desktop, dentro do card do preço:

1. “Falar no WhatsApp” — botão cheio, maior (`size="lg"`).
2. “Agendar visita” — contorno, um só (`hidden lg:block`).
3. Financiamento, troca e vídeo — grade `variant="secondary"`, à vista, abaixo de um filete. **A visita não entra nessa grade** (`visit` não é passado ali). O teste exige isso.
4. Link de texto “Tem carro pra dar na troca?” para `/troca?carro=…` — caminho do formulário, não um segundo botão verde.

No celular a barra fixa é **um** WhatsApp (“Chamar no WhatsApp”). Ela não repete “Agendar visita”. O teste de `VehicleMobileBar` e o e2e `integracao-auditoria` travam isso. A visita do celular mora só em `#proximos-passos`.

Isso está alinhado com a regra de um CTA principal e apoios que não competem com ele (Dealer.com, “3 Steps to Optimize Your CTAs on the VDP”; Dealer Inspire, playbook cap. 4). O e2e `ficha-itens` ainda exige que o botão principal seja **mais alto** que o de financiamento. Qualquer “bloco bem desenhado” que iguale o peso visual quebra esse contrato e o DNA.

### 1.3 O nome “Próximos passos” já existe no celular

`VehicleMobileBlocks` (`lg:hidden`) renderiza uma `<section id="proximos-passos">` com `<h2>Próximos passos</h2>`, sempre aberta, sem acordeão. O e2e `melhorias-conversao-3` confere que a visita aparece ali sem clique. A ordem dos títulos hoje é: Ficha técnica → Próximos passos → Sobre o veículo → Itens e acessórios → Atendimento (`ficha-cta.test.ts`). Carro vendido ou aguardando entrega **não** recebe `quickActions`: o bloco some, e o preço também.

Alvos da grade secundária: `min-h-14` (56 px), acima do mínimo AA da WCAG 2.2 (24 px, critério 2.5.8) e do 44 px do AAA (2.5.5). Foco visível com `ring-brand`. Ícone do WhatsApp marca o destino real (a conversa), não um formulário fantasma.

### 1.4 Financiamento sem parcela, e “60x” já dito onde a oferta é explicada

Na ficha de `main` **não há** “R$” de parcela, simulador nem “em até 60x” dentro dos botões. O card desktop fecha com: “Financiamento e cartão com análise de crédito; condições pelo WhatsApp”. Os testes `ficha-cta` e `ficha-itens` rejeitam `parcela` / `simul`.

“Financiamos em até 60x” e “sujeito à análise de crédito” já estão na home (`HERO_HIGHLIGHTS` e “Negociação clara”) e em `/financiamento` (até 60x nos bancos, cartão em até 18x, usado na troca). A ficha não precisa virar uma segunda página de financiamento.

### 1.5 O que os testes já protegem (DNA)

Um PR futuro que “melhore” o bloco quebrando isto está errado:

- Um só “Agendar visita” no card do desktop; a grade de baixo não recebe `visit`.
- Texto exato “Perguntar sobre financiamento”; principal mais alto que esse link.
- Sem parcela no card.
- No celular, “Próximos passos” é `h2` dentro de `#proximos-passos`, depois da ficha técnica, e a visita de lá usa o nome acessível “Agendar visita: combinar dia e hora pelo WhatsApp”.
- Barra do celular sem visita e sem preço quando vendido.
- `hasVideo` troca “Pedir vídeo” por “Ver vídeo no WhatsApp” (`vehicle-seals.test.ts`).

---

## 2. Lacunas

O DNA (botão verde principal, rótulos atuais, WhatsApp como canal, sem parcela, vendido sem preço) permanece. As lacunas são de **posição**, **rótulo de grupo no desktop** e **nome acessível**. Nenhuma pede um componente novo com cara de card de marketplace.

### 2.1 No celular o bloco não fica perto do preço

Ordem visual abaixo de 1024 px:

1. Foto.
2. Card: título, preço, faixa de confiança (o CSS sobe `[data-trust-notes]` para logo abaixo do preço), fatos (ano, km, câmbio…), selos.
3. Dossiê: **ficha técnica primeiro**, e só então “Próximos passos”.

A grade de financiamento/troca/vídeo do card está em `data-ficha-more-actions` com `hidden lg:block`. No celular ela não aparece. Quem vê o preço precisa passar pela ficha técnica (motor, portas, cidade da loja etc.) antes dos quatro caminhos.

No desktop o oposto: os três caminhos secundários **já estão no card do preço**, debaixo da visita. O que falta ali é o título “Próximos passos”. O grupo é uma `div` sem `h2`, então leitor de tela e quem só varre títulos não acha o assunto (WCAG 2.4.6, títulos e rótulos descrevem o tópico).

“Perto do preço” no pedido do Lucas, lido contra o código, é sobretudo lacuna **de celular**. No desktop a posição já é a do card; o buraco é o nome da seção.

### 2.2 Nome acessível não contém o texto visível (WCAG 2.5.3)

`TrackedWhatsAppLink` põe `aria-label` no `<a>`. Esse atributo **substitui** o texto interno como nome acessível (cálculo de nome do WAI-ARIA). O critério 2.5.3 exige que o nome **contenha** o texto visível, de preferência no começo, para comando de voz e para quem enxerga e usa leitor de tela.

| Texto visível | `aria-label` hoje | 2.5.3 |
|---|---|---|
| Perguntar sobre financiamento | Falar sobre financiamento deste veículo no WhatsApp | Falha. “Perguntar sobre financiamento” não está na frase. |
| Tenho um usado para trocar | Avaliar uma troca deste veículo no WhatsApp | Falha. |
| Pedir vídeo | Pedir vídeo deste veículo no WhatsApp | Ok. A frase visível abre o nome. |
| Ver vídeo no WhatsApp | Ver vídeo deste veículo no WhatsApp | Falha. “deste veículo” parte a frase visível. |
| Agendar visita (na grade) | Agendar visita: combinar dia e hora pelo WhatsApp | Ok. O visível abre o nome. |

O destino (“abre o WhatsApp”) pode ir para `aria-describedby`, não para um `aria-label` que apaga o rótulo. Enquanto o `aria-label` existir, ele precisa começar pelo texto que está na tela.

### 2.3 “Em até 60x” não está na ficha de `main`

A frase aprovada da loja está na home e em `/financiamento`. Na ficha, o botão diz só “Perguntar sobre financiamento”. Quem não saiu da ficha não vê o prazo.

O draft **#594** (ainda não mergeado) leva “Financiamos em até 60x” para a faixa de confiança, que no celular já fica colada no preço. Esse é o sítio certo: uma linha de confiança, não um quinto botão e não um valor. Enquanto #594 não entrar, a lacuna existe. Se entrar, repetir “60x” dentro do botão é redundância e ainda muda o `toHaveText` do e2e.

Cuidado de copy, não de layout: “em até 60x” sem “sujeito à análise de crédito” no mesmo campo de visão soa como prazo garantido. A home já junta as duas ideias. No celular o parágrafo do card que fala em análise está `hidden lg:block`, então a faixa do #594, se ficar só com “60x”, precisa da ressalva **na mesma faixa**. Ver seção 4.

### 2.4 Dois caminhos de troca, de propósito — não um terceiro

“Tenho um usado para trocar” abre o WhatsApp. “Tem carro pra dar na troca?” abre `/troca` com o carro da ficha. São destinos diferentes (conversa e formulário). O comentário da página diz que o antigo “Avaliar meu usado” saiu porque o botão de troca já cobre a conversa. Não é bug. Vira problema se alguém acrescentar um terceiro avaliador.

### 2.5 Não há número da Garagem para estes cliques

Os estudos americanos medem CTR de botão em rede de milhares de sites de concessionária. Aqui os `trackingLabel` existem, mas este repositório não guarda a taxa de clique de `ficha-finance` versus `ficha`. Sem isso, trocar o rótulo “porque nos EUA ‘Calculate Payments’ ganhou” é chute. A medição vem antes de reescrever copy.

---

## 3. O que vale a pena (quando o Lucas autorizar código)

Ordem por impacto real na ficha da Garagem, não por moda de VDP americano. Cada item é um PR **só deste tema**, depois que os drafts que mexem no mesmo arquivo fecharem. Nada disto redesenha o card, troca a cor do WhatsApp, mostra parcela ou cria serviço.

### P1 — Nome acessível igual ao texto visível

| | |
|---|---|
| **Ganho** | Quem usa comando de voz consegue falar o que está escrito. Leitor de tela deixa de anunciar outro verbo (“Falar” / “Avaliar”) no lugar do rótulo. Zero mudança visual. |
| **Risco** | Baixo, se o texto visível e os `trackingLabel` ficarem. O e2e do celular busca o nome acessível longo da visita (`Agendar visita: combinar dia e hora pelo WhatsApp`). Esse pode continuar, porque **já contém** o visível no início. Os que falham são financiamento, troca e “Ver vídeo no WhatsApp”. |
| **Arquivo** | `VehicleQuickActions.tsx` e `TrackedWhatsAppLink` (hoje nenhum PR aberto mexe neles). Não precisa de `page.tsx`. |
| **Fontes** | [WCAG 2.2, 2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name); [APG, nomes e descrições](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/) (`aria-label` tem precedência e apaga o conteúdo). |

Esboço (não aplicado):

```tsx
<a
  href={href}
  aria-describedby={descriptionId}
>
  {label /* "Perguntar sobre financiamento" */}
</a>
<p id={descriptionId} className="sr-only">
  Abre o WhatsApp com este anúncio.
</p>
```

Se for obrigatório manter um `aria-label`, ele começa pelo texto visível inteiro: `Perguntar sobre financiamento. Abre o WhatsApp com este anúncio.` Não inventar “Falar sobre…” no lugar de “Perguntar sobre…”.

### P2 — No celular, o mesmo bloco logo depois do preço, uma vez só

| | |
|---|---|
| **Ganho** | Preço e os quatro caminhos ficam na mesma leitura, antes da ficha técnica longa. É o “What’s my next step?” do playbook da Dealer Inspire, sem botão novo. |
| **Risco** | Médio, e **não agora**. `page.tsx` está nos drafts #515 e #583. `ficha-cta.test.ts` (também no #515) exige a ordem Ficha técnica → Próximos passos. Mudar a ordem visual sem mudar a ordem do HTML (CSS `order`) quebra sequência significativa e ordem de foco (WCAG 1.3.2 e 2.4.3): o leitor de tela continuaria anunciando a ficha técnica primeiro. |
| **Não muda** | Rótulos, grade, `min-h-14`, barra fixa, visita única, sumiço no vendido, ausência de parcela. |
| **Como** | Mover o `<DossierBlock title="Próximos passos">` para **antes** da ficha técnica no dossiê, ou renderizar `VehicleQuickActions` uma vez no fim do card do celular e **tirar** a cópia do dossiê. Nunca os dois. Atualizar o teste de ordem dos `h2` no mesmo PR, quando #515 não estiver editando esse teste. |
| **Fontes** | [Dealer Inspire, Website Playbook cap. 4](https://assets.carsdn.co/images/v1762292979/wp/cc/DI_-Website-Playbook-Chapter-4-Quick-Guide/DI_-Website-Playbook-Chapter-4-Quick-Guide.pdf) (um CTA principal; apoios de troca e financiamento; a pergunta do comprador é “qual é o próximo passo?”); [WCAG 2.2, 1.3.2](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence) e [2.4.3](https://www.w3.org/WAI/WCAG22/Understanding/focus-order). |

Não enfiar a visita na grade do desktop. Lá ela já é o segundo botão, maior que a grade. Igualar os quatro no computador rebaixa a visita e disputa com o verde. O playbook pede um principal, não quatro iguais.

### P2 — “Em até 60x” na faixa de confiança, não num botão novo

| | |
|---|---|
| **Ganho** | O prazo que a loja já promete na home aparece junto do preço, que é onde a pessoa decide se chama. |
| **Risco** | Baixo **se for o #594**, com a ressalva de análise na mesma faixa, sem “R$” e sem mudar `VehicleQuickActions`. Alto se este tema repetir a frase no botão: o e2e exige o texto exato “Perguntar sobre financiamento”, e dois “60x” na mesma dobra cansam. |
| **Copy mínima** | “Financiamos em até 60x, sujeito à análise de crédito.” Sem entrada, sem CET inventado, sem parcela. |
| **Fontes** | Regra da loja; home e `/financiamento` já usam essa fórmula. Base legal na seção 4: não anunciar prestação sem o conjunto do CDC e do Decreto 5.903/2006. |

Este documento **não** pede um PR concorrente ao #594. Se #594 fechar sem a frase “sujeito à análise de crédito” visível no celular, o ajuste é um complemento de copy nesse selo, não um bloco novo.

### P3 — Título “Próximos passos” também no desktop

| | |
|---|---|
| **Ganho** | O grupo que já está no card passa a ter o mesmo nome do celular. WCAG 2.4.6. |
| **Risco** | Baixo se for um `<h2>` com a classe que a ficha já usa (`font-display text-lg font-bold`) **dentro** de `data-ficha-more-actions`, sem mexer nos links. Médio se o `h2` for parar dentro de `VehicleQuickActions` enquanto o dossiê também tem o seu: dois títulos iguais no celular. A saída é o componente aceitar `heading={false}` no dossiê e o desktop usar o padrão. Isso mexe em `page.tsx` ou no default do componente; esperar #515/#583. |
| **Fontes** | [WCAG 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels); [Nielsen Norman, command links](https://www.nngroup.com/articles/command-links/) (ação secundária pode ser link com verbo na frente; explicação curta fica menor, para quem já sabe não precisar ler). Os rótulos atuais já começam por verbo. Não reescrever. |

### P3 — Medir os rótulos que já existem, antes de trocar copy

| | |
|---|---|
| **Ganho** | Saber se financiamento, troca, vídeo e visita realmente perdem clique para o WhatsApp principal, neste estoque. |
| **Risco** | Nenhum no site, se a leitura for dos eventos já disparados (`ficha`, `ficha-agendar`, `ficha-finance`, `ficha-trade`, `ficha-video`, `ficha-visit`). Não criar evento novo com texto do anúncio, placa ou telefone. |
| **Fontes** | Cars Commerce / Dealer Inspire, estudo de 13/11/2025 (rede deles, não a nossa): verbo de ação ganhou de frase passiva, na casa de +0,2 a +0,5 ponto percentual de CTR. O número **não** se transfere para Linhares. Serve só para não trocar “Perguntar sobre financiamento” por “Saiba mais” ou “Simule”. O campeão deles em pagamento foi “Calculate Payments”, que aqui é proibido (seção 4). |

---

## 4. O que não vale a pena, e por quê

### Calculadora, “shop by payment” ou valor de parcela

Os textos de revenda dos EUA empurram prestação na ficha: Space Auto (18/06/2024, “Allow Customers to Shop by Payment”, citando médias da Experian de mercado americano), DealerOn PriceStak, CarNow, o playbook da Dealer Inspire (calculadora ligada ao banco). Isso fala a língua de quem compra por prestação **num mercado em que o site pode mostrar a parcela com taxa, prazo e fees**.

Na Garagem isso é o oposto da regra e do enquadramento brasileiro da oferta de crédito:

- CDC art. 54-B (Lei 14.181/2021): na oferta de crédito ou venda a prazo, informar antes o CET e os elementos, a taxa efetiva mensal, o montante das prestações e a validade da oferta (mínimo de 2 dias). O § 3º exige, no mínimo, CET, agente financiador e a soma a pagar com e sem financiamento. Art. 54-C, II: é vedado indicar que o crédito fecha sem consulta a serviço de proteção ao crédito ou sem avaliar a situação financeira. “Aprovado em 60x” ou “cabe no bolso” sem análise fere esse inciso.
- Decreto 5.903/2006, art. 3º: o preço à vista é obrigatório (a ficha já mostra). Se houver financiamento no anúncio, também entram o total financiado, número, periodicidade e **valor** das prestações, juros e encargos.
- Resolução CMN 4.881/2020, art. 1º e art. 8º: o dever de informar o CET no anúncio é da instituição, e só quando o informe mostra a taxa de juros daquela operação. A ficha da loja não é o contrato do banco. Se um dia a peça mostrar taxa, o CET vai junto. Sem taxa e sem prestação, o art. 8º não se dispara. O que obriga a loja na oferta é o CDC, acima.
- CDC art. 37: omissão de dado essencial da oferta é publicidade enganosa. Uma parcela “a partir de R$ …” sem entrada, taxa, CET e prazo é exatamente essa omissão. Art. 30: a oferta vincula.

“Em até 60x, sujeito à análise de crédito”, sem real, é prazo máximo, não uma oferta de prestação. É o que a home já diz. Inventar parcela sem banco, sem CET e sem o caso da pessoa seria o anúncio incompleto que a norma recusa, e ainda um serviço de crédito que a loja não pediu.

As médias da Experian (prestação média de carro novo/usado nos EUA) não descrevem o estoque de Linhares. Não usar esses números em copy.

### Serviço novo de vídeo, troca ou financiamento

Vídeo no site, spin 360, soft pull, avaliador de usado com API e “digital retail” são produtos pagos de terceiros. A Cox Automotive mostra que comprador gosta de vídeo (estudo GfK 2024: 72% tomaram alguma ação depois de um **anúncio** em vídeo; walkaround ajuda a ver estado). O dado é de anúncio e de conteúdo, não de um player na ficha. A operação da Garagem já é: gravar e mandar no WhatsApp; se o vídeo existe, o botão vira “Ver vídeo no WhatsApp” (#599). Player, Reels ou ferramenta de avaliação nova mudam o fluxo e custam serviço. Fora.

Dois caminhos de troca já bastam (WhatsApp e `/troca`). Pasch Group (agosto de 2025) recomenda não ter duas ferramentas de troca que devolvam ofertas diferentes. Aqui elas não devolvem oferta automática: uma conversa e um formulário. Não acrescentar uma terceira. Também não apagar o link de `/troca` “para simplificar” sem o Lucas: é fluxo de lead que já existe.

### Tirar a visita porque “test drive não converte”

O mesmo material da Pasch diz que o consumidor quase não agenda test drive por botão e sugere remover. O estudo da Cars Commerce, ao contrário, põe “Book / Schedule a Test Drive” como melhor fórmula da categoria, e “Request a Test Drive” como a fraca. Os dois medem **formulário de agenda em site de concessionária americana**. A visita da Garagem é uma mensagem de WhatsApp pedindo dia e hora, que é o canal real da loja, e está coberta por e2e. Remover ou esconder é mudança de fluxo, não uma melhoria transferível. Manter.

### Quatro botões com o mesmo peso, cards novos, dourado, gradiente

Dealer.com: se tudo parece principal, o principal some. Pasch: mais de cinco CTAs na ficha não agrega. GOV.UK (citado em guias de hierarquia) evita dois botões principais na mesma tela; o secundário recua. A ficha já tem verde + contorno + grade quieta. Um bloco “bonito” com quatro cards, ícone novo, fundo de gradiente ou dourado troca a paleta (vermelho `brand`, `asphalt`, `cream`; gradiente só em filete) e compete com o WhatsApp. Não fazer.

Grade de uma coluna com parágrafo em cada item também não: aumenta a altura, pode fazer o link de financiamento ficar tão alto quanto o botão principal (o e2e exige o contrário) e muda o layout que o Lucas pediu para ficar quieto.

### Reordenar com CSS, sticky, ou segundo bloco

- `order` no flex para “subir” Próximos passos sem mudar o HTML deixa a leitura do leitor de tela na ordem antiga (WCAG 1.3.2 / 2.4.3).
- Sticky do card já é o draft #515. Não repetir.
- Segundo “Próximos passos” (card e dossiê) é o erro que o Dealer.com chama de botão redundante.
- Não mexer em depoimento, no formulário “Não encontrou o modelo?” (ele fica abaixo da mesma faixa), na 404, na galeria, nem no pixel. Texto digitado em formulário continua fora da Meta e do GA4. Placa, CPF, telefone, chassi e RENAVAM continuam fora de qualquer IA.

### Trocar os rótulos para o inglês de ação da moda

“Calculate Payments”, “Value Your Trade”, “Get Today’s Price”, “Check Availability” ganharam na rede Dealer Inspire. O primeiro é calculadora. “Get Today’s Price” não cabe: o preço já está no anúncio. “Check Availability” no seminovo deles marca escassez; aqui o status (disponível, reservado, vendido) já está no card, e vendido não mostra preço. Traduzir o rótulo atual para algo mais curto (“Financiar”, “Troca”) piora a WCAG 2.4.4 (propósito do link fora de contexto) e quebra e2e, por um ganho que não foi medido na Garagem.

---

## 5. Plano de implementação, se o Lucas autorizar depois

Um PR, área ficha, **depois** de #515, #583 e #594 fecharem ou de combinarem os arquivos. Sem `prisma`, sem produção, sem preview até o teste final.

1. **P1 sozinho, se quiser o menor diff:** só `VehicleQuickActions.tsx` (+ teste em arquivo novo, por exemplo `src/lib/ficha-proximos-passos.test.ts`, para não brigar com `ficha-cta.test.ts`). Afirmar que o nome acessível de cada link começa pelo texto visível e que o HTML não contém `parcela`, `simul` nem `R$` de prestação. Rodar `npm run test:one -- src/lib/ficha-proximos-passos.test.ts` e o teste já existente de `hasVideo`.
2. **P2 de posição, no PR seguinte ou no mesmo se os arquivos estiverem livres:** mover a seção, uma vez, para antes da ficha técnica no dossiê mobile. Ajustar a lista de `h2` em `ficha-cta.test.ts` **nesse** PR, não num arquivo paralelo que o #515 também edita. Conferir 320, 390, 430 e 1440 px: no desktop a grade continua debaixo da visita; no celular a barra fixa continua o único WhatsApp; vendido continua sem bloco e sem preço.
3. **60x:** não implementar aqui se #594 ainda estiver aberto. Se for preciso completar a copy, a frase inteira é “Financiamos em até 60x, sujeito à análise de crédito.”, na faixa de confiança, nunca dentro do link cujo texto o e2e fixa.
4. **Título desktop:** `<h2>` “Próximos passos” só na coluna `lg`, com `heading={false}` no dossiê para não duplicar.
5. Validar `npm test`, `npm run lint`, `npx tsc --noEmit`. Build pode depender de `DATABASE_URL` neste ambiente; o CI decide. E2E mínimo: `e2e/ficha-itens.spec.ts` e `e2e/melhorias-conversao-3.spec.ts` (visita única, texto do financiamento, bloco aberto, sem parcela). Fotos só com fixture, nunca produção.

Não fazer neste plano: componente visual novo, ícones novos, calculadora, alteração de `globals.css` para `order`, mudança da barra móvel, mudança da galeria.

---

## 6. Fontes

Norma e acessibilidade (valem para a ficha):

- [WCAG 2.2, critério 2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name) e o [texto do TR](https://www.w3.org/TR/WCAG22/).
- [WCAG 2.2, 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), 24 px; a grade já usa 56 px. AAA 2.5.5 é 44 px.
- [WCAG 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels), [1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence), [2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order), [2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context).
- [WAI-ARIA APG, Providing Accessible Names and Descriptions](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/).
- [Nielsen Norman Group, Command Links](https://www.nngroup.com/articles/command-links/) (verbo na frente; explicação secundária; o comando principal continua botão).

Oferta de crédito no Brasil (motivo para não mostrar parcela):

- [CDC, Lei 8.078/1990, arts. 30, 37, 52, 54-B e 54-C](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm) (54-B e 54-C incluídos pela Lei 14.181/2021).
- [Decreto 5.903/2006, art. 3º](https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/decreto/d5903.htm).
- [Resolução CMN 4.881/2020](https://www.bcb.gov.br/content/estabilidadefinanceira/especialnor/Resolu%C3%A7%C3%A3o4881.pdf), art. 1º (âmbito: instituições) e art. 8º (se o anúncio da operação mostra taxa de juros, o CET vai junto).

Prática de VDP (úteis como contraste; números não são da Garagem):

- [Dealer Inspire / Cars Commerce, playbook cap. 4 (PDF)](https://assets.carsdn.co/images/v1762292979/wp/cc/DI_-Website-Playbook-Chapter-4-Quick-Guide/DI_-Website-Playbook-Chapter-4-Quick-Guide.pdf).
- [Cars Commerce, “Which dealer website CTAs work best?”](https://www.carscommerce.inc/strategy/case-study/which-dealer-website-ctas-work-best/), 13/11/2025. Rede Dealer Inspire, cerca de 1 bilhão de impressões e 3.800 sites, seis meses de 2025. Verbo de ação; em pagamento o campeão é calculadora, que esta loja não adota.
- [Dealer.com, “3 Steps to Optimize Your CTAs on the VDP”](https://www.dealer.com/resources/3-steps-to-optimize-your-ctas-on-the-vdp/): um botão em destaque, sem duplicata, sem widget de terceiro competindo.
- [DealerOn, “Optimizing Inventory Merchandising”](https://www.dealeron.com/blog/optimizing-inventory-merchandising-to-boost-engagement-and-sales/), 10/04/2025: preço e CTA visíveis; a promessa do botão tem de ser cumprida pelo time. Busca por prestação é recomendação deles, recusada aqui.
- [Pasch Group, CTA Strategy Review (PDF)](https://www.paschgroup.com/wp-content/uploads/2025/08/Pasch-Group-Resource-CTA-Strategy-Review.pdf), agosto de 2025: teto prático de CTAs, não duplicar ferramenta de troca. A conclusão de “remover test drive” não se aplica ao WhatsApp da Garagem.
- [Space Auto, “10 Easy Ways…”](https://space.auto/blog/10-easy-ways-to-increase-conversions-on-your-dealership-website), 18/06/2024: shop by payment. Citado para explicar a moda, não para seguir.
- [Cox Automotive / GfK, Content Influence Study 2024 (PDF)](https://www.coxautoinc.com/advertising/wp-content/uploads/sites/38/2024/09/Gfk-Content-Influence-Study.pdf): vídeo de anúncio gera ação de pesquisa e contato. Não justifica player novo na ficha.

Isto não é parecer jurídico. A leitura dos artigos é para decidir produto: prazo “em até 60x” com análise de crédito cabe; prestação em real na ficha não cabe.
