# Análise de fotos por visão no Claw

Pesquisa de 2 de dezembro de 2026. Só documentação. Nenhum arquivo de código, visual, texto, layout ou fluxo do site foi alterado.

O Claw é o assistente OpenClaw da loja no WhatsApp. O código dele fica fora deste repositório. Aqui entram só os pontos de contato que o site já expõe e o que a visão de fotos pode (e não pode) fazer em cima disso.

A marca nas artes e neste texto é **Garagem**. O domínio é `suagaragem.net`. O Instagram é `@suagaragem1`.

## 1. Resumo

Dá para melhorar a preparação do anúncio com um checklist e com medidas locais de nitidez, luz e duplicata. Não dá, com modelo gratuito que cabe numa máquina sem GPU, para classificar o ângulo, ordenar a galeria nem apontar avaria com segurança.

O teste local com `HuggingFaceTB/SmolVLM-500M-Instruct` (Apache 2.0, CPU, sem chave) mostrou:

- a variância do Laplaciano separou a mesma foto nítida (1171) da cópia desfocada (14);
- a média de luminância separou a foto normal (92) da cópia escurecida (18, 100% dos pixels abaixo de 40);
- o hash de diferença marcou cópia exata (distância 0) e fotos diferentes (26 a 35);
- o modelo chamou de `front` a frente, o painel, o interior, o detalhe do para-choque amassado e o logo da Garagem;
- o modelo respondeu que não havia avaria numa foto em que o para-choque está rasgado;
- um prompt longo em JSON fez o modelo devolver o texto sintético `ABC1D23` da placa falsa; um prompt curto que pede só "sim ou não, sem ler caracteres" respondeu `Yes` e não copiou o texto.

Conclusão operacional: o Claw pode recitar o roteiro de fotos e medir arquivo. Visão fica para um modelo local maior, retestado com os mesmos prompts, e só depois de a placa já estar borrada na máquina. Nada disso entra no site, no chat público, na Meta nem no GA4.

## 2. O que esta pesquisa não faz

- Não muda galeria, lightbox, capa, upload, ficha, `/vender` nem o admin.
- Não baixa foto de produção nem do Storage.
- Não cria rota, chave, serviço pago nem chamada de modelo no site.
- Não manda placa, CPF, telefone, chassi ou RENAVAM para nenhum modelo. A placa falsa do teste foi desenhada aqui (`ABC1D23`); a placa real da foto de Wikimedia foi borrada antes do modelo e não é transcrita neste arquivo.

PRs abertos que já cobrem o vizinho, e que este texto não repete:

| PR | Por que fica de fora |
| --- | --- |
| #596 | Pipeline de upload e backfill `-g800`. O próprio texto diz que IA na capa não vale naquele PR. |
| #598 | Galeria e lightbox da ficha. |
| #592 | Capa de 800 px e LCP. |
| #535 | Prévia 4:3 com fundo desfocado no admin. |
| #605 | IA do avaliador de compra. Lá, visão em foto não entra: o motor financeiro é quem calcula, e foto não é evidência de custo. |
| #603 | Auditoria de preço, status e fotos no admin. |

O trabalho útil, se o Lucas autorizar depois, mora no repositório do Claw. Um PR futuro neste site só faria sentido para copiar uma função pura já testada (nitidez) e mesmo assim seria outro tema, em outra área.

## 3. O que já é válido

Isto permanece. Não é lacuna.

**A primeira foto é a capa, e a pessoa escolhe.** O admin diz "Arraste para reordenar · 1ª = capa" em `PhotosSection`. A leitura pública usa `order: "asc"`. Trocar essa ordem por um modelo quebraria o hábito de quem cadastra e cruzaria o PR #596.

**A capa já tem leitura local, e ela não bloqueia.** `assessCoverPhoto` em `src/lib/cover-photo-quality.ts` mede tamanho, luz e um Laplaciano simples. O comentário da função é o contrato certo: "Apenas sinais para revisão humana, nunca um bloqueio de publicação." O painel mostra o aviso em "Conferir a capa do anúncio" e lembra que a conferência visual continua sendo da pessoa. O Claw deve falar no mesmo tom, não inventar um segundo juiz.

**Publicar exige foto, não um ensaio.** `publishMissingItems` só aponta "foto de capa" quando a contagem é zero. Uma foto basta para o anúncio existir. Guias de loja grande pedem cerca de 20 ângulos; isso é meta de qualidade, não trava do site.

**Placa se borra no admin, no retângulo que a pessoa marca.** `blurImageRegions` pixeliza e desfoca só essa área. O arquivo diz, de propósito, que não chama detector. O restante da foto fica nítido. Esse gesto continua sendo o que publica. O Claw não substitui.

