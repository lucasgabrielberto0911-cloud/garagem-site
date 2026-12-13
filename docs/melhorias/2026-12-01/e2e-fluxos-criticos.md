# Cobertura e2e dos fluxos críticos

Pesquisa de 2026-12-02. Nada neste documento pede mudança de visual, texto, layout ou fluxo do site. A suíte Playwright já existe; o que falta é estabilidade e um fio único que prove os percursos críticos sem depender de rede externa, de relógio ou da ordem dos outros arquivos.

Fluxos pedidos: busca, ficha, lead por WhatsApp, formulário, login do admin e cadastro de veículo.

Playwright do repositório: `1.57.0` (`package.json`). Configuração: `playwright.config.ts`. CI: `.github/workflows/ci.yml`, job `e2e`, quatro shards, Postgres 16 local, `E2E_TEST=1`.

## Como a leitura foi feita

- Specs em `e2e/*.spec.ts`, `e2e/compatibilidade/`, `e2e/seed.ts`, `e2e/stub-fotos.ts` e `docs/E2E-PARA-IAS.md`.
- Cache público em `src/lib/vehicles.ts` e `src/lib/public-stock-revalidate.ts`.
- Login e limite em `src/app/api/auth/login/route.ts`, `src/lib/rate-limit.ts` e `src/lib/admin-login-limit.ts`.
- Chat em `src/lib/chat-turn.ts` (resposta técnica local antes do modelo de linguagem).
- PRs abertos conferidos em 2026-12-02: #515, #535, #536, #541, #577, #582 a #595. Nenhum deles é “cobertura e2e dos fluxos críticos”. Vários já editam specs que esta frente não deve reescrever agora (tabela no fim).

Não rodei a suíte no navegador neste levantamento: o achado é de leitura do código e da configuração, não de uma falha reproduzida no CI desta semana.

## O que já está bom e continua válido

O desenho da suíte já segue várias práticas que valem manter.

1. **O navegador não fala com produção.** `playwright.config.ts` recusa `E2E_TEST` diferente de `1`, recusa banco que não seja `127.0.0.1` / `localhost` / `[::1]` com nome `ci` ou `garagem_e2e`, e recusa webhook ou e-mail de lead. O CI sobe Postgres próprio e roda `npm run e2e:seed`. Fotos de teste devem passar por `stubPageFotos` (`e2e/stub-fotos.ts`) e pela fixture `public/branding/placeholder-car.png`. Isso protege o egress do Storage e evita anúncio ou lead reais.

2. **Um worker, sem paralelismo dentro do processo.** `fullyParallel: false` e `workers: 1`. Com o cache de estoque de 3600 s no mesmo `next start`, paralelismo agora aumentaria a interferência entre testes. A trava está certa até existir isolamento de cache.

3. **Falha de JavaScript e de hidratação derruba o teste.** `caminho-busca-ficha-whatsapp.spec.ts` e `public-journeys.spec.ts` escutam `pageerror` e mensagens de hidratação. Não se “conserta” teste desligando esse assert.

4. **Quatro larguras de verdade, não um viewport só.** Projetos `mobile-320`, `mobile-390`, `mobile-430` e `desktop` (1440). O WebKit entra à parte, no shard 1, em 320, 390 e 430 (`playwright.compat.config.ts`). O CI usa Ubuntu 24.04 porque o Playwright 1.57 não oferece WebKit no Ubuntu 26.04. Comentário já está no workflow.

5. **Rastro quando quebra.** `trace: "retain-on-failure"` e `screenshot: "only-on-failure"`. O job sobe `test-results/` por 7 dias. Dá para diagnosticar sem gravar vídeo de toda a suíte.

6. **Os seis fluxos já têm prova, espalhada.** Não estão zerados.

