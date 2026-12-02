# Preço de mercado e oferta de compra para o Claw

Pesquisa de 2 de dezembro de 2026. Só documentação. Nenhum código do site, nenhuma tela, nenhum texto público e nenhuma flag mudam neste PR.

O Claw é o assistente OpenClaw da loja. O código dele fica fora deste repositório. Aqui está o método para ele sugerir, com conta auditável, três números diferentes: a âncora FIPE, a faixa de revenda em Linhares/ES e o preço de compra que ainda paga a meta da loja. A oferta sai do motor que o site já tem (`calculatePurchaseScenario`). O modelo de linguagem explica. Ele não inventa o centavo.

## Recorte

Isto não é a auditoria dos prompts do `/admin/compra`. Esse assunto está no PR #605 (`docs/melhorias/2026-12-01/qualidade-ia-admin-compra.md`). Também não é a trilha de auditoria de preço no painel (PR #603) nem o markdown de carro parado (`suggestPrice` em `src/lib/admin-commercial.ts`).

O chat público do site continua cotando só o preço do anúncio que está no estoque. Carro vendido segue sem preço. Este método é conversa de avaliação (“quanto a loja pagaria”), no Claw, com confirmação humana antes de virar proposta.

## O que já vale e deve continuar

A loja não está sem conta. O que falta é a camada de mercado na frente de uma conta que já é boa.

| Peça | Onde | Por que fica |
| --- | --- | --- |
| Consulta FIPE por marca, modelo, ano e combustível, sem placa na query | `src/lib/fipe.ts` (`parseFipeQuery` só aceita `category`, `brand`, `model`, `year`, `exclude`) | Placa não entra na busca da tabela. O código FIPE é a unidade de preço. |
| Estoque parecido da própria loja (quantidade, mínimo, máximo, média) ao lado da FIPE | `FipeQuote.stock` em `src/lib/fipe.ts` | Comparável interno, sem portal externo. |
| Motor em centavos, despesa para cima, teto para baixo, meta em reais | `calculatePurchaseScenario` em `src/lib/purchase-simulator.ts` | Já tem teste de propriedade: no teto a meta fecha; um centavo acima não fecha (`src/lib/purchase-simulator.test.ts`). |
| Política versionada e marcada como provisória | `DEFAULT_PURCHASE_POLICY`, versão `2026-11-provisorio-2`, em `src/lib/purchase-policy.ts` | Meta de R$ 6.000 em cada cenário, capital simples de 1% ao mês, 2% proporcionais, R$ 10 por dia de pátio, folga de R$ 1.000, passo de R$ 500. Trocar número é nova versão, não um chute no Claw. |
| Revenda rápida / normal / demorada em 30 / 60 / 90 dias, com fatores 0,97 / 1,00 / 0,94 | A mesma política | Esses fatores existem porque a revenda de hoje é a FIPE crua. O motor avisa que desconto não se aplica duas vezes. |
| Atalho honesto quando não há estudo de mercado | `mapQuickPurchase` em `src/lib/purchase-quick.ts` | Grava a fonte “FIPE × fatores da política provisória; não é venda observada” e `verified: false`. Sem FIPE, a revenda fica nula. Não inventa. |
| Empate de versão não escolhe sozinho | Pesquisa de 10/11/2026 e o fluxo de compra | EX e EXL empatados continuam empatados. |
| FIPE velha | `fipeStaleAfterDays: 40` | Referência com mais de 40 dias não sustenta oferta firme. |
| API do Claw para carros parecidos do estoque público | `src/lib/internal-similar-vehicles.ts` | Devolve preço, km e link públicos. Não devolve placa, chassi, RENAVAM, FIPE, preço de compra nem cidade. |
| Cidade do veículo só no admin; vendido sem preço; financiamento falado como “em até 60x” | Regras do site | A oferta do Claw não fura nenhuma das três. |

A meta de R$ 6.000, os R$ 10 por dia e os fatores 0,97 / 1 / 0,94 são hipótese da loja para validar, não média medida de venda. O relatório `docs/pesquisas/2026-11-10-avaliador-compra-entrega.md` já diz isso e já recusou inferir ágio antes de a identidade FIPE das vendas estar confirmada. Este método não liga essa inferência.

## Lacunas

1. A revenda que entra no motor, no atalho, é FIPE vezes um fator. Km, versão além do código, estado, praça e anúncio não movem esse número.
2. O Claw não tem ferramenta de preço. A busca de parecidos é semântica e mistura modelos. Não é um conjunto de comparáveis da mesma versão.
3. Não existe um coeficiente publicado de Linhares, nem do Espírito Santo, contra a FIPE nacional. Inventar “interior do ES é X% abaixo” seria falso.
4. Documentação no perfil padrão da compra está `desconhecido` e cai no placeholder de R$ 300 / R$ 1.000. A taxa publicada pelo DETRAN-ES para transferência mais vistoria de carro é R$ 632,11 (seção Fontes). O placeholder deixa o teto otimista.
5. Dá para descontar o mesmo fato duas vezes: km em cima de anúncios que já são daquela faixa de km; pneu no fator e de novo no custo; fator 0,94 em cima de um preço que já é fechamento, sendo que os 90 dias e o custo máximo já cobram o tempo.
6. Um percentual único “abaixo da FIPE” ignora custo fixo em reais. No carro de R$ 70.000 dos exemplos, comprar a 85% da FIPE (R$ 59.500) deixa R$ 2.010,21 de contribuição no cenário de 60 dias, abaixo da meta de R$ 6.000, e fica cerca de R$ 6.150 acima do teto do cenário que manda.

