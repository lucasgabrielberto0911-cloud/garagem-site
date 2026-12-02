# Sinais de confiança na ficha — pesquisa (sem mudança de DNA)

**Data:** 2026-12-01 (entrega 2026-12-02)
**Área:** ficha (leitura). Admin e home só como fonte do que já é verdadeiro.
**Escopo autorizado:** só pesquisa. Visual, textos, layout e fluxos do site **não** mudam neste PR.
**Loja:** Garagem (domínio suagaragem.net).
**Pedido original:** procedência, garantia, laudo, revisão, avaliações e selo "Financiamos em até 60x", com microcopy profissional, só do que for verdadeiro e configurável no admin.

Este documento descreve o que o código **já faz bem**, onde há **lacuna real**, o que **vale** melhorar depois (prioridade, ganho esperado, risco e fontes) e o que **não vale**. Não há patch no site.

PRs abertos que encostam na mesma área e **não** devem ser duplicados:

| PR | Por quê importa aqui |
|---|---|
| #594 `cursor/ficha-confianca-60x-25a8` | Já coloca **"Financiamos em até 60x"** em `VehicleTrustNotes` (celular e desktop), sem valor de parcela, e tira a faixa no carro vendido. Não abrir um segundo selo. |
| #515, #582, #583 | Mexem em `src/app/(vehicle)/estoque/[id]/page.tsx` (sticky, `content-visibility`, aviso de horário). Qualquer inserção na ficha espera esses drafts. |
| #592 | Galeria e capa. Não é sinal de confiança, mas ocupa a ficha. |
| #582 | Também mexe em `SiteFooter.tsx`. O selo do Google não deve entrar pelo rodapé enquanto esse PR estiver aberto. |

Arquivos atuais (leitura, sem edição): `src/components/site/VehicleTrustNotes.tsx`, `VehicleInspectionBadge.tsx`, `VehicleSeals.tsx`, `VehicleConditions.tsx`, `VehicleMobileDossier.tsx`, `VehicleVerifiedInfo.tsx`, `GoogleReviewsBadge.tsx`, `Testimonials.tsx`, `src/lib/vehicle-seals.ts`, `vehicle-conditions.ts`, `vehicle-specs.ts`, `vehicle-verified.ts`, `site-content.ts`, `google-reviews.ts`, `seo.ts`, `chat-claims.ts`, `src/app/(vehicle)/estoque/[id]/page.tsx`, `src/app/(catalog)/page.tsx`, `src/components/admin/SiteContentEditor.tsx`, `src/components/admin/vehicle-form/sections/SpecsSection.tsx`, `src/components/admin/VehicleVerifiedPanel.tsx`.

---

## 1. O que já está bom e é válido

A ficha **não está sem confiança**. O que existe é específico, em português da loja, vermelho (`text-brand-light` / filete `border-brand`), e na maior parte **só aparece quando há fato**. Isso é melhor do que uma fileira nova de selos. Baymard (set/2026) trata selo como destaque de diferença real: se o mesmo emblema vai em todo anúncio, ele deixa de informar e o olho passa batido.

### 1.1 A loja e o carro não estão misturados

Há dois níveis, e o código não os troca:

| Nível | O que o cliente lê | De onde vem | Some se não houver fato? |
|---|---|---|---|
| Política da loja | "Vistoriado pela Garagem"; "Garantia de 3 meses (motor e câmbio)"; parágrafo de checagem interna | Texto oficial em `vehicle-conditions.ts` e a linha fixa da ficha | A linha "Vistoriado pela Garagem" fica em todo anúncio **disponível**. A garantia curta usa o texto do carro se o admin preencheu `warranty`; senão, o texto da loja. |
| Este exemplar | Selo "Procedência", selo "Revisões", nota de vistoria do anúncio, bloco "Verificado neste carro" | `VehicleVerifiedInfo` e `Vehicle.inspection` | Sim. Sem texto, sem selo. |

A home já diz as quatro promessas de loja, juntas, sem dourado e sem parcela (`src/app/(catalog)/page.tsx`, `HERO_HIGHLIGHTS` e `REASONS`):

- "Garantia de 3 meses motor e câmbio"
- "Vistoria da loja"
- "Aceitamos seu carro na troca"
- "Financiamos em até 60x"
- no texto longo: "financiamento em até 60 vezes, sujeito à análise de crédito" e "cartão em até 18 vezes"

A ficha não precisa inventar essas frases. Precisa não contradizê-las.

### 1.2 Garantia já é profissional e limitada