| Fluxo | Onde a prova está hoje | O que ela garante |
| --- | --- | --- |
| Busca | Não há campo de busca no estoque, e isso é de propósito. `caminho-busca-ficha-whatsapp.spec.ts` exige `searchbox` com contagem 0. A busca do visitante é o chat. `public-journeys.spec.ts` (“pergunta de potência”) manda “quantos cv tem a duster?” no diálogo real e confere motor, um card e WhatsApp oficial. `chat-filtros-vendedor.spec.ts` e `chat-ao-vivo.spec.ts` repetem a seleção com `runChatTurn` e `generate` que lança erro, sem provedor. | A lista pública não voltou a ter filtro. A pergunta técnica da Duster responde pela ficha local. O vendedor do chat não depende de modelo pago no caminho coberto pelo stub. |
| Ficha | `ficha-v2.spec.ts`, `ficha-itens.spec.ts`, `ficha-sobre-destaque.spec.ts`, `seo-fichas.spec.ts`, `sold-photo-paint.spec.ts`, `public-journeys.spec.ts`. | Título, preço, vendido sem preço, `noindex`, JSON-LD, cidade ausente no público, ausência do bloco “Encontre seu próximo seminovo” (`seo-fichas.spec.ts`). |
| Lead por WhatsApp | `admin-leads-fluxo.spec.ts` (“WhatsApp: clique interceptado…”) instala um `fbq` falso, clica no CTA e exige `Lead` e `AddToCart` com `content_ids` do veículo e `content_type=vehicle`. `public-journeys.spec.ts` confere a origem “Vim pelo Instagram” só com consentimento, e a retirada ao voltar para o essencial. O número é o oficial `5527996330706`. | O clique não abre o WhatsApp de verdade (`wa.me` é interceptado). O pixel de catálogo e a frase de origem estão cobertos. |
| Formulário | `pedido-compacto.spec.ts` preenche “Procurando outro modelo?” na ficha e `/pedido`, exige telefone, máscara de valor, recibo “Pedido recebido” e o lead `nao-encontrou` no banco, sem e-mail. `src/lib/wanted-lead.test.ts` lê o fonte de `MissingModelForm.tsx` e exige `content_name: "Não encontrou o modelo"` sem `search_string`. | O pedido grava no admin. O texto livre não entra no objeto que o código passa para `trackLead`. |
| Login do admin | `admin-leads-fluxo.spec.ts`: formulário, senha errada (“Credenciais inválidas.”), sessão `httpOnly` + `SameSite=Lax`, logout 401, corpo inválido, origem externa 403, cookie falso, oitava falha ainda 401 e a nona 429. `e2e/compatibilidade/webkit.spec.ts` cobre foco, 16 px e o alerta, com a API de login mockada. | O login real (Chromium) e a leitura do formulário (WebKit) estão separados. A chave do limite é `ip:email` com e-mail novo por teste (`randomUUID`), então um teste não herda o contador do outro. |
| Cadastro | `admin-veiculo-wizard.spec.ts` e o teste “veículo: cadastrar, editar, marcar vendido…” em `admin-leads-fluxo.spec.ts`. Conta e modelo com UUID, `bcrypt` custo 4, foto por canvas local (não baixa Storage), limpeza no `finally`. O WebKit cobre “não descartar o cadastro ao recusar sair”, no formulário de cliente. | O wizard de quatro etapas publica, edita e tira o preço da ficha vendida. O rascunho sobrevive ao voltar do navegador. |

7. **O chat técnico não precisa de provedor nesse caso.** Em `chat-turn.ts`, pergunta coberta pela base volta em `expertDirectReply` antes de chamar o modelo (“sem gastar o modelo de linguagem”). O teste da Duster encaixa nesse caminho. `CHAT_QA_LIVE` existe e fica desligado no CI; o padrão de `chat-ao-vivo.spec.ts` é stub.

8. **Limite de login é determinístico no banco local.** `checkSharedLoginLimit` usa a tabela `AdminLoginAttempt`, janela de 15 minutos, máximo 8. A nona tentativa recebe 429 antes de comparar a senha. O teste que faz oito 401 e um 429 descreve essa regra, não um sono.