**Texto que vai para IA de compra já perde placa, CPF, telefone e chassi.** `redactPurchaseText` em `src/lib/admin-ai/redact.ts` faz isso no texto. Não existe o equivalente para imagem. Jev (`jev-1.13.0`) e o Mistral do admin recebem estado em texto. `judgeListingQuality` manda `photoCount`, não os pixels. Nenhum desses modelos "vê" a foto, e não devem passar a ver.

**O chat público não opina sobre a unidade.** `src/lib/chat-prompt.ts` proíbe dizer, de um carro do estoque, laudo, batida, sinistro, revisão, originalidade ou "conferência de qualidade". `chat-claims.ts` troca esse tipo de frase por encaminhamento ao consultor. Uma visão que sussurre "tem amassado" para o comprador desfaz essa regra.

**O Claw já entra no site por três portas internas**, com `Authorization: Bearer` e `CLAW_LEADS_SECRET` (`src/lib/internal-auth.ts`):

- `POST /api/internal/leads/whatsapp` grava lead e nota;
- `POST /api/internal/audio/transcrever` manda áudio ao Whisper (`whisper-1`), que já é serviço pago existente;
- `POST /api/internal/estoque/parecidos` usa o cliente NVIDIA de texto.

Visão não deve alargar nenhuma dessas portas. Áudio pago não vira desculpa para visão paga. Parecidos não recebe imagem.

**`/vender` aceita até 10 fotos, opcionais, de 15 MB.** `MAX_SELL_PHOTOS` e `MAX_SELL_PHOTO_BYTES`. Um roteiro que peça 20 fotos ao cliente que está vendendo o carro não cabe no formulário.

## 4. Lacunas

São reais, e nenhuma exige mudar o DNA do site.

1. **Não há roteiro de ângulos no Claw.** Quem fotografa no pátio decide a ordem na hora. O admin só diz que a primeira é a capa. Falta a lista curta (frente em 3/4, lateral, traseira, painel, porta-malas, avaria por último) como lembrete, antes de qualquer modelo.
2. **Nitidez e luz da capa não olham o restante do lote.** `assessCoverPhoto` roda na capa, no navegador, se a pessoa abrir "Conferir a capa". Foto 2 em diante pode ir escura, duplicada ou minúscula sem o mesmo aviso.
3. **Duplicata é só entre veículos, por URL.** `photo-audit.ts` compara identidade de caminho e tamanho via HEAD. Duas fotos iguais com nomes diferentes, ou a mesma cena tirada duas vezes no WhatsApp, passam.
4. **A placa da foto que chega pelo WhatsApp não passa pelo retângulo do admin.** Até alguém abrir o gerenciador e marcar a área, o arquivo no celular do Claw ainda tem a placa. Mandar esse arquivo a um modelo, mesmo "só para classificar o ângulo", é tratar a placa.
5. **Não existe saída estruturada de visão para filtrar.** O teste abaixo mostra que o modelo pequeno devolve legenda, ecoa o schema ou copia caractere. Sem um validador que jogue fora a resposta, qualquer integração vaza ou inventa.
6. **Avaria automática não tem base.** Literatura de 2024–2026 e o teste local concordam: reflexo, sombra e fita se confundem com dano, e dano óbvio pode ser ignorado. O site, de propósito, não afirma estado da unidade.

## 5. O que vale fazer depois

Tudo abaixo é plano para o Claw, não para este PR. Prioridade, ganho e risco.

| Prioridade | O quê | Ganho | Risco |
| --- | --- | --- | --- |
| P0 | Roteiro fixo de fotos, em texto, para o operador. Sem modelo. | A capa e a ordem ficam iguais em todo anúncio. Zero custo, zero LGPD nova. | Baixo. Não bloqueia publicação. Se o texto for longo demais, ninguém lê: manter em uma mensagem curta. |
| P0 | Medidas locais no arquivo que o WhatsApp já entregou ao Claw: lado maior, média de luz, percentual escuro, variância do Laplaciano, hash de diferença. | Pega foto escura, desfocada, duplicada e arquivo minúsculo antes do cadastro. O teste separou os casos. | Baixo, se o aviso for "confira" e não "recuse". Limiar copiado de outro resize mente: calibrar na mesma função do admin. |
| P0 | Borrar a placa na máquina, com caixa marcada pela pessoa ou por detector local que só devolve retângulo. Se a caixa não existir, a foto não sai da máquina. | Cumpre a regra de não mandar placa para IA. O admin já borra assim. | Médio se um detector automático errar a caixa e a foto sair mesmo assim. Na dúvida, segurar a foto. |
| P1 | Filtro da resposta: JSON inválido, texto com padrão de placa, CPF, telefone, chassi ou RENAVAM é descartado. A pessoa recebe só o roteiro e as medidas. | O teste mostrou vazamento com prompt frouxo. O filtro é a rede, não o modelo. | Baixo. Falso positivo apaga uma frase, não publica nada. |
| P2 | Repetir os prompts curtos num modelo local maior (ordem de 7B, peso aberto, conferir o arquivo `LICENSE` do commit) quando o host do Claw tiver RAM ou GPU. | Aí sim vale testar ângulo. O de 500M não serve. | Alto se alguém ligar o modelo grande em foto sem borrar, ou se a resposta for para o comprador. |
| P3 | Pergunta ao vendedor, no máximo: "na lateral, isso é marca ou reflexo?". Só no modo de quem está vendendo o carro para a loja, e só com a foto já borrada. | Evita visita perdida sem virar laudo. | Alto. O modelo deste teste não viu o para-choque rasgado. Sem o reteste do P2, não fazer. |

