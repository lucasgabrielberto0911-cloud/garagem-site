# Medir LCP, CLS e INP no preview, com orçamento

Pesquisa de 2026-12-02. A pasta está em `2026-12-01` porque foi o caminho pedido para esta frente. Nenhum arquivo de site, layout, texto ou fluxo foi alterado. Isto não é uma implementação: é o que já vale, o que falta, o que compensa fazer em seguida e o que não compensa.

O ganho desta frente não é um LCP menor. É parar de decidir com rodada única. Em outubro, a home passou de 4,30 s para 3,42 s de LCP e o TBT de 1.389 ms para 34,5 ms na mesma revisão, sem uma segunda rodada que separasse ruído de mudança (`docs/pesquisas/2026-10-19-revisao-pr306.md`).

## O que já está bom e é válido

A meta pública já está escrita e é a certa para celular: LCP ≤ 2,5 s, INP ≤ 200 ms, CLS ≤ 0,1 (`AGENTS.md`). São os limiares “bom” do Chrome, não um número inventado para o repositório.

| Métrica | Bom | Precisa melhorar | Ruim |
| --- | ---: | ---: | ---: |
| LCP | ≤ 2,5 s | ≤ 4,0 s | > 4,0 s |
| INP | ≤ 200 ms | ≤ 500 ms | > 500 ms |
| CLS | ≤ 0,1 | ≤ 0,25 | > 0,25 |

