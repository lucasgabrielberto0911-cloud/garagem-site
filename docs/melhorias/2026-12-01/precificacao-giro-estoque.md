# Precificação e giro de estoque (pesquisa)

**Data:** 2026-12-02  
**Escopo:** só pesquisa. Nenhum código do site, visual, texto público, layout ou fluxo foi alterado.  
**Loja:** Garagem (domínio suagaragem.net, Instagram @suagaragem1), seminovos em Linhares/ES.  
**Área:** admin (parados, preço, compra) — sem tela pública nova.

Este documento responde quatro perguntas: o que **já é válido**, o que tem **lacuna**, o que **vale** melhorar e o que **não vale**, com prioridade, ganho, risco, fontes e um plano de implementação. Planilhas-modelo em [`planilhas/`](planilhas/).

---

## 1. Resumo

A Garagem **já tem** a espinha dorsal de um pátio gerido por tempo: data de entrada real (`stockEnteredAt`), faixas 0–30 / 31–45 / 46–60 / 60+, lista `/admin/parados` com leitura de funil (visita × WhatsApp), comparação com FIPE salva, ajuste rápido de preço à vista (com histórico, auditoria e `revalidatePublicStock`), motor financeiro de compra com três cenários de giro, e pedidos “Não encontrou o modelo?” como sinal de demanda.

O que falta não é um produto novo: é **fechar o ciclo** entre idade, preço, custo de permanência e o que a praça de Linhares pede. Hoje o cálculo de dias na ficha do veículo ignora a data de entrada; o custo diário da política de compra é hipotético (R$ 10/dia); não há KPI de “dias até vender” nas vendas; markdown não tem sugestão numérica (só texto de faixa); demanda local está em texto livre de leads, sem agregado.

A melhoria de qualidade é um **ritual semanal + régua de corte perceptível + compra puxada por pedido**, tudo no admin, sem automação cega e sem serviço pago.

---

## 2. Regras que este tema não pode quebrar

- Marca visível **Garagem**; domínio e Instagram continuam como estão.
- Financiamento público: só **“em até 60x”**. Nunca valor de parcela, nem na planilha operacional se ela for para a vitrine.
- Carro **vendido** sem preço em ficha, card, JSON-LD, WhatsApp e assistente.
- Cidade do veículo só no admin.
- Sem texto de formulário para Meta/GA4.
- Sem placa, CPF, telefone, chassi ou RENAVAM para IA.
- Sem serviço pago novo (sem AutoAvaliar, vAuto, KBB, scraping pago, UsadosNaWeb pago, API FIPE comercial).
- Sem mudar DNA do site: depoimentos ficam; ficha sem bloco “Encontre seu próximo seminovo”; formulário “Não encontrou o modelo?” embaixo dos carros da mesma faixa; fotos com cover/desfoque, sem faixa preta.
- Preço público só muda com humano + `revalidatePublicStock()` no slug da ficha. Nunca `revalidatePath("/estoque/[id]", "page")`.

---

## 3. PRs abertos conferidos (não duplicar)

Consultados em 2026-12-02: `#577`, `#582`–`#595` e o lote de pesquisas `#596`–`#625`.

| PR | Relação com este tema |
|---|---|
| **#625** FIPE no Claw | Identidade e histórico FIPE para o assistente **fora** do site. Aqui a FIPE já existe no **admin** (`src/lib/fipe.ts`, `FipeFields`, avaliador). Não propor ferramenta Claw nem rota Bearer. |
| **#605** qualidade da IA de `/admin/compra` | Prompts, schema e evidência de revenda. Este doc **não** redesenha o LLM. Só usa o motor (`purchase-simulator`) como dono dos centavos. |
| **#603** auditoria admin | `vehicle.price` já entra em `AdminAudit`. Markdown futuro deve continuar append-only. |
| **#577** painel WPF | API **somente leitura**. Precificação continua no admin web. Não espelhar markdown no Windows neste ciclo. |
| **#619** leads admin / CSV / LGPD | Pedidos “não encontrou” são insumo de demanda. Agregar **modelo + teto de preço**, nunca exportar telefone para IA. |
| **#594** “em até 60x” na ficha | Qualquer texto de financiamento no markdown **não** entra na vitrine além dessa fórmula. |
| **#593** lead sem texto no pixel | Ritual de demanda não dispara evento com texto digitado. |