9. **Há um `fixme` honesto.** `estoque-carga-infinita.spec.ts` está em `test.fixme` e o comentário explica por quê: inserir 33 carros direto no Prisma não aparece no HTML ISR de 1 h, e o prefetch de `/guia` e `/seminovos` gravaria `getCityShowcaseVehicles` no cache e contaminaria os outros specs. O teste aborta essas rotas de propósito. Isso já é documentação de isolamento, não um teste morto escondido.

## Lacunas

### 1. Os fluxos críticos não formam um percurso só

Cada peça mora num arquivo grande, repetida nas quatro larguras. Não existe um spec curto que faça, em sequência e com dados do seed:

busca no chat (sem provedor) → card abre a ficha → WhatsApp com `Lead` e `AddToCart` → formulário “Não encontrou o modelo?” abaixo dos carros da mesma faixa → login → cadastro mínimo.

Quem quebra o fio hoje descobre em arquivos diferentes, alguns já ocupados por outro PR. A lacuna não é “zero cobertura”. É a falta de um canário pequeno, estável e dono desses seis passos.

### 2. Ordem dos testes e cache de 1 hora

`getStockPage` e os vizinhos usam `unstable_cache` com `revalidate: 3600` e a tag `vehicles-public` (`src/lib/vehicles.ts`). Publicar pelo wizard chama `revalidatePublicStock()` (`updateTag` + `revalidatePath` de `/`, `/estoque` e do slug). A limpeza dos specs apaga a linha com `prisma.vehicle.deleteMany` e **não** volta a revalidar.

Se, entre o create e o `delete`, alguma navegação ou prefetch renderiza home, estoque ou vitrine de cidade, o HTML ou o `unstable_cache` fica com o carro extra por até 1 h no mesmo `next start`. Vários testes exigem exatamente três cards: `estoque-abertura.spec.ts`, `public-journeys.spec.ts`, `seo-modelos-funil.spec.ts`, `sold-photo-paint.spec.ts`. Com `workers: 1`, os arquivos correm em série no mesmo servidor. `admin-leads-fluxo.spec.ts` e `admin-veiculo-wizard.spec.ts` vêm antes de `estoque-*` e `public-journeys.spec.ts` na ordem alfabética, e os dois publicam de verdade e depois abrem a ficha pública.

Não confirmei uma falha no CI desta semana. O mecanismo está no código, e o próprio `estoque-carga-infinita.spec.ts` já trata prefetch de vitrine como contaminação. É a maior fonte estrutural de flake da suíte pública.

### 3. Esperas por tempo e por rede ociosa

O Playwright marca `waitForTimeout` como depuração, não como teste: o tempo fixo passa cedo numa máquina lenta e sobra numa rápida. `networkidle` (500 ms sem conexão) está desencorajado; analytics, prefetch e chat impedem a rede de “parar”.

| Arquivo | O que espera | Por que oscila |
| --- | --- | --- |
| `e2e/galeria-rapida.spec.ts` | `setTimeout` de 1500 ms dentro da rota da foto e `goto` com `waitUntil: "networkidle"` | Atraso artificial mais “rede quieta”. O id do veículo usa `Date.now()` e `Math.random()`. |
| `e2e/ficha-itens.spec.ts` | `waitForTimeout(400)` antes e depois do clique no opcional, para medir `scrollY` | 400 ms não é o fim do scroll suave. |
| `e2e/home-barra-standalone.spec.ts` | `waitForTimeout(2000)` para o splash sumir | O sinal certo é o seletor `.brand-splash` com contagem 0, que o teste já usa depois do sono. |
| `e2e/seo-modelos-funil.spec.ts` | `waitForTimeout(300)` | Mesmo padrão. |
| `e2e/admin-comercial.spec.ts` | sete `waitForLoadState("networkidle")` | Painel com várias chamadas; a rede ociosa não é o estado da tela. |
| `e2e/chat-ao-vivo.spec.ts` | `locator("img").click({ force: true })` | O clique forçado acerta o alvo mesmo quando outra camada o cobre. Esconde overlay em vez de esperar o card clicável. |