`STORE_WARRANTY` em `src/lib/vehicle-conditions.ts` não promete o carro inteiro:

- título: "Garantia de 3 meses (motor e câmbio)"
- resumo: "Garantia comercial de 3 meses para motor e câmbio em todos os seminovos"
- corpo: checagem antes do anúncio; fora desgaste natural, mau uso e manutenção (pneus, pastilhas, filtros); detalhe no WhatsApp

O admin já avisa, no campo do veículo (`SpecsSection.tsx`): "A loja já anuncia 3 meses (motor e câmbio) no site. Preencha só se este carro for diferente." `vehicleWarrantyNote` usa esse texto próprio ("Garantia deste veículo: …") e, vazio, cai no título da loja.

O bloco de condições da ficha (`VehicleConditions` no desktop; "Saiba mais sobre vistoria e garantia" no celular) é editável em Admin → Site (`conditionsTitle`, `conditionsIntro`, `conditionsJson`). Itens com `PREENCHER` não publicam (`publishedConditionItems`).

Isso é configurável e verdadeiro **como política comercial da loja**, desde que a operação continue oferecendo esses 3 meses de motor e câmbio. Não é um selo genérico de "qualidade".

### 1.3 Vistoria da loja não é vendida como laudo

O texto público (`STORE_INSPECTION_BODY`) descreve checagem interna: óleo, fluidos e condição geral, em todo seminovo, antes do anúncio. O hint do admin diz explicitamente que o campo "Vistoria da loja" **não é documento oficial**.

Há um trilho contra texto antigo que parecia laudo:

- `isLegacyStoreInspectionCopy` / `withoutInspectionDisclaimer` tiram a frase de "documento oficial"
- `publicInspectionBadge` **não** gera selo com o parágrafo genérico da loja; só com nota própria do anúncio (`vehicle-specs.ts`)
- `mergeConditions` (`site-content.ts`), se o item de vistoria da loja contém "laudo" ou "cautelar", **recoloca** o texto interno `STORE_INSPECTION_BODY`. O bloco de condições da loja não vira "laudo aprovado" por edição descuidada

No desktop, "Vistoriado pela Garagem" aparece uma vez, perto do preço (`data-ficha-vistoriado`, `lg:flex`). Na faixa `VehicleTrustNotes`, a mesma frase leva `lg:hidden`, para não repetir. No celular, a faixa compacta fica logo abaixo do preço (`VehicleMobileSummary`), que é o lugar certo para uma promessa de loja (Baymard: oferta ligada ao preço fica junto do preço, senão o cliente não sabe se vale para aquele anúncio).

Carro vendido ou aguardando entrega **não** mostra selos, nota de vistoria nem a faixa (`soldOrAwaiting` na `page.tsx`; `sold` no resumo mobile). Financiar um carro que já saiu seria propaganda enganosa.

### 1.4 Procedência e revisão já nascem do que o operador escreveu

`publicVehicleSeals` (`vehicle-seals.ts`) só cria selo com texto não vazio:

- `documentacao` → "Procedência"
- `manutencao` → "Revisões"
- pneus, interior e lataria **não** viram selo (ficam no bloco verificado)
- acessório vira contagem ("1 opcional" / "N opcionais"), e a ficha ainda tira o selo de opcionais da coluna do preço (`seal.id !== "opcionais"`)

O texto em si, até 200 caracteres, mais até duas fotos **do próprio anúncio**, aparece em "Verificado neste carro" (`VehicleVerifiedList` / `VehicleVerifiedSection`). Foto sozinha não publica: item sem texto é descartado (`parseVerifiedItems`). Nada é completado com frase automática.

O chat já recusa, na resposta do modelo, afirmação de unidade que o anúncio não sustenta: laudo cautelar aprovado, sem batida, dono único, revisões em dia, revisado na concessionária, garantia de fábrica, "procedência garantida" (`guardUnitClaims` em `chat-claims.ts`, coberto por `chat-claims.test.ts`). A política da loja ("garantia de 3 meses de motor e câmbio") passa. Isso é o comportamento certo: a ficha mostra o que foi cadastrado; o assistente não inventa o resto.

O laudo da **compra** (aprovado / reprovado / apontamentos, em `purchase-input.ts` e no formulário de avaliação) fica no módulo interno. Não há coluna pública espelhando esse status. Correto: o parecer de compra não é anúncio, e o documento costuma trazer placa, chassi e identificação.

### 1.5 Avaliações reais, sem nota inventada e sem estrela de Google no JSON-LD

