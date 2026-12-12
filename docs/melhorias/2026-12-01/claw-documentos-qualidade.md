# Claw — documentos de qualidade (contrato, recibo, ficha PDF, proposta, termo de garantia)

Pesquisa **somente**. Não muda o DNA do site (visual, textos, layout, fluxos) e **não implementa código** no Next.js. Destino: o assistente **OpenClaw** da loja (código **fora deste repositório**). Este arquivo é o contrato de qualidade para os PDFs que o Claw monta, imprime ou envia no WhatsApp.

Marca nas artes e nos PDFs: **Garagem**. O domínio `suagaragem.net` e o Instagram `@suagaragem1` entram só como contato. Não criar ocorrência visível nova de “Sua Garagem”. Paleta: `asphalt` `#0D0D0F`, `brand` vermelho (nunca dourado), `cream` `#F7F5F2`. Financiamento no material comercial: **“em até 60x”**, sem valor de parcela. Carro vendido: sem preço. Cidade do veículo: só no admin — a ficha PDF pública/WhatsApp não a mostra.

**Revisão jurídica:** os modelos abaixo são apoio operacional. Não substituem advogado, contador nem o DETRAN. Antes de usar com cliente, o responsável da loja (Lucas) precisa conferir o texto com o contador (NF-e) e, se possível, com assessoria jurídica.

---

## 1. O que já é válido neste repositório

O admin **já emite** PDF comercial com `pdf-lib` + Sora/Inter embutidas, logo, filete vermelho, snapshot imutável no Postgres e `Cache-Control: private, no-store`. Evidências:

| Documento | Onde | O que já está certo |
|---|---|---|
| Contrato de compra e venda | `src/lib/commercial-pdf.ts` (`contract()`), `kind: "contrato"` | Partes (CNPJ + sede cadastral), veículo (marca/modelo, ano, cor, placa, RENAVAM, chassi, km), preço em algarismos **e** por extenso (`moneyInWords`), formas de pagamento que fecham o total, arras (arts. 417–420 do Código Civil), entrega em dias úteis, transferência em 30 dias (art. 123 do CTB + ATPV-e), débitos antes/depois da entrega, estado do usado + vistoria, garantia **legal CDC 90 dias** (não se exonera) + texto da ficha, desistência do sinal, foro de Linhares/ES com ressalva do foro do consumidor, duas vias + duas testemunhas, rubrica no rodapé |
| Recibo de sinal | mesmo arquivo, `kind: "recibo"` | Título “Recibo de sinal”, valor + extenso, veículo, forma de pagamento, declaração de quitação **só do valor recebido**, três condições (arras, prazo da reserva, desistência alinhada à cláusula 8ª), número sequencial, 1–2 páginas sem cortar observação |
| Proposta comercial | `kind: "proposta"` | Deixa explícito que **não** é aceite, pagamento, quitação nem transferência; condições sujeitas a confirmação; sem testemunhas |
| Identidade da loja no PDF | `src/lib/commercial-store.ts` + `src/lib/site.ts` | Razão social **Garagem Motorcycle Ltda**, CNPJ `47.740.076/0001-17`, sede em Avenida Castro Alves, 48, Loja 2, Interlagos, Linhares/ES, CEP 29.903-168, WhatsApp e e-mail no rodapé, `www.suagaragem.net` |
| Garantia comercial da marca | `src/lib/vehicle-conditions.ts` (`STORE_WARRANTY`) | Padrão público: **3 meses, motor e câmbio**; desgaste, mau uso e itens de manutenção de fora. O contrato **já soma** isso à garantia legal de 90 dias |
| Pós-venda | `src/lib/after-sale.ts` | Tarefas 7 / 30 / 180 dias (satisfação, documentação, revisão) — o termo de garantia deve citar o canal (WhatsApp) e o prazo de comunicação, não inventar um “call center” |
| Validações reutilizáveis | `src/lib/format.ts` | `isValidCpf`, `isValidPlate` (antigo e Mercosul), `formatCpfBR`, `formatPlateDisplay`, `formatPhoneBR` |
| LGPD no admin | `maskCpf` | CPF mascarado em listas; o PDF completo continua com PII porque o contrato exige |
| Arquivos anexos | `VehicleOpsPanel` | Upload de PDF/JPG (ex.: contrato assinado, boleto, termo) — o Claw **não** precisa reinventar o arquivo; pode pedir o PDF gerado e o scan assinado |
| APIs internas do Claw hoje | `src/app/api/internal/{leads,estoque,audio}` | Bearer `CLAW_LEADS_SECRET`, `timingSafeEqual`, sem `NEXT_PUBLIC_*`. **Não há** rota de PDF para o Claw |

Pesquisa anterior que já avisou para “revisar termos do documento antes de uso com clientes”: [`docs/pesquisas/2026-10-19-admin-comercial.md`](../../pesquisas/2026-10-19-admin-comercial.md).

O que **não** existe no site (lacuna real para o Claw, não para o Next nesta frente):

