# Qualidade dos anúncios: OLX, Webmotors, iCarros e Facebook Marketplace

Pesquisa só. Nenhum código do site, admin, feed ou fluxo público muda neste PR. Data: 2026-12-01. Área: operação comercial nos portais (não é ficha, estoque, home nem `api/meta`).

**Marca nas artes e nos textos:** Garagem. O domínio `suagaragem.net` e o Instagram `@suagaragem1` identificam a loja; não criar ocorrência nova visível de “Sua Garagem”. Perfil atual no hub `/links`: Marketplace `facebook.com/marketplace/profile/100088276301643/` e OLX `olx.com.br/perfil/garagem-motors-0b087f65`. Webmotors e iCarros **não** entram nos links padrão do site.

**Regras da loja que o anúncio de portal também obedece:** preço à vista no campo de preço; financiamento só como “em até 60x” (sujeito à análise de crédito), **sem valor de parcela**; vendido some do portal no mesmo dia e **não** leva preço; cidade do veículo não vira texto de vitrine pública (nos portais a localização é a da loja: Linhares/ES); fotos reais da unidade, sem faixa preta nem cor sólida de fundo; placa, CPF, telefone do cliente, chassi e RENAVAM **nunca** vão para IA (Jev, chat, avaliador).

---

## 1. Resumo

Os quatro canais vendem o mesmo estoque, mas o comprador vê recortes diferentes: miniatura + preço na busca, galeria depois do clique, chat com relógio curto. Qualidade não é “texto bonito”. É **preencher os campos que viram filtro**, **capa que para o polegar**, **galeria que responde a dúvida antes da mensagem**, **preço igual ao do site** e **resposta em minutos no horário de atendimento**.

O admin da Garagem já mede qualidade do **anúncio do site** (fotos, versão, km, câmbio, combustível, opcionais, legenda). Isso é a matéria-prima. Não substitui o checklist de cada portal: título automático na OLX Autos, proibição de logo na Webmotors, nove ângulos no guia iCarros, recorte quadrado e teto de 20 fotos no Marketplace/catálogo Meta.

O maior ganho, com risco baixo, é operacional: um **pacote único de 16 a 20 fotos na ordem fixa**, um **bloco de descrição por unidade** (fatos daquele carro, não da montadora) e um **SLA de resposta**. Código no site só entra depois, em PR próprio, se o Lucas quiser copiar texto/checklist no admin — e ainda assim **sem** publicar sozinho nos portais e **sem** serviço pago novo.

---

## 2. O que já é válido

### 2.1 Cadastro interno (matéria-prima)

| Recurso | Onde | Por que vale para portal |
| --- | --- | --- |
| Nota e conselhos de anúncio | `src/lib/listing-present.ts`, `src/lib/listing-quality.ts`, `ListingQualityCard` | Mira 8 fotos (frente, traseira, laterais, interior, painel). Penaliza capa fraca, versão vazia, km vazio, câmbio em conflito com a versão, combustível vazio, opcionais pobres, legenda genérica. |
| Checklist de publicação | `src/lib/stock-quality.ts`, `PublishChecklist` | Capa, marca, modelo, preço, ano, km, câmbio, combustível, cor, divergência preço×legenda. |
| Prévia | `ListingPreview.tsx` | Prévia do **card do site** (4:3, `object-cover`), não do recorte da OLX nem do quadrado do Marketplace. |
| FIPE + média do estoque | `FipeFields.tsx`, `src/app/api/admin/fipe/route.ts` | Preço com âncora, sem aplicar sozinho. |
| Legenda sem placa na ficha pública | `publicVehicleDescription()` | Linha de placa some no site; o cadastro interno pode guardar o que o portal exige. |
| Jev julga só a legenda | `parseListingDraft()` ignora placa, cidade e custo; `LISTING_QUESTIONS.legenda` pede fato verificável | Alinhado à LGPD: IA não recebe placa/chassi/CPF. |
| Garantia oficial | `STORE_WARRANTY` em `vehicle-conditions.ts` | “Garantia comercial de 3 meses para motor e câmbio”, checagem na loja, exclusões (desgaste, mau uso, pneus, pastilhas, filtros). Usar **esta** frase, não “revisão completa”. |
| Financiamento | home, `/financiamento`, FAQ | “Em até 60x”, sujeito a crédito. Sem parcela. |
| Origem de lead | `src/lib/lead-origin.ts` | Já classifica `olx` e `marketplace`. **Não** classifica Webmotors nem iCarros. |
| Hub `/links` | `DEFAULT_LINKS` em `site-links.ts` | OLX e Marketplace da loja já estão. |
| Feed Meta (anúncios pagos de estoque) | `src/lib/catalog-feed.ts`, runbook `docs/runbooks/meta-catalog.md` | CSV de veículos próprios disponíveis, `vehicle_id` = CUID (não VIN), `dealer_name` = Garagem, até **8** imagens JPEG, preço em BRL, UTM `meta/dinamico/catalogo_veiculos`. **Não** cria anúncio orgânico no Marketplace. |

### 2.2 O que as plataformas já acertam (e a loja deve aproveitar)