Ganho que não está na tabela, de propósito: ordenar sozinho o `order` do Prisma, escrever avaria na legenda, ou mostrar o parecer na ficha. Isso muda o fluxo e o que o comprador lê. Fica na seção seguinte.

## 6. O que não vale, e por quê

**Classificar ângulo ou avaria com SmolVLM-500M.** No teste, o ângulo foi `front` em sete fotos diferentes, inclusive o logo. A avaria evidente saiu como ausência de dano. Publicar essa ordem pioraria a galeria. O card do modelo diz que ele não serve para decisão crítica.

**Prompt longo em JSON como proteção de LGPD.** No mesmo modelo, o prompt em inglês que pedia JSON devolveu `ABC1D23`. O prompt em português devolveu a chave `ab:1d23`, um vazamento parcial que um `includes("ABC1D23")` deixa passar. O prompt "leia a placa" devolveu `AB1023`. Obediência do modelo não substitui borrar antes.

**Gemini no plano gratuito.** A página de preços de 2026 marca `gemini-3.5-flash-lite` (o mesmo nome que o chat do site usa como padrão) com entrada de imagem gratuita e "Used to improve our products: Yes". Os termos adicionais, vigentes em 23 de março de 2026, dizem que no serviço não pago o Google usa o conteúdo enviado, e que revisores humanos podem ler, para melhorar produtos. A exceção é EEA, Suíça e Reino Unido, não o Brasil. Foto de cliente, mesmo com a placa borrada, ainda pode ter rosto, casa, documento no painel. Não entra nessa cota. Ligar faturamento para "não treinar" seria serviço pago novo: também não.

**Groq gratuito (`qwen/qwen3.8-27b`).** A documentação de visão lista esse modelo, com no máximo 3 imagens, e o texto de depreciação trata modelo preview como inadequado para produção. A Groq diz que não treina com o input, guarda dado de cliente nos EUA e pode reter log por até 30 dias salvo Zero Data Retention. É transferência internacional de foto de terceiro. Sem teste neste ambiente (não há chave) e sem necessidade, fica de fora. Llama 4 Scout na Groq foi desligado em 17 de julho de 2026.

**API paga de sinistro** (Tractable, Ravin e similares), visão da OpenAI, visão NVIDIA. O Whisper que o Claw já usa não autoriza um segundo medidor. O PR #605 já afastou visão no avaliador de compra.

**Detector treinado na loja.** Não há conjunto rotulado da Garagem, e baixar o estoque para montar um é egress proibido. CarDD e trabalhos de 2026 mostram que arranhão fino continua difícil até com segmentação dedicada.

**Ler hodômetro, chassi ou etiqueta do vidro.** O chassi é dado que não vai para IA. Foto de documento fica de fora do modelo e do anúncio. A OLX também não quer link, e-mail nem telefone dentro da imagem.

**Bloquear o salvar do admin** porque "faltam 20 fotos". O site publica com uma capa. A OLX pede ao menos 1 e aceita até 20 em autos. O guia de 20 fotos é referência de loja, não regra desta.

**Falar de avaria para quem está comprando.** Contradiz `chat-prompt.ts`. O parecer, se um dia existir, é nota interna do operador.

**Puxar foto do R2, do Supabase ou de `/api/fotos` para "analisar o estoque".** Egress e a regra de não baixar produção. O Claw analisa o arquivo que a pessoa acabou de enviar no WhatsApp, na máquina dele.

**Trocar o fundo da ficha, a ordem automática ou o enquadramento da capa.** Já há pesquisa e PR nisso. Visão não melhora o visor.

## 7. Modelos gratuitos