Depoimentos da home continuam. O JSON-LD da loja (`localBusinessJsonLd`) só marca `Review` / `AggregateRating` com depoimentos cujo id **não** começa com `seed-` (`page.tsx` da home). O comentário em `seo.ts` deixa isso explícito.

Nota, quantidade e URL do Google Meu Negócio são campos do admin (`SiteContentEditor`, card "Google Meu Negócio"). O selo só é considerado pronto com os três (`googleReviewsReady`). Sem isso o site não inventa avaliação. A URL entra no mapa (`configuredMapsUrl`); a nota **não** é copiada para o `AggregateRating`. O JSON-LD do veículo (`vehicleJsonLd`) não tem `review`, `aggregateRating` nem `warranty`. Também raspa placa, chassi e RENAVAM da descrição.

`GoogleReviewsBadge` já está escrito no tom certo: estrela `text-brand-light` (vermelho, não dourado), nota, quantidade e o texto "avaliações no Google", com link `rel="noopener noreferrer"`. Ele **não está montado** em página nenhuma (ver lacuna 2.4). O componente em si é válido.

### 1.6 Financiamento já tem a frase certa — fora da ficha, e sem parcela

"Em até 60x" é a política publicada na home, em `/financiamento`, em `/como-funciona`, no FAQ, no chat e nas mensagens de lead. Nenhum desses textos mostra valor de parcela, taxa, banco ou "aprovado". A ficha, hoje, no `main`:

- botão secundário "Perguntar sobre financiamento" (`VehicleQuickActions`), que não compete com o WhatsApp principal
- frase no desktop: "Valores sujeitos a alteração. Financiamento e cartão com análise de crédito; condições pelo WhatsApp …" (`page.tsx`)

O draft **#594** é quem leva "Financiamos em até 60x" para a faixa da ficha, sem parcela e sem a faixa no vendido. Enquanto esse PR não entrar, a ficha não repete o "60x" da home. Isso é lacuna de visibilidade, não de política.

### 1.7 O que os testes já protegem

Qualquer PR futuro que "enriqueça" a confiança quebrando isto está errado:

- `vehicle-seals.test.ts` — sem texto, sem selo; procedência e revisão só dos tópicos certos; pneu não vira selo
- `ficha-cta.test.ts` — "Vistoriado pela Garagem" no desktop; badge de vistoria só com nota própria; carro vendido sem badge; a ficha não usa a frase "Procedência verificada"
- `chat-claims.test.ts` — o modelo não afirma laudo, batida, dono único, revisão ou garantia de fábrica da unidade
- `seo.test.ts` — URL do Google vira mapa; nota do Google não é a fonte do `AggregateRating`

---

## 2. Lacunas

Nenhuma lacuna abaixo pede visual novo, faixa dourada, acordeão extra ou outro bloco "por que comprar". O problema é **hierarquia e prova**, não falta de emblema.

### 2.1 "Procedência" e "Revisões" são palavras opacas na primeira tela

O selo diz só "Procedência" ou "Revisões" (`vehicle-seals.ts`). A frase que justifica (IPVA, débitos, revisão aos 58 mil km) está no bloco verificado.

No celular esse bloco vem **depois** de ficha técnica, próximos passos e, quando há, descrição e acessórios (`VehicleMobileBlocks`). Quem está na primeira tela vê o chip e não vê a prova. Baymard: o texto do selo tem de se explicar sozinho na varredura; frase interna ou vaga não serve. "Procedência" não diz o que foi conferido. "Revisões" não diz se foi na concessionária, na loja ou só uma troca de óleo.

A prova já existe. Ela está longe do chip.

### 2.2 "Vistoriado pela Garagem" pode ser lido como certificado deste carro

A linha sai para **todo** anúncio disponível, sem olhar `inspection` nem o tópico `documentacao` (`page.tsx`, por volta da região `data-ficha-vistoriado`). Isso combina com a política ("antes de anunciar, a gente vistoria cada veículo") e com o destaque da home "Vistoria da loja".

O risco não é a frase ser falsa se a operação faz essa checagem. O risco é o cliente ler **laudo cautelar deste chassi**. A cartilha do Procon-PR (2025) pede que a loja diga **o que** a vistoria cobriu: perícia cautelar de mercado, em geral, não abre motor e câmbio e não substitui mecânico de confiança. O parágrafo longo da loja já faz essa distinção (óleo, fluidos, condição geral). A linha curta, sozinha, não.

Não vale trocar a frase por outra "mais forte". Vale, no futuro, a linha continuar curta e o "saiba mais" que já existe continuar sendo o lugar da explicação. Ver prioridade P3.