## O método

Três saídas, sempre juntas. Nenhuma delas é “o valor do carro”.

| Saída | O que é | Quem vê |
| --- | --- | --- |
| Âncora | FIPE do código confirmado, no mês de referência, em centavos | Consultor, no detalhe |
| Revenda | Faixa de fechamento esperado na praça (p25, p50, p75) | Consultor. O cliente ouve uma faixa, não a conta |
| Oferta | Teto e preço ideal do motor atual | Cliente só depois do consultor aceitar, como avaliação sujeita a vistoria, nunca como proposta fechada |

A oferta é o `idealCents` do motor: o menor teto dos três cenários, menos a folga de R$ 1.000, arredondado para baixo de R$ 500 em R$ 500. O cenário lento usa o custo máximo e 90 dias. É ele que costuma mandar. Isso é proteção, não um defeito para “corrigir” neste ciclo.

### Passo 1. Identidade, ou não tem preço

Entrada mínima: código FIPE, mês de referência, ano-modelo, combustível confirmado pela pessoa, km inteira, praça (`linhares`, `norte-es`, `grande-vitoria` ou `fora-es`) e o estado em categorias, não em texto livre.

- Mais de um código possível: o Claw pergunta a versão em linguagem comum e para. Não escolhe o primeiro.
- Mês de referência ausente, ou mais velho que 40 dias: sem oferta firme.
- Sem código FIPE e sem pelo menos seis anúncios da mesma célula: sem oferta. Diz que falta base.
- Sinistro estrutural, leilão, restrição judicial, táxi, aplicativo em uso profissional ou veículo modificado: sem oferta automática. A FIPE declara que uso profissional e especial ficam fora da média. A loja decide no pátio.
- Texto com placa, CPF, telefone, chassi ou RENAVAM: a ferramenta recusa e não registra o payload. O modelo não recebe esses campos. A placa, se um dia for consultada, fica num adaptador servidor como o que o admin já tem, e só volta código e versão.

### Passo 2. Âncora

`FIPE` é o preço médio nacional do código, à vista, para a pessoa física. A página oficial diz que o preço praticado varia com região, conservação, cor, acessórios e com o que mexe na oferta e na demanda daquele veículo. A tabela não é o carro.

Não se baixa a base da FIPE. O comunicado oficial diz que não há arquivo da base e que não há API da fundação. O site já consulta por um adaptador (Parallelum na ficha; tabelafipe.info no histórico). O Claw reusa esse caminho, numa rota interna autenticada como as que já existem em `/api/internal`, devolvendo só código, versão, mês e centavos. Isso é fase posterior. Não entra neste PR.

### Passo 3. Quilometragem, em banda, com teto

Régua provisória, hipótese `km-v0`, não política da loja:

- Km esperada = `max(1, ano da referência − ano-modelo) × 15.000`. Os estudos da Mobiauto usam 15.000 km por ano como o que o brasileiro roda. A faixa “na média” deles, para um carro de três anos, é 35 a 55 mil km, em volta de 45 mil.
- Razão = km do carro / km esperada.
- Até 0,55: +3% (o estudo de julho de 2023 achou +3,3% para menos de 25 mil km em três anos, contra a faixa média; usamos +3).
- Acima de 0,55 até 0,78: +2% (o estudo de junho de 2024 achou cerca de +2,7% a +2,96% nesse degrau; +2% fica abaixo do medido).
- Acima de 0,78 até 1,22: 0. É a faixa média. A própria Mobiauto diz que “um pouco menos rodado” quase não muda o preço.
- Acima de 1,22 até 1,60: −3% (entre −2,6% em 2023 e −3,03% em 2024, na média de dez modelos).
- Acima de 1,60: −8% e a oferta pede confirmação humana. O Polo, no estudo de 2023, caiu 8,4% num único degrau e 13,2% entre os extremos. Oito por cento é teto. Não se extrapola linha reta até −15% ou −20%. O Kwid, no mesmo estudo, variou cerca de 2%. Por isso banda e teto, não “1% a cada 10.000 km” para todo modelo.

O fator só entra quando a revenda veio da âncora. Se os anúncios já estão na mesma faixa de km, multiplicar de novo pune o carro duas vezes.

### Passo 4. Estado, sem contar o reparo duas vezes

O que a loja vai consertar antes de vender (pneu, revisão, higienização) é linha de custo, no perfil que a política já tem. Não é percentual em cima da FIPE.

O que não se apaga com uma ordem de serviço (km muito alta, repintura que permanece, histórico que a loja vai divulgar) pode ter um fator. Teto do fator de estado: de −8% a +2%. Cada item, no máximo 4 pontos. Sem laudo ou sem nota do operador, o fator é 1. Cor não tem coeficiente: a FIPE cita a cor, e não há série pública do ES para transformar isso em número. O consultor anota. O código não inventa “branco vale mais”.