Sobreposição de pasta `docs/melhorias/2026-12-01/`: outros agentes têm slugs próprios. Este slug é `precificacao-giro-estoque`.

---

## 4. O que já é válido

### 4.1 Idade do estoque (quase completa)

- `VehicleAcquisitionMetadata.stockEnteredAt` — data real de entrada, sem sobrescrever datas antigas (`prisma/schema.prisma`, modelo no fim do arquivo).
- `resolveVehicleEnteredAt` usa `stockEnteredAt ?? createdAt` (`src/lib/admin-parados.ts`).
- `calculateParkedDays` conta **dias completos** (floor), nunca negativo.
- Faixas alinhadas à prática de seminovos BR/US: `STOCK_AGE_BANDS` em `src/lib/admin-stock-age.ts`:
  - 0–30: conferir fotos e texto
  - 31–45: rever preço e trocar capa
  - 46–60: baixar preço e divulgar
  - 60+: decidir vender no preço ou repassar
- Paleta só `brand` / `cream` / asfalto — **nunca dourado**.
- Lista `/admin/parados`: só `disponivel`, não histórico, **> 30 dias**, ordenada do mais parado. E2E em `e2e/admin-carros-parados.spec.ts`.
- Central da loja agrega as quatro faixas (`src/lib/admin-stats.ts` + `summarizeStockAge`).
- Lista de veículos mostra badge de faixa (`VehiclesTable.tsx`).

### 4.2 Funil no carro parado (sem IA)

`parkedFunnelReading` (`admin-parados.ts`):

- ≥ 10 visitas em 30d e clique/visita < 5% → “rever preço ou fotos”
- < 10 visitas → “divulgar mais”
- Select **sem** placa, chassi, RENAVAM.

Métricas: `AdminAudit` `site:visita` e `site:whatsapp` (janela 30d, visitas 7d).

### 4.3 Preço à vista, histórico e cache

- `setVehiclePrice` (`actions.ts`): recusa vendido, trava se a legenda cita outro valor, `FOR UPDATE`, auditoria `vehicle.price`, `recordVehiclePriceChange`, `revalidatePublicStock(id)`.
- `VehiclePriceHistory` alimenta o selo “Baixou o preço” no estoque público (`vehicle-price-history.ts`, `stock-query.ts`). Queda precisa ser **real**.
- FIPE no cadastro: Parallelum, sem placa; média do estoque comparável só aplica se o humano clicar (`docs/pesquisas/2026-11-04-admin-anuncios.md`). FIPE **não** sai no site.
- `purchasePrice` e custos: nunca na vitrine; entram no capital da Central (`admin-dashboard.ts`). Consignado fora do valor do estoque próprio.

### 4.4 Compra (motor, não feeling)

- Cenários **provisórios** 30 / 60 / 90 dias, meta R$ 6.000, capital 1%/30 dias, permanência R$ 10/dia (`purchase-policy.ts`, versão `2026-11-provisorio-2`). A tela avisa que não são médias da loja.
- Teto de oferta = mínimo dos tetos dos três cenários; passo de R$ 500; folga R$ 1.000.
- Liquidez na nota: só com amostra verificada (≥ 5, efetiva ≥ 3) e data ≤ 365 dias — **não inventa** prazo pelo “nome do modelo”.
- Placa no avaliador: identificação privada; **não** vai para o LLM (`PurchaseEvaluation.plate`, pesquisas 2026-11-10).

### 4.5 Demanda local já capturada

- Formulário “Não encontrou o modelo?” grava `LeadVenda` com `source = nao-encontrou`, modelo em `vehicleInfo`, teto de preço nas notas (`wanted-lead.ts`, `maxPriceFromLeadNotes`).
- Origem na lista de leads: “Formulário — não encontrou o modelo”.
- Export CSV admin (`/api/admin/export`) já existe para **vendas** (sessão obrigatória). Cuidado: o CSV de vendas atual inclui **placa e telefone** — uso interno, nunca para modelo de IA.