- OLX: anúncio com foto tem prioridade na busca; Autos tem até 20 fotos; preço total é obrigatório; campos de filtro (quando preenchidos) fazem o carro aparecer na busca filtrada.
- Webmotors: borrar placa e números nas fotos; visibilidade sobe com quantidade e qualidade de foto; preço deve estar no mercado (tabela Webmotors / FIPE).
- iCarros (material oficial da revenda): ofertas com fotos teriam **cinco vezes mais visualizações**; o carro deve ser o único objeto da imagem; fotos de arquivo/divulgação são proibidas.
- Meta catálogo: descrição **sem** texto promocional e **sem** links; no máximo 20 imagens de até 4 MB; no recorte Marketplace do catálogo, mínimo 2 fotos; `title` deve carregar ano, marca, modelo e versão — não parcela.

### 2.3 Evidência de tempo de resposta (não é “achismo de vendedor”)

Os estudos abaixo **não** medem fechamento de seminovo em Linhares. Medem o que acontece quando o interessado manda a primeira mensagem e some. Usar como teto operacional, não como garantia de venda.

| Fonte | O que mediu | Número que importa |
| --- | --- | --- |
| Oldroyd, McElheran e Elkington, *The Short Life of Online Sales Leads*, Harvard Business Review, mar/2011 | 1,25 milhão de leads; 42 empresas | Contato em até 1 h: quase **7×** mais chance de qualificar do que 1 h depois; **60×** mais do que esperar 24 h. |
| InsideSales / XANT, Lead Response Study 2021 | 5,7 milhões de leads inbound; 55 milhões de atividades; 400+ empresas | Conversão **8×** maior nos primeiros **5 minutos** vs. 6 minutos ou mais. Só 0,1% dos leads foram trabalhados nessa janela. |
| Musalem, Olivares e Yung, *Operations Research*, 2023 | Call center de seguro auto (estudo revisado por pares) | Conversão cai **31%** se a primeira ligação vai de 5 para 30 minutos. |

Para a Garagem: no horário de loja, a meta útil é **primeira resposta humana em até 5 minutos** no chat da OLX, Webmotors, iCarros e Messenger do Marketplace. Fora do horário, resposta automática só para **confirmar recebimento e horário**, sem inventar parcela nem disponibilidade falsa. O site já tem aviso de horário no WhatsApp (PR `#583` em rascunho); os portais ainda não têm o equivalente operacional documentado.

---

## 3. Lacunas

1. **Não existe playbook de portal no repo.** `docs/pesquisas/2026-11-04-admin-anuncios.md` trata o painel (FIPE, lista, wizard). Não há checklist OLX/Webmotors/iCarros/Marketplace.
2. **A nota do admin mira o site**, não o recorte de cada canal. 8 fotos “fecham” a nota; OLX e Marketplace cabem 20; iCarros publica 9 ângulos como piso de qualidade; o feed Meta só envia 8 (`CATALOG_IMAGE_SLOTS`).
3. **Título do site ≠ título do portal.** `buildVehicleFullLabel()` (marca + modelo + versão curta + ano) é o padrão certo de busca. Na OLX Autos o título **não se edita** (gerado por IA a partir dos campos). Na Webmotors/iCarros o título visível mistura ficha + o que o anunciante escreve. No Marketplace orgânico o título costuma ser o que o vendedor digita; no catálogo Meta o `title` já sai de `buildVehicleFullLabel()`.
4. **Prévia do admin não simula portal.** 4:3 com `cover` não mostra o quadrado 1:1 do Marketplace nem a compressão OLX (a própria OLX admite rebaixar para 640×480).
5. **Origem de lead incompleta.** `utm_source=olx` e Marketplace existem; Webmotors e iCarros caem em `outros`.
6. **`/links` sem Webmotors/iCarros.** Só faz sentido adicionar se a loja de fato anuncia lá com perfil estável — e isso é conteúdo de `/links`, PR separado, sem inventar URL.
7. **Feed Meta ≠ Marketplace orgânico.** Desde 30/01/2023 a Meta **descontinuou** criar anúncio de veículo pela Página (Brasil incluso). O perfil no `/links` é o caminho orgânico. O CSV é Automotive Inventory Ads (pago). Confundir os dois gera trabalho inútil (esperar que o feed “suba sozinho” no Marketplace grátis).
8. **Descrição do feed, no fallback SEO**, pode citar WhatsApp (`vehicleSeoDescription`). A spec da Meta pede descrição **sem** texto promocional e **sem** links. Lacuna da área `api/meta`, **outro PR**.
9. **Placa é obrigatória na OLX** (“é obrigatório preencher a informação de placa”). Isso **não** autoriza mandar placa para o Jev, para o chat, para o GA4 ou para a Meta. O campo fica no painel do portal, com acesso humano.
10. **Não medimos** taxa de resposta, tempo até a primeira mensagem respondida, clique→visita nem preço vs. similares do portal. Sem isso, “melhorar o anúncio” vira gosto.
11. **Sincronia vendido/reservado.** O site invalida estoque com `revalidatePublicStock()`. OLX, Webmotors, iCarros e Marketplace **não** recebem esse sinal. Anúncio vendido vivo no portal é o erro mais caro (visita furada + denúncia).
12. **PRs abertos vizinhos, sem duplicar:** `#535` (prévia 4:3 no admin), `#536` (wizard), `#596` (pipeline de fotos), `#598` (galeria da ficha), `#613` (qualidade do cadastro no admin), `#603` (auditoria admin). Nenhum entrega playbook de portal. Este arquivo **não** mexe nessas áreas.

---

## 4. O que vale melhorar

Prioridade = impacto no clique/visita × esforço × risco (marca, CDC, LGPD, cota Vercel, DNA do site).