- **Ficha do carro em PDF** (one-pager para WhatsApp / visita).
- **Termo de garantia** como peça autônoma (`kind` próprio, número, data de início = entrega, itens cobertos/excluídos, como acionar).
- **Termo de entrega** (o contrato *cita* o termo; o PDF ainda não o gera).
- **PDF/A, PDF/UA, hash, QR de verificação, assinatura GOV.BR/ICP-Brasil**.
- Validação de **chassi (VIN)** e **RENAVAM** no snapshot (hoje são string livre; campos em branco viram linha para preencher à mão).
- Modelo específico de **consignação / contrato estimatório** (o campo `consigned` é interno e **não** deve aparecer para o cliente; a operação jurídica é outra e precisa de minuta própria, com advogado).

PRs abertos conferidos para não duplicar (`#577`, `#582`–`#606` e seguintes): nenhum trata de modelos de contrato/PDF do Claw. O `#577` é painel WPF **somente leitura**. Os PRs `#596`–`#606` são outras pesquisas em `docs/melhorias/2026-12-01/` (fotos, ficha, leads, ISR, etc.) — arquivos distintos.

---

## 2. O que tem lacuna (qualidade, não “simplificar”)

### 2.1 Papéis que o Claw mistura se não houver catálogo

| Peça | Função jurídica / comercial | O que **não** é |
|---|---|---|
| Proposta | Convite a negociar; caduca; sem tradição | Contrato, recibo, ATPV-e |
| Recibo de sinal | Prova de arras (CC arts. 417–420); reserva o carro | Quitação do preço; transferência; NF-e |
| Contrato | Compra e venda de bem móvel (CC art. 482, forma livre) + CDC (relação de consumo com a loja) | ATPV-e / CRV papel; NF-e |
| Termo de garantia | **Contrato** complementar (CDC arts. 50, 24 e 26): descreve a garantia **contratual**; a legal existe **mesmo sem termo** | Exoneração da garantia legal; “só motor” **no lugar** dos 90 dias |
| Ficha PDF | Material de venda (fotos, preço se disponível, 60x, garantia anunciada) | Documento fiscal; prova de propriedade |
| ATPV-e / CRV | Único instrumento de **transferência no DETRAN** | Substituível por contrato da loja |
| NF-e entrada/saída | Obrigação fiscal da revenda (SEFAZ-ES / RICMS); DETRAN-ES exige NF-e de entrada alinhada à ATPV na compra de PF | Recibo ou contrato |

**Regra de ouro do Claw:** cada PDF declara no cabeçalho o tipo e, em uma linha, o que ele **não** substitui.

### 2.2 Garantia: o texto atual é bom, mas incompleto como termo

O contrato já diz:

1. garantia legal de 90 dias (CDC art. 26, II, bens duráveis), contada da **entrega**;
2. vício oculto: prazo conta da evidência do defeito (art. 26 § 3º);
3. o fornecedor **não pode** se exonerar (art. 24);
4. 30 dias para sanar o vício, depois o consumidor escolhe substituição / restituição / abatimento (art. 18);
5. garantia comercial da ficha (3 meses motor e câmbio, se não houver texto próprio).

Lacunas para um **termo** de qualidade:

- Data de início = data do **termo de entrega**, não a data do contrato se o carro ainda está na loja.
- Como acionar (WhatsApp do site, protocolo, fotos, ordem de serviço).
- O que é **desgaste natural** vs vício (PROCON: a garantia legal cobre o veículo; exclusões abusivas de “todas as peças” são inválidas — a comercial é que pode ser mais estreita).
- Relação 90 dias legais × 3 meses comerciais: o comercial **soma** (não substitui). Se o anúncio prometeu 3 meses de motor/câmbio, isso vale **além** dos 90 dias para esses conjuntos, nos termos do art. 50 (termo escrito, claro).
- Não usar “o veículo é vendido no estado, sem garantia” — nulo perante o CDC para revenda habitual.

### 2.3 Arras no recibo × CDC

O recibo atual retém o sinal se o **cliente** desiste e devolve “nos termos da lei” se a **loja** desiste. O CC art. 418, na inexecução de quem **recebeu** as arras, manda devolver o valor **mais o equivalente** (dobro), com correção, juros e honorários. O art. 420 (arrependimento convencionado) também devolve em dobro. O contrato da loja hoje fala em “restituirá o sinal … nos termos da lei”, o que é defensável, mas o Claw **não deve** escrever “devolve só o sinal” nem “multa de 50% do carro”. Qualquer cláusula penal desproporcional em contrato de adesão cai no CDC arts. 51 e 53.

Sinal **abusivo** (ex.: 40% do preço como arras penitenciais) é risco. Operação saudável: sinal típico de reserva (ordem de grandeza baixa frente ao preço), prazo de reserva no recibo, conversão automática no contrato.

### 2.4 Transferência ES (2024–2026)

O contrato já cita CRV/ATPV-e e 30 dias. Completar no **checklist do Claw**, sem meter no PDF público da ficha:

- Prazo de 30 **dias corridos** a partir da data mais antiga no CRV/ATPV-e (Norma DETRAN-ES 2024); atraso gera taxa de averbação + infração art. 233 do CTB.
- Veículos registrados **antes de 04/01/2021**: DUT papel (verso), firma **por autenticidade** (DETRAN-ES veda semelhança).
- Veículos **a partir de 04/01/2021**: ATPV-e emitida pelo DETRAN (intenção de venda); mesmo reconhecimento.
- Lei 15.153/2025 (CTB art. 123 § 4º): transferência **eletrônica** exige no contrato assinatura **avançada ou qualificada** (Lei 14.063/2020), em plataforma homologada / GOV.BR / ICP-Brasil. Um PDF com linha de assinatura manuscrita **continua válido entre as partes** (CC art. 482 + MP 2200-2 art. 10 § 2º), mas **não** basta sozinho para a via 100% digital do DETRAN.
- Comunicação do antigo proprietário (CTB art. 134) em 60 dias se o comprador não transferir — pós-venda já tem tarefa de 30 dias; o Claw deve lembrar, não inventar despachante pago.

### 2.5 Ficha PDF (não existe)

Precisa ser a ficha do site **em papel/WhatsApp**, não um folder genérico:

- Fotos: **cover** ou fundo da **própria foto desfocada**. Sem faixa preta, sem cor sólida. Lightbox/preto só se um dia houver visualizador; no PDF impresso, cada foto preenche o retângulo.
- Chips pequenos (ano, km, câmbio). Sem chip competindo com foto e preço.
- Sem preço se vendido; título com “(vendido)” se for o caso; `noindex` não se aplica a PDF enviado no WhatsApp, mas o arquivo **não** deve ser publicado em `/api/fotos` nem no Storage de produção pelo Claw (egress).
- Sem cidade do veículo. Sem valor de parcela. CTA WhatsApp.
- **Não** incluir o bloco “Encontre seu próximo seminovo”. Formulário “Não encontrou o modelo?” **não entra** na ficha PDF (é da página web, abaixo dos carros da mesma faixa).
- Depoimentos: **não tirar** do site; na ficha PDF de **um** carro eles são opcionais e, se existirem, vêm no verso — não no lugar das fotos.
- Fixture de foto nos testes: `public/branding/placeholder-car.png`. O Claw **não baixa** fotos de produção nem do bucket.

### 2.6 PII e IA (LGPD — regra rígida)

**Nunca** enviar à LLM (prompt, log, tool de “escrever cláusula”, embeddings): placa, CPF, telefone, chassi, RENAVAM, RG, endereço completo, foto de documento.

Arquitetura obrigatória:

1. Extração de campos com **código** (regex + validadores de `format.ts`), não com o modelo.
2. O modelo só vê **papel** (proposta vs contrato), tom, e dados **não identificadores** (marca/modelo/ano, faixa de preço, “há sinal”, “há troca”).
3. O PDF é preenchido por **template determinístico** (como `commercialPdf`).
4. Revisão humana antes de mandar no WhatsApp.
5. Logs do Claw: mascarar CPF (`maskCpf`), placa (só final), telefone.

Não criar serviço pago (ClickSign, Docusign, PDFMonkey, API de NF-e, OCR pago, GPT-4 só para redigir contrato). Ferramentas **gratuitas** listadas na seção 6.

### 2.7 Layout profissional (o que falta no gerador atual)

O `pdf-lib` atual acerta marca (vermelho, Sora, Inter, logo, filete). Falhas de qualidade a atacar **no Claw** (e só depois, se o Lucas pedir, no admin — **outro PR**):

| Folha | Problema | Correção de qualidade |
|---|---|---|
| Todas | PDF sem tags (não é PDF/UA) | HTML semântico → Chromium **ou** aceitar limitação e garantir ordem de leitura visual (uma coluna, títulos em caixa alta já existentes) |
| Contrato | Cláusulas longas, numeração que pula 8/9 conforme sinal | Numeração estável: 1 objeto, 2 preço, 3 entrega, 4 transferência, 5 débitos, 6 estado, 7 garantia, 8 arras (omitir o *corpo* se não houver sinal, manter o número com “não se aplica”) |
| Contrato | Sem campo “estado civil / nacionalidade / profissão” | Opcionais; RG + endereço já existem; não inflar se o cadastro não tem |
| Recibo | Corta nome/placa com “…” no cabeçalho | Na via do cliente, **nunca** truncar identificadores; quebrar linha |
| Proposta | Sem validade explícita (data-hora + prazo, ex. 48 h ou 7 dias) | Campo `validUntil` obrigatório |
| Todas | Sem hash SHA-256 no rodapé | Permite conferir o arquivo enviado no WhatsApp com o snapshot |
| Todas | Sem versão do modelo (`GARAGEM-CCV-2026-12`) | Auditoria quando a cláusula mudar |
| Ficha | — | A4 retrato, 1–2 páginas, foto 4:3 cover/blur, preço display, 60x, chips, QR para `https://www.suagaragem.net/estoque/{slug}` (o QR é URL pública, sem PII) |

---

## 3. O que vale melhorar (prioridade × ganho × risco)