### 4.6 O que a literatura recente confirma (e a loja já faz na direção certa)

As faixas 30 / 45 / 60 do código batem com a régua operacional brasileira (UsadosNaWeb, 21/11/2026) e com o envelhecimento em concessionárias dos EUA (NADA: metade das unidades sai em 30 dias; guia 12 giros/ano). A leitura visita × clique é o equivalente honesto, em loja pequena, de “engagement before markdown” (OfferUp/NIADA, 2024–2025).

---

## 5. Lacunas

### 5.1 Duas idades para o mesmo carro (bug de qualidade)

`daysInStock(vehicle.createdAt)` na ficha `/admin/veiculos/[id]` **ignora** `stockEnteredAt`. Carro cadastrado no rascunho semanas antes de entrar no pátio parece mais velho do que está. Parados e Central usam a data certa. Isso distorce markdown e conversa interna.

`isStaleListing` / `STALE_DAYS = 60` também olha só `createdAt`.

### 5.2 Sem “dias até vender”

`Sale.saleDate` existe. Não há relatório de `saleDate − (stockEnteredAt ?? createdAt)` por modelo, faixa de preço ou mês. Sem isso, os 30/60/90 da política de compra continuam hipótese.

Export de vendas não traz data de entrada nem dias de giro.

### 5.3 Markdown é texto, não número

A faixa diz “baixar preço”, mas não calcula:

- corte mínimo **perceptível** (cruzar faixa de busca: 52.900 → 49.900, não 52.700);
- piso de custo (compra + custos, consignado = sem piso de capital próprio);
- teto FIPE salva (nunca inventar FIPE);
- custo de esperar mais 30 dias.

`holdingDailyCents = 1000` (R$ 10/dia) está longe da ordem de grandeza citada para seminovos no Brasil (Dimus: ~R$ 40–60/dia num carro de R$ 70 mil, capital + seguro + vaga + queda de tabela). Com Selic na casa de dois dígitos, 1% ao mês sobre o capital investido já é maior que R$ 10/dia na maior parte do pátio.

### 5.4 Demanda local não vira compra

Pedidos existem, mas:

- modelo e teto ficam em texto (`vehicleInfo` + notas), sem tabela agregada;
- e-mail pode estar nas notas — **não** pode ir para LLM;
- Fenauto ES (Corolla, Strada, Gol no ranking estadual de jun/2026) é contexto, não lista de compras de Linhares;
- FIPE é média nacional de **anúncio**, não transação, e ignora a praça (próprio texto da FIPE + Dimus).

### 5.5 Capital parado por faixa

A Central soma valor de anúncio e investido. Não cruza **reais × faixa de idade**. Um único SUV 60+ pode valer mais que cinco hatches 0–30. NADA pede essa matriz (unidades **e** dólares por idade).

### 5.6 Data de entrada nem sempre preenchida

`stockEnteredAt` é opcional. Sem disciplina, a idade cai em `createdAt` e o rascunho infla o parado.

### 5.7 Concorrência local

Não há captura estruturada dos “3 anúncios da praça”. Scraping OLX/WebMotors é **fora** (serviço, ToS, instabilidade, PII em foto de placa). A qualidade é planilha manual ou olho no pátio — não um crawler.

---

## 6. O que vale melhorar

Prioridade = impacto no caixa × esforço, na loja que já tem `/admin/parados`.