### Passo 5. Anúncios, colados por pessoa, não por robô

Célula do anúncio: mesma versão (mesmo código, ou a versão que o consultor marcou como equivalente), mesmo ano-modelo, mesma faixa de km do passo 3, praça `linhares`, `norte-es` ou `grande-vitoria`, data do anúncio com no máximo 21 dias. `fora-es` não entra na mediana. Vira custo de transporte, que permanece desconhecido até alguém orçar, e o placeholder da política continua valendo.

Protocolo:

1. No mínimo seis preços pedidos. Com menos, a amostra não segura quartil.
2. Ordenar. Com seis ou mais, tirar o menor e o maior.
3. p25, p50 e p75 por interpolação: índice `(n − 1) × p` entre os dois valores vizinhos.
4. Se `(p75 − p25) / p50 > 12%`, a amostra está espalhada. Volta para a âncora e avisa.
5. Fechamento = preço pedido × 0,96, arredondado para baixo no centavo. Os quatro pontos são hipótese dentro do intervalo de 3% a 6% que lojistas descrevem entre o anúncio e o preço que pretendem segurar (Chaves na Mão). Não é medida da Garagem. Preço pedido não é venda.

Região: a mediana desses anúncios é o ajuste regional. Enquanto não houver venda própria com identidade FIPE confirmada, `fator_regiao = 1` na trilha da âncora. Não há fonte para um desconto fixo de Linhares.

### Passo 6. O que entra em cada cenário

O motor documenta a revenda como venda efetiva futura e diz que desconto e desvalorização não são reaplicados. Os fatores 0,97 / 1 / 0,94 foram feitos para a FIPE crua. Em cima de um fechamento já descontado, o 0,94 cobra o tempo uma segunda vez, porque 90 dias, o custo de pátio e o custo máximo já estão na fórmula.

| Trilha | Rápida (30 dias) | Normal (60 dias) | Demorada (90 dias) |
| --- | --- | --- | --- |
| Âncora, sem anúncio bastante | FIPE ajustada × 0,97 | FIPE ajustada × 1 | FIPE ajustada × 0,94 |
| Anúncios na célula | p25 do fechamento | p50 do fechamento | o mesmo p50 |

Na trilha de anúncios, a diferença da venda lenta não é um terceiro desconto no preço. É custo máximo, 90 dias de capital e 90 dias de pátio, que o motor já calcula. Na trilha da âncora, os fatores da política continuam, porque a FIPE ainda não é fechamento.

FIPE ajustada = FIPE × fator de km × fator de estado, em centavos, com o produto inteiro (`valor × centésimos / 100`, truncando). Ano-modelo errado ou versão errada não se “compensa” com fator.

### Passo 7. Teto e oferta

Para cada cenário, com a revenda do passo 6 e os custos da política (no lento, o máximo de cada item; nos outros, a base):

```
proporcional = teto(revenda × 0,02)
capital      = teto(compra × 0,01 × dias / 30)
contribuição = revenda − proporcional − custos − pátio − compra − capital
teto         = piso( (revenda − proporcional − custos − pátio − 6.000) / (1 + 0,01 × dias / 30) )
```

Custos e pátio entram em centavos. Despesa arredonda para cima. Teto arredonda para baixo. É o que `calculatePurchaseScenario` faz com `BigInt`. A oferta sugerida é o menor dos três tetos, menos R$ 1.000, no passo de R$ 500. Contribuição não é lucro líquido. A frase do motor permanece: é o que sobra depois dos custos configurados.

Documentação, na primeira versão do Claw, entra como item estimado com fonte e data, não como “ok”:

- Transferência de propriedade no DETRAN-ES: R$ 454,32.
- Vistoria completa de veículo de médio porte: R$ 177,79.
- Soma usada nos exemplos: R$ 632,11.
- Averbação de R$ 301,24 só se o recibo passou de 30 dias. Não entra no padrão.
- IPVA não entra no padrão. Débito em aberto é custo à parte, conferido no documento, não um percentual chutado. O DETRAN, na página de primeiro emplacamento, cita base de 2% para carro de passeio; a alíquota de um seminovo se confirma na SEFAZ antes de lançar.

Pneu, transporte e chave só entram com estado conhecido. Desconhecido não vira zero: o motor já reserva R$ 300 na base e R$ 1.000 no lento e impede recomendação favorável.

Garantia legal de bem durável é de 90 dias (CDC, art. 26, II). A reserva da política (R$ 300 na base, R$ 600 no lento) é comercial e provisória, pequena diante de um carro de R$ 70.000. Não se troca por um percentual de blog e não se cria garantia paga nova. Calibrar com o que a loja já gastou em pós-venda é outra tarefa, com os números reais na mão.

### O que o cliente ouve

Uma frase, depois da vistoria combinada. Sem pilha de custos, sem a meta de R$ 6.000, sem parcela, sem placa de volta no texto.