| ID | Prioridade | Ganho | Risco | O quê |
| --- | --- | --- | --- | --- |
| P1 | Alta | Clique e confiança | Baixo | Pacote fotográfico único de 16–20 fotos, ordem fixa, capa 3/4 dianteira de dia, defeito visível na galeria. |
| P1 | Alta | Menos visita furada | Baixo | Preço **idêntico** ao site em todos os portais; reservado/vendido baixado no mesmo expediente. |
| P1 | Alta | Qualificar lead | Baixo | SLA 5 min no horário; respostas prontas sem parcela; convite para vídeo/WhatsApp da Garagem. |
| P1 | Alta | Busca e filtro | Baixo | Preencher 100% dos atributos (versão, km exato, câmbio, combustível, cor, portas, opcionais reais). |
| P2 | Alta | Conversão pós-clique | Baixo | Descrição em blocos da **unidade** (conservação, revisões, o que tem de fato, garantia de 3 meses motor/câmbio, “financiamos em até 60x”). |
| P2 | Média | Marketplace | Médio | Capa pensada no crop 1:1 (carro no centro, sem faixa, sem texto na foto). |
| P2 | Média | OLX | Médio | Aceitar título automático: a qualidade está nos campos e na 1ª foto, não em “OPORTUNIDADE”. |
| P3 | Média | Operação | Médio | Planilha/rotina de republicar, atualizar km/preço, tirar vendido. Sem integração paga nova. |
| P3 | Baixa | Admin (PR futuro) | Médio | Botão “copiar texto do portal” a partir dos campos já salvos, **sem** placa/chassi. Só depois deste playbook ser usado na mão. |
| P3 | Baixa | Leads (PR futuro) | Baixo | Origem `webmotors` / `icarros` em `lead-origin.ts` **se** a loja passar a usar UTM nesses links. Área `admin`/`leads`, não este PR. |

---

## 5. O que **não** vale melhorar (e por quê)

| Tentação | Por que não |
| --- | --- |
| Integrar o site para publicar sozinho na OLX/Webmotors/iCarros | Serviço novo, chaves de produção, risco de anúncio duplicado (OLX regra 4), custo de plano do portal, fora do DNA. A regra da tarefa proíbe serviço pago novo. |
| Usar o feed `/api/meta/catalog.csv` como se fosse Marketplace orgânico | São produtos diferentes. O feed é anúncio pago de estoque. Página da loja **não** cria veículo no Marketplace desde 2023. |
| Colocar valor de parcela, “entrada de R$ X”, CET inventado | CDC arts. 52 e 54-B e Decreto 5.903/2006: parcela só com total à vista, total financiado, número/valor das prestações, juros, encargos, CET e agente. A loja **escolheu** não mostrar parcela. Escrever “em até 60x” sem número. |
| Título com “IMPERDÍVEL”, “ABAIXO DA FIPE”, CAPS, emoji, @#$ | OLX: palavras sem relação com o item e caracteres especiais derrubam anúncio; busca ignora isso. Webmotors/iCarros: parece spam. |
| Logo, faixa, telefone ou “Garagem” estampado na foto | Webmotors: sem logos, banners, textos promocionais, marcas d’água. Meta catálogo: banners, texto e placeholder “generally not allowed”. A marca já está no perfil. |
| Foto de catálogo da montadora, stock, ou outro carro do pátio ao lado | iCarros: só a unidade à venda, sozinha no quadro. OLX: imagens idênticas em anúncios diferentes podem cair na regra de multiplicidade. |
| Faixa preta / fundo de cor sólida para “centralizar” o carro | DNA da loja: visor preenchido com `cover` ou fundo da **própria foto** desfocada. Preto só no lightbox do site. Nos portais, enquadrar o carro para o crop; não inventar tarja. |
| Dourado, Barlow Condensed, “Sua Garagem” no texto do anúncio | Marca é Garagem; paleta vermelho/asphalt/cream; Barlow só em vídeo/arte, não em bloco de portal. |
| Mandar placa, chassi, RENAVAM, CPF ou telefone de cliente para o Jev “melhorar a descrição” | LGPD. O admin já recusa placa no rascunho da nota. |
| Colocar link, e-mail ou WhatsApp na descrição da OLX | OLX regra 7: links e e-mails proibidos. Telefone só no canal da conta profissional. |
| Descrição copiada do site da montadora / de outro anúncio | OLX: cópia pode ser excluída. Comprador percebe texto que não é da unidade. |
| Preço R$ 1, “chama no zap”, omitir km | OLX exige valor total. Webmotors exige preço de mercado e km ≥ 100. Marketplace: preço falso queima o perfil. |
| VIN no `vehicle_id` do feed Meta | Hoje é CUID, o mesmo do Pixel. Trocar para VIN vaza identificador e quebra `content_ids`. |
| Automatizar resposta com IA que lê a placa do anúncio | Mesma restrição LGPD; e resposta genérica (“ainda está disponível?”) não precisa de dado sensível. |
| Mudar o visual do site para parecer portal | Fora do escopo. DNA do site não se redesenha para a OLX. |
| Pagar plano Premium de portal “para compensar foto ruim” | A ajuda da Webmotors admite que plano muda visibilidade, mas foto, descrição e preço continuam sendo o filtro do comprador. Plano é decisão comercial do Lucas, não entrega deste PR. |
| Baixar fotos de produção / Storage para “conferir o anúncio da OLX” | Egress proibido. Conferir no próprio painel do portal, com a sessão da loja, ou com fixture local. |

---

## 6. Checklist mestre (antes de qualquer portal)

Imprimir ou colar no Notion da loja. Um “não” bloqueia a postagem.