| # | Melhoria | Prioridade | Ganho | Risco | Onde |
|---|---|---|---|---|---|
| P1 | Catálogo de **tipos** + recusas (“isso não é ATPV / NF-e”) e fluxo: proposta → recibo → contrato → termo de entrega → termo de garantia | Alta | Evita cliente assinar o PDF errado; o Claw para de improvisar cláusula | Baixo se for só prompt/template | Só Claw |
| P1 | **Não mandar PII para a LLM**; preencher template; revisão humana | Alta | LGPD + cláusulas estáveis | Médio se o Claw hoje cola a conversa inteira no modelo | Só Claw |
| P1 | Termo de garantia autônomo alinhado a `STORE_WARRANTY` + CDC (90 dias inafastáveis) | Alta | O anúncio promete 3 meses; o papel precisa repetir com data de início | Alto se o termo **reduzir** o que o site prometeu | Claw agora; `kind: "garantia"` no site só em PR futuro, com ok do Lucas |
| P1 | Ficha PDF one-pager (cover/blur, 60x, sem parcela, sem cidade, sem preço se vendido) | Alta | WhatsApp e visita com o mesmo DNA da ficha | Médio (fotos: usar cache local/admin, **nunca** egress de produção) | Só Claw |
| P2 | Validações duras antes de gerar: CPF, placa, soma dos pagamentos = preço, chassi 17, RENAVAM 11, telefone BR, data, valor > 0 | Alta | Documento errado é pior que atraso | Baixo | Claw; reutilizar `format.ts` (copiar a função, não importar o site) |
| P2 | Recibo: não truncar nome/CPF/placa; prazo da reserva em destaque; valor por extenso (já tem) | Média | Prova em cartório / PROCON | Baixo | Claw; no site é PR `admin` separado |
| P2 | Proposta: validade, “em até 60x” sem parcela, aviso de crédito sujeito a banco | Média | Expectativa alinhada à regra da loja | Baixo | Claw |
| P2 | Contrato: checklist pré-emissão (chassi/RENAVAM preenchidos **ou** linha em branco consciente); não mostrar `installmentAmount` | Média | CTB/DETRAN + regra “sem parcela” | Médio se o banco exigir a parcela no contrato de **financiamento** — esse contrato é do banco, não da loja | Claw |
| P3 | Hash SHA-256 + versão do modelo no rodapé | Média | Conferência do arquivo | Baixo | Claw |
| P3 | Assinatura manuscrita na loja **ou** GOV.BR (avançada, grátis) para o contrato entre particulares; ICP-Brasil só se o Lucas já tiver certificado | Média | Prova; via digital do DETRAN no futuro | Alto se vender como “já transfere no DETRAN” sem ATPV-e | Operação, sem SaaS pago |
| P4 | PDF/A-2b via ferramenta gratuita (Ghostscript / veraPDF para checar) **depois** do layout estável | Baixa | Arquivo de arquivo | Médio (transparência do filete pode quebrar PDF/A-1) | Claw, lote |
| P4 | Termo de entrega (km na saída, itens, avarias apontadas, chaves, manual) | Média | Fecha a cláusula 3ª | Baixo | Claw |
| — | Integração NF-e / ATPV-e / RENAVE pelo Claw | — | — | **Fora de escopo** (SEFAZ, certificado A1, serviço que pode ser pago) | Não fazer |
| — | O modelo **redigir** cláusula nova a cada venda | — | — | Alucinação jurídica | Proibido |

---

## 4. O que **não** vale melhorar (e por quê)

1. **Não reescrever o visual do site** nem o `commercial-pdf.ts` neste tema. O DNA (Sora, Inter, filete vermelho, cream, asphalt) já é o alvo; o Claw **copia** essa paleta. Mudar o admin é outro PR, área `admin`, com ok do Lucas em arquivo compartilhado.
2. **Não gerar NF-e, boleto bancário, CET, simulação com valor de parcela** no PDF da loja. Financiamento da loja/proposta = “em até 60x”. Parcela, taxa e IOF são do banco. O `admin-commercial` já admite que a simulação **não é CET**.
3. **Não criar ClickSign / Docusign / Clicksign-like pago**, OCR pago, storage novo, nem modelo de linguagem pago “só para documentos”. GOV.BR Assinatura Eletrônica é gratuito para contas prata/ouro.
4. **Não mandar o Claw baixar fotos de `suagaragem.net` / Storage.** Egress já estourou. Ficha PDF usa a cópia que o operador já tem no computador ou fixture.
5. **Não publicar PDF com PII** em rota pública, sitemap, Instagram carrossel ou `next/image`. Recibo e contrato são `private, no-store` no admin — o Claw envia no WhatsApp **privado** da conversa, não no grupo nem no status.
6. **Não omitir a garantia legal** para “simplificar” o termo. Art. 24 do CDC.
7. **Não substituir ATPV-e** por um “contrato de transferência” inventado. O DETRAN-ES não aceita.
8. **Não expor consignado** no papel do cliente. Minuta de consignação = trabalho jurídico separado.
9. **Não incluir cidade do veículo, preço de vendido, dourado, “Sua Garagem”, bloco “Encontre seu próximo seminovo”, texto de formulário para Meta/GA4** (o Claw também não envia o que o cliente digitou para pixel).
10. **Não usar Barlow Condensed** no PDF da loja (é só para vídeo/arte). PDF = Sora + Inter, iguais ao site.
11. **Não abrir rota `force-dynamic` no site** só para o Claw gerar PDF. Se um dia o site expuser PDF ao Claw, é API interna autenticada, `no-store`, PR próprio.
12. **Não treinar / logar** conversas com CPF e chassi em provedor de IA.