| ID | Melhoria | Pri | Ganho | Risco | Esforço |
|---|---|---|---|---|---|
| **P0-A** | Unificar idade: `stockEnteredAt ?? createdAt` em ficha, `daysInStock`, `isStaleListing` | P0 | Correção da verdade operacional | Baixo (testes já existem em parados) | Pequeno |
| **P0-B** | Ritual semanal com as planilhas desta pasta (sem código) | P0 | Markdown e compra com evidência esta semana | Baixo | Operação |
| **P1-A** | Export CSV de idade/giro **sem PII** (admin, `text/csv`, mesmo helper `csvDocument`) | P1 | Fecha a planilha sem copiar tela | Médio se vazar placa; mitigar colunas | Médio |
| **P1-B** | Sugestão de preço na lista de parados (número + motivo, **aplicar só no botão já existente**) | P1 | Cortes que o buscador nota | Alto se autoaplicar; não autoaplicar | Médio |
| **P1-C** | KPI “dias até vender” nas vendas (coluna + mediana 90d) | P1 | Calibra a política 30/60/90 | Baixo | Médio |
| **P1-D** | Quadro de demanda: contar `nao-encontrou` por modelo normalizado + teto mediano, **sem nome/telefone** | P1 | Compra puxada por pedido real de Linhares | Médio (PII nas notas) | Médio |
| **P2-A** | Matriz capital × faixa na Central | P2 | Vê o SUV parado em reais | Baixo | Pequeno |
| **P2-B** | Calibrar `holdingDailyCents` e `monthlyCapitalRate` com 12 meses da própria loja | P2 | Teto de compra honesto | Médio se chutar Selic | Política, não UI |
| **P2-C** | Campo obrigatório `stockEnteredAt` ao publicar (não no rascunho) | P2 | Idade confiável | Médio se bloquear publicação | Pequeno |
| **P3** | Comparáveis manuais (3 preços da praça, digitados, com data) no avaliador | P3 | Substitui scraper | Baixo se ficar opcional | Médio |

**Ganho esperado (ordem de grandeza, não promessa):** literatura de pátio aponta que esperar 30 dias extras em carro de ~R$ 70 mil custa mais que um corte de 3–5% feito no dia 31, quando o funil já mostrou visita sem clique. Na Garagem, o funil já classifica esses casos — falta o número.

---

## 7. O que **não** vale melhorar (e por quê)