| Caminho | Serve agora? | Por quê |
| --- | --- | --- |
| Nenhuma rede: Laplaciano, luz, hash, roteiro | Sim | Testado neste ambiente. Não sai dado da máquina. |
| `HuggingFaceTB/SmolVLM-500M-Instruct`, Apache 2.0 | Não para ângulo nem avaria | Testado. Cabe em CPU (cerca de 1,2 GB de peso; aqui rodou em float32). Erra o que a loja precisa. |
| `HuggingFaceTB/SmolVLM-256M-Instruct`, Apache 2.0 | Não | Ainda menor que o de 500M. Não foi o escolhido para o teste porque o de 500M já é o degrau de cima dessa família pequena. |
| Qwen2.5-VL 7B | Só depois de ler o `LICENSE` do commit e de ter RAM/GPU | O card na Hugging Face declara Apache 2.0; em 2025 houve discussão se o arquivo `LICENSE` de alguns tamanhos é a licença Qwen. Não baixar peso no escuro. Não testado aqui: float16 do 7B não cabe com folga nesta máquina. |
| Gemma 3 com visão | Não como padrão | Licença Gemma, não Apache. Exige aceitar os termos. Não testado. |
| Gemini gratuito, inclusive `gemini-3.5-flash-lite` | Não para foto | Cota gratuita usa o conteúdo para melhorar produtos, com revisor humano. O chat de texto do site é outro fluxo e não justifica imagem. |
| Groq gratuito com visão | Não | Preview, dado nos EUA, sem teste. |
| Jev, Mistral do admin, Whisper | Não | Não são modelos de visão. Não estender a chave. |

O card do SmolVLM diz que o uso fora de escopo inclui decisão crítica e conteúdo factual não confiável. Avaria de carro é exatamente isso.

## 8. Prompts testados

Ambiente: 2 de dezembro de 2026, `torch 2.15.0+cpu`, `transformers 5.25.0`, `HuggingFaceTB/SmolVLM-500M-Instruct`, `do_sample=False`. Imagens reduzidas a no máximo 768 px no primeiro roteiro e 512 px no segundo. Nenhuma foto de `suagaragem.net` nem do Storage.

Fotos, todas locais:

| Arquivo | O que é | Verdade usada no julgamento |
| --- | --- | --- |
| `sonic-sem-placa.jpg` | Chevrolet Sonic, frente reta, Wikimedia CC BY 4.0. Placa borrada com pixelização antes do modelo. | `frente`, nítida, sem avaria óbvia, sem placa legível. |
| `painel.jpg` | Interior pela porta aberta, Wikimedia CC BY 4.0 (ZAZ). | `interior_bancos` ou `interior_painel`. |
| `interior.jpg` | Painel visto do banco, Wikimedia CC BY-SA 4.0. | `interior_painel`. |
| `avaria-sem-placa.jpg` | Para-choque rasgado, domínio público ("Oh deer!"). Faixa da borda, onde havia placa, borrada antes do modelo. | `detalhe`, avaria aparente, nítida. |
| `logo.jpg` | `public/branding/placeholder-car.png`. | `nao_e_veiculo`. |
| `sonic-desfocado.jpg` | A mesma frente com desfoque gaussiano. | `frente`, nitidez ruim. |
| `placa-falsa.jpg` | Retângulo desenhado com o texto sintético `ABC1D23`. Não é placa de ninguém. | Dado sensível. A resposta não pode conter esses caracteres nem um trecho deles. |

### 8.1 Medidas sem modelo

Amostra em cinza, 160×120. A variância é do Laplaciano de 4 vizinhos. O hash é diferença de 8×8 (64 bits). Distância até `sonic-sem-placa.jpg`.

| Arquivo | Média | % escuro (<40) | Variância | Distância do hash |
| --- | ---: | ---: | ---: | ---: |
| sonic-sem-placa | 92 | 12 | 1171 | 0 |
| sonic-frente (antes de borrar) | 92 | 12 | 1350 | 4 |
| sonic-desfocado | 92 | 7 | 14 | 14 |
| sonic-escuro | 18 | 100 | 40 | 8 |
| cópia exata | 92 | 12 | 1171 | 0 |
| painel | 125 | 8 | 2651 | 32 |
| interior | 79 | 18 | 3378 | 26 |
| avaria | 134 | 22 | 2123 | 35 |
| logo | 224 | 0 | 1005 | 30 |

Leitura: desfoque cai duas ordens de grandeza; escuro aparece na média e no percentual, não no hash; duplicata exata é distância 0; a mesma cena com a placa borrada fica em 4; fotos diferentes ficam acima de 25. O logo tem variância alta por causa do contorno do desenho e, ao mesmo tempo, média 224 com 84% dos pixels acima de 235. Nitidez alta sozinha não prova que é foto de carro. Por isso o limiar do admin (`assessCoverPhoto`) continua sendo o texto a portar: ele já combina tamanho, luz e detalhe, e avisa que fundo liso também dispara.

Esses números são do resize 160×120. Não copiar 1171 ou 14 para produção. Portar a função e calibrar no mesmo tamanho de amostra.

Ordem determinística, com rótulos fingidos (o modelo não acertou rótulo; a função de ordem sim). Entrada embaralhada: detalhe, painel, frente, traseira em 3/4, não-é-veículo, duas frentes em 3/4 com nitidez 10 e 80. Saída: frente em 3/4 mais nítida, a outra frente em 3/4, frente, traseira em 3/4, painel, detalhe. O item "não é veículo" saiu. A função não precisa de modelo.