---

## 5. Modelos de documento (campos, layout, validações)

Convenções de layout (todas as peças):

- A4 (595,28 × 841,89 pt), margem ≥ 14 mm (impressão e carimbo).
- Cabeçalho: wordmark (logo `public/logo.png`, recorte já usado no `commercial-pdf`), **Garagem**, CNPJ, Linhares/ES, `www.suagaragem.net`, WhatsApp do `site.ts`.
- Filete **vermelho** (`brand`) de 3–4 pt sob o cabeçalho — único uso de cor de destaque. Fundo da página **cream** ou branco; texto asphalt. Nunca dourado, nunca gradiente de fundo.
- Título do tipo em Sora Bold, 14–16 pt, caixa alta.
- Corpo Inter Regular 10–11 pt, entrelinha ≥ 13,5 pt (contrato já usa isso).
- Rodapé em **todas** as páginas: razão social · CNPJ · cidade/UF · site · `Página X de Y` · `Modelo GARAGEM-{TIPO}-2026-12` · `SHA-256: {12 primeiros}…` · “Confira os dados antes de assinar.”
- Metadados PDF: `Title` = `Garagem — {tipo} nº {n}`, `Author` = razão social, `Language` = `pt-BR`, `CreationDate` em `America/Sao_Paulo`.
- Numeração do documento: se o Claw não tiver o `number` do Postgres, usar `RASCUNHO-{yyyyMMdd-HHmm}` e marcar **RASCUNHO** em marca d’água até o operador confirmar.

Validações **bloqueantes** (não gera PDF):

```ts
// Copiar a lógica de src/lib/format.ts — não enviar estes campos à LLM.
type Issue = { field: string; message: string };

function validateMoneyBRL(cents: number, field: string): Issue[] {
  if (!Number.isInteger(cents) || cents <= 0) {
    return [{ field, message: "Valor deve ser inteiro em centavos e maior que zero." }];
  }
  return [];
}

function isVin17(value: string) {
  const v = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  // ISO 3779: 17 caracteres, sem I, O, Q.
  return v.length === 17 && !/[IOQ]/.test(v);
}

function isRenavam11(value: string) {
  const d = value.replace(/\D/g, "");
  return d.length === 11;
}

function paymentsClose(priceCents: number, parts: { amountCents: number }[]): Issue[] {
  const sum = parts.reduce((a, p) => a + p.amountCents, 0);
  if (sum !== priceCents) {
    return [{ field: "payments", message: `Soma ${sum} ≠ preço ${priceCents}.` }];
  }
  return [];
}
```

Checklist por tipo:

### 5.1 Proposta comercial

**Obrigatórios:** nome (pode ser incompleto), telefone **ou** “a confirmar no WhatsApp”, veículo (marca + modelo + ano/modelo), preço proposto **ou** “sob consulta” (nunca preço se o anúncio estiver vendido), validade (`validUntil` ISO, timezone Brasília), texto fixo de não-vinculação, “financiamento em até 60x, sujeito a análise do banco”, garantia anunciada (`vehicle.warranty` ou `STORE_WARRANTY.title`).

**Proibidos:** valor de parcela, IOF, CET, cidade do veículo, chassi/RENAVAM (desnecessários na proposta; reduzem PII), testemunhas, “contrato fechado”.

**Validade sugerida:** 48 horas em estoque quente, 7 dias se combinado. Ao expirar, o Claw **não** reutiliza o PDF; gera outro.

### 5.2 Recibo de sinal (arras)

**Obrigatórios:** número (ou rascunho), data/hora Brasília, cliente (nome + CPF válido), telefone, veículo (modelo, ano, cor, placa válida **se** já cadastrada), valor do sinal em R$ e por extenso, forma (PIX / espécie / TED — **sem** dados bancários extras no PDF se não precisar), prazo da reserva (data-fim), preço total do veículo **se** já combinado (senão omitir “saldo”), as três condições já usadas em `RECEIPT_TERMS`, assinatura cliente + vendedora.

**Validações:** `isValidCpf`; sinal > 0; se houver `total`, `sinal ≤ total`; prazo da reserva ≥ agora; placa `isValidPlate` ou campo “placa a informar”.

**Proibidos:** dizer que o recibo transfere o carro; truncar nome/CPF; valor de parcela.

### 5.3 Contrato de compra e venda

Reaproveitar as cláusulas **já escritas** em `commercial-pdf.ts` (objeto, preço, entrega, transferência, débitos, estado, garantia CDC + comercial, arras, foro). Melhorias só de qualidade:

- Preencher chassi e RENAVAM **ou** deixar linha e um checkbox interno “operador ciente — preencher à mão”.
- Pagamentos: PIX / espécie / sinal / troca (descrição do usado **sem** chassi na via que for embora para Instagram) / financiamento (**valor financiado + banco**, sem `installmentAmount`) / promissória (aí sim valor e vencimento de cada nota — é título, não “parcela de anúncio”).
- Comprador: nome, CPF, RG, endereço, telefone.
- `deliveryDays` padrão 5, editável.
- Duas vias, duas testemunhas, local Linhares/ES.
- Linha: “Este contrato não substitui a ATPV-e/CRV nem a NF-e.”

**Consignação:** não usar este modelo.

### 5.4 Ficha do carro em PDF

Página 1 (obrigatória):

1. Foto principal 4:3, `object-fit: cover` **ou** a mesma foto em blur 24px + foto cover centrada. Sem letterbox preto.
2. Marca/modelo/versão (Sora), ano, km, câmbio, combustível, cor — chips pequenos.
3. Preço display **ou** “Vendido” sem número.
4. “Financiamento em até 60x” (se não vendido).
5. Garantia: `vehicleWarrantyNote`.
6. “Vistoriado pela Garagem”.
7. QR + URL canônica do slug.
8. WhatsApp.

Página 2 (opcional): mais fotos no mesmo tratamento; itens da ficha (opcionais); **sem** formulário, **sem** “encontre seu seminovo”, **sem** mapa da casa do cliente.

**Validações:** se `sold` então sem preço; nunca cidade; nunca parcela; fotos locais.

### 5.5 Termo de garantia

Cabeçalho igual. Título: **Termo de garantia contratual — Garagem**.

Campos: número, contrato de referência, recibo de entrega (data), cliente (nome + CPF), veículo (modelo, placa, chassi), km na entrega.

Corpo fixo (não gerado por IA), em duas camadas:

1. **Garantia legal (CDC):** 90 dias para vícios aparentes, da entrega; ocultos, da evidência; 30 dias para sanar; opções do art. 18; **não pode ser afastada**.
2. **Garantia comercial da Garagem:** 3 meses para motor e câmbio **ou** o texto cadastrado no anúncio, **o que for mais favorável ao consumidor**; exclusões **somente** da camada comercial: desgaste natural, mau uso, acidente, peça de manutenção (pneus, pastilhas, filtros), alteração por terceiro. A camada legal continua.

Acionamento: WhatsApp da loja, em Linhares/ES; consumidor leva o veículo ou combina recolha; ordem de serviço por escrito.

**Proibidos:** “sem garantia”, “só 30 dias”, “não cobrimos câmbio”, se o site prometeu câmbio; qualquer prazo menor que o anúncio.

### 5.6 Termo de entrega (recomendado P4, mas especificado)

Km atual, lista de itens (chave reserva, manual, estepe, macaco), avarias apontadas em checklist, combustível aproximado, data/hora, assinaturas. Sem isso, a cláusula 3ª do contrato fica sem prova.

---

## 6. Ferramentas **gratuitas** de PDF (sem serviço pago novo)

| Ferramenta | Licença | Papel no Claw | Não usar para |
|---|---|---|---|
| **pdf-lib** + `@pdf-lib/fontkit` | MIT | Já no site; melhor para carimbar, numerar, merge do scan assinado + via gerada, metadados | Layout fluido longo (não é engine de fluxo) |
| **Fontes do repo** `public/fonts/Sora-Bold.ttf`, `Inter-Regular.ttf`, `Inter-SemiBold.ttf` | SIL OFL | Mesma tipografia do site; **obrigatório** embutir (não usar Helvetica) | — |
| **Playwright / Chromium** já no e2e | Apache-2.0 | HTML/CSS da ficha (cover, blur, chips) → PDF A4 com `printBackground: true` | HTML com input do cliente sem sanitizar; baixar foto remota |
| **PDFKit** / **pdfmake** | MIT | Alternativa declarativa se o Claw não quiser copiar o desenho ponto a ponto | Segundo visual (manter DNA Garagem) |
| **@react-pdf/renderer** | MIT | Se o Claw for React; **não** é o DOM do site | Reusar componentes `next/image` |
| **GOV.BR Assinatura** | público | Assinatura eletrônica avançada grátis (conta prata/ouro) | ATPV-e (DETRAN tem rito próprio; em alguns estados GOV.BR não vale para ATPV-e) |
| **Ghostscript** (`-dPDFA=2`) | AGPL — uso local | Converter para PDF/A-2b **offline** | Serviço na Vercel Hobby (binário pesado; AGPL) |
| **veraPDF** | MPL | Validar PDF/A e PDF/UA **offline** | Gate de CI deste repo (não é o tema) |
| **qpdf** | Apache-2.0 | Linearizar, inspecionar | — |
| **ExifTool** | perl | Ver metadados; apagar GPS de foto **antes** de embutir | — |
| **LibreOffice** | MPL | Fallback humano: `.odt` com campos, exportar PDF | Automação do Claw (frágil) |

Combinação recomendada (qualidade, custo zero):