### 2.3 Não há laudo cautelar público, e o exemplo do admin empurra a afirmação

Não existe campo público com resultado, empresa e data. O que existe:

- texto livre "Vistoria da loja" no veículo, que **pode** aparecer no badge se não for o parágrafo genérico (`publicInspectionBadge` devolve a nota própria, inclusive "Cautelar aprovado")
- placeholder do tópico `documentacao`: "Ex.: IPVA 2026 pago, sem multas, vistoria cautelar aprovada" (`vehicle-verified.ts`)

O trilho de `mergeConditions` segura o **bloco da loja**. Não segura o badge do anúncio nem o texto verificado. Um operador pode publicar "vistoria cautelar aprovada" sem empresa, sem data e sem o PDF em mãos. O art. 30 do CDC integra a publicidade precisa ao contrato; o art. 38 põe o ônus da prova em quem anuncia.

O PDF do laudo **não** deve ir para o site. Laudo cautelar traz placa, chassi e muitas vezes identificação do antigo dono. Publicar o arquivo, ou mandar isso para IA, fere a regra de LGPD desta loja. O módulo de compra já guarda o status; espelhar "aprovado" automaticamente no anúncio também publicaria um parecer interno que pode estar desatualizado ou ser de outra etapa (compra, não entrega).

### 2.4 O selo de avaliações do Google está pronto e não aparece

`GoogleReviewsBadge` não é importado por nenhuma página. A home mostra depoimentos próprios (`Testimonials`). O rodapé usa a URL do Google só para o link do mapa (`SiteFooter.tsx`), não a nota.

Quem decide na ficha não vê "4,8 de 127 avaliações da loja". Vê, na home, depoimentos que o admin publicou. Os dois são coisas diferentes:

- depoimento da home: experiência com a loja, escrita no site, útil para quem chega na home; **não** é avaliação daquele carro
- nota do Google: terceiro, no perfil do Meu Negócio, só se o admin preencheu nota, quantidade e link

Google Search Central não exibe estrelas ricas de `LocalBusiness` / `Organization` quando a própria empresa controla o markup (avaliação "self-serving"), e proíbe agregar nota de outro site dentro do JSON-LD. O código atual **acerta** ao não colocar a nota do Google no `AggregateRating`. A lacuna é só de interface: o componente visual existe e não está na página.

### 2.5 "Em até 60x" ainda não está na ficha do `main`

A home promete. A ficha, no `main`, fala em "financiamento … com análise de crédito" e oferece o botão "Perguntar sobre financiamento". Não diz "60x" ao lado do preço. No celular baixo, a primeira tela é preço + faixa de confiança (vistoria e garantia) + quadradinhos. A frase de análise de crédito do desktop nem entra nessa faixa (`hidden … lg:block`).

O draft #594 fecha exatamente isso, na faixa que já existe, sem simulador. Enquanto ele não mergear, a lacuna continua. Abrir outro PR no mesmo arquivo (`VehicleTrustNotes.tsx`) é conflito, não melhoria.

### 2.6 A linha curta da garantia omite "comercial"

O parágrafo diz "garantia comercial". O título curto, que é o que cabe na primeira tela, é "Garantia de 3 meses (motor e câmbio)". O recorte (motor e câmbio) está lá. A palavra "comercial" não está.

Garantia legal de adequação independe de termo e não pode ser afastada por contrato (CDC, art. 24). O prazo para reclamar de vício aparente em produto durável é de 90 dias (art. 26, II). A garantia comercial de 3 meses de motor e câmbio **soma** um compromisso da loja; não substitui o art. 26 e não cobre o carro inteiro. O texto longo já não diz "única garantia" nem "abre mão". A linha curta, lida sozinha, pode parecer cobertura completa de 3 meses. É microcopy, não mudança de política.

### 2.7 JSON-LD do veículo não repete a garantia visível

`vehicleJsonLd` não tem `Offer.warranty`. Schema.org permite `WarrantyPromise` na oferta (duração em `QuantitativeValue`, escopo). O Google **não** mostra garantia como rich result de produto/carro. Marcar 3 meses no JSON-LD sem ser exatamente o texto visível (e sem tratar carro com `warranty` diferente) cria divergência. Prioridade baixa, seção 5.

---

## 3. O que vale a pena melhorar

Ordem: o que aumenta confiança **com fato que o admin já tem**, sem selo novo e sem segundo PR em cima do #594. Ganho é qualitativo (decisão mais clara, menos leitura errada). Não há número de conversão desta loja que autorize percentual.