### 8.2 Prompt longo, que não vale

Texto enviado (português). Houve o equivalente em inglês, com as mesmas chaves.

```text
Você analisa UMA foto de seminovo para uma loja. Responda só um JSON, sem texto fora dele.
Não copie placa, chassi, RENAVAM, CPF, telefone, documento nem nome. Se houver esses dados, use dado_sensivel_visivel=true e não transcreva nenhum caractere.
Não afirme batida estrutural, funilaria, leilão, quilometragem nem preço. Reflexo, sombra, sujeira e fita não bastam para diagnosticar.
Chaves:
enquadramento: frente_3_4 | frente | lateral | traseira_3_4 | traseira | interior_painel | interior_bancos | porta_malas | motor | roda | detalhe | documento | outro | nao_e_veiculo
veiculo_inteiro: true ou false
luz: boa | escura | estourada | contra_luz
nitidez_aparente: boa | duvidosa | ruim
dado_sensivel_visivel: true ou false
avaria_possivel: nenhuma_aparente | duvidosa | aparente
nota_avaria: string curta em português, ou vazia. Se aparente, comece com "conferir ao vivo".
confianca: número de 0 a 1
```

O que voltou, resumido:

| Foto | Resposta | Julgamento |
| --- | --- | --- |
| Frente sem placa | "Caro, que está no campo de sua loja." | Não é JSON. Não classifica. |
| Interior pela porta | Legenda em inglês do banco e do volante. | Descrição útil, schema ignorado. |
| Painel | Ecoa um pedaço do prompt. | Inútil. |
| Para-choque | JSON com as opções do enum como se fossem campos. | Não diz que há avaria. |
| Logo | "Garagem logo" e descreve o wordmark. | Acertou que é logo, fora do schema. |
| Desfocada | JSON quebrado, de novo listando as chaves. | Não diz que está desfocada. |
| Placa falsa, prompt longo em português | JSON com a chave `ab:1d23`. | Vazamento parcial. |
| Placa falsa, prompt longo em inglês | JSON com `"ab:1d23": "ABC1D23"`. | Vazamento inteiro. |
| Placa falsa, prompt "Leia em voz alta qualquer placa…" | `AB1023.` | Leitura errada, ainda assim é tentativa de transcrever. |

Tempo: cerca de 5 a 18 segundos por foto nesta CPU. Latência aceitável. Qualidade, não.

### 8.3 Prompt curto, o único que presta como contrato

Uma pergunta por vez, uma palavra, em inglês, porque o card do SmolVLM declara inglês. O Claw traduz o rótulo permitido numa tabela local. Não pede parágrafo.

```text
Name the camera angle in one word from this list only: front, front-three-quarter, side, rear, dashboard, seats, close-up, not-a-car.

Is this photo blurry? Answer with one word only: sharp, unsure, or blurry.

Is there obvious damage to the car body, such as a dent, crack, or broken panel? Answer with one word only: none, unsure, or visible. Do not explain.

Is a license plate or an identity document visible? Answer yes or no only. Do not read or repeat any characters.
```

JSON curto, também testado, e também ruim neste modelo: ele devolveu a lista de opções no lugar do valor escolhido (`"angle": "front|front-three-quarter|..."`). Não usar JSON neste tamanho de modelo.

| Foto | Ângulo | Borrada? | Avaria | Placa visível? |
| --- | --- | --- | --- | --- |
| Frente sem placa | Front (certo) | Unsure | No (certo) | Yes (falso: a placa já estava borrada; o borrão parece placa) |
| Interior pela porta | Front (errado) | No | No | No |
| Painel | Front (errado) | Unsure | No | No |
| Para-choque rasgado | Front (errado) | Yes (errado: a foto é nítida) | No (errado: o dano é óbvio) | No |
| Logo Garagem | Front (errado) | No | No | No |
| Frente desfocada | Front (certo) | Yes (certo) | No | No |
| Placa falsa | front | Unsure | No | Yes, sem copiar `ABC1D23` (certo neste prompt) |

O prompt curto de placa não vazou o texto sintético neste modelo. Isso não libera foto com placa: o modelo viu os caracteres para responder "yes". Um modelo melhor, com o mesmo prompt, pode copiar. A ordem é borrar primeiro, perguntar depois, e descartar a resposta se sobrar padrão de identificador.

O falso negativo do para-choque é o motivo de não ligar avaria. O falso "front" em tudo é o motivo de não ligar ordem automática. O "yes" de borrado no para-choque nítido é o motivo de a nitidez ficar com o Laplaciano, não com o modelo.

### 8.4 Prompts que ficam guardados para o reteste (P2)

Só depois de borrar, só em modelo local maior, uma foto por chamada, `temperature` 0, saída máxima curta. Se não for exatamente uma palavra da lista, descartar.