### 6.1 Unidade

- [ ] Mesmo preço à vista do site (inteiro, sem centavos nos portais que recusam).
- [ ] Km **exato** do hodômetro do dia da foto, não arredondado para baixo.
- [ ] Versão do documento (LT não vira LTZ porque “tem multimídia”).
- [ ] Câmbio igual à versão (o admin já alerta conflito).
- [ ] Combustível, cor, portas, ano fabricação/modelo.
- [ ] Opcionais **que estão no carro**, marcados nos checkboxes do portal (filtro de busca).
- [ ] Status: só anunciar `disponivel`. Reservado não fica “no ar”. Vendido sai no mesmo expediente.
- [ ] Carro lavado, interior vazio, pneus pretos, sem lixo no banco.

### 6.2 Fotos (pacote único, reutilizado)

Ordem fixa. A **primeira** é a capa em todos os canais.

1. 3/4 dianteira, rodas retas, luz de manhã ou fim de tarde, fundo limpo, **um** carro no quadro.
2. Frente.
3. Lateral motorista.
4. Lateral passageiro.
5. 3/4 traseira.
6. Traseira.
7. Roda / pneu (um close que mostre sulco).
8. Faróis / detalhe que valorize (sem texto).
9. Painel **ligado**, hodômetro legível.
10. Volante e cockpit.
11. Multimídia ligada (se existir).
12. Câmbio (alavanca / seletor).
13. Bancos dianteiros.
14. Bancos traseiros.
15. Porta-malas aberto, vazio.
16. Motor (bay limpo), se couber.
17. Defeito real (risco, amassado, desgaste de volante) — uma foto nítida por marca relevante.
18. Opcional: chave, manual, livrete (sem CPF, sem QR de documento de pessoa).
19–20. Reserva: segundo detalhe ou segundo ângulo de capa se a primeira falhar no crop.

Regras de foto:

- Horizontal no celular; resolução alta; arquivo &lt; 4 MB (Meta) e &lt; 5 MB (OLX/Webmotors). JPEG.
- Sem logo, faixa, preço, WhatsApp ou “Garagem” na imagem.
- Placa: cobrir na hora da foto (OLX/segurança). A Webmotors ainda pode borrar o que sobrar.
- Não usar preto nas laterais. Enquadrar mais perto ou recortar com a própria foto.
- A mesma ordem em todo o estoque: loja parece loja.

Piso por canal: iCarros 9 ângulos; admin Garagem 8 para “não penalizar”; OLX/Marketplace **encher até 20** com fotos úteis, não repetidas.

### 6.3 Texto

- [ ] Primeira linha: marca, modelo, versão, motor, câmbio, ano, km.
- [ ] Depois: o que é **deste** carro (revisões, dono, laudo se existir, pneus, detalhes).
- [ ] Garantia: texto de `STORE_WARRANTY`, sem prometer o que a loja não cobre.
- [ ] Troca: sim, avaliamos pelo WhatsApp / fotos.
- [ ] Financiamento: “em até 60x, sujeito à análise de crédito”. Zero número de parcela.
- [ ] Convite: vídeo do carro e visita em Linhares/ES.
- [ ] Sem placa, chassi, RENAVAM, CPF.
- [ ] Sem link na OLX. No Marketplace/Webmotors/iCarros, o link do site só se a regra do canal permitir — e com UTM.

### 6.4 Resposta

- [ ] Horário de loja: primeira resposta ≤ 5 min.
- [ ] “Ainda tem?” → sim/não + preço à vista + convite de vídeo.
- [ ] Nunca mandar parcela, CET ou “passa no cartão em 18x sem juros” se isso não estiver combinado por escrito com o Lucas.
- [ ] Fora do horário: “Recebi. Atendemos [horário]. Primeira hora do expediente te retorno com vídeo.”

---

## 7. Por canal: o que muda

### 7.1 OLX