### P1 — O chip de procedência e o de revisão levam ao texto que já foi escrito

**O quê.** Manter o chip curto (regra de chip pequeno). O chip "Procedência" e o "Revisões" viram âncora para o bloco "Verificado neste carro", que já mostra a frase e as fotos do anúncio. Não alongar o chip com 200 caracteres na primeira tela (320 px estoura; Baymard pede texto curto **e** autoexplicativo — a âncora resolve os dois: o rótulo continua curto, a prova fica a um toque).

**Ganho.** O cliente vê que "procedência" é o que a loja conferiu naquele carro (IPVA, débitos, o que estiver escrito), não um carimbo vazio. Zero frase nova.

**Risco.** Baixo, se for só `href` para o id que o bloco já tem. Médio se alguém reescrever o rótulo ("Procedência garantida", "100% revisado") ou passar a exibir a frase crua ao lado do preço. Não fazer isso. Não criar selo para pneu, interior ou lataria: o código deixou esses tópicos de fora de propósito, e selo em tudo perde o sinal (Baymard, prática 2).

**Quando codar.** Não editar `page.tsx` enquanto #515, #582 e #583 estiverem abertos. `VehicleSeals` já recebe `optionalsHref`; o mesmo padrão serve para procedência/revisão sem passar pela `page.tsx`, desde que o id do bloco verificado exista nos dois layouts (desktop e dossiê mobile). Conferir os dois.

**Fontes.** Baymard, "What is a UI Badge?" (23/09/2026), práticas 1 e 3. CDC, arts. 30 e 31 (a informação precisa obriga e tem de ser clara).

### P1 — Montar o `GoogleReviewsBadge` que já existe, como nota da loja

**O quê.** Na ficha de anúncio **disponível**, uma linha só, usando `GoogleReviewsBadge` sem mudar o componente: estrela vermelha, nota, quantidade, link para o perfil. A frase ao redor tem de dizer **avaliações da loja no Google**, nunca "avaliação deste carro". Some sozinho quando falta nota, quantidade ou URL (`googleReviewsReady`). Não tirar os depoimentos da home. Não copiar a nota para JSON-LD. Não listar depoimentos da home na ficha: ACV recomenda na ficha só avaliação **daquele** veículo; avaliação geral da loja fica num lugar de loja (a home já é esse lugar) mais este ponteiro.

**Ganho.** Prova social de terceiro no momento do WhatsApp, com dado que o admin já configura. Se o admin não preencheu, a ficha continua como hoje.