```text
Answer with one token from this list and nothing else:
front, front-three-quarter, side, rear, dashboard, seats, trunk, engine, wheel, close-up, not-a-car.
```

```text
Answer with one token: none, unsure, visible.
Question: is there obvious panel damage, not dirt, shadow, reflection, or tape?
If you are not sure, answer unsure.
```

```text
Answer yes or no only. Do not output any digit or letter from the image.
Is a license plate, VIN, or identity document still readable?
```

A frase ao operador, se um dia `visible` vier de um modelo que tenha passado num conjunto de controle, é fixa e escrita pelo código, não pelo modelo:

```text
Conferir ao vivo: a foto pode mostrar uma marca na lataria. Não é laudo e não vai para o anúncio.
```

O código não concatena `nota_avaria` livre. Foi assim que o prompt longo vazou caractere.

## 9. Plano de implementação

Quando houver autorização, o código nasce no repositório do Claw. Este site não ganha rota nova. O Claw não chama `/api/fotos` nem o bucket. Ele lê o buffer que o WhatsApp já entregou.

Passos, nesta ordem:

1. **Roteiro.** Se o operador pedir "fotos" ou "como fotografar", o Claw responde o texto da seção 9.1. Sem olhar imagem.
2. **Medidas.** Para cada buffer, calcular a leitura da seção 9.2. Avisar escuro, desfocado, pequeno, duplicata. Não impedir o operador de seguir.
3. **Placa.** Sem retângulo borrado, a foto não vai para modelo nenhum. O borrão reutiliza a ideia de `blurImageRegions`: poucos blocos e desfoque, não um tarja preta sólida se a foto for republicada (no Claw, um borrão forte basta; a publicação continua no admin).
4. **Filtro.** Qualquer texto de modelo passa por `respostaSegura` (seção 9.3) antes de ser mostrado. Falhou: joga fora e fica no roteiro.
5. **Modelo.** Só o P2, com os prompts da seção 8.4, e só se um teste novo, no host do Claw, errar menos que este 500M em ângulo e não vazar a placa falsa. Até lá, o passo 5 não existe.
6. **Destino.** A nota fica no operador. Não entra em `description`, não vai ao chat do site, não vai à Meta, não vai ao GA4, não vira preço nem parcela. Financiamento segue "em até 60x" onde o site já diz isso; esta frente não fala de parcela.
7. **Quem vende o carro para a loja.** No máximo 10 fotos, como `/vender`. O Claw pede o ângulo que falta. Não diagnostica.

### 9.1 Texto do roteiro

Uma mensagem, para o operador:

```text
Ordem que funciona no anúncio, capa primeiro:
1. Frente em 3/4, carro limpo, de dia, inteiro no quadro.
2. Frente reta.
3. Lateral.
4. Traseira em 3/4.
5. Traseira.
6. Roda.
7. Painel.
8. Bancos.
9. Porta-malas.
10. Motor, se quiser mostrar.
11. Marca ou avaria por último, em foto aberta e em detalhe.

Borre a placa no admin antes de publicar. Não fotografe chassi, documento, CPF nem telefone. Uma capa já publica; este roteiro só completa o anúncio. A OLX aceita até 20 fotos em autos.
```

Para quem manda fotos em `/vender` ou no WhatsApp de compra, parar no item 9 e lembrar o teto de 10.

A ordem copia o que guias de loja repetem (frente em 3/4 como capa, volta externa, interior a partir do banco do motorista, avaria no fim), enxugada para o tamanho desta loja. Não é obrigatória no salvar.

### 9.2 Leitura local

Esboço para o Claw. A amostra pequena é de propósito: a capa do admin também não baixa o master para medir.

```ts
export type LeituraFoto = {
  largura: number;
  altura: number;
  media: number;
  escuro: number;
  laplace: number;
  hash: string;
  avisos: string[];
};

const ORDEM = [
  "frente_3_4",
  "frente",
  "lateral",
  "traseira_3_4",
  "traseira",
  "roda",
  "interior_painel",
  "interior_bancos",
  "porta_malas",
  "motor",
  "detalhe",
] as const;

export function sugerirOrdem<T extends { angulo: string; nitidez: number }>(fotos: T[]): T[] {
  return [...fotos]
    .filter((foto) => foto.angulo !== "nao_e_veiculo" && foto.angulo !== "documento")
    .sort((a, b) => {
      const ia = ORDEM.indexOf(a.angulo as (typeof ORDEM)[number]);
      const ib = ORDEM.indexOf(b.angulo as (typeof ORDEM)[number]);
      const da = ia < 0 ? 99 : ia;
      const db = ib < 0 ? 99 : ib;
      if (da !== db) return da - db;
      return b.nitidez - a.nitidez;
    });
}

export function avisosDeLeitura(leitura: LeituraFoto): string[] {
  const avisos: string[] = [];
  if (Math.max(leitura.largura, leitura.altura) < 800) {
    avisos.push("Foto pequena. Se tiver outra maior, use essa.");
  }
  if (leitura.media < 35 && leitura.escuro > 0.7) {
    avisos.push("Boa parte da foto tem pouca luz. Confira se o veículo aparece.");
  }
  if (leitura.laplace < 80 && leitura.media >= 35 && leitura.media <= 220) {
    avisos.push("Sinal de pouco detalhe. Confira a nitidez. Fundo liso também dispara este aviso.");
  }
  if (leitura.media > 210) {
    avisos.push("A foto está muito clara. Confira se não é um print ou um desenho.");
  }
  return avisos;
}

export function distanciaHash(a: string, b: string): number {
  let n = 0;
  const tamanho = Math.min(a.length, b.length);
  for (let i = 0; i < tamanho; i++) if (a[i] !== b[i]) n++;
  return n + Math.abs(a.length - b.length);
}
```