1. **Contrato, recibo, proposta, termo:** portar o desenho de `commercialPdf` (pdf-lib + fontes + logo) para o repo do Claw, com os campos extra (validade, hash, versão, termo de garantia).
2. **Ficha:** HTML estático local + Playwright `page.pdf` (o Claw já costuma ter browser) **ou** pdf-lib se o HTML não estiver disponível — mas o blur/cover é muito mais fiel em Chromium.
3. Assinatura: impressão na loja **ou** upload no [GOV.BR Assinatura Eletrônica](https://www.gov.br/governodigital/pt-br/identidade/assinatura-eletronica/saiba-mais-sobre-a-assinatura-eletronica).
4. Arquivo morto: Ghostscript PDF/A **na máquina da loja**, não na Vercel.

Exemplo de ficha em Chromium (local, foto fixture):

```js
// Claw, máquina local — não apontar para suagaragem.net/fotos
await page.setContent(html, { waitUntil: "networkidle" });
await page.pdf({
  format: "A4",
  printBackground: true,
  margin: { top: "12mm", bottom: "16mm", left: "12mm", right: "12mm" },
  displayHeaderFooter: true,
  headerTemplate: "<span></span>",
  footerTemplate:
    `<div style="font-size:8px;width:100%;color:#0D0D0F;padding:0 12mm">
       Garagem Motorcycle Ltda · suagaragem.net · Página <span class="pageNumber"></span>
     </div>`,
});
```

CSS da foto (cover **ou** blur da própria foto — nunca faixa preta):

```css
.visor {
  position: relative;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  background: #f7f5f2; /* cream, só se a foto falhar; o blur cobre */
}
.visor .blur {
  position: absolute; inset: 0;
  background: center / cover no-repeat;
  filter: blur(24px); transform: scale(1.12);
}
.visor .cover {
  position: absolute; inset: 0;
  object-fit: cover; width: 100%; height: 100%;
}
```

---

## 7. Plano de implementação (só no OpenClaw, fora deste repo)

**Fase 0 — governança (obrigatória)**  
Congelar os textos legais a partir de `commercial-pdf.ts` + `STORE_WARRANTY`. Qualquer cláusula nova passa pelo Lucas. O modelo de linguagem **não** edita cláusula.

**Fase 1 — contrato de dados (JSON Schema)**  
Um objeto por tipo, sem prosa. Exemplo mínimo:

```json
{
  "kind": "proposta",
  "modelVersion": "GARAGEM-PROP-2026-12",
  "store": { "legalName": "Garagem Motorcycle Ltda", "cnpj": "47.740.076/0001-17" },
  "customer": { "name": "Maria Souza", "phone": "27999990000" },
  "vehicle": { "title": "Fiat Argo 1.0", "yearModel": 2022, "sold": false, "priceCents": 5899000 },
  "financeCopy": "em até 60x",
  "validUntil": "2026-12-03T23:59:59-03:00",
  "warranty": "Garantia de 3 meses (motor e câmbio)"
}
```

Validar com as funções da seção 5 **antes** do render. Falhou → o Claw pede o campo, não “completa com IA”.

**Fase 2 — isolamento LGPD**  
Pipeline: WhatsApp → parser local (telefone já vem do envelope, não do LLM) → formulário de campos → PDF. O prompt do LLM recebe no máximo `{ kind, vehicleTitle, year, sold, hasSignal }` e devolve **qual template** abrir, nunca o PDF em texto.

**Fase 3 — cinco templates**  
Portar header/footer/cores de `commercial-pdf.ts`. Implementar os cinco `kind`. Testes golden: gerar PDF, extrair texto, `assert` de frases obrigatórias (CDC 90 dias, “não substitui ATPV-e”, “em até 60x”, ausência de “R$ 899,00” / “parcela”, ausência de “Sua Garagem”, ausência de dourado `#FFD700` / `#C9A227`).

**Fase 4 — ficha**  
HTML + Playwright. Fotos só de disco. Sold → sem preço. QR para o slug público.

**Fase 5 — operação na loja**  
Impressão 2 vias (contrato), 1 via (recibo, termo). Scan do assinado volta como anexo no admin (`VehicleOpsPanel`, tipo PDF). O Claw **não** grava no Postgres deste site nesta fase (não há API). Se no futuro existir `POST /api/internal/documentos`, será PR `admin`/`api` próprio, Bearer já padronizado em `hasValidClawBearerAuth`.

**Fase 6 — assinatura eletrônica opcional**  
Operador baixa o PDF e assina no GOV.BR. Não automatizar plataforma paga. Não afirmar que isso transfere o veículo.

**Fora:** NF-e, ATPV-e, RENAVE, certificado A1, merge na `main` deste repo, `prisma db push`, variáveis na Vercel.

### Testes de aceitação do Claw (sem e2e deste repo)

- Proposta expirada não é reenviada.
- Recibo com CPF inválido não gera arquivo.
- Contrato com soma de pagamentos ≠ preço não gera arquivo.
- Ficha de vendido não contém `R$`.
- Termo de garantia contém “90” e “Código de Defesa do Consumidor” e contém “motor e câmbio” (ou o texto do anúncio).
- Nenhum PDF contém valor que case `/\d+\s*x\s*de\s*R\$/`.
- Nenhum log de LLM contém CPF/placa/chassi/telefone/RENAVAM (teste de redaction).

---

## 8. Fontes

Legislação e órgãos (consultados em 2026-12-02):

- CDC, Lei 8.078/1990, arts. 18, 24, 26, 50, 51 — <https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm>
- Código Civil, Lei 10.406/2002, arts. 417–420 (arras), 441 e 445 (vícios), 482 (compra e venda móvel)
- CTB, Lei 9.503/1997, arts. 123 (prazo 30 dias; § 4º pela Lei 15.153/2025), 134, 233
- Lei 15.153/2025 — <https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15153.htm>
- Lei 14.063/2020 (assinaturas simples / avançada / qualificada) — <https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm>
- MP 2.200-2/2001, art. 10 (ICP-Brasil e validade de outras assinaturas entre particulares)
- GOV.BR Assinatura Eletrônica — <https://www.gov.br/governodigital/pt-br/identidade/assinatura-eletronica/saiba-mais-sobre-a-assinatura-eletronica>
- STJ, 03/12/2024, ICP-Brasil não é indispensável entre particulares — <https://www.stj.jus.br/sites/portalp/Paginas/Comunicacao/Noticias/2024/03122024-Falta-de-credenciamento-da-entidade-certificadora-na-ICP-Brasil--por-si-so--nao-invalida-assinatura-eletronica-.aspx>
- PROCON-SC, garantia 90 dias na revenda — <https://www.procon.sc.gov.br/revendedores-de-carros-tem-obrigacao-de-fornecer-garantia-de-90-dias/>
- PROCON-SP, *Guia prático* (out/2025), garantia integral legal vs contratual complementar — <https://www.procon.sp.gov.br/wp-content/uploads/2025/10/031025_DETSP_Guia-Pratico-Consumidor-Consciente.pdf>
- Resolução CONTRAN 809/2020 e DETRAN-ES: unificação CRV/CRLV-e, ATPV-e a partir de 04/01/2021 — <https://detran.es.gov.br/Not%C3%ADcia/detran-es-emite-novo-documento-eletronico-que-unifica-licenciamento-e-propriedade-do-veiculo>
- DETRAN-ES, transferência de propriedade — <https://detran.es.gov.br/transferencia-de-propriedade-ou-domicilio>
- DETRAN-ES, Norma Geral de Veículos 2024 (30 dias corridos, averbação, data no CRV/ATPV-e) — <https://detran.es.gov.br/Media/detran/Legislacao/NORMAS/Norma%20%20Geral%20de%20Ve%C3%ADculos%20-%202024%20-%2008-03-2024.pdf>
- DETRAN-ES, POP 1.01 (NF-e de entrada alinhada à ATPV na compra de PF pela revenda)
- SEFAZ-ES, Receita Orienta NF-e (atualizado 02/09/2026) — <https://s1-internet.sefaz.es.gov.br/ReceitaOrienta/categoria/Assunto/6/Empresa/23>
- Lei 9.716/1998, art. 5º (documentação fiscal na revenda de usados)

PDF e acessibilidade:

- Comparativo 2026 de geradores JS (pdf-lib, PDFKit, pdfmake, react-pdf, Chromium) — <https://www.llion.net/developers/javascript-pdf-generation.html>
- pdf-lib: não é engine de fluxo; serve a merge/carimbo — <https://www.slate.co.il/en/tech/pdf-in-node>
- PDF Association, técnicas PDF/UA (tags, ordem de leitura, artefatos) — <https://pdfa.org/understanding-pdf-accessibility-techniques/>
- veraPDF — <https://verapdf.org/>
- Fork `@cantoo/pdf-lib`: `convertToPDFA` **não garante** conformidade; validar com veraPDF

Código interno citado: `src/lib/commercial-pdf.ts`, `src/lib/commercial-store.ts`, `src/lib/vehicle-conditions.ts`, `src/lib/format.ts`, `src/lib/internal-auth.ts`, `src/app/api/admin/documentos/[id]/route.ts`, `docs/pesquisas/2026-10-19-admin-comercial.md`.

---

## 9. Como testar esta pesquisa (neste repo)

Não há mudança de produto. Conferir o arquivo e que o gerador atual ainda descreve o que a seção 1 afirma:

```bash
rg -n "Cláusula 7ª — Da garantia|Recibo de sinal|em até 60x|STORE_WARRANTY" src/lib
npm test
npm run lint
npx tsc --noEmit
```

`npm run build` neste ambiente pode falhar só por `DATABASE_URL`; o CI decide. Sem label `preview`. Sem download de foto de produção.

---

## 10. Próximo PR (não este)

Se o Lucas quiser o **site** alinhado ao Claw: (a) `kind: "garantia"` + `kind: "entrega"` em `CommercialDocument` (migration em `supabase/migrations`, ok do Lucas); (b) não truncar identificadores no recibo; (c) API interna `documentos` para o Claw com o Bearer já existente. Cada um é um tema. Este PR **não** faz isso.