Nenhum desses arquivos é, sozinho, o percurso crítico inteiro. `galeria-rapida` e `ficha-itens` entram na ficha. `chat-ao-vivo` entra na busca.

### 4. Assert que não espera, e ramo que passa calado

`caminho-busca-ficha-whatsapp.spec.ts`, no celular, faz `if (await optionsTrigger.isVisible())` e só então abre “Financiamento, troca ou vídeo”. `isVisible()` não espera. Se o botão ainda não montou, o teste segue verde sem o menu. O Playwright trata esse `if` como assert manual, justamente o que a documentação manda evitar.

O mesmo arquivo registra `**/fotos/**` e, depois, um `**/*` que aborta Supabase. No Playwright a rota mais recente que casa ganha. O curinga pode deixar de usar o stub de foto. O spec não afirma a imagem; o risco é requisição abortada ou, se a ordem mudar, download de Storage. O helper certo já existe: `stubPageFotos`.

### 5. Formulário: a regra do pixel está no fonte, não no navegador

`wanted-lead.test.ts` confere que o trecho `trackLead({...})` de `MissingModelForm.tsx` não contém `search_string`. Isso pega regressão de quem edita aquele bloco. Não pega outro `fbq`/`gtag` disparado no submit com nome, telefone ou modelo digitados. Não há spec de navegador que preencha o formulário, espione `fbq` e `gtag` e exija que o payload não contenha esses três textos. A regra de negócio é explícita; a prova de ponta a ponta ainda não é.

O teste de WhatsApp em `admin-leads-fluxo.spec.ts` já espiona `fbq`. O formulário não reutiliza esse padrão.

### 6. Busca real do servidor e busca stub convivem sem contrato

`public-journeys.spec.ts` posta em `/api/chat` de verdade e espera `aria-busy="false"` no timeout padrão de expect (10 s). Hoje a pergunta da Duster deve cair em `expertDirectReply` e não chamar o modelo. Se essa função passar a devolver vazio, o turno cai no provedor: sem chave falha ou demora, com chave gasta crédito e pode responder outra frase. O teste então fica vermelho ou lento, não “flaky clássico”, mas deixa de ser estável.

`chat-ao-vivo.spec.ts` faz o contrário e stubba `generate`. Os dois estilos não estão escritos como contrato: “pergunta de estoque e de ficha no CI nunca chama provedor”.

Não há um teste que saia do card do chat, abra a ficha do seed e só então clique no WhatsApp da ficha, com o stub de `generate`. O clique do card em `chat-ao-vivo` usa `force: true` e perguntas abertas (`cases`), não o Civic do seed.

### 7. Ficha: ordem do formulário e preenchimento da foto

A regra de produto já está na página: `DeferredSimilarVehicles` (`#mesma-faixa`) vem antes de `MissingModelDisclosure`, e `seo-fichas.spec.ts` exige zero ocorrências de “Encontre seu próximo seminovo”. Nenhum spec de navegador afirma a ordem DOM “faixa de preço, depois o formulário”. O teste de fonte em `wanted-lead.test.ts` só exige o formulário depois de `</aside>`.

A galeria usa `object-contain` na foto inteira e fundo desfocado (LQIP ou preview com `blur-2xl`) para a sobra; o lightbox é o único palco escuro (`PhotoLightbox.tsx`, `bg-black/70` e vizinhos). Não há spec que meça: a foto visível não deixa faixa vazia de cor sólida, e o diálogo do lightbox pode ser escuro. `galeria-rapida.spec.ts` olha preload e lazy, com as esperas frágeis do item 3.

### 8. Login e cadastro custam quatro vezes a mesma prova

O teste de login com oito senhas erradas e o wizard longo rodam nos quatro projetos. A diferença de 320 para 390 no login é de largura, não de regra. O WebKit já olha fonte e foco. O custo 4 do bcrypt ajuda, mas o timeout global é 45 s (`playwright.config.ts`). O cadastro de `admin-leads-fluxo.spec.ts` atravessa fotos, quatro etapas, edição e ficha vendida dentro desses 45 s, quatro vezes. Estouro de tempo vira falha intermitente sem bug de produto.