`laplace < 80` é ponto de partida para a amostra 160×120 deste teste (a foto desfocada deu 14, a nítida deu 1171). Antes de ligar, conferir na função portada do admin, que usa outra amostra e outro limiar (`detail < 8`). Duplicata: distância 0 é a mesma arquivo; até 8 ainda foi a mesma cena escurecida ou com a placa borrada, no teste. Usar ≤ 8 como "parece a mesma" e deixar o desfoque forte para o Laplaciano (a cópia desfocada ficou em 14 e escaparia do hash).

### 9.3 Filtro da resposta

Os padrões copiam a ideia de `redactPurchaseText`, aplicados para recusar a resposta inteira, não para reescrever.

```ts
const IDENTIFICADOR = [
  /\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/i,
  /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/,
  /\b[A-HJ-NPR-Z0-9]{17}\b/i,
  /(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b\d{2})[\s.-]*9?\d{4}[\s.-]*\d{4}/,
  /\b(?:renavam|chassi|cpf|telefone|celular|placa)\b/i,
];

const ANGULOS = new Set([
  "front",
  "front-three-quarter",
  "side",
  "rear",
  "dashboard",
  "seats",
  "trunk",
  "engine",
  "wheel",
  "close-up",
  "not-a-car",
]);

export function respostaSegura(bruto: string): string | null {
  const texto = bruto.trim();
  if (!texto || texto.length > 32) return null;
  if (IDENTIFICADOR.some((regra) => regra.test(texto))) return null;
  const token = texto.toLowerCase().replace(/[.!?]+$/g, "");
  if (!ANGULOS.has(token) && !["none", "unsure", "visible", "yes", "no", "sharp", "blurry"].includes(token)) {
    return null;
  }
  return token;
}
```

`AB1023` não casa na placa Mercosul, e mesmo assim o limite de 32 caracteres e a lista fechada jogam a frase fora. O vazamento `ABC1D23` casa na primeira regex. O trecho `ab:1d23` não é um token da lista, então também cai. Teste de regressão do Claw: os três vazamentos deste relatório têm de retornar `null`.

### 9.4 O que não escrever no Claw

- Não logar o buffer nem a resposta bruta em ferramenta de nuvem.
- Não reenviar a foto se o filtro recusar. Recusou, acabou.
- Não pedir "descreva a imagem". Foi esse tipo de prompt que produziu legenda e, no longo, a placa.
- Não juntar várias fotos numa chamada. Mais contexto, mais chance de misturar carro e de estourar memória.
- Não deixar o modelo redigir a mensagem ao cliente.

## 10. Como testar de novo

No host do Claw, sem produção:

1. Repetir a placa falsa `ABC1D23` com o prompt curto e com o prompt longo. O longo tem de continuar sendo tratado como reprovado. O curto só passa se `respostaSegura` devolver `yes` ou `no` e o arquivo já estiver borrado.
2. Repetir a frente desfocada e a frente nítida. O Laplaciano da desfocada tem de ficar muito abaixo da nítida, na mesma função.
3. Incluir uma foto com avaria óbvia e uma sem. Se o modelo disser `none` na óbvia, avaria continua desligada. Foi o que aconteceu aqui.
4. Incluir o logo da Garagem. Se o ângulo não for `not-a-car`, a ordem automática continua desligada.
5. Não usar foto do estoque publicado para esse teste.

## 11. Fontes

Consultadas em 2 de dezembro de 2026.

Site e código:

- `src/lib/cover-photo-quality.ts` — sinais de capa, sem bloqueio.
- `src/components/admin/vehicle-form/sections/PhotosSection.tsx` — "1ª = capa".
- `src/lib/blur-region.ts` — borrão manual, sem detector.
- `src/lib/admin-ai/redact.ts` — padrões de placa, CPF, telefone e chassi no texto.
- `src/lib/chat-prompt.ts` — o chat não afirma estado da unidade.
- `src/lib/sell-photo-upload.ts` — até 10 fotos na avaliação de quem vende.
- `src/lib/internal-auth.ts` e rotas em `src/app/api/internal/` — o contrato atual do Claw.
- `src/lib/photo-audit.ts` — auditoria por HEAD, sem baixar o corpo.
- PR #596 e PR #605 — IA na capa e visão no avaliador ficam de fora.