> Pela versão que você confirmou, a avaliação que eu encaminho fica em R$ 52.000, sujeita à vistoria no pátio. Não é proposta fechada. O consultor confirma pessoalmente.

Se perguntarem parcela ou financiamento: “a venda pode ser em até 60x; a parcela quem simula é o consultor, com o banco.” O Claw não calcula prestação. O simulador do admin (`simulateFinancing`) não é ferramenta do cliente.

Marca na frase: Garagem. Sem cidade do veículo. Carro do estoque que já foi vendido continua sem preço.

## Exemplos

FIPE ilustrativa de R$ 70.000,00 (7.000.000 centavos), ano-modelo 2022, referência dezembro/2026, quatro anos, km esperada 60.000. Não é um carro do pátio. Os tetos foram calculados com `calculatePurchaseScenario` em 2 de dezembro de 2026, política `2026-11-provisorio-2`. Preparação leve na base: limpeza R$ 180, estética R$ 250, revisão R$ 450, ajustes R$ 120, contingência R$ 200. No lento, os máximos da política: R$ 250, R$ 450, R$ 700, R$ 250 e R$ 400. Garantia R$ 300 na base e R$ 600 no lento. Documentação R$ 632,11 nos dois. Transporte, chave e rateio fixo não se aplicam (carro em Linhares, segunda chave presente, rateio fora da oferta). Pátio R$ 10 por dia.

### Exemplo A. 90.000 km, anúncios na mesma faixa, pneu a trocar

Razão de km = 90.000 / 60.000 = 1,50. Faixa alta (−3% se fosse âncora). Os anúncios abaixo estão na mesma faixa, então o fator de km não entra de novo. O pneu vai para o custo (base R$ 800, máximo R$ 1.100, números ilustrativos de ordem de serviço, não cotação). Fator de estado = 1.

Oito pedidos, em reais, praça ES, mesma versão, até 21 dias: 64.800, 67.200, 68.500, 69.800, 71.000, 72.100, 73.400, 76.900.

Sem o menor e o maior: 67.200, 68.500, 69.800, 71.000, 72.100, 73.400.

| Percentil | Pedido | Fechamento (× 0,96) |
| --- | --- | --- |
| p25, índice 1,25 | R$ 68.825 | R$ 66.072,00 |
| p50, índice 2,50 | R$ 70.400 | R$ 67.584,00 |
| p75, índice 3,75 | R$ 71.825 | R$ 68.952,00 |

Dispersão (71.825 − 68.825) / 70.400 = 4,3%. Abaixo de 12%. A amostra vale.

Revenda que entra no motor: rápida R$ 66.072,00; normal e demorada R$ 67.584,00.

Custos do lento, em centavos: preparação máxima 205.000 + documentação 63.211 + pneu máximo 110.000 + garantia máxima 60.000 + pátio de 90 dias 90.000 = 528.211 (R$ 5.282,11).

| Cenário | Teto de compra |
| --- | --- |
| Rápida | R$ 54.968,76 |
| Normal | R$ 55.588,44 |
| Demorada, a que manda | R$ 53.349,71 |

Oferta ideal: R$ 52.000,00.

No teto de R$ 53.349,71 a contribuição do cenário lento é exatamente R$ 6.000,00 (capital R$ 1.600,50, proporcional R$ 1.351,68). Na oferta de R$ 52.000 a contribuição desse cenário é R$ 7.390,21. A folga de R$ 1.000 e o passo de R$ 500 explicam a diferença. Não é lucro de 10%.

Cascata no teto que manda:

| | Reais |
| --- | --- |
| Fechamento esperado no cenário lento | 67.584,00 |
| Proporcional de 2% | −1.351,68 |
| Preparação máxima, documentação, pneu, garantia e 90 dias de pátio | −5.282,11 |
| Meta | −6.000,00 |
| Capital de 3% sobre o próprio teto | −1.600,50 |
| Teto de compra | 53.349,71 |

Comprar a R$ 59.500 (85% da FIPE) nesse mesmo fechamento de R$ 67.584 deixa R$ 2.010,21 no cenário de 60 dias. Não paga a meta. E fica R$ 6.150,29 acima do teto do cenário lento.

### Exemplo B. 40.000 km, sem anúncio, sem pneu a trocar

Razão = 40.000 / 60.000 = 0,67. Faixa baixa, fator +2%. Sem anúncio bastante, vale a trilha da âncora. FIPE ajustada = R$ 71.400,00.

| Cenário | Revenda | Custos incluindo pátio | Teto |
| --- | --- | --- | --- |
| Rápida | R$ 69.258,00 | R$ 2.432,11 | R$ 58.852,20 |
| Normal | R$ 71.400,00 | R$ 2.732,11 | R$ 60.039,10 |
| Demorada | R$ 67.116,00 | R$ 4.182,11 | R$ 53.972,39 |

Oferta ideal: R$ 52.500,00. O +2% de km quase não aparece na oferta. O cenário lento, com custo máximo e fator 0,94, é quem manda, e o passo de R$ 500 come o resto. Isso é o resultado certo da política atual, não um motivo para inflar o fator de km.

### Onde a conta muda de verdade

Mesmos custos do exemplo B, sem pneu, cenário lento mandando:

| Entrada da revenda lenta | Oferta ideal |
| --- | --- |
| FIPE crua × 0,94 (atalho de hoje, sem km) | R$ 51.500 |
| Km no teto de −8%, depois × 0,94 | R$ 46.500 |
| FIPE 10% maior (versão errada), × 0,94 | R$ 57.500 |
| Exemplo A, com anúncios e pneu | R$ 52.000 |
| Exemplo B, km baixa | R$ 52.500 |

Uma versão 10% errada move a oferta em R$ 6.000. A faixa de km “alta, mas ainda comum” mais um jogo de pneus, no exemplo A, move poucas centenas de reais perto do atalho cru, porque o 0,94 da política já era um corte forte e o passo é de R$ 500. Km extrema (−8%) move R$ 5.000. O método serve primeiro para não errar o código FIPE e para não descontar duas vezes. O ajuste fino de km só fica grande fora da faixa média.

## O que vale melhorar

Prioridade para o repositório do Claw. Nada disso foi implementado no site.

| | Melhoria | Ganho | Risco |
| --- | --- | --- | --- |
| P0 | Ferramenta pura: código FIPE confirmado, mês, recusa de documento pessoal, recusa de sinistro, leilão e uso profissional, sem oferta quando falta versão | Evita o erro que mais move o teto. No exemplo, +10% de FIPE muda a oferta em R$ 6.000 | Baixo, se a ferramenta não grava preço de anúncio |
| P0 | Oferta = `idealCents` do motor atual, com a cascata em reais ao consultor | Acaba com “paga X% da FIPE”. O exemplo a 85% fica R$ 6.150 acima do teto | Baixo, se a cópia da fórmula for testada contra `calculatePurchaseScenario` e não reescrita “mais simples” |
| P1 | Anúncios colados pelo consultor, protocolo da seção 5, haircut de 4% marcado como hipótese | A praça entra com evidência. Substitui um coeficiente de Linhares que não existe | Médio: preço pedido não é venda, e seis anúncios ainda são amostra curta. Por isso o corte de pontas, o limite de 12% de dispersão e a trilha da âncora quando a amostra falha |
| P1 | Km em banda, com teto de −8% / +3%, só na trilha da âncora | 40.000 km e 120.000 km deixam de ser o mesmo carro. O caso extremo move R$ 5.000 no exemplo | Médio: os percentuais são média nacional de dez modelos em 2023 e 2024, não a Garagem. Por isso o teto e o rótulo `km-v0` |
| P1 | Documentação com R$ 632,11, fonte DETRAN-ES e data, no lugar do placeholder de R$ 300 | O teto deixa de ignorar a taxa que já está publicada | Baixo se IPVA e averbação continuarem fora do padrão e se a tabela for revista quando o VRTE mudar |
| P2 | Na nota interna, mostrar o teto do cenário de 60 dias ao lado do teto que manda | O consultor vê quanto da diferença é mercado e quanto é folga do cenário lento | Baixo, desde que a frase ao cliente use só a oferta conservadora |
| P2 | Quando houver oito vendas ou mais da mesma célula, com código FIPE confirmado, trocar `km-v0` e o haircut pela mediana da própria loja | A hipótese Mobiauto sai. A praça real entra | Alto se ligar antes. O relatório de 10/11/2026 já condicionou isso à identidade FIPE. Mantém-se o portão |

## O que não vale

- Robô em OLX, Webmotors ou iCarros. Quebra fácil, fere o termo de uso do portal e duplica o que o PR #605 já afastou. Anúncio entra colado, com data e praça.
- Serviço pago novo de tabela (feed comercial, “avaliação automática” de terceiro). A FIPE consultada modelo a modelo e a venda da própria loja chegam. Não se abre contrato para este método.
- Baixar a tabela FIPE inteira ou raspar `veiculos.fipe.org.br`. O comunicado oficial recusa arquivo da base e API.
- Deixar o modelo de linguagem calcular o preço, “arredondar” o teto ou escolher a versão no empate. A frase sai do modelo. O centavo sai da função.
- Adotar 12% a 22% abaixo da FIPE, ou margem de 8% a 15%, como regra. São faixas de artigo de lojista, sem microdado e sem o PDF da fonte que o artigo atribui à Fenabrave. A meta da Garagem está em reais, versionada.
- Gravar as faixas 88% a 108% da FIPE por categoria (artigo Dimus, 29/08/2026). Não há base pública. Um percentual único de pátio é justamente o erro que esse artigo descreve, e copiar a tabela dele seria o mesmo erro com outro número.
- Inventar “Linhares é X% abaixo da FIPE” ou “Grande Vitória é X% acima”. Não achei série. Anúncio da praça ou venda própria, ou fator 1.
- Linha reta de desvalorização por km, e qualquer fator pior que −8% ou melhor que +3% nesta versão.
- Coeficiente de cor, de opcional não original ou de “único dono” em percentual. Acessório não original raramente segura preço (o ponto já aparece em matéria da Webmotors com o CEO da Uniauto). Vira nota, não fator.
- Usar `/api/internal/estoque/parecidos` como conjunto de mercado. A rota mistura modelos por semelhança de texto e não traz compra nem código FIPE.
- Usar `suggestPrice` (desconto de 1% / 3% / 5% por dias no pátio, com piso de compra + custo + margem) como oferta de quem está vendendo o carro para a loja. Aquilo é reprecificação de estoque. Outro problema.
- Afrouxar `meta_em_todos`, o custo máximo do cenário lento ou a meta de R$ 6.000 para a oferta “ficar mais competitiva”. Nos exemplos, esse cenário é o que segura a margem. Mudar é decisão do Lucas, nova versão da política, com um lote de avaliações reais do lado. Não é parte do Claw.
- Publicar a faixa no site, no JSON-LD, no chat público ou no card. Não preencher `price` do anúncio. Não mostrar prestação. Não citar cidade do veículo.
- Mandar para a IA o texto livre da avaliação junto com documento. O preço não precisa de placa, CPF, telefone, chassi nem RENAVAM.