O WebKit não faz o login de verdade: a rota `/api/auth/login` responde 401 fixo. Isso é certo para um teste de campo. Não substitui o Chromium.

### 9. Carga infinita do estoque está desligada

`test.fixme` em `estoque-carga-infinita.spec.ts` tira da suíte o “ver mais”, o retorno à posição e a rolagem. Enquanto o `fixme` existir, essa parte do estoque não protege regressão. Reativar do jeito antigo (inserir 33 linhas e esperar o HTML do build) continua errado por causa do ISR.

### 10. Arquivos já ocupados

`bash scripts/agentes-conflitos.sh e2e` acusou sobreposição:

| PR | Arquivo de teste |
| --- | --- |
| #587 | `e2e/public-journeys.spec.ts`, `e2e/lote-site.spec.ts`, `e2e/integracao-auditoria.spec.ts` |
| #536 e #535 | `e2e/admin-veiculo-wizard.spec.ts` |
| #536 | `e2e/admin-leads-fluxo.spec.ts` |
| #515 | `e2e/ficha-alinhamento.spec.ts` |

#587 troca o aviso de cookies de diálogo para região. `public-journeys.spec.ts` ainda procura `getByRole("dialog", { name: "Consentimento de cookies" })`. Quando esse PR entrar, o teste precisa acompanhar o papel novo. Não é flake de hoje; é conflito marcado.

#589 mexe no tempo do login e no cabeçalho `Retry-After`. O spec atual não lê esse cabeçalho. Não duplicar a prova de limite enquanto o PR não fechar.

## O que vale a pena melhorar

Prioridade = impacto na estabilidade dos seis fluxos, não volume de spec novo. Ganho e risco são qualitativos: não medi o CI desta semana.

### P0. Isolar o cache público depois de publicar no teste

**Ganho.** Os testes que exigem três cards deixam de depender de quem rodou antes no mesmo `next start`. Some a classe de falha “apareceu um carro a mais” sem mudança de produto.

**Risco.** Baixo se o gancho só existir com `E2E_TEST=1` e banco local, no mesmo processo do `next start`. Alto se alguém chamar `revalidatePath("/estoque/[id]", "page")` ou revalidar a partir de um script solto: isso regrava todas as fichas e custa deploy de cache. O helper tem de ser `revalidatePublicStock()` depois do `delete`, ou o delete tem de passar pela action que já revalida.

**Não fazer.** Não encurtar o TTL de produção para “o teste ver o insert”. Não ligar `fullyParallel` antes desse isolamento.