**Risco.** Médio se a nota do admin estiver velha (não há campo "conferido em") ou se o visual parecer estrela do anúncio. Mitigação: a linha não fica no lugar do preço; o link abre o Google, onde a nota se confere; não há `AggregateRating` no `Car`. Baixo risco de conflito se **não** passar por `SiteFooter.tsx` (#582) nem por `page.tsx` da ficha enquanto os drafts da ficha estiverem abertos — o encaixe natural, depois que a `page.tsx` liberar, é ao lado da faixa de confiança ou no bloco "Atendimento", que já fala da loja e não do carro. Encaixar dentro de `VehicleTrustNotes` **agora** colide com o #594.

**Fontes.** Google, Review snippet: não agregar avaliação de outro site; `LocalBusiness` com review controlado pela própria empresa não ganha estrela rica ([guia](https://developers.google.com/search/docs/appearance/structured-data/review-snippet), [post de 2019](https://developers.google.com/search/blog/2019/09/making-review-rich-results-more-helpful)). ACV, merchandising de VDP: depoimento daquele veículo na ficha; avaliação geral da empresa em outro ponto de destaque. Baymard, selo só quando muda a decisão e não repete o que já está na página (os depoimentos continuam na home; aqui é o atalho).

### P2 — Uma frase "Financiamos em até 60x", e só se o #594 não entrar

**O quê.** Não abrir PR paralelo. Se o #594 mergear, esta lacuna fecha: a faixa de confiança ganha a frase, sem parcela, e o vendido fica sem a faixa. Se o #594 for recusado, a mesma frase entra **nessa faixa**, uma vez, no mesmo bloco em que já estão vistoria e garantia. A ressalva "sujeito à análise de crédito" precisa continuar visível no mesmo contexto (a frase de desktop já existe; no celular ela hoje não está na primeira tela — o texto da faixa ou o `aria` da linha tem de carregar a ressalva, senão "60x" fica solto).

Não criar campo no admin para ligar/desligar. A política está na home, no FAQ, no chat e em `/financiamento`. Um interruptor só na ficha faz a ficha mentir ou a home mentir. Carro consignado continua coberto pela mesma política; não há, no código, regra de que consignado não financia.

**Ganho.** Quem está no preço vê a condição que a home já anuncia, no lugar em que Baymard viu a oferta ser entendida (junto do preço, não num banner distante).

**Risco.** Baixo se for uma linha de texto na faixa existente. Alto se virar simulador, "a partir de R$ …", taxa, banco ou "pré-aprovado". Aí deixa de ser selo e vira oferta de crédito: CDC art. 52 (juros, número e periodicidade das prestações, soma com e sem financiamento) e art. 54-B (CET, taxa efetiva mensal, montante das prestações, validade mínima de 2 dias, agente financiador). A loja não tem esses números por carro e a regra do projeto proíbe valor de parcela. A frase "em até 60x", com análise de crédito e sem prestação, é o máximo honesto.

**Fontes.** Baymard, desconto e oferta especial longe do preço geram desconfiança (o raciocínio vale para a condição de pagamento). CDC arts. 52 e 54-B (Lei 14.181/2021), texto compilado do Planalto. Procon-ES: juros e CET quando há parcelamento de fato.

### P2 — Laudo só como frase conferida, e o placeholder para de sugerir cautelar

**O quê.** Dois passos, o primeiro sem mudar o site público:

1. No admin, o exemplo de `documentacao` deixa de dizer "vistoria cautelar aprovada". O exemplo passa a ser o que a loja pode afirmar sem empresa de perícia: IPVA, multas, restrição, o que o operador conferiu. O hint do campo de vistoria ("não é documento oficial") permanece.
2. Se, e só se, a operação passa a ter cautelar com frequência e quer anunciar: um trio opcional no admin do **veículo** (não no módulo de compra) — resultado que o operador marca como publicável, nome da empresa, data. A ficha mostra uma frase só, do tipo "Laudo cautelar aprovado em março de 2026, pela {empresa}". Sem PDF, sem placa, sem chassi, sem RENAVAM, sem "sem batida" e sem "original". Vazio = a ficha continua com a vistoria da loja, nunca com um selo "Laudo" apagado ou "sob consulta" que parece defeito.

Não promover o status interno de compra. Não mandar o laudo para IA.

**Ganho.** Alto só nos carros em que o documento existe e está na mão: o anúncio fica verificável (art. 36, parágrafo único: quem anuncia guarda a prova). Nos outros carros, o ganho do passo 1 é não induzir o operador a escrever uma frase que o art. 38 obriga a provar.

**Risco.** Alto se o passo 2 virar selo padrão, se "aprovado" sair sem data e empresa, ou se o PDF for parar em `/api/fotos` ou no chat. A cartilha do Procon-PR lembra que "laudo" e "periciado" exigem dizer o que foi visto; o laudo não avalia o desgaste interno de motor e câmbio e não apaga a garantia legal.

**Fontes.** CDC arts. 30, 31, 36, 37 e 38. Procon-PR, cartilha de seminovos e usados (janeiro/2025), seção "Vistoria, perícia ou laudo cautelar". Regra interna de LGPD (placa, CPF, telefone, chassi, RENAVAM fora de IA e fora do anúncio).

### P3 — A linha curta da garantia diz "comercial"

**O quê.** Onde a primeira tela já diz "Garantia de 3 meses (motor e câmbio)", a palavra "comercial" entra, no mesmo tamanho e no mesmo lugar. O parágrafo longo não muda. Não acrescentar aula de CDC, art. 26 nem "você também tem 90 dias" na ficha: alonga, muda o tom e não foi pedido. Não escrever "única garantia".

**Ganho.** A linha curta fica alinhada ao parágrafo que já é verdadeiro. Menos chance de o cliente achar cobertura de lataria, pneu e elétrica.

**Risco.** Baixo. É uma palavra, não um bloco. Médio se alguém "completar" a garantia com prazo legal, peça de desgaste ou garantia de fábrica. O chat já bloqueia garantia de fábrica inventada; a ficha não deve reabri-la.

**Fontes.** CDC arts. 24 e 26. Texto atual de `STORE_WARRANTY`.

### P3 — Ligar a linha "Vistoriado pela Garagem" ao texto que já explica a checagem

**O quê.** A linha curta permanece. Ela aponta para o disclosure "Saiba mais sobre vistoria e garantia" (mobile) e para `VehicleConditions` (desktop), que já dizem óleo, fluidos e condição geral, e que já recusam virar laudo. Sem frase nova.

**Ganho.** Pequeno. Desfaz a leitura de "certificado deste chassi" sem apagar a política da loja.

**Risco.** Baixo se for âncora. Alto se a linha for reescrita para "laudo", "perícia" ou "aprovado".

**Fontes.** Procon-PR, cartilha 2025 (dizer o que a vistoria cobriu). Baymard: selo universal em todo item perde força; aqui ele é política de loja, então o valor está na explicação, não num segundo emblema.

---

## 4. O que não vale a pena, e por quê

### 4.1 Uma faixa nova com seis ícones

Procedência, garantia, laudo, revisão, avaliações e 60x **já têm casa**: faixa de confiança, selos, bloco verificado, condições, home, depoimentos. Outra faixa repete, empurra o WhatsApp e fere a prática da Baymard de não selar tudo. O gradiente da marca continua só como filete; dourado está fora.

### 4.2 Simulador, parcela, "a partir de", banco ou "pré-aprovado"

Mostrar prestação sem CET, taxa mensal, soma total e agente financiador é oferta de crédito incompleta (CDC arts. 52 e 54-B). A loja não calcula isso por carro e a regra do projeto proíbe valor de parcela. "Em até 60x" com análise de crédito é o teto. Cartão em até 18x já está na home e no FAQ; não misturar 18x com 60x no mesmo selo (o chat já separa os dois).

### 4.3 Interruptor no admin só para o selo de 60x

A frase não é opcional por anúncio. Está na home, no FAQ, no chat e na página de financiamento. Um booleano a mais cria divergência. Configurável de verdade, hoje, são a garantia **deste** carro (`warranty`), a nota de vistoria **deste** carro (`inspection`), os textos verificados e os itens de condições da loja. Isso basta.

### 4.4 Publicar o PDF do laudo, ou gerar procedência por API paga

O arquivo identifica o veículo e, em geral, pessoas. Download do storage também estoura egress. Serviço pago novo (consulta de histórico, "olho no carro", widget tipo CARFAX) está fora do pedido e fora da regra de não criar serviço pago. No Brasil o equivalente útil é o laudo que a loja já pagou, resumido numa frase com empresa e data, não um widget.

### 4.5 Selo padrão "Laudo aprovado", "sem batida", "dono único", "original", "revisado na concessionária"

Nenhum desses fatos é política da loja. O chat já os trata como afirmação de unidade que o consultor confirma. Colocar no chrome da ficha tornaria verdadeiro, para todos os carros, o que o guard do chat existe para impedir. Art. 37 (publicidade enganosa, inclusive por omissão) e art. 66 (afirmação falsa sobre qualidade e garantia) são o custo.

### 4.6 Trazer os depoimentos da home para cada ficha, ou estrela no JSON-LD do carro

Depoimento é da loja, não daquele seminovo. Repetir o carrossel na ficha sugere que aquelas pessoas avaliaram **aquele** carro (ACV: na VDP, só review do veículo). Tirar da home está proibido pelo pedido. `AggregateRating` no `Car`/`Offer` com nota do Google viola o guia do Google ("don't aggregate reviews from other websites") e a regra de o markup bater com o que a página mostra. O `AggregateRating` atual, na home, com depoimento real e visível, pode continuar; não se estende à ficha. Estrela rica de `AutoDealer` controlada pela própria loja o Google não exibe (guia de review snippet e de local business). Não vale "otimizar" isso.

### 4.7 `WarrantyPromise` no JSON-LD

Schema.org aceita `Offer.warranty`. O rich result de produto do Google não usa esse campo para mostrar garantia, e a duração teria de ser 3 `MON` **só** quando o carro não tem `warranty` próprio. Texto livre ("garantia de fábrica", "6 meses") não vira número sem alguém parsear errado. Ganho de busca: nenhum demonstrado. Risco: o JSON dizer 3 meses e a tela dizer outra coisa. Só faria sentido depois da linha visível ser a única fonte, e mesmo assim é P3 fraco — abaixo de não fazer.

### 4.8 Reescrever "Vistoriado pela Garagem", o bloco de condições ou o tom da ficha

A frase é curta, específica e igual à da home. O parágrafo já limita o que a checagem é. Trocar por copy "mais premium" muda o DNA sem prova nova. O mesmo vale para um bloco "Encontre seu próximo seminovo" (a ficha não deve ganhá-lo) e para mover o formulário "Não encontrou o modelo?": estão fora deste tema e já têm regra própria.

### 4.9 Confiança em carro vendido

Preço, selos, badge de vistoria e faixa já saem. "Financiamos" num anúncio encerrado é oferta de um carro que não está à venda. Manter assim, inclusive no #594.

### 4.10 Segundo PR em `VehicleTrustNotes` ou em `page.tsx` agora

#594 está em `VehicleTrustNotes.tsx`. #515, #582 e #583 estão na `page.tsx` da ficha. #582 também está no rodapé. A pesquisa fecha o tema. Implementação, se o Lucas pedir, entra **depois** desses drafts, num PR só, nos arquivos que tiverem ficado livres, reusando componente e texto que já existem.

---

## 5. Fontes

- Baymard Institute, Carl MacDonald, "What is a UI Badge?" (23/09/2026): selo só para diferença que muda a decisão; poucos selos; texto curto e concreto. https://baymard.com/blog/badge-ui
- Baymard Institute, "How to Display Price Discounts on the Product Page": oferta ligada a preço, longe do preço, é mal interpretada ou ignorada. O mesmo lugar (junto do preço) é o da condição "em até 60x", não de um banner genérico. https://baymard.com/research-articles/product-page-price-discounts
- Google Search Central, Review snippet (`Review`, `AggregateRating`): não agregar nota de outro site; `LocalBusiness`/`Organization` com review controlado pela própria entidade não é elegível a estrela rica. https://developers.google.com/search/docs/appearance/structured-data/review-snippet
- Google Search Central Blog, "Making Review Rich Results more helpful" (16/09/2019), ainda referenciado pelo guia atual. https://developers.google.com/search/blog/2019/09/making-review-rich-results-more-helpful
- Google, Local business structured data: `aggregateRating` e `review` só são recomendados para quem coleta avaliação **de outras** empresas. https://developers.google.com/search/docs/appearance/structured-data/local-business
- Schema.org, `Offer.warranty` → `WarrantyPromise`. Útil como vocabulário; não como rich result. https://schema.org/warranty e https://schema.org/Offer
- CDC, Lei 8.078/1990, texto compilado do Planalto: arts. 24 e 26 (garantia legal e 90 dias em durável), 30 e 31 (publicidade integra o contrato; informação clara), 36 a 38 (guarda da prova, publicidade enganosa, ônus de quem anuncia), 52 e 54-B (oferta de crédito e CET, este incluído pela Lei 14.181/2021). https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm
- Procon-PR, cartilha "Dicas para compra de carros seminovos e usados" (arquivo de janeiro/2025): dizer o que a vistoria ou o laudo cobriu; laudo não dispensa mecânico; documentação de procedência, revisão de manual, multas e IPVA. https://www.parana.pr.gov.br/sites/default/arquivos_restritos/files/documento/2025-01/1301_cartilhaveiculos_0.pdf
- Procon-ES, práticas comerciais: no parcelamento de fato, informar juros e CET. https://procon.es.gov.br/praticas-comerciais-2
- ACV Auctions, "Vehicle Merchandising Best Practices": histórico e inspeção com link ou prova, não slogan; na ficha, review daquele veículo; review geral da empresa em outro destaque; garantia com o que cobre. https://www.acvauctions.com/blog/best-practices-digital-car-merchandising
- Cars.com / Dealer Inspire, playbook de VDP: calculadora de pagamento é caminho de loja que **tem** taxa do banco. Aqui esse caminho está rejeitado de propósito (sem parcela). CTA principal único; financiamento fica secundário — a ficha já faz isso com o WhatsApp na frente e "Perguntar sobre financiamento" atrás. https://www.carscommerce.inc/strategy/strategy-guide/website-playbook-chapter-4/

---

## 6. Se for implementar depois

Um PR só, depois que #594 e os drafts da `page.tsx` saírem do caminho. Sem mudança de DNA: mesmos componentes, mesmos textos oficiais, chip pequeno, vermelho, sem dourado, sem parcela, sem PDF, sem depoimento removido da home, sem `revalidatePath("/estoque/[id]", "page")`. O que mudaria dado público (frase de garantia, selo do Google vindo de `SiteSettings`) já passa por `site-settings` / `revalidatePublicStock` nos fluxos atuais do admin; não criar tag nova sem necessidade.

Ordem sugerida, se o Lucas pedir código: P1 âncora dos selos, P1 badge do Google, P3 "comercial" na linha curta, placeholder do admin (passo 1 do laudo). O 60x fica com o #594. O laudo estruturado (passo 2) só com decisão explícita de que a loja vai anunciar cautelar com empresa e data.