## Plano de implementação

Não executar neste PR. Ordem pensada para o código do Claw, com um encaixe futuro e opcional no admin.

### 1. Módulo puro no repositório do Claw

Arquivo sugerido: `preco-mercado.ts`, sem rede e sem banco. Tipos de entrada sem campo de placa, CPF, telefone, chassi ou RENAVAM. A função de revenda devolve centavos, a trilha usada (`ancora` ou `anuncios`), os fatores e os avisos. Não devolve “compra recomendada”.

Testes que travam os vetores deste documento:

- Exemplo A: fechamento p25 = 6.607.200, p50 = 6.758.400, p75 = 6.895.200; dispersão aceita; fator de km não aplicado.
- Exemplo B: âncora ajustada = 7.140.000; revenda 6.925.800 / 7.140.000 / 6.711.600.
- Razão de km 2,1 devolve −8% e aviso de confirmação, nunca −13%.
- Cinco anúncios, ou dispersão acima de 12%, caem na âncora.
- Qualquer um dos padrões de documento pessoal na observação rejeita sem oferta.
- Dois códigos FIPE rejeitam.
- Sinistro, leilão ou uso profissional rejeitam.

Se o Claw copiar o teto, o teste compara a saída com os tetos deste documento (exemplo A, cenário lento: 5.334.971; oferta 5.200.000). Qualquer divergência de um centavo quebra o teste. A referência, quando os dois códigos puderem ser importados, é `calculatePurchaseScenario`, não uma reimplementação “equivalente” com `Number`.

### 2. Ferramenta do assistente

Nome sugerido: `sugerir_preco_compra`. Schema fechado (`additionalProperties: false`). O modelo preenche código, mês, km, praça e categorias de estado. Observação curta passa antes por um filtro de documento; se casar, a ferramenta responde “não dá para avaliar com esse dado” e o log não guarda o texto.

A resposta interna, para o consultor, traz âncora, faixa, teto dos três cenários, oferta e a cascata. A resposta ao cliente só sai se o consultor confirmar, no texto da seção “O que o cliente ouve”. Sem confirmação, o Claw diz que vai passar para o consultor e não fala número.

### 3. Custos iniciais

Tabela pequena no Claw, revista por pessoa, com fonte e data:

- `documentacao` base = máximo = 63.211, fonte DETRAN-ES, conferido em 02/12/2026, status `estimado`.
- Itens de preparação continuam os da política `2026-11-provisorio-2`, status `premissa`.
- Pneu, transporte e chave começam `desconhecido`, a menos que a categoria diga `nao_se_aplica` ou que exista orçamento com data.

Não copiar a lista para o site neste ciclo. Se um dia for para o admin, entra como revisão da política, com versão nova. A versão `2026-11-provisorio-2` não é editada por baixo.

### 4. Encaixe futuro no admin, se o Lucas pedir