| Tentação | Por quê não |
|---|---|
| Reajuste automático de preço por cron | Preço público é decisão humana; ISR/Hobby; risco de anúncio “dançando”; selo de queda vira ruído. |
| Mostrar dias em estoque na ficha pública | Sinal de carro parado; quebra DNA; não pede o usuário. |
| Valor de parcela, simulador público, “12x de R$ …” | Regra fixa: só “em até 60x”. |
| Serviço pago (AutoAvaliar, KBB, FIPE comercial, vitrine UsadosNaWeb paga, Cox/vAuto) | Proibido neste pedido; o admin já cobre idade e FIPE pública Parallelum. |
| Scraper OLX / WebMotors / Instagram | ToS, placa na foto, egress, dados podres; #605 já rejeitou. |
| Tratar ranking Fenauto ES como lista de compras | Corolla nº 1 no Estado ≠ demanda do pátio de Linhares. |
| Mandar lead completo (notas com e-mail/telefone) para Mistral/Jev | LGPD. Agregar modelo **depois** de redigir. |
| Trocar o motor de compra por LLM | Centavos já são do simulador. |
| Dashboard público de giro | Operação interna. |
| Segunda ferramenta de planilha na nuvem | CSV local + export admin. |
| Relatório no app WPF (#577) neste tema | Um PR por tema; o Windows ainda é leitura. |
| Pintar faixas de amarelo/dourado | Marca: vermelho / cream / asfalto. |
| `revalidatePath` em todas as fichas após um corte | Hobby: só o slug. |
| Usar FIPE como preço final | A própria FIPE diz que é parâmetro nacional de anúncio. |
| Aceitar troca cara para “limpar” 60+ | Literatura BR: isso **não** gira capital; troca a cor do ferro parado. |
| Meta/GA4 com modelo digitado no pedido | Pixel sem texto de formulário (#593). |

---

## 8. Régua recomendada (para a Garagem, não cópia cega dos EUA)

Ajustada ao que o código **já** sugere e ao mercado capixaba aquecido (Fenauto: usados no ES +10,4% no 1º semestre de 2026 vs 2025; seminovos 0–3 anos +22% no semestre — A Gazeta / Tribuna, jul/2026). Loja independente não deve copiar a meta NADA de 30 dias como lei; deve **medir a própria mediana** e melhorar o próximo mês.

### 8.1 Calendário por unidade (varejo)

| Faixa | Meta | Anúncio | Preço | Canal |
|---|---|---|---|---|
| 0–30 | Margem cheia | Fotos, capa, texto, vídeo interno (`hasVideo`) | Segurar se funil ok | Varejo, WhatsApp, Meta (evento sem texto) |
| 31–45 | Giro | Nova capa | Corte **perceptível** 3–5% ou cruzar milhar psicológico, o que for maior | Varejo + destaque se couber no teto de featured |
| 46–60 | Recuperar capital | Divulgar | Novo corte 5–8% cumulativo, sem furar piso de custo sem decisão explícita | Varejo agressivo; sondar repasse |
| 60+ | Caixa | Decisão documentada | Piso ou melhor à vista; **não** aceitar troca que re-encalha o mesmo capital | Varejo sem troca ou repasse |

Funil manda mais que o calendário: muita visita e zero clique aos 20 dias → rever preço/fotos **antes** do dia 31. Pouca visita aos 40 → divulgar **antes** de queimar margem.

### 8.2 Corte perceptível

Queda de R$ 200 num anúncio de R$ 52.900 não muda busca nem percepção (AutoFlip, 2025). Preferir:

1. cair para o próximo milhar psicológico (`52.900` → `49.900`);
2. ou pelo menos 3% e arredondar para baixo em passo de R$ 100 (igual `stepCents` da compra, R$ 500, se quiser consistência).

Nunca sugerir parcela.

### 8.3 Fórmulas (uma loja, dois números)

**Idade do que está no pátio**

```
dias_em_estoque = floor( (hoje − (stockEnteredAt ?? createdAt)) / 86400000 )
```

**Giro do período** (NADA / RPM)

```
estoque_medio = média das contagens semanais de disponíveis+reservados (não históricos)
giro = unidades_vendidas_no_periodo / estoque_medio
dias_de_giro = dias_do_periodo / giro
```

**Dias até vender** (só quem vendeu — complementa o giro, senão o encalhado some da média)

```
dias_ate_venda = floor( (saleDate − entrada) / 86400000 )
mediana_90d = mediana(dias_ate_venda) das vendas não históricas dos últimos 90 dias
```

**Custo de esperar 30 dias** (ordem de grandeza)

```
custo_30d ≈ investido * monthlyCapitalRate + 30 * (holding_diario_real)
```

Se `custo_30d` > ganho esperado de segurar o preço, o corte de hoje é a decisão de qualidade.

**Planilha (LibreOffice, `;` como separador):** com `data_entrada` na coluna G (linha 2) e hoje em `$Z$1`:

```
=INT( ($Z$1 - G2) )
=SE(H2<=30;"0-30";SE(H2<=45;"31-45";SE(H2<=60;"46-60";"60+")))
```

---

## 9. Compra baseada em demanda local

Ordem de evidência (da mais forte para a mais fraca):

1. **Pedidos do site** (`nao-encontrou`): modelo + teto. É gente de Linhares/região falando com a loja.
2. **Vendas da própria Garagem** nos 90 dias: o que realmente saiu, em quantos dias, em qual faixa de preço.
3. **Funil dos parados**: modelo que atrai visita e não clique = preço/fotos, não “falta demanda”. Modelo sem visita = não comprar outro igual até divulgar ou sair.
4. **Estoque atual por modelo**: não repor Onix se já há dois parados 45+.
5. **Fenauto ES**: só sazonalidade e categorias (picape vs sedan). Jun/2026: Corolla, Strada, Gol no topo estadual — útil para não ignorar picape; inútil para fechar um Civic específico.
6. **FIPE**: âncora de conversa, nunca lista de compras.

Regra prática de reposição:

- Pedidos ≥ 3 no mês + zero no pátio + teto mediano cobre a compra com margem da política → **buscar**.
- Pedidos altos + unidade 46+ no pátio → **não** buscar; markdown na que está parada.
- Ranking Fenauto sem pedido nem venda própria → **não** buscar.

LGPD no agregado: agrupar `vehicleInfo` normalizado; teto via `maxPriceFromLeadNotes`; descartar nome, telefone, e-mail, placa (pedidos já gravam placa vazia).

---

## 10. Plano de implementação (PRs futuros — não aplicados aqui)

Um PR por tema. Todos draft. Teste local antes de push. Sem `[preview]` até o teste final.

### PR futuro 1 — Verdade da idade (P0-A)

**Arquivos:** `src/lib/stock-quality.ts`, `src/app/admin/veiculos/[id]/page.tsx`, testes `stock-quality` / `admin-stock-age`, talvez `admin-vehicles.ts` se o alerta de 60+ na lista ainda usa `createdAt`.

**Comportamento:** uma função só.

```ts
// exemplo — NÃO aplicado neste PR
import { calculateParkedDays, resolveVehicleEnteredAt } from "@/lib/admin-parados";

export function daysInStockFromEntry(input: {
  createdAt: Date | string;
  stockEnteredAt?: Date | string | null;
}, now = new Date()) {
  return calculateParkedDays(resolveVehicleEnteredAt(input), now);
}

export function isStaleListing(
  input: { createdAt: Date | string; stockEnteredAt?: Date | string | null; status?: string },
  now = new Date(),
) {
  if (input.status && input.status !== "disponivel") return false;
  return daysInStockFromEntry(input, now) >= STALE_DAYS;
}
```

A página de edição busca `acquisitionMetadata.stockEnteredAt` (já usado na lista) e passa adiante. Testes: rascunho criado há 80 dias e `stockEnteredAt` há 10 → **não** é stale; disponível há 61 dias na entrada → stale.

**Não fazer:** mostrar idade no site público.

### PR futuro 2 — Export CSV sem PII (P1-A)

Estender `/api/admin/export` com `type=estoque-giro` (sessão admin, `Cache-Control: private, no-store`, limite de linhas como vendas).

Colunas = as de `modelo-idade-estoque.csv`. **Proibido:** placa, CPF, telefone, chassi, RENAVAM, nome de cliente.

Reusar `csvDocument` (BOM, `;`, escape de fórmula `=+@-`).

Teste unitário: célula `=CMD` vira `'=CMD`; nenhum header `Placa`.

### PR futuro 3 — Sugestão de markdown em parados (P1-B)

Puro `src/lib/admin-markdown.ts` + linha extra no card de `/admin/parados`. O input de preço **já existe**. Sugestão não grava.

```ts
// exemplo — NÃO aplicado neste PR
export function psychologicalPrice(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return value;
  if (value >= 10000) {
    const floorNine = Math.floor(value / 1000) * 1000 - 100; // 50784 → 49900
    return Math.max(100, floorNine);
  }
  return Math.floor(value / 100) * 100;
}

export function suggestedMarkdown(input: {
  daysParked: number;
  listPrice: number;
  purchasePrice: number | null;
  costsTotal: number;
  consigned: boolean;
  fipePrice: number | null;
}): { suggested: number | null; reason: string } {
  const { daysParked, listPrice } = input;
  if (daysParked <= 30) {
    return { suggested: null, reason: "Segurar preço; conferir fotos e texto." };
  }
  const pct = daysParked <= 45 ? 0.04 : daysParked <= 60 ? 0.07 : 0.1;
  let raw = listPrice * (1 - pct);
  const floor = input.consigned
    ? null
    : input.purchasePrice && input.purchasePrice > 0
      ? input.purchasePrice + Math.max(0, input.costsTotal)
      : null;
  if (floor != null && raw < floor) {
    return {
      suggested: psychologicalPrice(Math.max(floor, raw)),
      reason: "Corte limitado ao piso de custo. Decisão humana se for furar o piso.",
    };
  }
  const psy = psychologicalPrice(raw);
  return {
    suggested: psy,
    reason: psy + 1 < listPrice
      ? `Corte perceptível (${Math.round(pct * 100)}%) e milhar psicológico.`
      : "Corte pequeno demais; manter revisão de fotos.",
  };
}
```

Aplicar continua `setVehiclePrice` (auditoria + histórico + revalidate). Testes: vendido não sugere; sem FIPE não inventa; consignado sem piso; nunca retorna parcela.

**Não fazer:** cron, botão “aplicar em lote 4%”.

### PR futuro 4 — Dias até vender (P1-C)

Na lista/export de vendas: coluna calculada. Mediana 90d num card existente da Central (sem página nova — mesmo espírito de #603).

Excluir `historical`. Consignado entra no giro de unidade, não no ROI de capital.

### PR futuro 5 — Demanda (P1-D)

Consulta só `source = nao-encontrou`, últimos 90 dias: `vehicleInfo`, `notes`, `createdAt`. Parse de teto com `maxPriceFromLeadNotes`. Normalizar modelo (NFD, minúsculas). Resposta da action: `{ modelo, n, tetoMediano }[]` — **zero** PII.

Não mandar `notes` brutas a LLM. Se um dia o Jev ler demanda, só o agregado.

### PR futuro 6 — Política de compra (P2-B)

Depois de 1–2 meses com mediana real:

- `scenarios.normal.days` ← mediana 90d da loja (não 60 se a loja girar em 35);
- `holdingDailyCents` ← (IPVA rateado + lavagens + seguro estimados) / 30, **medido**, nova versão de política (imutável).

Não misturar com o PR de prompts (#605).

### Ordem e coordenação

1. P0-A (idade) — área `admin`.  
2. P1-A + P1-C podem ser o mesmo lote **se** forem só export/KPI de estoque.  
3. P1-B mexe em `ParkedVehiclesList` — não paralelizar com outro PR de parados.  
4. P1-D espera o desenho de leads (#619) se ele ainda estiver aberto na mesma tabela.

---

## 11. Ritual desta semana (zero código)

Toda segunda, 20 minutos, no admin (não na vitrine):

1. Abrir `/admin/parados` e a Central (faixas).
2. Copiar os parados 46+ e 60+ para `modelo-idade-estoque.csv` (ou, depois do PR 2, baixar o CSV).
3. Para cada um: funil + FIPE salva + piso de custo. Preencher `modelo-markdown-preco.csv`. Aplicar corte **só** se o funil ou a faixa pedir, no campo que já existe, à vista.
4. Abrir leads `nao-encontrou` da semana. Contar modelos em `modelo-demanda-local.csv`.
5. Decidir **uma** compra: o modelo com mais pedidos e menos pátio, que passe no teto do avaliador.
6. Anotar `stockEnteredAt` em todo carro que entrar.

Não baixar foto de produção. Não colar placa no ChatGPT.

---

## 12. Como testar (quando houver código)

```bash
bash scripts/agentes-conflitos.sh src/lib/admin-parados.ts
npm run test:one -- src/lib/admin-parados.test.ts
npm run test:one -- src/lib/admin-stock-age.test.ts
npm run test:one -- src/lib/admin-quick-price.test.ts
npm test
npm run lint
npx tsc --noEmit
# e2e local, banco 127.0.0.1:
npm run test:e2e:one -- e2e/admin-carros-parados.spec.ts
```

Build: `npm run build` pode falhar só por `DATABASE_URL` do ambiente; o CI decide. Sem preview Vercel neste PR de docs.

Este PR: lint/tsc/testes da árvore atual (docs não alteram runtime).

---

## 13. Fontes

### Internas (código e docs)

- `src/lib/admin-parados.ts`, `admin-parados-store.ts`, `admin-stock-age.ts`, `stock-quality.ts`
- `src/lib/vehicle-price-history.ts`, `src/app/admin/veiculos/actions.ts` (`setVehiclePrice`)
- `src/lib/purchase-policy.ts`, `purchase-simulator.ts`, `purchase-score.ts`
- `src/lib/wanted-lead.ts`, `src/lib/admin-csv.ts`, `src/app/api/admin/export/route.ts`
- `docs/areas/admin-veiculos.md`, `docs/areas/admin-compra.md`
- `docs/pesquisas/2026-11-04-admin-anuncios.md`
- `docs/pesquisas/2026-11-10-avaliador-compra-entrega.md`
- `docs/pesquisas/2026-11-10-compra-rapida-mistral.md`
- AGENTS.md (vendido sem preço, cidade só admin, revalidate, LGPD de fotos)

### Mercado e operação de pátio

- FIPE — o que a tabela é e não é: https://www.fipe.org.br/pt-br/indices/veiculos
- Dimus, “Como precificar seminovo pela Tabela FIPE”: https://blog.dimus.com.br/posts/como-precificar-seminovo-tabela-fipe/ (FIPE = âncora nacional de anúncio; custo de espera; faixas por categoria)
- UsadosNaWeb, 21/11/2026, regra 30/45/60 e repasse (protocolo; **não** contratar o SaaS): https://usadosnaweb.com.br/lojistas/regra-dos-30-45-e-60-dias-quando-baixar-o-preco-e-quando-entregar-no-repasse
- RPM Systems, giro da revenda: https://rpmsystems.com.br/blog/como-calcular-o-giro-de-estoque-da-revenda
- Autogestor, faixas 0–30 / 31–45 / 46–60 / 60+ em concessionárias BR: https://www.autogestor.net/blog/giro-de-estoque-na-concessionaria-qual-o-prazo-ideal-para-vender-um-veiculo-sem-prejuizo/
- NADA white paper, used-vehicle profits (30 dias, 12 giros/ano, matriz idade × capital): https://www.nada.org/media/2401/download
- NADA Slide Guide, days’ supply: https://slideguide.nada.org/usedinventorydayssupply
- NIADA / Cox, days of supply ~44,3 em 2025 (contexto, não meta da Garagem): https://niada.com/dashboard/used-vehicle-sales-surpassing-2025-forecast/
- OfferUp, cadência 0–3 / 7 / 15 / 30 / 45 / 60+ e segmentação: https://business.offerup.com/resources/articles/how-to-optimize-your-used-car-turn-rate
- AutoFlip, 09/05/2025, corte perceptível vs R$ 200: https://autoflipdealer.com/blog/move-aged-inventory-faster
- AutoAuctionAtlas, 12/02/2025, janelas 30/60/90: https://www.autoauctionatlas.com/learn/guides/inventory-aging-pricing/
- Auto Remarketing, custo de estoque envelhecido: https://www.autoremarketing.com/ar/analysis/commentary-the-real-cost-of-holding-aged-inventory/
- Dealer Essential, 30-60-90: https://www.dealeressential.com/blog/how-to-price-used-cars-for-maximum-profit

### Demanda capixaba (contexto)

- A Gazeta, 16/07/2026, Fenauto ES junho/2026 (43.637 unidades no mês; 247.086 no semestre, +10,4%; Corolla / Strada / Gol): https://www.agazeta.com.br/motor/vendas-de-veiculos-usados-crescem-7-5-em-junho-no-es-veja-os-modelos-mais-vendidos-0726
- Tribuna Online, 16/07/2026, mesmo recorte + seminovos 0–3 anos +22%: https://tribunaonline.com.br/economia/mercado-de-veiculos-seminovos-do-es-tem-crescimento-de-104-no-primeiro-semestre-316352
- A Gazeta, 09/10/2025, ES acima da média nacional em 2025: https://www.agazeta.com.br/colunas/karine-nobre/es-tem-percentual-de-vendas-de-seminovos-e-usados-no-ano-acima-da-media-nacional-1025

Números estaduais **não** foram lidos do banco da loja. Nenhum dado de produção foi consultado.

---

## 14. Arquivos desta entrega

- `docs/melhorias/2026-12-01/precificacao-giro-estoque.md` (este arquivo)
- `docs/melhorias/2026-12-01/planilhas/` — CSV sintéticos e README

Nada em `src/`, `prisma/`, `e2e/` ou `.env`.