**Esboço.** No `finally` dos specs que publicam pela action (quando #535 e #536 saírem desses arquivos), depois do `deleteMany`:

```ts
// Só o servidor de E2E, banco local. Não é rota pública nova sem a trava.
await page.request.post("/api/e2e/revalidar-estoque", {
  data: { ids: vehicleIds },
  headers: { Origin: baseURL! },
});
```

A rota, atrás de `E2E_TEST=1` e do mesmo allowlist de host do `playwright.config.ts`, chama `revalidatePublicStock` por id já apagado (a função tolera id ausente: não acha o slug e mesmo assim expira a tag e `/estoque`). Sem essa rota, o `finally` pode repetir a action de exclusão do admin em vez de apagar só no Prisma. Prefiro a action já existente a uma rota nova, se ela já revalidar.

### P0. Trocar sono e `networkidle` por sinal da tela, nos specs da ficha e da busca

**Ganho.** `galeria-rapida`, o scroll de `ficha-itens` e o splash da home deixam de passar ou falhar conforme o relógio do runner.

**Risco.** Baixo. Não muda componente. `galeria-rapida` está livre dos PRs acima; `ficha-itens` e `home-barra-standalone` também, na conferência de 2026-12-02. `admin-comercial` é venda, não este tema: deixar para um PR de admin.

**No lugar do sono da galeria.** Segurar a resposta da foto com uma `Promise` que o teste solta depois de afirmar `aria-busy` ou a opacidade, como `uploadPhotos` já faz no wizard. Id do veículo: `randomUUID` com prefixo fixo, sem `Date.now()`.

**No lugar do splash.** Apagar as duas linhas de `waitForTimeout(2000)` e ficar com `await expect(page.locator(".brand-splash")).toHaveCount(0)`.

**No scroll do opcional.** `expect.poll` da diferença de `scrollY`, com teto de 2 px, em vez de 400 ms dos dois lados.

Fontes: [Best Practices](https://playwright.dev/docs/best-practices) (assert que espera, não `isVisible()` imediato) e a nota `DISCOURAGED` de `networkidle` em [page.waitForNavigation](https://playwright.dev/docs/api/class-page#page-wait-for-navigation). `waitForTimeout` está marcado discouraged em [page.waitForTimeout](https://playwright.dev/docs/api/class-page#page-wait-for-timeout).

### P1. Um spec canário, arquivo novo, sem reescrever os grandes

Nome sugerido: `e2e/fluxos-criticos.spec.ts`. Não editar `public-journeys.spec.ts`, `admin-leads-fluxo.spec.ts` nem `admin-veiculo-wizard.spec.ts` enquanto os PRs da tabela os ocuparem.

**Ganho.** Um arquivo diz se busca, ficha, WhatsApp, formulário, login e cadastro ainda fecham. A suíte antiga continua como detalhe.

**Risco.** Médio se o canário copiar o wizard inteiro nas quatro larguras: dobra tempo e volta a estourar 45 s. O canário deve ser curto e rodar a parte funcional uma vez no desktop e uma no `mobile-390`. 320 e 430 ficam com os specs de layout que já existem. Timeout explícito só no cadastro (`test.setTimeout(60_000)`), não no config global.

**Busca.** Abrir o chat, interceptar `POST /api/chat` e responder com `runChatTurn` cujo `generate` lança erro e cujo `stock` é o seed (`e2e/public-samples.json`), no mesmo padrão de `chat-ao-vivo.spec.ts`. Pergunta fechada: “Civic 2015”. Clicar o link do card (sem `force`) e cair na ficha do id do Civic.

**Ficha.** Preço `74.900` visível. Zero “Encontre seu próximo seminovo”. `#mesma-faixa` precede `[data-missing-model]` no DOM (`compareDocumentPosition` ou a ordem dos `boundingBox`). No slide visível, a imagem principal é `object-contain` e existe camada `data-photo-lqip` ou imagem com `filter` contendo `blur` cobrindo o quadro; no lightbox, fundo escuro é permitido. Fotos via `stubPageFotos`. Vendido do seed (`ce2esold000000000000000001`) sem preço e sem valor na mensagem do WhatsApp.

**WhatsApp.** O mesmo espião de `fbq` do spec de leads: `Lead` e `AddToCart` com o id do Civic. O `text` do `wa.me` contém modelo e preço e não contém placa, CPF, telefone de cliente, chassi ou RENAVAM. Não deixar o navegador abrir `wa.me`.

**Formulário.** Preencher nome, telefone e modelo com sentinelas únicas (`E2E-pedido-…`). Recibo visível. Lead `nao-encontrou` no banco. Nenhum argumento de `fbq` ou `gtag` contém a sentinela, o telefone ou o modelo. `content_name` pode ser “Não encontrou o modelo”. IP de teste no cabeçalho `X-Forwarded-For` da faixa `198.18.0.0/15`, como `pedido-compacto.spec.ts`, para não esbarrar no limite de 5 pedidos por hora.

**Login.** Só desktop. Conta criada no fixture, custo bcrypt 4, e-mail único. Senha errada mostra “Credenciais inválidas.”. Senha certa vai a `/admin`. Logout devolve 401 em rota de admin. Não repetir as oito falhas: isso já está no spec de leads e #589 mexe no 429.

**Cadastro.** Só desktop. Fotos locais, uma etapa inválida (sem foto o “Próximo” permanece na etapa 1), publicar, abrir a ficha pública, ver o preço, apagar pela action ou revalidar no `finally`. Não repetir legenda do Fastback, ZIP e opcionais: isso já está no spec longo.

### P1. Contrato “CI não chama modelo” na pergunta que hoje vai ao servidor

**Ganho.** A pergunta da Duster continua provando a ficha local, e uma mudança que passe a chamar Gemini/NVIDIA quebra o teste na hora, em vez de esperar a rede.

**Risco.** Médio se editarmos `public-journeys.spec.ts` agora (#587). Fazer no canário novo: a rota de chat do canário conta chamadas a `generate` e exige zero. O teste antigo permanece até o PR do cookie sair; aí o papel do aviso e o contrato do chat podem ir juntos, num PR só de teste.

### P2. Detector de flake, só depois do P0

`retries: 0` hoje faz o flake falhar de primeira. Isso é melhor do que retry que pinta de verde. A documentação de retry existe para reexecutar falha ([test retries](https://playwright.dev/docs/test-retries)); `failOnFlakyTests: !!process.env.CI` faz o build falhar mesmo se a segunda tentativa passar ([TestConfig](https://playwright.dev/docs/api/class-testconfig#test-config-fail-on-flaky-tests)).

**Ganho.** O relatório separa “falhou sempre” de “passou na segunda”.

**Risco.** Alto se ligar retry antes de isolar o cache: a segunda tentativa pode passar com o cache já quente e esconder o P0. Ligar os dois juntos, com `retries: 1` só no CI, e tratar flake como vermelho.

### P2. Reativar a carga infinita sem furar o ISR

**Ganho.** Volta a proteção de “ver mais” e da posição de rolagem, hoje em `fixme`.

**Risco.** Médio. Inserir 33 carros e pedir `/estoque` no servidor já aquecido contamina vitrine se o prefetch não for abortado. O comentário do spec já aponta a saída: gancho de revalidação de teste (o mesmo do P0) **ou** HTML fixture. Não recriar `?brand=` no site só para o teste. Não baixar foto real. Escopo de estoque, PR próprio, depois do P0.

### P3. Menu de opções no celular sem o `if` que passa calado

No canário mobile, o botão “Financiamento, troca ou vídeo” usa `await expect(trigger).toBeVisible()` e segue. Some o `if (isVisible())` que passa calado. Não é prioridade acima do cache.

## O que não vale a pena

- **Reescrever os cerca de sessenta specs ou trocar de ferramenta.** A base (banco local, stub de foto, quatro larguras, erro de hidratação, interceptação do WhatsApp) está certa. Trocar por Cypress, ou por suíte visual de screenshot do site inteiro, cria outra fonte de flake (fonte, animação, subpixel) sem cobrir regra de negócio melhor. O Playwright 1.57 já é a ferramenta do CI.

- **`retries: 2` para ficar verde.** Retry sem `failOnFlakyTests` transforma ordem de cache e sono em “passou”. A doc mostra o retry como repetição, não como correção da causa.

- **`fullyParallel: true` ou mais de um worker** enquanto o `next start` for único e o cache durar 1 h. O ganho de tempo perde para carro fantasma na listagem.

- **Subir o timeout global acima de 45 s** para o wizard caber. Alonga o shard de 60 minutos e adia o teste que realmente travou. Timeout maior só no teste de cadastro que ainda for longo.

- **Segundo wizard completo ou segundo teste das oito senhas** enquanto #535, #536 e #589 estiverem abertos. Duplica manutenção e briga com `Retry-After` e com o tempo constante de login que esses PRs introduzem.

- **Chat ao vivo no CI** (`CHAT_QA_LIVE=1`). Depende de chave, latência e texto do modelo. Pode mandar contexto de anúncio para um provedor. Placa, CPF, telefone, chassi e RENAVAM não entram em prompt de teste. O caminho local com `generate` que falha já cobre a seleção.

- **Serviço pago novo** (BrowserStack, dispositivo farm, outro runner de flake). O CI em `ubuntu-24.04` com Chromium e WebKit no shard 1 já é o ambiente combinado. iPhone físico continua fora, como `e2e/README.md` diz, e não se resolve com mais um SaaS neste PR.

- **Mudar a galeria para `object-cover` “porque o teste fica mais simples”.** O código explica o contain: foto fora de 4:3 cortava teto e chão. O teste deve afirmar contain + desfoque, não o contrário.

- **Voltar busca e filtros para `/estoque`** para ter um `searchbox` no e2e. A ausência do campo é comportamento atual, já afirmado. A busca crítica é o chat.

- **Mandar o texto do formulário ao pixel “para ver se chegou”.** A regra é o oposto. O teste espiona e exige ausência.

- **Gravar vídeo de toda execução.** O trace on-failure já basta. Vídeo sempre infla artefato e não acha a causa melhor do que o trace.

- **Apagar o `fixme` da carga infinita sem gancho de cache.** O teste voltaria vermelho ou, pior, verde contaminando a vitrine por 1 h.

- **Editar agora** `public-journeys.spec.ts`, `admin-leads-fluxo.spec.ts`, `admin-veiculo-wizard.spec.ts`, `lote-site.spec.ts`, `integracao-auditoria.spec.ts` ou `ficha-alinhamento.spec.ts`. Saída 2 do script de conflitos.

## Ordem sugerida quando for implementar

Um PR de teste por vez, draft, sem merge.

1. P0 nos `finally` que publicam, mais um teste que cria um carro, apaga, revalida e exige de novo três cards em `/estoque`.
2. P0 das esperas em `galeria-rapida.spec.ts`, `ficha-itens.spec.ts` e `home-barra-standalone.spec.ts`.
3. P1 `e2e/fluxos-criticos.spec.ts` e uma linha em `docs/TESTES.md`.
4. Só então retry 1 + `failOnFlakyTests` no CI.
5. Carga infinita em PR de estoque, com o gancho do passo 1.
6. Ajuste do diálogo de cookies em `public-journeys.spec.ts` junto do merge do #587, não antes.

Validação de cada PR de teste: `npm run test:e2e:one -- e2e/<arquivo>.spec.ts` com banco local e build, duas vezes seguidas no mesmo `next start` (a segunda pega cache quente). `npm test`, `npm run lint` e `tsc` se algum helper TypeScript entrar em `src/`. Sem `prisma db push` de produção, sem foto de `suagaragem.net` ou do Storage, sem label `preview` (não há mudança de tela).

## Fontes

- Playwright, Best Practices (locators, asserts que esperam, evitar assert manual com `isVisible`): https://playwright.dev/docs/best-practices
- Playwright, `page.waitForTimeout` (discouraged; teste que espera tempo é instável): https://playwright.dev/docs/api/class-page#page-wait-for-timeout
- Playwright, `waitUntil: "networkidle"` (discouraged; usar assert da tela): https://playwright.dev/docs/api/class-page#page-wait-for-navigation
- Playwright, retries: https://playwright.dev/docs/test-retries
- Playwright, `failOnFlakyTests`: https://playwright.dev/docs/api/class-testconfig#test-config-fail-on-flaky-tests
- Playwright 1.57 no repositório; WebKit ausente no Ubuntu 26.04, anotado em `.github/workflows/ci.yml` e `e2e/README.md`
- Next.js, cache de dados e de rota com `revalidate` longo (o TTL de 3600 s deste site está em `src/lib/vehicles.ts` e em `AGENTS.md`): https://nextjs.org/docs/app/building-your-application/caching
- Regra interna de invalidação: `revalidatePublicStock()` em `src/lib/public-stock-revalidate.ts`. Nunca `revalidatePath("/estoque/[id]", "page")`.
- Comentário de contaminação já escrito em `e2e/estoque-carga-infinita.spec.ts` (prefetch de `/guia` e `/seminovos`, cache de 3600 s).