Um botão “usar esta revenda” preenche `resaleCents` da avaliação e grava a evidência com fonte, data e `verified: false`. Não cria veículo, não altera anúncio, não chama `revalidatePublicStock`. O motor existente recalcula o teto. O parecer da IA continua proibido de substituir o centavo (PR #605).

Antes de qualquer fator `km-v0` virar política: oito vendas ou mais na célula, código FIPE confirmado em cada uma, mediana de (venda / FIPE) estável. Até lá, hipótese.

### 5. O que não entra no plano

Preview da Vercel, migration, flag, rota pública, pixel, parcela, scraper, fornecedor pago, mudança de layout ou de texto do site.

## Código de exemplo

Não está ligado ao site. É a referência para o repositório do Claw. O teto não está aqui de propósito: ele continua sendo `calculatePurchaseScenario`, para não nascer um segundo motor.

```ts
/** Hipótese km-v0. Centésimos em cima de 100. Não é política da loja. */
export function fatorKmCentesimos(km: number, anoModelo: number, anoReferencia: number): { centesimos: number; aviso: string | null } {
  if (!Number.isInteger(km) || km < 0 || km > 2_000_000) throw new Error("Km inválida.");
  if (!Number.isInteger(anoModelo) || !Number.isInteger(anoReferencia) || anoModelo > anoReferencia) throw new Error("Ano inválido.");
  const esperada = Math.max(1, anoReferencia - anoModelo) * 15_000;
  const razao = km / esperada;
  if (razao <= 0.55) return { centesimos: 103, aviso: null };
  if (razao <= 0.78) return { centesimos: 102, aviso: null };
  if (razao <= 1.22) return { centesimos: 100, aviso: null };
  if (razao <= 1.6) return { centesimos: 97, aviso: null };
  return { centesimos: 92, aviso: "Km muito acima da faixa. Confirme antes de ofertar." };
}

const DOCUMENTO = [
  /\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/i, // placa antiga ou Mercosul
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/, // CPF
  /\b(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}-?\d{4}\b/, // telefone
  /\b(?![IOQ])[A-HJ-NPR-Z0-9]{17}\b/i, // chassi
  /\b\d{11}\b/, // RENAVAM, também pega sequência longa de CPF sem máscara
];

export function recusarDocumento(texto: string): boolean {
  return DOCUMENTO.some((padrao) => padrao.test(texto));
}

function percentil(ordenado: number[], p: number): number {
  const i = (ordenado.length - 1) * p;
  const baixo = Math.floor(i);
  const alto = Math.ceil(i);
  if (baixo === alto) return ordenado[baixo];
  const peso = i - baixo;
  return Math.round(ordenado[baixo] * (1 - peso) + ordenado[alto] * peso);
}

function aplicarCentesimos(centavos: number, centesimos: number): number {
  return Math.floor((centavos * centesimos) / 100);
}

export type Trilha = "ancora" | "anuncios";

/** Revenda em centavos para os três cenários. Não é o preço de compra. */
export function revendaPorCenario(input: {
  fipeCentavos: number;
  km: number;
  anoModelo: number;
  anoReferencia: number;
  estadoCentesimos: number; // 92 a 102; 100 se o reparo já está no custo
  observacao: string;
  pedidosCentavos: number[]; // já filtrados na célula; vazio se não houver
}): { trilha: Trilha; rapida: number; normal: number; demorada: number; avisos: string[] } {
  if (recusarDocumento(input.observacao)) throw new Error("Dado pessoal na observação. Sem oferta.");
  if (input.estadoCentesimos < 92 || input.estadoCentesimos > 102) throw new Error("Fator de estado fora do teto.");
  const km = fatorKmCentesimos(input.km, input.anoModelo, input.anoReferencia);
  const avisos = km.aviso ? [km.aviso] : [];
  const ancora = aplicarCentesimos(aplicarCentesimos(input.fipeCentavos, km.centesimos), input.estadoCentesimos);

  const pedidos = [...input.pedidosCentavos].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  if (pedidos.length < 6) {
    avisos.push("Menos de seis anúncios na célula. Revenda pela âncora e pelos fatores da política.");
    return {
      trilha: "ancora",
      rapida: aplicarCentesimos(ancora, 97),
      normal: ancora,
      demorada: aplicarCentesimos(ancora, 94),
      avisos,
    };
  }
  const miolo = pedidos.slice(1, -1);
  const p25 = percentil(miolo, 0.25);
  const p50 = percentil(miolo, 0.5);
  const p75 = percentil(miolo, 0.75);
  if ((p75 - p25) / p50 > 0.12) {
    avisos.push("Anúncios espalhados. Revenda pela âncora.");
    return {
      trilha: "ancora",
      rapida: aplicarCentesimos(ancora, 97),
      normal: ancora,
      demorada: aplicarCentesimos(ancora, 94),
      avisos,
    };
  }
  const fecha = (pedido: number) => Math.floor((pedido * 96) / 100);
  avisos.push("Faixa de km já está nos anúncios. Fator de km não foi aplicado de novo.");
  return {
    trilha: "anuncios",
    rapida: fecha(p25),
    normal: fecha(p50),
    demorada: fecha(p50),
    avisos,
  };
}
```

Vetores que o teste do Claw trava, com fator de estado 100 e observação vazia:

- Exemplo B, `pedidosCentavos: []`, km 40.000, ano 2022, referência 2026, FIPE 7.000.000 → normal 7.140.000, rápida 6.925.800, demorada 6.711.600, trilha `ancora`.
- Exemplo A, os oito pedidos em centavos e km 90.000 → rápida 6.607.200, normal 6.758.400, demorada 6.758.400, trilha `anuncios`.

O preço de compra desses vetores, com os custos descritos na seção Exemplos, é R$ 52.000 no A e R$ 52.500 no B. Quem for copiar o teto confere esses dois números no motor do site antes de soltar o Claw.

## Fontes

Consultadas em 2 de dezembro de 2026.

Oficiais:

- FIPE, Preço Médio de Veículos. O preço é médio, nacional, parâmetro de negociação. O praticado varia com região, conservação, cor e acessórios. Ano é ano-modelo. Uso profissional e especial ficam de fora. Não há API nem arquivo da base. https://www.fipe.org.br/pt-br/indices/veiculos e https://veiculos.fipe.org.br/
- DETRAN-ES, transferência de propriedade: taxa R$ 454,32; averbação R$ 301,24 se passar de 30 dias. https://detran.es.gov.br/transferencia-de-propriedade-ou-domicilio
- DETRAN-ES, serviços de veículos, tabela 2026, mesma transferência R$ 454,32. https://detran.es.gov.br/servicos-de-veiculos
- DETRAN-ES, vistoria, VRTE 2026 = 4,9383. Veículo de médio porte, vistoria completa, R$ 177,79. Há ECV em Linhares. https://detran.es.gov.br/empresas-de-vistoria-veicular
- DETRAN-ES, primeiro emplacamento, cita base de IPVA de 2% para carro de passeio e 1% para moto, ônibus e caminhão. Confirmar na SEFAZ antes de lançar IPVA de seminovo. A página da SEFAZ não respondeu nesta pesquisa. https://detran.es.gov.br/primeiro-emplacamento
- CDC, Lei 8.078/1990, art. 26, II: 90 dias para bem durável. https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm

Mercado, com o peso certo. Nenhuma destas faixas vira coeficiente da loja:

- Autoesporte, 10/07/2023, estudo Mobiauto de dez modelos 2020. Média de 15.000 km/ano. Baixa km (menos de 25 mil em três anos) ficou 3,3% acima da faixa de 35 a 55 mil. Acima de 55 mil ficou 2,6% abaixo, com Polo em −8,4% nesse degrau e −13,2% entre os extremos, e Hilux quase indiferente ao hodômetro. https://autoesporte.globo.com/carros/usados-e-seminovos/noticia/2023/07/carro-com-quilometragem-alta-vale-menos-variacao-de-precos-pode-surpreender.ghtml
- AutoPapo, 24/06/2024, Mobiauto em modelos 2021. Acima de 55 mil km: −3,03% na média. De 25 a 35 mil contra a faixa média: cerca de −2,69% no sentido contrário. Abaixo de 25 mil: +4,57% contra a média. O CEO da Mobiauto repete que pouca diferença de km é marginal e que km realmente baixa é que pesa. https://autopapo.com.br/noticia/seminovos-baixa-quilometragem-preco/
- Webmotors WM1, 02/05/2025, Tabela Webmotors: preço a partir dos anúncios da própria plataforma, ao lado da FIPE. Serve como descrição do que um anúncio é. Não autoriza coleta automática. https://www.webmotors.com.br/wm1/servicos-e-manutencao/tabela-webmotors
- Webmotors WM1, 31/10/2024, “Como funciona a Tabela Fipe”: descreve a FIPE como média de valor efetivo de venda, cita 12 a 15 mil km por ano e lembra que a tabela não separa região. Isso diverge de quem trata a FIPE como média de anúncio. A página oficial não detalha o microdado. O método não depende de resolver a disputa: FIPE é âncora; anúncio entra com desconto; venda da loja, quando existir, manda. https://www.webmotors.com.br/wm1/seu-bolso/como-funciona-a-tabela-fipe
- Vrum, 01/04/2026: descreve descarte de extremos e diz que a coleta é de transação, não de anúncio, e que km, opcional, conservação e cor ficam de fora. Mesma ressalva: é reportagem, não o comunicado da FIPE. https://www.vrum.com.br/mercado/2026/04/7388484-como-a-tabela-fipe-e-calculada-entenda-o-que-define-o-preco.html
- Webmotors, “Quanto meu carro vale”: km, praça e estado mudam o fechamento; a estimativa inicial do portal não inclui acessório nem conservação. https://www.webmotors.com.br/vender-carro/lp/quanto-meu-carro-vale/
- Chaves na Mão, margem de revenda: anúncio em geral 3% a 6% acima do preço que o vendedor quer segurar. Origem do intervalo de onde saiu o haircut provisório de 4%. https://www.chavesnamao.com.br/blog/carros/margem-lucro-revenda-veiculos/
- Dimus, 29/08/2026, e NaPista, artigo de FIPE para lojista: úteis como mapa do que o mercado repete (FIPE não é preço de compra; categoria não tem o mesmo percentual). As faixas 88–108%, 8–15% e 12–22% não foram usadas como número da Garagem. https://blog.dimus.com.br/posts/como-precificar-seminovo-tabela-fipe/ e https://napista.com.br/radar/tabela-fipe-venda-carro-2026/

Dentro do repositório:

- `src/lib/purchase-simulator.ts`, `src/lib/purchase-policy.ts`, `src/lib/purchase-quick.ts`, `src/lib/fipe.ts`, `src/lib/internal-similar-vehicles.ts`, `src/lib/admin-commercial.ts`.
- `docs/pesquisas/2026-11-10-avaliador-compra-entrega.md` e `docs/pesquisas/2026-11-10-compra-rapida-mistral.md`.
- PR #605, qualidade da IA do avaliador, que permanece a referência para prompt, schema e a decisão de não raspar portal.

## Decisão que fica com o Lucas

Os coeficientes `km-v0` e o haircut de 4% podem ir para o Claw como hipótese rotulada. Eles não entram na política `2026-11-provisorio-2`. A meta de R$ 6.000, o cenário lento com custo máximo e a frase ao cliente sem parcela ficam como estão até uma versão nova, combinada, com venda real na mão.