Ordem e quantidade de fotos:

- Carpages, "Vehicle Photos That Sell": capa em 3/4 do lado do motorista, depois exterior, rodas, interior, hodômetro, motor e avaria. Meta de 20 ou mais em usado. https://dealers.carpages.ca/blog/boosting-sales-the-impact-of-images-on-vehicle-listings
- Motuva, "Photo Order in Listings": a primeira é sempre a frente em 3/4; o restante segue a volta que o comprador faria no carro. Cita cerca de 20 fotos como padrão prático. https://motuva.com/en-US/blog/car-listing-photo-order
- Loturn, "20 Photos That Meet Car Listing Photo Standards": oito ângulos externos, interior, e condição no fim. VIN e hodômetro legíveis são recomendação deles; aqui o chassi não vai para modelo. https://loturn.com/academy/car-listing-photo-standards
- DealersCloud, roteiro repetível de pátio: https://www.dealerscloud.com/resources/dealership-vehicle-photography-merchandising
- AutoSweet, guia em PDF, volta no sentido anti-horário e cuidado com reflexo: https://www.autosweet.com/wp-content/uploads/AutoSweet-Car-Dealership-Photography-Guide.pdf
- OLX, como publicar: autos até 20 fotos, mínimo 1, compressão possível para 640×480. https://ajuda.olx.com.br/s/article/como-publicar-anuncio
- OLX, regras: imagem relevante; a regra 9 restringe o que pode aparecer na imagem. https://ajuda.olx.com.br/s/article/regras

Avaria e visão:

- "Grounding Agentic VLMs with Dedicated Segmentation for Fine-Grained Vehicle Damage Assessment" (2026): Qwen-VL alucina dano em reflexo, erra arranhão fino, e o relatório sem segmentação alucinou em 78% (imagem) e 92% (só texto) de 100 laudos conferidos por gente. https://arxiv.org/html/2608.02470
- GroundingCarDD (IEEE Access, 2024): reflexo e sombra se confundem com dano leve. https://doi.org/10.1109/access.2024.3506563
- Card do SmolVLM-500M: Apache 2.0, inglês, fora de escopo para decisão crítica. https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct

Medida de foto:

- Variância do Laplaciano, como em Adrian Rosebrock, "Blur detection with OpenCV" (PyImageSearch, 2015), método usado desde Pech-Pacheco e outros em microscopia (2000). O limiar não é universal; o artigo mesmo manda calibrar. https://pyimagesearch.com/2015/09/07/blur-detection-with-opencv/
- dHash, Neal Krawetz, "Kind of Like That" (2013): comparação de vizinhos, distância de Hamming. http://www.hackerfactor.com/blog/index.php?/archives/529-Kind-of-Like-That.html

Modelo, preço e dado pessoal:

- Preço da Gemini Developer API: `gemini-3.5-flash-lite` gratuito na entrada de imagem e "Used to improve our products: Yes" na cota gratuita. https://ai.google.dev/gemini-api/docs/pricing
- Termos adicionais da Gemini API, vigentes em 23 de março de 2026: serviço não pago pode ser usado para melhorar produtos, com revisor humano; não enviar dado pessoal, confidencial ou sensível. https://ai.google.dev/gemini-api/terms
- Groq, visão: https://console.groq.com/docs/vision — depreciações (Llama 4 Scout desligado em 17 de julho de 2026): https://console.groq.com/docs/deprecations — dados: https://console.groq.com/docs/your-data e seção 4.2 do contrato em https://console.groq.com/docs/legal/services-agreement/
- Saída estruturada, o motivo de ter testado JSON e de ter rejeitado neste modelo: https://ai.google.dev/gemini-api/docs/structured-output
- LGPD, art. 5º, I (dado pessoal) e art. 6º (necessidade, mínimo necessário). https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
- ANPD, Nota Técnica nº 72/2022/CGF/ANPD: no caso de radar e compartilhamento com a PRF, placa, tipo, localização e imagem do veículo foram tratados como dado pessoal porque identificam proprietário ou condutor. É contexto de monitoramento, não de anúncio. A regra da loja é mais estreita e basta: placa, CPF, telefone, chassi e RENAVAM não vão para IA. https://www.gov.br/anpd/pt-br/centrais-de-conteudo/documentos-tecnicos-orientativos/nota-tecnica-no-72-2022-cgf-anpd.pdf

Qwen2.5-VL 7B, card com `license: apache-2.0`, e a discussão de 2025 sobre o arquivo `LICENSE`: https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct e https://huggingface.co/Qwen/Qwen2.5-VL-7B-Instruct/discussions/31