Fontes: [LCP](https://web.dev/articles/lcp), [INP](https://web.dev/articles/inp), [CLS](https://web.dev/articles/cls).

O perfil de laboratório que as pesquisas de outubro já usaram continua sendo o padrão do Lighthouse 13: celular, 412 × 823, DPR 1,75 (Moto G Power), CPU 4× e Slow 4G simulado. Lighthouse 13.5.0 aparece na revisão do PR 306; o pacote no npm em novembro de 2026 estava em 13.6.0. Não há motivo para inventar outro viewport. A documentação de emulação está em [emulation.md](https://github.com/GoogleChrome/lighthouse/blob/main/docs/emulation.md).

Há método escrito para não confiar numa rodada. `docs/ops.md` (seção “Medir a primeira pintura”) mostra que, na máquina de agente com ~3,7 mil fontes, o Chrome headless trava ~1,25 s antes da primeira pintura em 12 de 12 rodadas, e que isso some com uma fontconfig mínima. A conclusão de lá continua válida: mediana, não uma execução; o número que importa para o usuário é o da Vercel no celular de verdade.

O campo já é coletado em produção, sem competir com a primeira pintura. `SpeedInsights` e o Analytics da Vercel só entram depois do `load`, num `requestIdleCallback` e mais 1,5 s, e só fora de localhost (`src/components/DeferredMarketing.tsx`). Isso é RUM de produção. Não mede um preview antes e depois de um PR, e não deve ser removido para “dar lugar” a um script de laboratório.

O CI aguenta a ferramenta quando ela for criada. O job usa Node 24 (`.github/workflows/ci.yml`). O Lighthouse 13 pede Node 22 ou mais novo. O Playwright 1.57 já está nas devDependencies, com Chromium no job de e2e. Nada disso mede Core Web Vitals hoje: `eslint-config-next/core-web-vitals` só liga regras de lint.

O preview não nasce sozinho. `scripts/vercel-ignore.sh` pula o build de preview sem `[preview]` no commit e sem a label `preview`. Qualquer medição de preview tem de ser disparada à mão, com a URL na mão. Isso combina com o limite de deploys do Hobby e evita um workflow que falha em todo PR porque não existe deploy.

As páginas que a meta cita já estão estáveis como rotas: `/` e `/estoque` com `revalidate = 3600`, e a ficha em `/estoque/[id]` com o mesmo TTL. O LCP público já foi desenhado em volta da foto: só o primeiro card recebe preload (`src/lib/stock-query.ts`, `HOME_PRIORITY_COUNT = 4`). Uma medição útil precisa gravar qual elemento foi o LCP, senão um ganho de número não diz se a foto, a fonte ou o HTML mudou.

Nenhum PR aberto em 2026-12-02 implementa Lighthouse CI, orçamento ou script de vitals. A lista conferida vai de #515 e #535–#541 até #577 e #582–#595. Há trabalho de performance em voo, e por isso uma base gravada hoje em `main` não representa o preview da semana que vem:

- #582 `content-visibility` abaixo da dobra (`globals.css` e home/ficha)
- #584 preconnect do WhatsApp só no primeiro clique
- #585 LQIP limitado à primeira dobra
- #592 capa da ficha no celular em 800 px

Esses PRs devem ser medidos por esta frente. Não devem receber outro jeito paralelo de “rodar o Lighthouse na mão”.

## Lacunas

1. Não existe comando, workflow nem `lighthouserc`. `package.json` não tem script de performance. Não há `.lighthouseci/` nem budget no repositório.
2. As medições de outubro são locais, com fixtures, uma rodada, e os próprios textos dizem que não dá para atribuir a diferença à mudança. Não houve preview nessa revisão (`docs/pesquisas/2026-10-19-revisao-pr306.md`, `docs/pesquisas/2026-10-19-seo-fichas.md`).
3. O Lighthouse em navegação (o modo de sempre, com throttling `simulate`) não produz INP. A auditoria `interaction-to-next-paint` só existe em timespan e é marcada como não aplicável quando `throttlingMethod === 'simulate'`, porque o Lantern ainda não simula resposta a interação ([código da auditoria](https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/metrics/interaction-to-next-paint.js), [user flows](https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md), [anúncio do INP no Lighthouse](https://developer.chrome.com/blog/inp-tools-2022)). O [guia de medição](https://web.dev/articles/vitals-measurement-getting-started) recomenda o TBT como proxy de laboratório. O [artigo do INP](https://web.dev/articles/inp) diz o complemento: TBT não substitui INP, e o valor de laboratório depende das interações que o script faz. Os dois textos estão certos ao mesmo tempo. A ficha de outubro já registrou isso: “TBT não substitui INP”.
4. Não há base mediana para dizer “piorou”. Sem ela, um assert fixo em 2,5 s fica vermelho para sempre: a home medida ficou em 3,42 s, o estoque em 3,51 s e a ficha em cerca de 3,7 s. Um check que nunca passa é ignorado.
5. Medir o preview baixa as fotos que o preview serve. Neste projeto, `/api/fotos` e o Storage são o ponto que já estourou o Cached Egress (regra em `AGENTS.md` e `docs/ops.md`). Um preview da Vercel costuma usar as variáveis de produção. Apontar o Lighthouse para `https://www.suagaragem.net` é proibido. Apontar para um preview sem limite de páginas e de rodadas repete o mesmo custo, só que com outro hostname.
6. O relatório completo do Lighthouse (LHR) guarda HTML. A página traz o link de WhatsApp da loja. Commitar `.lighthouseci/` ou o HTML do relatório coloca telefone no git. O resumo que fica no log ou no artefato deve ter só métricas, caminho e o seletor do LCP.
7. No celular (até 1023 px), o aviso de cookies é `position: static` e entra no fluxo (`.site-consent` em `src/app/globals.css`). O perfil do Lighthouse é 412 px, então o aviso faz parte da página medida. O script não pode clicar em “Aceitar” para “limpar a tela”: isso grava consentimento, passa a carregar GA e pixel, e muda TBT e INP. Também não pode clicar em “Só o essencial” se a comparação antes/depois não fizer o mesmo clique.
8. O menu que serve de interação segura (“Abrir menu” / “Fechar menu”) é `lg:hidden` (`src/components/site/SiteHeader.tsx`). No viewport de 412 px ele existe. Num preset desktop, não. Outro motivo para não medir desktop nesta frente.

Números de outubro, para não tratar como base oficial (uma rodada, build local, fotos de fixture, não é o preview):

| Página | LCP | CLS | TBT | INP |
| --- | ---: | ---: | ---: | --- |
| Home, depois da revisão do PR 306 | 3,42 s | 0,0024 | 34,5 ms nessa rodada; 1.389 ms na anterior | não medido |
| `/estoque`, uma rodada | 3,51 s | 0,0095 | não destacado | não medido |
| Ficha Civic 2015, local | 3,70 s | 0,0024 | 252,5 ms | não medido |

## O que vale a pena

Prioridade aqui é o efeito sobre a próxima decisão de performance, não sobre o visual.

### P0. Script sob demanda, só no preview, com recusa de produção

Prioridade alta. Esforço: um script Node, um workflow `workflow_dispatch` e testes da regra de URL e da mediana. Não entra no `npm test` como navegação real.

Ganho esperado: cada PR de tela pública passa a ter mediana de 5 rodadas, no mesmo perfil, com a mesma ficha, em vez de uma captura local. É o que a própria revisão de outubro pediu (“pelo menos três rodadas antes/depois no mesmo preview”) e o que o guia de variabilidade do Lighthouse pede: a mediana de 5 rodadas é cerca de duas vezes mais estável que uma ([Lighthouse variability](https://developers.google.com/web/tools/lighthouse/variability)).

Risco: egress de foto; flake se a fontconfig da máquina for a do agente; preview protegido por senha. Mitigação na seção “Plano”.

Não colocar o Lighthouse nas `devDependencies` do site sem necessidade. O `npm ci` do CI roda no job unitário e em quatro shards de e2e. O pacote `lighthouse` não vai para o bundle do Next, mas pesa toda instalação. No PR de implementação, o workflow instala `lighthouse@13` com `npm install --no-save` só naquele job e grava a versão exata no JSON. `package.json` e `package-lock.json` são arquivo compartilhado (regra do `AGENTS.md`). Mudá-los só se o Lucas pedir o pin no lockfile.

### P1. Orçamento em duas camadas, não um único “erro aos 2,5 s”

Prioridade alta. Pode ser função pura, testada sem Chrome.

Ganho esperado: regressão grande falha; a meta oficial aparece em todo relatório; o check não nasce vermelho enquanto o LCP mediano honesto estiver na faixa de ~3,5 s.

Risco: gravar uma base num dia ruim e passar a proteger um número alto. Mitigação: a base é a mediana, leva data, SHA, versão do Lighthouse e o caminho da ficha; não se commita base de uma rodada; `--exigir-meta` existe para o dia em que a mediana chegar na meta, e não é o padrão.

| Camada | Quando falha | Quando só avisa |
| --- | --- | --- |
| Teto “ruim” | LCP > 4,0 s, CLS > 0,25 ou INP de laboratório > 500 ms | — |
| Regressão contra a mediana anterior | LCP ou INP sobem mais de 15% e mais de 300 ms; CLS sobe mais de 0,02 | sobe, mas dentro desse ruído |
| Meta do `AGENTS.md` | só com `--exigir-meta` | LCP > 2,5 s, INP > 200 ms, CLS > 0,1 |

O “15% e 300 ms” existe por causa do TBT que foi de 1,4 s a 35 ms sem mudança de produto que explicasse isso. Percentual sozinho, em cima de 3,4 s, é 500 ms de folga cega. Os dois limites juntos evitam falhar por ruído e ainda pegam um salto claro. CLS em valor absoluto porque 10% de 0,002 não significa nada. Fonte do desenho de orçamento: [performance budgets](https://web.dev/articles/performance-budgets) e as faixas de [LCP](https://web.dev/articles/lcp), [INP](https://web.dev/articles/inp) e [CLS](https://web.dev/articles/cls). O Lighthouse CI agrega assert com mediana por padrão ([configuration.md](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md)); a função pura abaixo faz o mesmo trabalho e ainda cobre o INP, que o `lhci assert` de uma coleta de navegação não vê.

### P2. INP de laboratório num timespan curto, com roteiro fixo

Prioridade alta, no mesmo PR do script. Sem isso a frente mente: entrega LCP e CLS e chama de INP o TBT.

Ganho esperado: um número de INP repetível para o menu, o primeiro `<details>` e, na ficha, “Ver todos os opcionais”. Dá para ver regressão de main thread antes do merge. O Speed Insights continua sendo o INP de campo (percentil 75, 28 dias, produção). Os dois não precisam coincidir; o relatório deve dizer isso na primeira linha.

Risco: o roteiro não é o pior clique do usuário real. Um seletor que some vira “INP zero” se o script for displicente. Throttling `devtools` (obrigatório para o INP existir) não é o mesmo número que o LCP em `simulate`. Não somar, não subtrair, não colocar os dois na mesma barra de “economia de ms”.

Roteiro, igual em toda rodada. Se um passo obrigatório não achar o elemento, a amostra é inválida e não entra na mediana:

1. Clicar em `[aria-label="Abrir menu"]` e depois em `[aria-label="Fechar menu"]`. Não clicar no link WhatsApp do menu (`trackWhatsAppClick` no header).
2. Abrir o primeiro `details > summary` que não esteja dentro de `form`. Na home é o FAQ (`FaqAccordion`). Não digitar na busca do FAQ nem em formulário nenhum.
3. Na ficha, se existir o botão cujo texto começa com “Ver todos os” (`VehicleFeatures`), clicar nele. Não abrir a galeria nem o lightbox: o zoom pede arquivo de até 2200 px (`docs/ops.md`) e é egress à toa para esta métrica.
4. Não enviar formulário, não digitar placa, telefone, CPF, chassi ou RENAVAM, não seguir `wa.me`. O clique de WhatsApp da ficha dispara `AddToCart` e `Lead`. Medição não pode poluir a campanha.

O TBT da navegação continua no JSON, numa coluna chamada proxy, nunca como se fosse o INP.

### P3. Resumo pequeno e diff antes/depois

Prioridade média.

Ganho esperado: o corpo do PR de performance cola uma tabela. O artefato do Actions guarda o JSON por 14 dias. Nada de LHR no git.

Risco baixo se a URL for salva sem query string. Token de bypass da Vercel não pode aparecer no log. O header é `x-vercel-protection-bypass`, lido de variável de ambiente, nunca impresso.

### P4. No PR de implementação, um ponteiro curto em `docs/ops.md`

Prioridade baixa, e só nesse PR. Este arquivo não edita `docs/ops.md` de propósito: a frente pediu um único documento. O ponteiro evita duas bíblias. Quem for medir no agente, e não no runner do GitHub, continua obrigado à fontconfig mínima e a tratar 10 rodadas como defesa contra o travamento de ~1,25 s. No runner do GitHub, 5 rodadas medianas são o padrão desta proposta. Dez rodadas no preview multiplicam foto baixada; o “10” do `docs/ops.md` explica um bug de fonte da máquina de agente, não um orçamento de egress.

## Plano de implementação

PR seguinte, ainda rascunho, área `infra`. Não mexe em `src/app`, `src/components`, CSS, Prisma, Supabase nem `.env`.

Arquivos novos, e só esses, salvo o ponteiro de três linhas em `docs/ops.md`:

- `scripts/perf/orcamento.mjs` — mediana, faixas, regressão, recusa de host
- `scripts/perf/orcamento.test.ts` — entra no `npm test` (o script atual só pega `src/lib/*.test.ts`; alargar o glob ou colocar o teste em `src/lib` importando o módulo). Sem Chrome
- `scripts/medir-vitals-preview.mjs` — CLI
- `.github/workflows/vitals-preview.yml` — só `workflow_dispatch`
- `.gitignore` — `.lighthouseci/` e `perf/amostras/`

O job `changes` do CI trata `.github/workflows/**` como mudança de app e roda e2e uma vez nesse PR. O workflow novo não pode ter gatilho `pull_request`, senão todo PR futuro tenta medir sem URL.

### Como rodar

```bash
# Recusa suagaragem.net mesmo com a flag.
node scripts/medir-vitals-preview.mjs \
  --base "https://<preview>.vercel.app" \
  --confirmo-preview \
  --ficha "/estoque/<slug-estavel>" \
  --rodadas 5 \
  --saida perf/amostras/antes.json

node scripts/medir-vitals-preview.mjs \
  --base "https://<outro-preview>.vercel.app" \
  --confirmo-preview \
  --ficha "/estoque/<o-mesmo-slug>" \
  --comparar perf/amostras/antes.json \
  --saida perf/amostras/depois.json
```

`--ficha` é obrigatório na comparação. Descobrir “o primeiro link de `/estoque`” serve para uma coleta solta, mas dois previews podem listar carros diferentes. LCP de outra foto não é regressão de código. Se os caminhos diferirem, o diff diz “ficha diferente” e não aplica o gate de regressão da ficha.

Aquecimento: uma navegação por URL, fora da mediana. A primeira pega cache frio da CDN; as cinco seguintes são as que entram. Os dois lados da comparação fazem o mesmo aquecimento.

Páginas da v1: `/`, `/estoque` e uma ficha. Fora da v1: `/financiamento`, `/vendidos`, landings de cidade, admin. Admin exige login e não é a meta pública.

### Recusa e orçamento (exemplo para o PR seguinte)

```js
const HOSTS_PROIBIDOS = new Set(["suagaragem.net", "www.suagaragem.net"]);

export function assertBasePermitida(raw) {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new Error("Só https, ou http em localhost para o teste do script.");
  }
  const host = url.hostname.toLowerCase();
  if (HOSTS_PROIBIDOS.has(host) || host.endsWith(".supabase.co")) {
    throw new Error("Produção e Storage ficam de fora. Use o preview e aceite o egress com --confirmo-preview.");
  }
  if (host !== "localhost" && host !== "127.0.0.1") {
    // o CLI exige --confirmo-preview antes de chegar aqui
  }
  return url.origin;
}

export function mediana(valores) {
  const xs = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[meio] : (xs[meio - 1] + xs[meio]) / 2;
}

const META = { lcp: 2500, inp: 200, cls: 0.1 };
const RUIM = { lcp: 4000, inp: 500, cls: 0.25 };

export function avaliar({ atual, base, exigirMeta }) {
  const falhas = [];
  const avisos = [];
  for (const chave of ["lcp", "inp"]) {
    if (atual[chave] == null) {
      falhas.push(`${chave} ausente`);
      continue;
    }
    if (atual[chave] > RUIM[chave]) falhas.push(`${chave} na faixa ruim`);
    else if (atual[chave] > META[chave]) avisos.push(`${chave} acima da meta`);
    if (base?.[chave] != null) {
      const delta = atual[chave] - base[chave];
      const sobeDemais = delta > 300 && delta > base[chave] * 0.15;
      if (sobeDemais) falhas.push(`${chave} regrediu`);
    }
  }
  if (atual.cls > RUIM.cls) falhas.push("cls na faixa ruim");
  else if (atual.cls > META.cls) avisos.push("cls acima da meta");
  if (base && atual.cls - base.cls > 0.02) falhas.push("cls regrediu");
  if (exigirMeta) falhas.push(...avisos.splice(0));
  return { falhas, avisos };
}
```

INP `null` é falha, não zero. Zero só existe se as interações rodaram e o maior atraso foi realmente 0 ms, o que no celular emulado não deve ser tratado como sucesso silencioso: o JSON guarda a lista de interações executadas.

### Coleta LCP e CLS

Navegação do Lighthouse, uma URL por vez, `numberOfRuns: 5` depois do aquecimento. Configuração que mantém a comparação com outubro:

- `formFactor: "mobile"`
- emulação de tela padrão (412 × 823, DPR 1,75), sem `--preset=desktop`
- `throttlingMethod: "simulate"`
- só a categoria performance
- do LHR, guardar: `largest-contentful-paint`, `cumulative-layout-shift`, `total-blocking-time`, `first-contentful-paint`, o elemento do LCP (`details.items` / nó), e o peso transferido de imagem se a auditoria trouxer. Não guardar o HTML nem a lista de cookies

Chrome vem de `browser-actions/setup-chrome` (ou equivalente) no workflow. Não usar o Chrome da máquina de agente com milhares de fontes. Quem rodar o script localmente exporta `FONTCONFIG_FILE` como `docs/ops.md` já manda.

O assert nativo do Lighthouse CI (`largest-contentful-paint` com `maxNumericValue`) serve como segunda trava opcional no modo `--exigir-meta`. Não é suficiente sozinho, porque não conhece a base anterior nem o INP.

### Coleta INP

Timespan no mesmo Chrome, com `throttlingMethod: "devtools"` (CPU 4× e Slow 4G de verdade, não Lantern). `startFlow` → `navigate` já foi feito na etapa anterior; para o INP, `startTimespan` / cliques / `endTimespan`, e ler `audits["interaction-to-next-paint"].numericValue`. Se `notApplicable` ou `numericValue` vazio, a rodada é inválida.

O timespan precisa de uma página Puppeteer. O `startFlow` do Lighthouse não aceita a página do Playwright. Duas saídas limpas, nesta ordem:

1. `puppeteer-core` apontando para o Chrome que o workflow instalou, só no job. Não é dependência do Next.
2. Se o puppeteer-core atrapalhar o job, Playwright (já no repo) dispara os mesmos cliques e lê `PerformanceEventTiming` agrupado por `interactionId`, usando a duração máxima do grupo. Não usar `max(entry.duration)` solto: `pointerdown` e `click` da mesma interação são entradas diferentes, e o máximo solto distorce. A biblioteca [web-vitals](https://github.com/GoogleChrome/web-vitals) faz esse agrupamento; copiar o critério é melhor do que adicionar o pacote ao bundle do site. Não injetar `web-vitals` na página pública por causa desta frente: o Speed Insights já é o RUM.

Cinco timespans, mediana à parte da mediana de LCP. Interação que não aconteceu exclui a rodada.

### Forma do JSON

```json
{
  "medidoEm": "2026-12-02T00:00:00.000Z",
  "sha": "<commit do preview>",
  "lighthouse": "13.x.x",
  "perfil": "mobile-412-dpr-1.75-simulate",
  "inpPerfil": "timespan-devtools-4x-slow-4g",
  "origem": "https://preview.vercel.app",
  "paginas": [
    {
      "caminho": "/",
      "lcpMs": 0,
      "cls": 0,
      "tbtMs": 0,
      "inpMs": 0,
      "elementoLcp": "img.capa",
      "interacoes": ["abrir-menu", "fechar-menu", "details"],
      "bytesImagem": 0,
      "rodadas": 5
    }
  ]
}
```

`origem` sem path de token e sem query. `bytesImagem` existe para um LCP “melhor” que baixou mais foto não passar batido.

### Workflow

```yaml
name: Vitals do preview
on:
  workflow_dispatch:
    inputs:
      preview_url:
        required: true
        type: string
      ficha:
        required: true
        description: "Caminho /estoque/<slug>, o mesmo nos dois lados"
      comparar:
        required: false
        description: "Caminho de um JSON de artefato anterior, se houver"
jobs:
  medir:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - uses: browser-actions/setup-chrome@v1
      - run: npm install --no-save lighthouse@13
      - run: node scripts/medir-vitals-preview.mjs --base "${{ inputs.preview_url }}" --confirmo-preview --ficha "${{ inputs.ficha }}" --saida perf/amostras/agora.json
        env:
          VERCEL_AUTOMATION_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
      - uses: actions/upload-artifact@v4
        with:
          name: vitals-preview
          path: perf/amostras/agora.json
          retention-days: 14
```

O secret só entra se o preview estiver com Deployment Protection. Não criar o secret neste trabalho. Não imprimir o valor. Se o preview for público, o header simplesmente não é enviado.

O workflow não é check obrigatório do PR. Um check obrigatório que depende de URL manual bloqueia docs e PRs sem preview.

### Aceite do PR de implementação

- Testes da função de orçamento e da recusa de host, sem rede.
- Uma coleta contra um HTML local mínimo (fixture, não o Next, não o banco) prova que LCP, CLS e INP saem preenchidos e que interação ausente não vira INP 0.
- `npm test`, `npm run lint` e `tsc` no CI. Build do Next não é necessário para esta frente.
- Nenhuma requisição a `suagaragem.net` nem a `supabase.co` no teste.
- O JSON de exemplo do teste não contém telefone, CPF, placa, chassi ou RENAVAM.
- Documentar no PR que a primeira mediana de verdade, no preview, fica para quando o Lucas marcar `preview` e disparar o workflow. Esse disparo baixa fotos do preview. Não faz parte do PR que só adiciona o script.

## O que não vale a pena

- **Lighthouse em todo PR, dentro do `ci.yml`.** Não há preview por padrão, o job levaria muitos minutos, e cinco rodadas de três páginas com foto estouram egress e a cota de minutos. O gatilho manual existe por isso.
- **Falhar o CI em LCP 2,5 s hoje.** A meta fica no relatório. O gate permanente nasce quando existir mediana repetida abaixo disso, via `--exigir-meta`. Até lá, um vermelho fixo ensina o time a ignorar o check.
- **Tratar TBT como INP, ou exigir TBT ≤ 200 ms como se fosse a meta de campo.** O TBT da home já oscilou mais de 1 s entre duas rodadas do mesmo tipo de medição. Serve de diagnóstico ao lado do INP de timespan.
- **Medir `https://www.suagaragem.net` para “ver o número real”.** Isso é produção, gasta egress e não isola o PR. O número de campo já tem dono: Speed Insights na Vercel, mais o relatório de Core Web Vitals do Search Console (origem, 28 dias, percentil 75). Nenhum dos dois substitui o antes/depois de um preview.
- **PageSpeed Insights como gate do PR.** A API mede a URL que o Google busca, com cota, e não o preview com bypass. Não é o deploy que o PR acabou de gerar.
- **Serviço pago novo** (SpeedCurve, Calibre, DebugBear, WebPageTest pago). A loja não ganha um número que o Lighthouse no runner e o Speed Insights já não classifiquem. A regra desta frente é não criar serviço pago.
- **Servidor `lhci server` com banco próprio.** Histórico de LHR pede infra e guarda HTML. O artefato de 14 dias mais o JSON colado no PR cobrem o antes/depois.
- **Unlighthouse ou crawl do site inteiro.** Uma ficha já basta para a terceira URL. Varrer estoque, cidades e guias multiplica foto.
- **Colocar `web-vitals` no site, ou outro beacon além do Speed Insights.** Duplica RUM, mexe em consentimento e não mede preview sem visita. Fora do escopo, e mexe no comportamento da página.
- **Preset desktop, nota 100 de performance, ou orçamento de “performance score”.** A meta do repositório é celular e são três métricas. A nota mistura TBT com peso que não é a meta.
- **`budgets.json` antigo do LightWallet como peça central.** O que o CI precisa afirmar são LCP, CLS e INP já extraídos, mais a regressão. O [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md) asserta auditorias; o INP não está na coleta de navegação. Um arquivo de budget que não enxerga INP deixa a lacuna principal intacta.
- **Fechar o aviso de cookies, aceitar marketing ou bloquear `/api/fotos` “para estabilizar o número”.** No celular o aviso ocupa fluxo. Sem a foto, o LCP deixa de ser o LCP do anúncio. Interceptar imagem mente a métrica. O limite certo é poucas URLs e cinco rodadas, não uma página sem foto.
- **Rodar a medição na VM do agente cloud como número oficial.** É o ambiente em que o `docs/ops.md` viu 1,25 s de travamento por fontconfig. O runner `ubuntu-latest` do workflow é o laboratório. A VM pode rodar o teste da função pura.
- **Mudar foto, `next/image`, cache, `content-visibility` ou a ficha dentro do PR do script.** A cota de Image Optimization já esgotou (`docs/ops.md`). Há PRs abertos nesses assuntos. O PR do medidor que também “aproveita e mexe no LCP” mistura a ferramenta com o objeto medido.
- **Medir admin, chat com texto digitado, ou formulário de venda.** Login, PII e a regra de não mandar texto de formulário para a Meta nem para o GA4. O roteiro de INP não digita.
- **Dez rodadas no preview como padrão.** No runner, cinco medianas seguem o guia de variabilidade. As dez do `docs/ops.md` são a defesa contra o travamento de fonte na máquina de agente.

## Fontes

- [web.dev — LCP](https://web.dev/articles/lcp), [INP](https://web.dev/articles/inp), [CLS](https://web.dev/articles/cls)
- [web.dev — como medir Web Vitals](https://web.dev/articles/vitals-measurement-getting-started) (TBT como proxy de laboratório quando não há interação)
- [web.dev — performance budgets](https://web.dev/articles/performance-budgets)
- [Chrome for Developers — INP no Lighthouse, timespan e user flows](https://developer.chrome.com/blog/inp-tools-2022)
- [Lighthouse — user flows](https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md)
- [Lighthouse — `interaction-to-next-paint.js`](https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/metrics/interaction-to-next-paint.js) (não aplicável com throttling `simulate`)
- [Lighthouse — emulation](https://github.com/GoogleChrome/lighthouse/blob/main/docs/emulation.md)
- [Lighthouse CI — configuration](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md) (`numberOfRuns`, assert, mediana)
- [Lighthouse variability](https://developers.google.com/web/tools/lighthouse/variability) (mediana de 5)
- [web-vitals](https://github.com/GoogleChrome/web-vitals) (agrupar eventos da mesma interação; não entra no bundle do site)
- Repositório: `AGENTS.md` (meta e egress), `docs/ops.md` (fontconfig, fotos, Image Optimization), `docs/areas/home.md`, `scripts/vercel-ignore.sh`, `src/components/DeferredMarketing.tsx`, `src/lib/stock-query.ts`, `src/app/globals.css` (`.site-consent`), `docs/pesquisas/2026-10-19-revisao-pr306.md`, `docs/pesquisas/2026-10-19-seo-fichas.md`