**Fontes oficiais:** [Dicas para um bom anúncio](https://ajuda.olx.com.br/s/article/dicas-como-fazer-bom-anuncio), [Como publicar](https://ajuda.olx.com.br/s/article/como-publicar-anuncio), [Regras](https://ajuda.olx.com.br/s/article/regras), [Dicas Autos (negócio)](https://dicas.olx.com.br/autos/para-o-seu-negocio/melhores-anuncios-de-carro/), [Vender rápido](https://dicas.olx.com.br/autos/vender-carro-rapido-na-internet-lista/).

| Campo | Como fazer na Garagem |
| --- | --- |
| Título | **Não editar** na categoria Autos (IA). Qualidade = cadastrar marca/modelo/versão/ano certos. Não perder caracteres com “vendo/oportunidade”. Limite geral 90 caracteres se algum fluxo ainda deixar título livre. |
| Fotos | Até 20; ≥1 obrigatória; JPG/PNG/WEBP/HEIC/GIF; 50×50 a 2160×3840; 5 MB. A 1ª é a capa da busca. A OLX pode comprimir para 640×480: foto nítida e bem iluminada, sem contar com detalhe fino na miniatura. |
| Preço | Valor **total** à vista, arredondado. Parcela **não** entra no campo. “Informe parcelas na descrição” é o texto genérico da OLX — **na Garagem a descrição não leva valor de parcela.** |
| Descrição | Até 6.000 caracteres. Português. Sem link, e-mail, caracteres `% & ! #`. Sem palavra de busca de outro modelo. Tópicos. |
| Placa | Campo obrigatório **no formulário da OLX**. Não copiar para o site, para o feed Meta, para o Jev. Marca/modelo/placa só editáveis nos 3 primeiros dias. |
| Contato | Conta profissional verificada; telefone só pelo canal da OLX. |
| Multiplicidade | Um anúncio por unidade. Não republicar o mesmo carro com fotos iguais na mesma região. |
| Profissional | Loja é anunciante profissional. Não fingir particular. |

**Título interno (o que os campos devem gerar):**  
`Hyundai HB20 Platinum 1.0 Turbo Automático 2024`

**Descrição-modelo OLX** (copiar e substituir fatos reais; apagar linha que não for verdadeira):

```text
Hyundai HB20 Platinum 1.0 turbo automático 2024, 12.400 km, branco.

Unidade da Garagem em Linhares/ES. Checagem na loja antes do anúncio. Garantia comercial de 3 meses para motor e câmbio. Desgaste natural, mau uso e itens de manutenção (pneus, pastilhas, filtros) ficam de fora.

Opcionais desta unidade:
- Ar-condicionado
- Direção
- Multimídia
- Câmera de ré
- Sensor de estacionamento
- (só o que estiver no carro)

Documentação e condições:
- Preço à vista no anúncio
- Aceitamos avaliação de troca
- Financiamento em até 60x, sujeito à análise de crédito

Chame no chat que mando o vídeo do carro funcionando e alinhamos visita.
```

Não colocar `suagaragem.net` nem `wa.me` neste bloco.

### 7.2 Webmotors

**Fontes oficiais:** [Boas práticas](https://ajuda.webmotors.com.br/hc/pt-br/articles/360038380652-Boas-práticas-de-como-anunciar), [Como anunciar](https://ajuda.webmotors.com.br/hc/pt-br/articles/360038764251-Como-anunciar), [Fotos](https://ajuda.webmotors.com.br/hc/pt-br/articles/360038380412-Incluir-ou-excluir-fotos-no-meu-anúncio), [Vender carro](https://www.webmotors.com.br/vender-carro), [WM1 30/07/2026](https://www.webmotors.com.br/wm1/carros/melhor-site-para-vender-carro).

| Campo | Como fazer |
| --- | --- |
| Fotos | Claras, de dia, fundo limpo. Sem logo, banner, texto, marca d’água, telefone. JPEG; 5 MB; referência 540×420 (mínimo operacional — na prática mandar bem acima disso). Placa/números a Webmotors borra. Até 20 fotos em fluxos de loja/integração (documentação de integradores; confirmar no pacote atual da loja). |
| Atributos | Marca/modelo/versão **iguais ao catálogo Webmotors**. Câmbio, combustível, cor, portas obrigatórios. Km ≥ 100. Depois de publicado, km só sobe. |
| Preço | Sem centavos. Fora da faixa de mercado a Webmotors recusa. Usar FIPE + tabela Webmotors + anúncios locais, não “achismo”. |
| Descrição | História da **unidade**: uso, manutenções, opcionais, diferenciais. Integrações de CRM citam teto de **1.500 caracteres sem HTML** — tratar 1.500 como teto seguro até a loja confirmar o limite da conta. |
| Opcionais-filtro | Único dono, IPVA pago, licenciado, alienado, garantia de fábrica, revisões na concessionária, etc.: só marcar o que for fato. Mentira aqui é denúncia. |
| Chat | Negociar no chat da Webmotors; telefone só se a opção “exibir telefone” estiver ligada de propósito. |

**Título visível (quando o canal deixa complemento):**  
`HB20 Platinum 2024 · 12 mil km · automático · revisado na loja`  
Sem “oportunidade”. O diferencial tem que ser **verdadeiro**.

**Descrição-modelo Webmotors** (pode incluir o site; ainda sem parcela):

```text
Hyundai HB20 Platinum 1.0 turbo automático 2024, 12.400 km.

Esta unidade passou por checagem na Garagem (Linhares/ES). Garantia comercial de 3 meses para motor e câmbio. Pneus, pastilhas, filtros e desgaste natural ficam de fora.

Itens confirmados nesta unidade: ar, direção, multimídia, câmera de ré, sensor.

Preço à vista no anúncio. Troca sob avaliação. Financiamento em até 60x, sujeito à análise de crédito.

Peça o vídeo detalhado ou agende visita. Ficha completa no site da Garagem.
```

O URL, se o campo de descrição aceitar, vai com UTM `utm_source=webmotors&utm_medium=anuncio` — implementação de origem no código é **outro** PR.

### 7.3 iCarros

**Fontes oficiais:** [Guia da revenda (PDF/media)](https://www.icarros.com.br/media/mediaresource?id=1120), [Como vender online](https://www.icarros.com.br/noticias/geral/como-vender-meu-carro-online-/30811.html), [Guia completo](https://www.icarros.com.br/noticias/geral/como-vender-um-carro:-guia-completo-/31589.html).

O material da própria iCarros para loja é o mais prescritivo em foto:

- Escolher a **melhor** como principal.
- 9 ângulos de referência (exterior completo + interior + detalhes).
- Luz da manhã; evitar sol duro e sombra no meio do carro.
- Fundo neutro; **um** veículo; sem vizinho de estoque no quadro.
- Sem foto de divulgação.
- Descrição abaixo das fotos: história, opcionais reais, condições de compra.
- Preço competitivo (FIPE / KBB no discurso da iCarros).
- Estoque atualizado — anúncio de carro que já saiu queima a revenda.

Limite máximo de fotos **não** está no PDF público de forma numérica. Operar com 9 como piso e 15–20 como teto saudável, igual aos outros portais. “Final da placa” aparece no layout de exemplo da iCarros: se o campo existir, preencher **final**, não a placa inteira no texto livre.

**Não copiar** do PDF da iCarros os exemplos “financiamos em até 60 vezes **sem entrada**”, “imprima e ganhe R$ 400”, “taxa abaixo do mercado”. São ilustrações de outra loja. Na Garagem: 60x com análise de crédito; sem desconto fictício; sem parcela.

**Descrição-modelo iCarros:**

```text
Ar-condicionado, câmbio automático e 12.400 km nesta unidade.

Único dono nesta unidade: (sim/não — só se documentado).
Revisões: (concessionária / loja / não informado).
Garantia Garagem: 3 meses para motor e câmbio.

Preço à vista. Troca sob avaliação. Financiamento em até 60x, sujeito à análise de crédito.

Linhares/ES. Pedimos vídeo ou visita pelo canal do anúncio.
```

### 7.4 Facebook Marketplace (orgânico) e catálogo Meta (pago)

São dois produtos.

**Orgânico (o perfil já linkado em `/links`).**  
A Meta, em 30/01/2023, encerrou criação de anúncio de veículo pela Página no Brasil ([help](https://www.facebook.com/business/help/492940666175475)). O caminho restante é o perfil que a loja já usa. Prática de campo (DealerOn / guias 2026), alinhada ao que a Meta publica para **catálogo**:

- Categoria veículo; preencher ano, marca, modelo, versão, km, câmbio, combustível, cor, carroceria.
- Título de busca: `2024 Hyundai HB20 Platinum · 12.400 km` — sem “must see”.
- 15–20 fotos reais; teto típico 20; arquivo ≤ 4 MB; preferir 1:1 na capa (600×600 de área útil) porque o grid é quadrado.
- Sem banner, texto, placeholder.
- Descrição curta o bastante para o celular (os primeiros ~200 caracteres são os que o comprador lê). Fatos → opcionais → defeito → próximo passo.
- Preço real, igual ao site. Nunca R$ 1.
- Localização: loja em Linhares, não endereço de casa de funcionário.
- Vídeo walkaround 20–60 s no celular ajuda; não é obrigatório neste playbook (vídeo na **ficha do site** é outro PR: `#616`).
- Resposta no Messenger no mesmo SLA de 5 min.

**Catálogo `/api/meta/catalog.csv` (já existe).** Não postar VIN. Não aumentar slots neste PR. Lacunas conscientes: 8 fotos vs. 20 da spec; fallback de descrição com CTA de WhatsApp vs. “Don’t include promotional text or any links”; crop 1:1 não é gerado. Qualquer mudança é PR da área `api/meta`.

**Descrição-modelo Marketplace orgânico:**

```text
Hyundai HB20 Platinum 2024, automático, 12.400 km. Preço à vista no anúncio.

Checagem na Garagem, Linhares/ES. Garantia comercial de 3 meses (motor e câmbio).

Itens desta unidade: ar, multimídia, câmera de ré, sensor.

Aceita avaliação de troca. Financiamos em até 60x, sujeito à análise de crédito.

Manda mensagem que eu confirmo disponibilidade e envio o vídeo.
```

Sem placa, sem chassi, sem “parcela de R$ …”.

---

## 8. Preço (os quatro canais)

1. Campo de preço = **à vista** = site. CDC art. 30: o que estiver escrito obriga a loja.
2. Decreto 5.903/2006 art. 3º: preço visível é o total à vista. Parcela só existe se vier com total financiado, número, valor, juros e encargos. A Garagem **não** publica esse pacote → **não publica parcela**.
3. CONAR (art. 27 §3º e Anexo F): crédito no anúncio pede à vista + número de pagamentos + valores. Como não vamos detalhar crédito, o texto para em “em até 60x, sujeito à análise”.
4. Âncora: FIPE no admin + 8 a 10 similares **do mesmo portal** (mesmo ano/versão/km ±20%). Acima da média só com fato (km baixo, laudo, único dono documentado). Abaixo da média sem fato gera desconfiança.
5. Arredondar como o portal pede (OLX “valor total e arredondado”; Webmotors sem centavos).
6. Mudou o preço no site → os quatro anúncios no **mesmo dia**.

---

## 9. Tempo de resposta (os quatro canais)

### 9.1 SLA

| Janela | Ação |
| --- | --- |
| 0–5 min (horário de loja) | Resposta humana. Confirma disponibilidade. Oferece vídeo. Dois horários de visita. |
| 5–30 min | Ainda recupera (estudo de 2023: 31% a menos se esperar 30 min no telefone). Não é meta. |
| Após 1 h | Quase 7× menos chance de qualificar (HBR 2011). Tratar como lead frio. |
| Fora do horário | Resposta automática de recebimento + horário. Sem negociar preço sozinho. |

### 9.2 Respostas prontas (copiar)

**Ainda tem?**

```text
Tem sim. Está em Linhares/ES, preço à vista como no anúncio.
Te mando o vídeo agora. Prefere ver amanhã de manhã ou no fim da tarde?
Financiamento em até 60x, sujeito à análise. Troca a gente avalia pelas fotos do seu.
```

**Qual a parcela?**

```text
O preço do anúncio é à vista. Financiamos em até 60x, sujeito à análise de crédito de cada banco.
Não publico parcela genérica porque a condição muda com a ficha. Me chama que consultamos com teus dados na hora certa, na loja.
```

**Aceita troca?**

```text
Aceitamos avaliar. Manda 4 fotos do seu (frente, lateral, painel ligado e documento sem dado pessoal na foto) + km.
```

**Manda o WhatsApp / link?**

Na OLX: **não** colocar link na descrição nem no primeiro recado se a regra bloquear. No chat, o telefone da conta profissional já existe. Nos outros canais, WhatsApp da loja (número do site) depois da primeira resposta útil.

Nunca pedir CPF, foto de CNH ou RENAVAM no primeiro contato. Documento entra na loja, no momento da proposta.

---

## 10. Plano de implementação

Este PR **termina no documento**. Os passos abaixo são a fila real, na ordem, para o Lucas e o coordenador.

### Fase 0 — agora (zero código)

1. Adotar o pacote de 16–20 fotos e a ordem da seção 6.2 no pátio (mesmo canto, mesma hora do dia).
2. Colar os modelos da seção 7 num arquivo interno da loja (WhatsApp Business / bloco de respostas).
3. Conferir 5 anúncios no ar (1 por faixa de preço): preço = site, vendido fora, capa 3/4, ≥8 fotos, sem parcela, sem logo na foto, sem placa visível.
4. Combinar quem responde OLX / Webmotors / iCarros / Messenger no horário (um responsável, celular com notificações).
5. Rotina de fim de expediente: listar vendidos/reservados do admin e baixar nos portais.

Critério de pronto da Fase 0: os 5 anúncios passam no checklist mestre; primeira resposta de teste (“ainda tem?”) em menos de 5 min no horário.

### Fase 1 — operação contínua (zero código de site)

1. Toda unidade nova: postar nos portais **depois** do cadastro no admin estar “Bom/Forte” (8 fotos, versão, km, câmbio, legenda).
2. Atualizar km e preço quando o site mudar.
3. Uma vez por semana: procurar anúncio da loja com foto repetida, preço velho ou carro vendido.
4. Não republicar na OLX o mesmo estoque com conta paralela.

### Fase 2 — código, **outro** PR, só se a Fase 0 pegar

Escopo sugerido (ainda sem publicar no portal):

- Texto “copiar para OLX / Webmotors / iCarros / Marketplace” na etapa 4 do admin, montado só com campos já salvos.
- Recusar placa, chassi, RENAVAM, CPF e telefone no payload da cópia.
- Forçar o bloco de garantia `STORE_WARRANTY` e a frase “em até 60x”.
- Não chamar API de portal. Não criar dependência nova. Não `revalidatePath` de ficha.

Esboço (não implementar neste PR):

```ts
/** Só campos já públicos no cadastro. Nunca placa, chassi, RENAVAM, CPF. */
export function portalListingCopy(input: {
  brand: string;
  model: string;
  version: string;
  yearModel: number;
  km: number;
  transmission: string;
  accessories: string[];
  channel: "olx" | "webmotors" | "icarros" | "marketplace";
}) {
  const title = `${input.brand} ${input.model} ${input.version} ${input.yearModel}`.replace(/\s+/g, " ");
  const finance = "Financiamento em até 60x, sujeito à análise de crédito.";
  const warranty =
    "Garantia comercial de 3 meses para motor e câmbio. Desgaste natural, mau uso e itens de manutenção ficam de fora.";
  const options = input.accessories.slice(0, 12).map((item) => `- ${item}`).join("\n");
  const siteLine =
    input.channel === "olx"
      ? "Chame no chat que mando o vídeo do carro e alinhamos visita em Linhares/ES."
      : "Ficha e vídeo: site da Garagem. Combinamos pelo WhatsApp.";
  return {
    title,
    body: [
      `${title}, ${input.km.toLocaleString("pt-BR")} km, câmbio ${input.transmission}.`,
      "",
      warranty,
      "",
      "Opcionais desta unidade:",
      options,
      "",
      "Preço à vista no anúncio. Troca sob avaliação.",
      finance,
      "",
      siteLine,
    ].join("\n"),
  };
}
```

Testes do PR futuro: descrição sem `R$` de parcela, sem `placa`, sem `http` no canal `olx`, garantia igual a `STORE_WARRANTY.summary`.

### Fase 3 — não fazer sem issue própria

- Origem UTM Webmotors/iCarros (`lead-origin.ts`).
- Mais de 8 imagens no CSV Meta.
- Crop 1:1 no pipeline de fotos (conflita com `#596` se coincidir).
- Integração/API de portal, CRM pago, IA que lê documento.

### Dependências e conflitos

- Fotos: respeitar `#596` (pipeline) e `#535` (prévia 4:3). Este playbook **não** altera recorte do site.
- Cadastro: `#613` e `#536` melhoram o wizard; o texto de portal nasce dos mesmos campos.
- WhatsApp horário: `#583`. Portais ficam no processo humano até alguém pedir autoresposta **sem** dado sensível.
- Não usar `revalidatePath("/estoque/[id]", "page")`. Portais não entram no ISR.
- Sem `prisma db push`, sem produção, sem download de foto de produção.

---

## 11. Como a loja confere qualidade (rubrica)

Nota 0–2 em cada eixo; 10 = publicar; &lt;7 = não subir.

| Eixo | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Capa | Noite, vários carros, tarja, logo | Dia, mas fundo sujo ou ângulo torto | 3/4 dianteira, um carro, luz boa, crop cheio |
| Galeria | &lt;5 ou repetida | 5–8 sem interior/hodômetro | 9–20 com interior, painel ligado, defeito |
| Ficha | Versão ou km vazios | Ficha ok, opcionais genéricos | Filtros preenchidos com fato da unidade |
| Preço | Diferente do site ou R$ 1 | Igual ao site, sem âncora | Igual ao site e alinhado a similares do portal |
| Texto | Caps, parcela, link na OLX, texto de montadora | Correto, raso | Blocos da unidade + garantia + 60x sem número |
| Status | Vendido ainda no ar | No ar, km velho | Disponível, km/preço do dia |
| Resposta | Horas | &lt;1 h | ≤5 min no horário, com vídeo |

---

## 12. Fontes

Oficiais e primárias primeiro. Blogs de agência só como leitura auxiliar, nunca como regra.

1. OLX — Dicas: https://ajuda.olx.com.br/s/article/dicas-como-fazer-bom-anuncio  
2. OLX — Publicar (20 fotos Autos, 90/6.000 caracteres, placa, compressão 640×480, título IA): https://ajuda.olx.com.br/s/article/como-publicar-anuncio  
3. OLX — Regras (profissional, multiplicidade, conteúdo, imagens): https://ajuda.olx.com.br/s/article/regras  
4. OLX — Melhores anúncios de carro: https://dicas.olx.com.br/autos/para-o-seu-negocio/melhores-anuncios-de-carro/  
5. OLX — Vender rápido (fev/2024): https://dicas.olx.com.br/autos/vender-carro-rapido-na-internet-lista/  
6. Webmotors — Boas práticas: https://ajuda.webmotors.com.br/hc/pt-br/articles/360038380652-Boas-práticas-de-como-anunciar  
7. Webmotors — Como anunciar (sem logo/banner, JPEG, 5 MB, km ≥ 100, preço de mercado): https://ajuda.webmotors.com.br/hc/pt-br/articles/360038764251-Como-anunciar  
8. Webmotors — Fotos (borrar placa, sem texto/logo): https://ajuda.webmotors.com.br/hc/pt-br/articles/360038380412-Incluir-ou-excluir-fotos-no-meu-anúncio  
9. Webmotors — Página vender + lista de ângulos: https://www.webmotors.com.br/vender-carro  
10. Webmotors — WM1 “melhor site para vender”, 30/07/2026: https://www.webmotors.com.br/wm1/carros/melhor-site-para-vender-carro  
11. iCarros — Guia da revenda (9 ângulos, 5× views com foto): https://www.icarros.com.br/media/mediaresource?id=1120  
12. iCarros — Como vender online: https://www.icarros.com.br/noticias/geral/como-vender-meu-carro-online-/30811.html  
13. iCarros — Guia completo: https://www.icarros.com.br/noticias/geral/como-vender-um-carro:-guia-completo-/31589.html  
14. Meta — Automotive catalog fields (descrição sem promo/link, 20 imagens, 4 MB, Marketplace ≥2 fotos, title com year/make/model/trim): https://developers.facebook.com/docs/marketing-api/auto-ads/reference/  
15. Meta — Página deixa de criar veículo no Marketplace (30/01/2023, Brasil incluso): https://www.facebook.com/business/help/492940666175475  
16. Meta — Commerce Policies: https://www.facebook.com/policies_center/commerce/  
17. Meta — Placements de automotive ads (inclui Marketplace **pago**): https://www.facebook.com/business/help/257096552614729  
18. CDC (arts. 30, 31, 37, 52, 54-B): https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm  
19. Decreto 5.903/2006 (preço à vista e parcela completa): https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2006/decreto/d5903.htm  
20. CONAR — códigos (preço, crédito, varejo): https://www.conar.org.br/codigos  
21. HBR, mar/2011, *The Short Life of Online Sales Leads*: https://hbr.org/2011/03/the-short-life-of-online-sales-leads  
22. InsideSales, Response Time Matters, 2021: https://www.insidesales.com/response-time-matters/  
23. DealerOn PDF (fotos Marketplace, 20 imagens, 1:1, responder rápido): https://www.dealeron.com/wp-content/uploads/Dean-Ostilly-Ryan-Osten-Facebook-Marketplace.pdf  

Leitura auxiliar (não normativa): Veiculoz (título de loja na OLX), Evoresult (erros comuns em portais, 2026), Clearcoat (tabela 2026 de limites de foto, cita a spec Meta), LotLift (AIA vs. Marketplace orgânico).

Código interno citado: `listing-present.ts`, `listing-quality.ts`, `stock-quality.ts`, `catalog-feed.ts`, `lead-origin.ts`, `site-links.ts`, `vehicle-conditions.ts` (`STORE_WARRANTY`), `public-vehicle-description.ts`, `docs/runbooks/meta-catalog.md`.

---

## 13. Validação desta pesquisa

- `gh pr list` em 2026-12-02: PRs `#577` e `#582`–`#625` abertos. Nenhum playbook de OLX/Webmotors/iCarros/Marketplace. Sobreposição só de pasta `docs/melhorias/2026-12-01/` (arquivos diferentes).
- Sem acesso a produção, sem `prisma db push`, sem download de foto, sem alteração de `.env`.
- Conferência das páginas oficiais listadas na seção 12 (fetch/leitura em 2026-12-02). Specs de portal mudam sem aviso: antes de treinar a equipe, reabrir os links 1–16.

**Fora desta pesquisa:** qualidade da ficha no site, JSON-LD, LCP, chat, FIPE no Claw, cadastro do admin além do que já existe. Isso está em outros Drafts.
