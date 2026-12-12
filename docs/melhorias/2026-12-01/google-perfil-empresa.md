# Perfil da Empresa no Google (Garagem, Linhares/ES)

Pesquisa operacional de SEO local 2026. **Não muda o site.** Entrega só este documento.

Área: `seo` (operação no Google; o código do site já tem os ganchos).  
Marca nas artes e no site: **Garagem**. Domínio: `suagaragem.net`. Instagram: `@suagaragem1`.  
PRs vizinhos, não duplicados: [#611](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/611) (SEO técnico/local no site), [#588](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/588) (`ContactPoint` no `AutoDealer`).

---

## 1. Resumo

O Local Pack e o Maps ainda pesam **relevância, distância e destaque**. O Google não vende posição local. O Playbook oficial 2026 do Perfil da Empresa e a pesquisa Whitespark/BrightLocal 2026 (novembro de 2025) convergem: categoria principal, endereço verdadeiro, perfil completo, avaliações com texto e recência, e NAP igual em todos os lugares.

Para a Garagem, o ganho grande **não é código novo**. É operar o perfil como vitrine local: fotos reais do pátio e da equipe, posts semanais, Q&A respondido, pedido de avaliação **depois da entrega** (já existe texto no admin), e produtos só para carros **disponíveis**, com preço à vista e “financiamento em até 60x”, sem parcela.

Três decisões do Lucas travam o resto (sem elas, qualquer “otimização” vira suspensão ou cliente perdido):

1. O perfil é **loja física**, **híbrido** (pátio + entrega) ou **só área de cobertura**?
2. Qual nome está na **fachada permanente** — Garagem ou outro?
3. Qual horário o pátio **recebe gente**, distinto do WhatsApp 8h–23h do site?

Este relatório não inventa rua, CEP, pin no mapa nem URL do Maps. O site também não inventa (`googleMapsUrl` vazio até o admin preencher).

---

## 2. O que já é válido

| Peça | Onde | Por que está certo |
| --- | --- | --- |
| Tipo `AutoDealer` | `src/lib/seo.ts` (`localBusinessJsonLd`) | Subtipo específico de `LocalBusiness`. Search Central pede o tipo mais específico. |
| Sem rua inventada | `isPhysicalAddress()` em `src/lib/site.ts`; teste em `src/lib/seo.test.ts` | Endereço “Combinamos o atendimento pelo WhatsApp” **não** vira `streetAddress` nem `hasMap`. |
| Cidade da loja ≠ cidade do carro | JSON-LD usa Linhares no endereço da loja; cidade do veículo só no admin | Alinha à regra de negócio. |
| `areaServed` | Linhares, Aracruz, Grande Vitória + estado | Combina com `/cidades` e `/seminovos/[cidade]`. |
| `sameAs` / `hasMap` só com URL real | `configuredMapsUrl()` + `publicGoogleUrl()` | Sem placeholder. |
| Selo de avaliações Google | `src/lib/google-reviews.ts`, Admin → Site | Só aparece com nota + quantidade + URL. Não inventa estrela. |
| Pedido de avaliação pós-venda | `afterSaleMessage("satisfacao", …)` em `src/lib/admin-commercial.ts` | 7 dias após a entrega; usa a URL do perfil se existir. Sem desconto em troca de estrela. |
| Depoimentos no site | Admin de depoimentos | **Não remover.** São prova social própria; não substituem o Google. |
| WhatsApp único | `PHONES` em `src/lib/site.ts` | Um número público, alinhado ao CTA principal. |
| Instagram | `@suagaragem1` | Candidato a “perfil social” no GBP. |
| Financiamento | Páginas e ficha | Sempre “em até 60x”, sem valor de parcela. |
| Vendido sem preço | Ficha, card, JSON-LD | Qualquer produto no GBP de carro vendido precisa **sair** (não só esconder preço). |
| LGPD no código | Avaliador, leads, contratos | Placa, CPF, telefone, chassi e RENAVAM não vão para IA. O GBP também não pode recebê-los. |

O site já trata o Google como fonte **externa** (URL + nota digitada no admin). Não há API do Perfil da Empresa, e **não deve haver** neste ciclo: a API Business Information é restrita a parceiros e vira serviço pago.

---

## 3. Lacunas (o que não dá para fechar só com o repositório)

| Lacuna | Impacto | Como fechar |
| --- | --- | --- |
| URL do perfil vazia no default (`site.googleMapsUrl = ""`, `DEFAULT_GOOGLE_REVIEWS`) | Sem `hasMap`, sem selo, sem pedido de avaliação com link | Lucas cola a URL canônica no Admin → Site (e, se quiser, `NEXT_PUBLIC_GOOGLE_MAPS_URL`). |
| Tipo de estabelecimento indefinido no código | Site fala atendimento combinado; Maps exige loja **ou** área de cobertura | Decidir: pátio visitável com placa fixa = mostrar endereço; só entrega = esconder endereço e listar cidades (máx. 20, ~2 h de carro). Híbrido: os dois, com gente no pátio no horário publicado. |
| Horário 8h–23h todos os dias | Google usa “aberto agora” no Local Pack (fator 5 na pesquisa 2026) | Horário do GBP = horário de **venda no pátio**. WhatsApp 8–23 fica na descrição e no site, não como “aberto 23h” se a porta está fechada. Concessionária: horário de **venda de carros**. |
| Nome legal × marca × domínio | `Garagem Motorcycle Ltda` vs marca Garagem vs `suagaragem.net` | Nome do GBP = nome da fachada, sem slogan, sem “seminovos Linhares” no título. Ltda só com prova visual consistente. |
| Produtos (carros) no GBP | Recurso existe para varejo físico; Inventário Local automático é EUA/CA/UK/IE/AU | No Brasil: Editor de Produtos **manual**. Carros não têm EAN. Estoque muda toda semana. |
| Q&A e posts | Zero no repositório (correto) | Rotina humana no perfil, não código. |
| Fotos oficiais do Maps | Agentes **não** baixam fotos de produção nem do Storage | Equipe sobe fotos tiradas no pátio (celular), não um dump do site. |
| Duplicatas / verificação / donos | Fora do git | Um perfil. Vários administradores. Sem senha compartilhada. |
| Citações NAP | Fora do git | Depois do NAP definitivo: Google, Instagram, site, papéis. Sem pasta paga nova. |

---

## 4. O que vale melhorar

Prioridade: P0 nesta semana, P1 no mês, P2 contínuo. Ganho e risco em 1–5.

### P0 — Fundação (sem isso o resto não segura)

| Item | Ganho | Risco | Por quê |
| --- | --- | --- | --- |
| Verificar o perfil (vídeo/postal conforme o Google atribuir) | 5 | 2 | Perfil não verificado não publica foto, post nem resposta. |
| Um único perfil; fundir duplicata | 5 | 4 | Dois pins diluem avaliações e podem suspender. |
| Categoria principal **Concessionária de carros usados** (confirmar o rótulo exato na UI em pt-BR) | 5 | 2 | Categoria principal é o fator nº 1 do Local Pack na pesquisa 2026. “Concessionária de automóveis” disputa com loja de zero km. |
| 1–3 categorias extras **verdadeiras** (ex.: venda de motos se for o caso; financiamento de veículos **só** se o Google oferecer e a loja realmente fizer) | 4 | 2 | 8º fator do pack. Poucas, específicas. “Essa empresa É”, não “TEM”. |
| Nome = fachada | 4 | 5 | Palavra-chave no nome ajuda no ranking (3º fator) **e** é o jeito mais rápido de suspensão se for stuffing. |
| Endereço, pin e placa permanente **ou** área de cobertura honesta | 5 | 5 | Distância e “endereço visível” estão no top 10 do pack. Endereço falso ou coworking = política. |
| Horário de venda no pátio + feriados | 4 | 3 | 96% dos clientes olham horário (Playbook 2026 / Uberall). “Aberto agora” falso gera review ruim. |
| WhatsApp no campo Chat (não SMS + WhatsApp juntos) | 4 | 1 | Conversão. Playbook: 60% preferem WhatsApp. Se os dois existirem, o Google mostra **só SMS**. |
| Site no perfil: `https://www.suagaragem.net/` (home, não landing de anúncio) | 4 | 1 | Diretriz: URL da empresa, não página de rede social. |
| Instagram em “perfis sociais” | 3 | 1 | Playbook 2026. 20% checam rede antes de ir. |
| Dois administradores com e-mail próprio | 4 | 2 | Playbook: um dono único trava o perfil quando a pessoa sai. |

### P1 — Fotos, posts, Q&A, avaliações, produtos

| Item | Ganho | Risco | Por quê |
| --- | --- | --- | --- |
| Pacote mínimo de fotos (3 exterior, 3 interior, 3 produtos/carros, 3 equipe/trabalho) | 5 | 1 | Playbook: +42% pedidos de rota, +35% cliques no site, 90% mais propensos a visitar. |
| Logo e capa reais (vermelho da marca, nunca dourado) | 3 | 1 | Identidade. Capa corta; testar 1024×576 no celular. |
| Posts ≥ 1×/semana (Atualização / Evento; Oferta com cuidado) | 3 | 2 | Pouco peso de **ranking** (BrightLocal: quantidade de posts quase não move pack). Alto peso de **conversão**. Playbook: 5× mais views em perfil atualizado; case Crate & Barrel +31% views no Maps. |
| Q&A: responder em 24–48 h; dono publica FAQ verdadeiro | 3 | 2 | Ranking de Q&A é baixo; sabotagem de concorrente é alta. Resposta vira snippet. |
| Pedir avaliação com link/QR **sem incentivo** | 5 | 3 | Reviews = 20% do pack (era 16% em 2023). Pedir só experiência real. Já há gancho no WhatsApp D+7. |
| Responder avaliações (não precisa ser 100%) | 4 | 1 | 65% escolhem quem responde. Google: seja útil, não vendedor; nas negativas, sem dado pessoal. |
| Editor de Produtos: 6–12 carros **disponíveis** em destaque | 4 | 4 | Carro sem EAN = editor manual. Preço velho e vendido com preço = reclamação e política. |
| Serviços do perfil: “Seminovos”, “Troca”, “Financiamento em até 60x”, “Entrega combinada” | 3 | 1 | Completude. Sem valor de parcela. |
| Insights mensais (buscas, rotas, cliques, chats) | 2 | 1 | Diagnóstico. Sem ferramenta paga. |

### P2 — Site (só se o Lucas pedir um PR **depois**; não neste)

| Item | Ganho | Risco | Nota |
| --- | --- | --- | --- |
| Preencher `googleProfileUrl` + nota reais no admin | 4 | 1 | Já existe UI. Liga selo, JSON-LD `hasMap` e mensagem D+7. |
| UTM só no **link do botão de post**, não obrigatório no campo Site | 2 | 2 | Campo Site deve ser canônico. Posts podem apontar para `/estoque/slug?utm_source=google&utm_medium=organic&utm_campaign=gbp-post`. |
| NAP HTML = NAP do GBP | 3 | 2 | 15º fator do pack. **Não** publicar rua no site se o modelo continuar “combinamos pelo WhatsApp”. Se o GBP mostrar rua, aí sim um PR de `/contato` — e só com ok do Lucas (layout/DNA). |
| Não sincronizar estoque GBP por cron | — | 5 | Serviço novo, chave nova, estoque podre. Manual. |

SEO on-page de landings (`/cidades`, `/marca`, `/financiamento`) fica no [#611](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/611) e no [#609](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/609). Aqui o GBP **aponta** para essas URLs; não reescreve as páginas.

---

## 5. O que **não** vale (e por quê)

| Não fazer | Por quê |
| --- | --- |
| Keyword stuffing no nome (“Garagem Seminovos Baratos Linhares ES”) | Política de representação. Suspensão. |
| Copiar horário 8h–23h do site para o Maps se o pátio não está aberto | “Aberto agora” falso; reviews; fator de ranking vira penalidade de confiança. |
| Mostrar endereço residencial / caixa postal / escritório virtual | Política. SAB deve **ocultar** endereço. |
| Vários perfis (um por cidade atendida) | Um perfil por estabelecimento. Área de cobertura até 20 cidades, ~2 h. |
| Inventário Local / Pointy / POS com código de barras | Só alguns países; carro seminovo não tem EAN de prateleira. |
| Merchant Center + feed de veículos como projeto agora | Pode ser produto de anúncio. **Nenhum serviço pago novo.** |
| Uberall, BrightLocal paid, GBP API de parceiro | Serviço pago. Playbook oficial já cobre o fluxo grátis. |
| Local Services Ads | Anúncio pago. Fora do escopo. |
| Geo-tag em foto “para rankear” | BrightLocal 2026: geo-tag **não** move pack. |
| Encher descrição de promoção e preço | Descrição **não pode** oferta, preço nem link. |
| Post com telefone solto no texto | Google rejeita se o número não estiver no perfil. Use o botão/WhatsApp do perfil. |
| Post de “parcela a partir de R$ …” | Regra da loja. Só “em até 60x”, sujeito a análise. |
| Oferta de “avaliação 5 estrelas = brinde / desconto / tanque cheio” | Engajamento falso. Proibido. |
| Pedir só para quem gostou; pedir texto pronto | Política: não desencorajar nota baixa nem ditar conteúdo. |
| Funcionário avaliando a própria loja | Conflito de interesse. |
| Contas fake para votar no Q&A | Engajamento falso. |
| Publicar placa, CPF, telefone do cliente, chassi, RENAVAM em post, produto, resposta ou foto | LGPD + política de dado pessoal do Maps. |
| Fundo preto / faixa sólida nas fotos do carro | DNA visual da loja. No GBP: foto preenchendo o quadro (cover) ou fundo da **própria** foto desfocada. Preto só no lightbox do **site**. |
| IA pesada / Product Studio (EUA) nas fotos do estoque | Google pede foto que represente a realidade; IA excessiva é recusada. |
| Sincronizar o estoque inteiro no Editor de Produtos | Fica podre em dias. Só destaques, revisão semanal. |
| Deixar carro **vendido** no GBP com preço | Mesma regra da ficha. |
| Mandar texto de formulário do site para Meta/GA4 “porque veio do Google” | Já é regra do site (#593). O GBP não muda isso. |
| Tirar depoimentos do site porque “já tem Google” | Depoimentos ficam. |
| Bloco “Encontre seu próximo seminovo” na ficha | Fora deste tema; regra de ficha permanece. |
| Mudar DNA do site neste PR | Escopo = pesquisa. |

---

## 6. Passo a passo de melhor prática local 2026

Ordem importa. Não poste produto num perfil sem categoria e horário certos.

### 6.1 Reivindicar, verificar, donos

1. Pesquisar no Maps o nome + Linhares. Se existir ficha, **Reivindicar** (`business.google.com/add`), não criar outra.
2. Verificar pelo método que o Google atribuir (vídeo do pátio é comum em 2025–2026). Até 5 dias úteis.
3. **Pessoas e acesso:** dono principal (Lucas) + 1 administrador. Conta Google de cada um. Tirar ex-funcionário.
4. Insights: anotar baseline (buscas, rotas, cliques, ligações, chats) **antes** de mudar categoria/fotos, para medir 30–60 dias depois.

### 6.2 Nome, categoria, descrição

**Nome.** O que está na placa e no wordmark. Candidato alinhado ao site: `Garagem`. Se a fachada disser outro nome de forma consistente, use esse — o Google manda representar o mundo real, não o briefing de SEO.

Proibido no nome: slogan, cidade, “seminovos”, telefone, Ltda (sem prova), ALL CAPS.

**Categoria principal.** A mais específica que complete “esta empresa É”: concessionária / loja de **carros usados**.  
**Secundárias (poucas):** só o que for verdade (motos, se vender; oficina **não**, se não for oficina).

**Descrição (até ~750 caracteres, sem link, sem promoção, sem preço):**

```
A Garagem é uma revenda de seminovos em Linhares, no Espírito Santo.
Trabalhamos com carros (e motos, se for o caso) com procedência conferida,
fotos e vídeo do veículo. Atendemos Linhares, Aracruz e a Grande Vitória.
Combinamos visita, entrega e troca pelo WhatsApp. Financiamento em até 60x,
sujeito à análise de crédito. Não informamos valor de parcela neste perfil.
```

Ajuste o trecho de motos se não houver moto no estoque.

### 6.3 Endereço × área de cobertura

Use **um** modelo. Não misture mentira.

| Vocês… | No GBP | No site (hoje) |
| --- | --- | --- |
| Recebem cliente no pátio, com placa fixa | Endereço completo + pin no portão + horário de pátio. Híbrido: somar área de cobertura (Linhares, Aracruz, Serra, Vitória, etc., ≤ 20, ≤ ~2 h) | Só publicar rua num PR futuro, com ok do Lucas |
| Não recebem no endereço | **Ocultar** endereço; só área de cobertura | Continua “combinamos pelo WhatsApp” — já coerente |
| Endereço de papel sem atendimento | **Não** cria perfil nesse ponto | — |

Sinalização permanente do nome no endereço é exigência para mostrar a rua.

### 6.4 Contato e atributos

- Telefone: o mesmo WhatsApp público `(27) 99633-0706` / `+55 27 99633-0706`.
- Chat: **só WhatsApp**. URL `https://wa.me/5527996330706` (sem texto pré-preenchido com placa).
- Site: `https://www.suagaragem.net/`
- Social: Instagram `https://www.instagram.com/suagaragem1/`
- Atributos: só o que for verdade (acessibilidade, estacionamento, pagamento). Não marcar “financiamento instantâneo” nem atributo de oficina.
- Serviços: lista curta alinhada ao site (`/como-funciona`, `/financiamento`, `/troca`). Preço do serviço: omitir ou “sob consulta”. Nunca parcela.

### 6.5 Fotos e vídeos

Padrão oficial: JPG/PNG, 10 KB–5 MB, ≥ 720×720 recomendado, ≥ 250×250 mínimo, nítida, luz real, **sem filtro/IA pesada**.

Mínimo Google (por tipo): 3 fachada, 3 interior, 3 produto, 3 no trabalho. Extra útil: equipe, pátio de dia e fim de tarde, detalhe de conferência (sem documento com dado pessoal na foto).

**Como fotografar o carro para o visor do Maps (e do site):**

1. Enquadrar o carro preenchendo o quadro (cover). Sem faixa preta em cima/baixo.
2. Se a proporção não fechar: fundo = **a mesma foto** desfocada, nunca cor sólida.
3. Logo/wordmark **Garagem**, acentos em vermelho (`brand` / `#E8181C` no site). Sem dourado.
4. Sem placa legível. Se a placa entrar no quadro, desfocar **só a placa** depois, no celular, sem mandar o original para IA em nuvem.
5. Capa do perfil: pátio ou um carro de estoque atual; recortar olhando o corte circular do Maps no celular.
6. Ritmo: 4–8 fotos novas por semana (chegada, ângulo, equipe). Perfil parado parece estoque morto.

**Egress:** não baixar `/api/fotos/…` de produção nem o bucket. Usar arquivo da câmera/WhatsApp da loja.

Vídeo curto (15–30 s) do pátio ou de um carro: permitido no perfil; não substitui a ficha. Sem trilha com direito de terceiro.

### 6.6 Posts

Tipos oficiais: **Atualização**, **Oferta**, **Evento**. Posts > 6 meses arquivam. Google revisa política antes de publicar.

Playbook 2026: ≥ 1×/semana; visual + texto + data; três tipos ao longo do mês. BrightLocal: volume de posts **não** é fator forte de pack — escreva para quem está no perfil, não para o algoritmo.

Calendário de 4 semanas (exemplo):

| Semana | Tipo | Tema | Botão |
| --- | --- | --- | --- |
| 1 | Atualização | Chegou: Marca Modelo ano, sem preço de parcela | Saiba mais → ficha |
| 2 | Atualização | Como funciona vídeo + procedência | Saiba mais → `/como-funciona` |
| 3 | Evento | Sábado de visita combinada (data/hora reais) | Saiba mais → `/contato` |
| 4 | Atualização | Troca e financiamento em até 60x (sem valor) | Saiba mais → `/financiamento` |

**Atualização — texto modelo:**

```
Chegou na Garagem: Honda Civic 2020, automático, com laudo e fotos.
Atendemos Linhares, Aracruz e Grande Vitória. Combinamos pelo WhatsApp.
Financiamento em até 60x, sujeito à análise de crédito.
```

Botão “Saiba mais” → `https://www.suagaragem.net/estoque/<slug>?utm_source=google&utm_medium=organic&utm_campaign=gbp-post`

**Oferta:** só se houver condição **real** e prazo. Não use para “entrada de R$ X” se isso variar por banco. Preferir Atualização. Serviços financeiros são setor regulamentado: o Google pode recusar post que descreva o produto financeiro.

**Evento:** título + início + fim. Sem horário = o Google assume 24 h naquele dia.

Tom: profissional, sem emoji-spam, sem “melhor de Linhares”, sem dourado na arte.

### 6.7 Perguntas e respostas

Dois canais diferentes:

1. **Perguntas e respostas do perfil** (Maps): qualquer um pergunta; dono responde; a comunidade vota.
2. **Perguntas de inventário** (sim/não: “vocês vendem X?”): responder com honestidade. Mentir viola política.

Rotina:

- Olhar Q&A no celular **todo dia útil** (concorrente pergunta “estão falidos?”).
- Responder como empresa, curto, sem CTA agressivo, sem dado de cliente.
- O dono **pode** publicar a pergunta (a UI trata como da empresa). Isso é FAQ. **Não** criar contas de cliente fantasma para perguntar.
- Não pedir voto. Não encher de palavra-chave (BrightLocal: quantidade de perguntas quase não rankeia).

FAQ para o dono publicar (editar se alguma linha for mentira):

| Pergunta | Resposta |
| --- | --- |
| Vocês vendem seminovos em Linhares? | Sim. A Garagem é revenda de seminovos em Linhares/ES e atende também Aracruz e a Grande Vitória. |
| Posso visitar o pátio? | Combinamos pelo WhatsApp. (Se houver walk-in, diga o horário real do pátio.) |
| Tem financiamento? | Sim, em até 60x, sujeito à análise de crédito. Não divulgamos valor de parcela. |
| Aceitam troca? | Sim. Avaliamos o usado e abatemos na compra. |
| Os carros têm procedência? | Conferimos documentação e histórico antes de anunciar. Detalhes na ficha e no vídeo. |
| O preço do site vale no Maps? | O preço válido é o da ficha do carro disponível. Carro vendido não tem preço. |
| Qual o WhatsApp? | O número do perfil. Não peça CPF nem placa neste canal público. |
| Trabalham no domingo? | WhatsApp todos os dias, 8h às 23h. Visita ao pátio: (preencher). |

Resposta a pergunta tóxica: fato + convite para WhatsApp. Sem briga. Denunciar se for assédio ou fake.

### 6.8 Avaliações

Google permite **lembrar** o cliente de avaliar a experiência real. Proíbe: pagamento, desconto, brinde, “só se for 5 estrelas”, texto ditado, volume artificial, avaliação de funcionário.

Fluxo que já cabe na loja:

1. No computador: Perfil → Ler avaliações → Receba mais avaliações → copiar link e baixar QR (QR **não** gera no app).
2. QR na mesa / comprovante / após a entrega.
3. WhatsApp D+7: o admin **já** anexa a URL se `googleProfileUrl` estiver preenchida. Não acrescentar “pode ser 5 estrelas?”.
4. Não pedir no calor da reclamação.

**Resposta positiva (curta):**

```
Obrigado, Maria. Ficamos felizes que o Civic tenha correspondido. Qualquer coisa, é só chamar no WhatsApp. — Equipe Garagem
```

Não precisa responder todas as 5 estrelas de uma linha; o Google diz para responder quando houver o que acrescentar.

**Resposta negativa (sem PII):**

```
Olá, João. Lamentamos que a experiência tenha ficado abaixo do que combinamos.
Não vamos discutir dados pessoais aqui. Me chama no WhatsApp do perfil
para a gente resolver o que estiver ao nosso alcance. — Lucas, Garagem
```

Nunca publicar placa, valor financiado, atraso de parcela, CPF. Sinalizar avaliação falsa / de concorrente; remoção **não** é garantida.

Meta operacional honesta: crescimento **estável** (fator 14 do pack), texto nas avaliações (fator 9), recência (fator 11). Dez avaliações reais no trimestre > cinquenta no mesmo dia.

### 6.9 Produtos = carros

**Automático (app Inventário Local):** não. País + EAN + PDV. Fora.

**Editor de Produtos (manual):** sim, se a UI “Editar produtos” aparecer no perfil verificado de varejo físico no Brasil. Campos típicos: nome, preço, foto, descrição. Precisa cumprir política do Shopping (sem dado pessoal; catálogo inteiro pode cair se um item violar).

Se “Editar produtos” abrir o **Merchant Center** e ninguém tiver acesso: pedir acesso; **não** criar conta de anúncio nova neste ciclo.

Regras da Garagem no cartão do carro:

- Só `status = disponivel` (e, se quiser, reservado **sem** CTA de compra).
- Preço = preço da ficha. Vendido = **apagar o produto**, não zerar preço.
- Nome: `Honda Civic 2020 EXL` — sem placa.
- Descrição: ano, km, câmbio, combustível, “financiamento em até 60x (análise de crédito)”. Sem parcela, sem chassi, sem RENAVAM, sem telefone do cliente da troca.
- Foto: a mesma lógica de cover / blur da própria imagem.
- Link, se houver campo: URL canônica da ficha.
- Quantidade: 6–12 destaques (mais vendáveis ou recém-chegados), não o estoque inteiro.
- Toda sexta: bater com o admin. Saiu → apaga. Mudou preço → edita.

Perguntas de inventário (“vocês têm Onix?”): Sim/Não verdadeiro. “Às vezes temos; confira o site” é melhor que Sim eterno.

Exemplo de cartão (preencher na UI; não é código do site):

```yaml
nome: Chevrolet Onix 2022 LT
preco: 72900          # inteiro em BRL, igual à ficha; nunca parcela
moeda: BRL
descricao: >
  Seminovo na Garagem (Linhares/ES). Automático, 42.000 km.
  Fotos e vídeo na ficha. Financiamento em até 60x, sujeito à análise.
  Atendemos Linhares, Aracruz e Grande Vitória.
foto: onix-2022-cover.jpg   # arquivo local da câmera, 1:1 ou 4:3 preenchido
url: https://www.suagaragem.net/estoque/chevrolet-onix-2022-lt
```

---

## 7. Plano de implementação

Nada disto entra neste PR. Ordem para um humano (Lucas / operação) e, **depois**, um PR de código se fizer sentido.

### Fase A — 1 sessão (fundação)

1. Decidir loja / híbrido / só cobertura.
2. Reivindicar + verificar.
3. Nome, categoria, horário de pátio, telefone, site, Instagram, Chat WhatsApp.
4. Descrição no modelo da seção 6.2.
5. Segundo administrador.
6. Colar a URL do perfil no Admin → Site (nota e contagem reais). Isso **já** liga selo, `hasMap` e WhatsApp D+7. Sem deploy de código.

### Fase B — 1 sessão (fotos)

7. Tirar o pacote mínimo no pátio (não baixar o site).
8. Logo + capa + 12+ fotos classificadas nos tipos do Google.
9. Conferir corte no Maps Android.

### Fase C — 2 semanas (ritmo)

10. Calendário de posts (seção 6.6).
11. Publicar o FAQ de Q&A.
12. QR de avaliação na entrega + conferir se o D+7 sai com o link.
13. 6–12 produtos; checklist de sexta.

### Fase D — PR de código (opcional, outro tema)

Só com ok do Lucas. Candidatos, cada um em PR próprio:

- Exibir endereço físico em `/contato` **se** o GBP passar a mostrar rua (hoje o site recusa de propósito).
- Campo “horário de pátio” separado do horário de WhatsApp no `site-settings` (hoje um único `hours`).
- Lembrete no admin: “este veículo ainda está no Editor de Produtos do Google?” — **não** API, só checklist.

Não fazer: job que publica produto no Google; integração Merchant Center; compra de ferramenta de reputação.

### Medir (grátis)

No próprio perfil, 30 e 60 dias:

- Buscas (marca vs categoria: “seminovos Linhares”).
- Cliques no site, rotas, ligações, chats WhatsApp.
- Nota, volume e % de avaliações com texto.
- Produtos: impressões, se a UI mostrar.

Sucesso operacional: perfil verificado, horário verdadeiro, fotos reais, 1 post/semana, Q&A sem pergunta órfã > 48 h, D+7 com link, estoque GBP = estoque real dos destaques.

---

## 8. Relação com o código (para um PR futuro, não agora)

Ganchos que **já** existem:

```ts
// src/lib/site.ts — não inventar Maps
googleMapsUrl: "",

// src/lib/google-reviews.ts — selo some sem URL/nota
googleReviewsReady(reviews)

// src/lib/admin-commercial.ts — D+7
afterSaleMessage("satisfacao", nome, veiculo, googleUrl)

// src/lib/seo.ts — hasMap só com URL https real
configuredMapsUrl(mapsUrl, publicGoogleUrl(google))
```

Se um dia o site publicar rua, o teste atual deve **continuar** barrando placeholder:

```ts
// espírito do teste existente em src/lib/seo.test.ts
assert.equal("hasMap" in jsonLdSemUrl, false);
assert.equal(jsonLdComPerfil.hasMap, urlDoAdmin);
```

UTM em post (não no campo Site):

```
https://www.suagaragem.net/estoque/<slug>?utm_source=google&utm_medium=organic&utm_campaign=gbp-post
```

O site já grava primeira origem UTM em `sessionStorage` (`garagem_primeira_origem`). Não enviar o texto digitado no formulário para pixel/GA4.

---

## 9. Fontes

Oficiais Google (consultadas em 2026-12-02):

- [Dicas para classificação local](https://support.google.com/business/answer/7091?hl=pt-BR) — relevância, distância, destaque; perfil completo; reviews; fotos; produtos da loja.
- [Playbook oficial GBP 2026 (PDF)](https://services.google.com/fh/files/helpcenter/official_gbp_best_practices_playbook_2026.pdf) — categoria, descrição, horário, área (~2 h, 20 regiões), atributos, fotos, posts ≥ 1×/semana, social, WhatsApp, reviews + QR, verificação, vários gestores.
- [Diretrizes de representação](https://support.google.com/business/answer/3038177?hl=pt-BR) — nome, endereço, SAB vs loja, um perfil por local, categorias, descrição sem oferta/link, horário de concessionária = venda de carros, produtos/Shopping.
- [Gerenciar endereço](https://support.google.com/business/answer/2853879?hl=en) e [áreas de cobertura](https://support.google.com/business/answer/9157481?hl=pt-BR).
- [Categorias](https://support.google.com/business/answer/7249669?hl=pt-BR).
- [Fotos específicas](https://support.google.com/business/answer/6123536?hl=pt-BR).
- [Posts](https://support.google.com/business/answer/7342169?hl=pt-BR).
- [Chat WhatsApp/SMS](https://support.google.com/business/answer/15013580?hl=pt-BR).
- [Editor de produtos](https://support.google.com/business/answer/9124203?hl=pt-BR).
- [Produtos na loja / Inventário Local](https://support.google.com/business/answer/9934993?hl=en) — elegibilidade EUA/CA/UK/IE/AU + EAN.
- [Perguntas de inventário](https://support.google.com/business/answer/15496277?hl=pt-BR).
- [Editar perfil (Q&A)](https://support.google.com/business/answer/3039617?hl=pt-BR).
- [Gerenciar avaliações](https://support.google.com/business/answer/3474050?hl=pt-BR).
- [Pedir avaliações (link/QR)](https://support.google.com/business/answer/16816815?hl=pt-BR).
- [Dicas de avaliações](https://support.google.com/business/answer/3474122?hl=pt-BR).
- [Conteúdo proibido (fake, incentivo, PII)](https://support.google.com/business/answer/2622994?hl=pt-BR).
- [Donos e administradores](https://support.google.com/business/answer/3403100?hl=pt-BR).
- [Local Business structured data](https://developers.google.com/search/docs/appearance/structured-data/local-business) — atualizado 2026-09-08.

Pesquisa de mercado (opinião de especialistas, não algoritmo oficial):

- [BrightLocal / Whitespark Local Ranking Factors 2026](https://www.brightlocal.com/learn/google-local-algorithm-and-ranking-factors/) — atualizado setembro 2026; survey nov/2025. Pack: GBP 32%, reviews 20%. Top: categoria principal, proximidade, nome, cidade, aberto agora, nota, endereço visível, categorias extras, reviews com texto, pin, recência. Fraco: geo-tag, keyword em resposta/descrição, volume de posts/Q&A. Negativo: fechado, categoria errada, duplicata no mesmo endereço, nota baixa.
- [BrightLocal: WhatsApp no GBP](https://www.brightlocal.com/learn/google-business-profile/optimization/messaging/) — fev/2025; conversão no mobile, não ranking.

Código interno citado: `src/lib/seo.ts`, `src/lib/site.ts`, `src/lib/google-reviews.ts`, `src/lib/admin-commercial.ts`, `src/components/admin/SiteContentEditor.tsx`, `docs/areas/seo.md`.

---

## 10. Checklist de aceite (operação)

- [ ] Um perfil verificado, sem duplicata.
- [ ] Nome = fachada; categoria principal de seminovos; horário de pátio verdadeiro.
- [ ] WhatsApp no Chat; site e Instagram preenchidos.
- [ ] ≥ 3 fotos em cada tipo (fachada, interior, carros, equipe); sem faixa preta; sem placa legível.
- [ ] 1 post na última semana.
- [ ] Q&A do FAQ publicado; perguntas de terceiros com resposta.
- [ ] Link/QR de avaliação; D+7 usando `googleProfileUrl`.
- [ ] Produtos = só disponíveis; sexta sem item vendido.
- [ ] Zero parcela, zero dourado, zero PII, zero incentivo de estrela.
- [ ] Admin → Site com URL + nota reais (selo no site).
- [ ] Depoimentos do site intactos.
