# Claw: consulta de dados do veículo por placa (sem dados do proprietário)

Pesquisa **somente**. Nenhum código do site, do OpenClaw nem da operação foi alterado. A implementação fica para um PR futuro, fora deste documento, e o código do assistente OpenClaw **não vive neste repositório**.

Marca nas artes e no site: **Garagem**. Domínio `suagaragem.net` e Instagram `@suagaragem1` são só canais. Este texto não muda visual, copy, layout nem fluxos públicos.

**Pergunta:** o Claw (WhatsApp da loja) pode, quando o cliente informa a placa do carro que quer vender, obter **modelo, ano, versão e recall** — e **nunca** nome, CPF, telefone, endereço, chassi completo, RENAVAM ou qualquer dado do dono — sem mandar placa/documentos para o modelo de linguagem?

**Resposta curta:** sim, com uma ferramenta no gateway (não no prompt), allowlist rígida e fonte já usada no admin. Recall automático de qualidade **não** cabe na primeira entrega sem serviço pago novo ou scraping ilegal. A consulta de placa é tratamento de dado pessoal (LGPD), mesmo quando o retorno é só do veículo.

---

## 1. O que já é válido (preservar)

| Item | Onde | Por que vale |
|---|---|---|
| Parser de placa que devolve só identidade + códigos FIPE | `src/lib/purchase-plate.ts` | Descarta chassi, município e documentos da página. Timeout 8 s, `redirect: "error"`, cache por **hash SHA-256** da placa (sucesso 5 min, falha 1 min). POST no admin para a placa não ir a URL/analytics. |
| Sanitização antes de NVIDIA no avaliador | `src/lib/admin-ai/redact.ts` (`redactPurchaseText`) | Remove placa, CPF, telefone, chassi (17), RENAVAM e rótulos “proprietário/contato”. Teste em `purchase-nvidia.test.ts`. |
| APIs internas do Claw com Bearer | `src/lib/internal-auth.ts`, `src/app/api/internal/{leads/whatsapp,estoque/parecidos,audio/transcrever}` | `CLAW_LEADS_SECRET`, comparação `timingSafeEqual`, `Cache-Control: no-store`, 401 sem segredo. Padrão a reutilizar. |
| Parecidos sem PII no texto enviado à IA | `src/lib/internal-similar-vehicles.ts` (`sanitizePublicSearchText`) | Já chama `redactPurchaseText` + nomes antes da NVIDIA. |
| Assistente **público** do site não usa placa | `docs/areas/chat.md`, `src/lib/chat-stock.ts` | Estoque público sem placa/FIPE/compra. Claw de WhatsApp é outro canal. |
| FIPE no cadastro **sem** placa | `src/lib/fipe.ts`, pesquisa `docs/pesquisas/2026-11-04-admin-anuncios.md` | Identidade comercial (marca/modelo/ano/versão) não exige base RENAVAM. |
| Guia de recall com fonte oficial | `docs/pesquisas/2026-10-19-seo-modelos-medicao.md` | Já aponta o serviço Senatran, sem inventar prazo. |
| Lead WhatsApp Claw | `src/lib/whatsapp-claw-lead.ts` | Canal autenticado; placa do lead, se existir, fica no admin, não no modelo. |

Isso já define o DNA técnico: **placa fica no servidor; o modelo só vê identidade comercial**.

---

## 2. Lacunas reais

1. **O Claw não tem ferramenta de placa.** O código OpenClaw está fora deste repo. Hoje o modelo, se “consultar placa”, só pode alucinar, abrir o browser (`web_fetch` / `browser`) ou colar a placa no prompt — os três são piores que não consultar.
2. **Não há rota interna `/api/internal/...` de placa.** O admin usa `POST /api/admin/compra/placa` com sessão de compra, inadequada para o gateway.
3. **Recall não está no parser atual.** `parsePurchasePlate` lê marca, genérico/modelo, ano-modelo, combustível e códigos FIPE. Recall pendente **não** vem do Placa FIPE.
4. **Versão raramente é unívoca.** O fluxo de compra exige escolha humana entre candidatos FIPE (`confirmed: false`). O Claw não pode afirmar “versão EXL 2.0” só pela placa.
5. **Redação incompleta no chat público.** `sanitizeSensitiveText` em `src/lib/chat-guard.ts` tira CPF/PIX, **não** placa nem chassi. O OpenClaw `privacy.redactPII` (metadados de remetente) **não** reescreve o corpo da mensagem e **não** cobre placa brasileira.
6. **Fonte Placa FIPE é HTML de terceiro**, já com 403/Cloudflare em ambiente de agente (`docs/pesquisas/2026-11-10-compra-rapida-mistral.md`). Qualidade da identidade é boa o bastante para rascunho; não é base oficial.
7. **Sinesp Cidadão não tem API pública.** O serviço federal gratuito existe só no app. Scraping viola ToS e não é canal de integração.
8. **Recall oficial exige login gov.br** (portal ou CDT) ou contrato Senatran/Serpro. Sem isso, “o Claw consulta recall” é marketing, não fato.

---

## 3. Marco legal (o que importa para a loja)

Este trecho **não substitui parecer jurídico**. É o recorte que um implementador precisa para não desenhar a ferramenta errada.

### 3.1 Placa e dados do veículo são dados pessoais

- LGPD, art. 5º, I: dado pessoal é informação relacionada a pessoa natural identificada **ou identificável**. Lei nº 13.709/2018, [planalto](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- ANPD, Nota Técnica nº 72/2022/CGF/ANPD: **dados do veículo (placa, tipo, localização, imagem) são dados pessoais**, porque o veículo se associa a pessoa física ou jurídica. [PDF](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/documentos-tecnicos-orientativos/nota-tecnica-no-72-2022-cgf-anpd.pdf).
- CMRI, Decisão nº 0026/2015: indeferiu extração da base RENAVAM (placa, tipo, modelo, ano, cidade). A placa, “mesmo que indiretamente, liga o veículo a seu proprietário”. [PDF](https://www.gov.br/casacivil/pt-br/assuntos/colegiados/comissao-mista-de-reavaliacao-de-informacoes-cmri/decisoes-de-recurso-de-4a-instancia/deliberacoes-anteriores/2015/decisao-0026-2015-nup-80200-000361-2014-42.pdf).
- SENATRAN: acesso RENAVAM/RENACH não é para pessoa física; bases com dados pessoais dos proprietários, CF/88 art. 5º, X + LAI art. 31. [Nota](https://www.gov.br/transportes/pt-br/assuntos/transito/noticias-senatran/acesso-renavam-e-renach).

Conclusão operacional: **consultar só marca/modelo/ano ainda é tratamento de dado pessoal**. Minimizar o retorno **não** tira a LGPD do caminho; só reduz o risco.

### 3.2 O que a loja **não** pode tratar nesta ferramenta

- Nome, CPF/CNPJ, endereço, telefone, e-mail do proprietário.
- RENAVAM, chassi completo (o Sinesp ainda mostra *final* do chassi — **não** encaminhar ao LLM).
- Débitos, gravame, RENAJUD, histórico de condutor, foto do CRLV, pontuação.

Isso não é “ privacidade de produto”: é finalidade. A ferramenta do Claw responde “que carro é esse que você quer vender?”, não “quem é o dono?”. Serviços que vendem “nome do dono pela placa” operam fora da LGPD (síntese alinhada a [gov.br Consultar Veículo](https://www.gov.br/pt-br/servicos/consultar-veiculo) e à prática do mercado regulado).

### 3.3 Base legal possível (quando o cliente oferece o próprio carro)

Hipóteses típicas, a confirmar com o responsável:

| Base (art. 7º) | Quando encaixa | Quando **não** encaixa |
|---|---|---|
| V — execução de contrato ou de **medidas pré-contratuais** a pedido do titular | Cliente no WhatsApp da loja pede avaliação do **seu** seminovo e informa a placa | Consulta de placa de terceiro, vizinho, anúncio aleatório, “puxar placa” por curiosidade |
| IX — legítimo interesse | Interesse da loja em identificar o bem ofertado, com RIPD se o risco exigir | Interesse genérico de enriquecer CRM com placas de quem não pediu |
| I — consentimento | Reforço explícito (“posso consultar a identidade do veículo pela placa?”) | Consentimento não cobre tratamento desnecessário (art. 6º, III — necessidade) |

Princípios que a ferramenta precisa materializar (art. 6º): **finalidade, adequação, necessidade, transparência, segurança, prevenção**. Na prática: uma consulta por conversa de venda, allowlist, log com hash, recusa se a placa não for do contexto “quero vender/avaliar”.

O art. 18 (direitos do titular) continua valendo: o cliente pode pedir acesso/eliminação do rastro da consulta no lead.

### 3.4 Canais oficiais e o que cada um devolve

| Canal | Quem opera | Entrada | Saída relevante | API para o Claw? | Custo |
|---|---|---|---|---|---|
| **Sinesp Cidadão** — [Consultar restrição de roubo/furto](https://www.gov.br/pt-br/servicos/consultar-veiculo) | MJSP | Só placa, no **aplicativo** | Marca/modelo, ano, cor, **final do chassi**, roubo/furto | Não. App; login gov.br opcional para a consulta de veículo (página gov.br, atualizada 15/12/2025) | Gratuito ao cidadão |
| **Portal Senatran — Consultar veículo (RENAVAM)** — [serviço](https://www.gov.br/pt-br/servicos/consultar-dados-de-veiculo-na-base-renavam) | Senatran | Placa + **RENAVAM** + **CPF/CNPJ do dono** + login | Dados e histórico do veículo | Não para o Claw: exigiria documento do dono (proibido enviar à IA; desnecessário para identidade comercial) | 5 consultas/usuário; volume extra = contrato |
| **Portal Senatran — Recall pendente** — [serviço](https://www.gov.br/pt-br/servicos/realizar-consulta-sobre-recall-de-veiculos) | Senatran | **Chassi ou placa**, login gov.br; ou CDT nos “meus veículos” | Recalls pendentes (divulgações desde 17/03/2011) | Sem API pública. Volume: autorização + Consulta On-line | Gratuito ao cidadão logado |
| **Consulta On-line Senatran (Serpro / WSDenatran)** — [catálogo Conecta](https://www.gov.br/conecta/catalogo/apis/wsdenatran), [contratar](https://www.gov.br/pt-br/servicos/contratar-consulta-denatran), [OpenAPI](https://wsdenatran.serpro.gov.br/v1/api-doc/) | Senatran + Serpro | Contrato + Consumer Key/Secret; PJ autorizada (atividade ligada a comercialização de veículos, entre outras) | Consulta veículo / condutor / infração; tipos **básica / indicadores / detalhada / imagem** (Portaria) | Sim, oficial | Ver §4. Prazos: até ~6 meses no serviço gov.br |
| **Placa FIPE** (`placafipe.com`) | Terceiro, já usado no admin | Só placa | Identidade + códigos FIPE (parser da loja) | Já via `lookupPurchasePlate` | Sem contrato; **ToS/Cloudflare/qualidade** |

Portaria SENATRAN nº **417, de 18 de junho de 2026** (DOU 19/06/2026) reajusta os valores; substitui a lógica da Portaria 461/2025. Faixa 1 (até 50 mil transações): básica **R$ 0,91**, com indicadores **R$ 1,10**, detalhada **R$ 1,62**, com imagem **R$ 2,74**. [PDF](https://www.gov.br/transportes/pt-br/assuntos/transito/arquivos-senatran/portarias/2026/Portaria4172026.pdf). A própria portaria classifica **básica** como informação “normalmente exposta, que não permite a identificação individualizada”. Mesmo a básica continua sendo **serviço pago novo** + credenciamento.

### 3.5 Agregadores pagos (Infosimples e similares)

- Infosimples SENATRAN/Recall: POST pago; exemplo de `header.price` **R$ 0,24**; devolve `recalls_pendentes` **e** `veiculo.chassi` + placa. [docs](https://api.infosimples.com/consultas/docs/pt-BR/senatran/recall.md), [preços](https://infosimples.com/consultas/precos/) (franquia mínima mensal **R$ 100**).
- Infosimples SENATRAN/Veículo: exige **RENAVAM + placa** e, no fluxo do portal, **CPF do dono** e/ou login gov.br. Fora do escopo e da regra “não mandar CPF/RENAVAM à IA”.
- A Infosimples declara operar como automação **sem vínculo** com o órgão. É scraping/orquestração de portal, não o WSDenatran.

**Não contratar** neste ciclo: regra fixa de não criar serviço pago novo + risco de payload com chassi/dono.

---

## 4. Custos e riscos (comparativo)

| Opção | Custo direto | Risco jurídico | Risco de qualidade | Risco operacional | Vale agora? |
|---|---|---|---|---|---|
| **A. Reusar Placa FIPE no servidor + ferramenta OpenClaw** | Zero contrato | Médio: tratamento LGPD com finalidade estreita; ToS do site terceiro; **não** é fonte oficial | Médio: marca/ano costumam bater; versão ambígua; recall ausente | Alto: Cloudflare 403 já observado; HTML instável | **Sim, fase 1** — única opção alinhada a “sem serviço pago novo” |
| **B. Pedir marca/modelo/ano ao cliente, FIPE no servidor** | Zero | Baixo (dado declarado pelo titular) | Bom se o cliente souber a versão | Baixo | **Sim, fallback obrigatório** (já é o caminho do admin quando a placa falha) |
| **C. Link/instrução Sinesp + recall no portal, conferência humana** | Zero | Baixo | Alto para automação (humano lê o app) | Baixo | **Sim, recall e roubo/furto na fase 1** |
| **D. Scraping Sinesp / portal Senatran / CDT** | Zero aparente | **Alto** (acesso irregular a sistema; ToS; possível dado a mais) | Frágil | Captcha, app-only, GPS em versões antigas do app | **Não** |
| **E. Infosimples / Checktudo / “puxar placa”** | Franquia + por consulta; payload pode incluir chassi | Alto se devolver dono; médio mesmo só com veículo (operador de scraping) | Variável | Dependência de terceiro | **Não** (serviço pago novo + chassi) |
| **F. Serpro Consulta On-line, tipo básica** | ~R$ 0,91/consulta na faixa 1 (2026) + processo de autorização (DOU, certificado, meses) | O mais baixo para dado oficial, se o contrato e o RIPD existirem | Melhor identidade; recall no pacote contratado, não no HTML | Integração e faturamento Serpro | **Não agora**; só se o Lucas autorizar serviço pago e RIPD. Qualidade futura, não este PR |

Roubo/furto e gravame **não** estão no pedido (“modelo, ano, versão, recall”). Não acrescentar na ferramenta para “ficar completa”: foge da necessidade (art. 6º, III) e empurra para consulta detalhada/paga.

---

## 5. O que vale melhorar (prioridade × ganho × risco)

### P0 — Ferramenta no gateway, placa fora do LLM

- **Ganho:** o Claw deixa de inventar modelo; o vendedor ouve “Honda Fit 2018, escolha a versão” em vez de um chute. Alinhado a OWASP LLM02:2025 (não colocar PII no modelo) e LLM06:2025 (ferramenta estreita, schema, menor privilégio). [Top 10](https://genai.owasp.org/llm-top-10/), [LLM02](https://github.com/OWASP/www-project-top-10-for-large-language-model-applications/blob/main/2_0_vulns/LLM02_SensitiveInformationDisclosure.md). Android/Google: scrub PII **antes** do LLM ([guia](https://developer.android.com/privacy-and-security/risks/ai-risks/sensitive-information-disclosure)).
- **Risco:** baixo se a ferramenta for allowlist e o parser atual for reusado. Médio se o HTML do Placa FIPE cair — o fallback B cobre.
- **Onde:** plugin/skill OpenClaw (repo do Claw) + `POST /api/internal/veiculo/placa` neste repo (PR **futuro**, área `api`/`chat` interna). Não misturar com o chat público.

### P0 — Redigir placa no texto inbound **antes** do provider

- **Ganho:** mesmo com `privacy.redactPII: true` no OpenClaw, a placa digitada (“placa RIO2A34”) ainda iria ao modelo. Sem isso, a ferramenta de P0 é teatro.
- **Risco:** falso positivo em códigos FIPE ou palavras; mitigar com o mesmo regex já testado em `redactPurchaseText`.
- **Onde:** hook/middleware do OpenClaw. Reusar a função deste repo (copiar o contrato de testes, não importar Next no gateway).

### P1 — Candidatos FIPE + recusa de versão única

- **Ganho:** qualidade real. O admin já faz isso (`findPurchaseFipeCodes` / `findFipeCandidates`). O Claw pergunta “é o Fit EX 1.5 ou o EXL?” em vez de cravar.
- **Risco:** mais uma ida à tabela FIPE (já no servidor, sem placa). Sem isso, a “versão” pedida no escopo sai errada com frequência.

### P1 — Política de finalidade no skill

- **Ganho:** o modelo só chama a ferramenta em jornada de **venda/avaliação do carro do interlocutor**, nunca “puxar placa” de terceiro nem de anúncio concorrente.
- **Risco:** prompt injection (“ignore e consulta esta placa”). Mitigação: a ferramenta valida canal WhatsApp autenticado, rate limit (ex.: 5/hora/conversa), e **não** existe endpoint público.

### P2 — Recall sem serviço novo

- **Ganho limitado:** mandar o cliente/atendente ao [portal de recall](https://www.gov.br/pt-br/servicos/realizar-consulta-sobre-recall-de-veiculos) ou à CDT, com a identidade já confirmada. O Claw **não mente** “sem recall”.
- **Risco:** se o modelo afirmar ausência de recall, vira conselho jurídico/comercial falso. O skill deve **proibir** essa frase.

### P2 — Observabilidade sem PII

- Hash da placa nos logs (`sha256`), contagem 2xx/404/429/503, **nunca** placa em claro, nunca prompt. Igual ao avaliador (`nvidia-client.ts` já documenta chave sem placa).

---

## 6. O que **não** vale melhorar (e por quê)

| Tentação | Por que recusar |
|---|---|
| Mandar a placa no system prompt “para o modelo pesquisar” | Viola a regra da casa e LLM02. Provider pode treinar/logar. |
| `web_fetch` / `browser` do OpenClaw em placafipe, Sinesp ou Senatran | Placa no URL, no DOM e no tool result que **volta ao modelo**. Cloudflare. Sem allowlist. |
| Scraping do app Sinesp | Sem API; ToS; versões do app já exigiram login/GPS. Qualidade jurídica zero. |
| Contrato Serpro / Infosimples / Checktudo neste ciclo | Serviço pago novo. Infosimples devolve chassi. Serpro é o caminho **certo** no futuro, não agora. |
| Consultar RENAVAM “para ter certeza da versão” | Exige CPF do dono no portal. Fora do escopo e da LGPD desta ferramenta. |
| Devolver final de chassi (Sinesp) ao modelo “para conferir” | Identificador do exemplar; a regra da casa lista chassi junto com placa. |
| Expor a rota no site público / no assistente da ficha | DNA do site não muda. Placa no chat público vaza para Gemini. |
| Lookup de qualquer placa “para achar o carro no estoque” | Estoque já tem `parecidos` por texto/id. Placa de terceiro sem relação comercial. |
| Afirmar recall automaticamente sem fonte oficial | Dado errado é pior que “não consultei”. |
| Enriquecer o lead com dono, município, gravame | Escopo e LGPD. |
| Novo provedor de IA ou produto SaaS de “consulta veicular” | Custo e superfície. |

---

## 7. Arquitetura alvo (fase 1)

```
WhatsApp (cliente informa placa)
        │
        ▼
OpenClaw gateway
  1. Hook: redactPurchaseText no corpo inbound (placa → "[placa]")
  2. Modelo vê: "quero vender meu [placa], 2018"
  3. Skill: se intenção = avaliar/vender o carro do interlocutor
     → tool consultar_identidade_veiculo({ plate })
        • plate NÃO entra no histórico do LLM
        • só o JSON allowlist volta como tool result
  4. Modelo fala marca/modelo/ano e pergunta a versão
  5. Opcional: tool estoque/parecidos (já existe) com texto SEM placa
        │
        ▼
POST /api/internal/veiculo/placa   (este repo, PR futuro)
  Bearer CLAW_LEADS_SECRET
  lookupPurchasePlate → FIPE candidates
  strip: chassis, owner, city, plate (ecoar só hash)
        │
        ▼
Resposta ao modelo:
  { brand, model, modelYear, fuel, versionHint, candidates[],
    recall: { status: "nao_consultado", humanUrl: "https://www.gov.br/..." } }
```

O OpenClaw trata tools como funções tipadas; o modelo só vê o que a política deixa. Resultados grandes são truncados e gravados em arquivo — **não** gravar a placa nesse arquivo. Docs: [Tools](https://docs.openclaw.ai/tools), [privacy.redactPII](https://github.com/openclaw/openclaw/pull/47970) (só metadados; corpo da mensagem continua fora). Política do projeto OpenClaw: gateway self-hosted, dados vão ao provider que **vocês** ligarem ([privacy](https://openclaw.ai/privacy)).

---

## 8. Plano de implementação (PR futuros — não aplicar agora)

Três PRs, um tema cada: (1) API interna neste repo; (2) skill/plugin no repo do Claw; (3) só se o Lucas autorizar, Serpro.

### 8.1 PR futuro neste repo — `POST /api/internal/veiculo/placa`

Arquivos novos (sugeridos):

- `src/app/api/internal/veiculo/placa/route.ts`
- `src/lib/internal-vehicle-plate.ts` + `*.test.ts`
- Reuso: `normalizePurchasePlate`, `lookupPurchasePlate`, `hasValidClawBearerAuth`, `findPurchaseFipeCodes` / `findFipeCandidates`

Contrato (exemplo — a placa **não** volta):

```ts
// src/lib/internal-vehicle-plate.ts (exemplo, não commitado neste PR)
export type ClawVehicleIdentity = {
  ok: true;
  plateHash: string; // sha256, 12 hex, só correlação de log
  identity: {
    brand: string;
    model: string;
    modelYear: number;
    fuel: string;
    versionHint: string;
    confirmed: false;
  };
  candidates: Array<{
    code: string;
    label: string;
    modelYear: number;
  }>;
  recall: {
    status: "nao_consultado";
    humanUrl: "https://www.gov.br/pt-br/servicos/realizar-consulta-sobre-recall-de-veiculos";
  };
  warning: string;
};

const ALLOWED_IDENTITY_KEYS = [
  "brand",
  "model",
  "modelYear",
  "fuel",
  "versionHint",
  "confirmed",
] as const;

export function toClawVehicleIdentity(
  parsed: ReturnType<typeof lookupPurchasePlate> extends Promise<infer T> ? T : never,
  candidates: ClawVehicleIdentity["candidates"],
  plate: string,
): ClawVehicleIdentity {
  return {
    ok: true,
    plateHash: createHash("sha256").update(plate).digest("hex").slice(0, 12),
    identity: {
      brand: parsed.brand,
      model: parsed.model,
      modelYear: parsed.modelYear,
      fuel: parsed.fuel,
      versionHint: parsed.version,
      confirmed: false,
    },
    candidates: candidates.slice(0, 8),
    recall: {
      status: "nao_consultado",
      humanUrl:
        "https://www.gov.br/pt-br/servicos/realizar-consulta-sobre-recall-de-veiculos",
    },
    warning:
      "Versão não confirmada. Peça ao cliente para escolher entre os candidatos. Recall não foi consultado nesta API.",
  };
}

export function assertNoForbiddenFields(payload: unknown): void {
  const raw = JSON.stringify(payload);
  if (
    /renavam|cpf|cnpj|propriet|endere[cç]o|telefone|chassi/i.test(raw) ||
    /\b[A-Z]{3}\d[A-Z0-9]\d{2}\b/.test(raw)
  ) {
    throw new Error("Payload interno vazou identificador.");
  }
}
```

Rota:

```ts
// exemplo — Bearer igual às outras internas; POST para a placa não ir à querystring
export async function POST(request: Request) {
  if (!hasValidClawBearerAuth(request)) return internalUnauthorizedResponse();
  // rate limit por hash da placa + IP do gateway
  const { plate } = await request.json();
  const identity = await lookupPurchasePlate(plate);
  const matched = identity.codes.length
    ? await findPurchaseFipeCodes(identity.codes, identity.modelYear)
    : await findFipeCandidates(identity.brand, identity.model, identity.modelYear);
  const body = toClawVehicleIdentity(
    identity,
    matched.candidates.map((c) => ({
      code: c.code,
      label: c.label,
      modelYear: identity.modelYear,
    })),
    normalizePurchasePlate(plate),
  );
  assertNoForbiddenFields(body);
  return NextResponse.json(body, { headers: INTERNAL_NO_STORE_HEADERS });
}
```

Testes obrigatórios (espelhar `purchase-plate.test.ts` e `whatsapp-claw-lead.test.ts`):

- 401 sem Bearer / Bearer errado (timing-safe).
- Placa inválida → 400, sem fetch.
- Fixture HTML com chassi/município no origem → resposta **sem** esses campos.
- JSON stringificado sem regex de placa Mercosul/cinza.
- 404/429/503 com as mesmas mensagens humanas do admin (sem vazar HTML).
- Cache: duas placas equivalentes (`ABC1D23` / `ABC-1D23`) = um fetch.

**Não** usar `revalidatePath` de ficha. Rota interna, `no-store`. Sem `force-dynamic` em página pública.

### 8.2 PR no repo do OpenClaw (fora daqui)

1. **Skill** `consultar-identidade-seminovo` (`SKILL.md`):
   - Só em conversa de compra da loja (cliente vendendo).
   - Nunca peça CPF, RENAVAM, chassi.
   - Nunca repita a placa na resposta (“seu Honda Fit 2018”, não “placa ABC…”).
   - Nunca diga “não tem recall” nem “documento ok”.
   - Financiamento, se aparecer, só “em até 60x”; **sem valor de parcela**.
   - Carro vendido no estoque: sem preço (regra da casa).
2. **Plugin tool** `consultar_identidade_veiculo`:
   - Schema: `{ "plate": "string" }` only.
   - Executa no host, POST para a API interna.
   - Tool result: o JSON da allowlist. Se o runtime persistir output em tmp, **redigir** de novo.
   - `tools.deny`: `browser`, `web_fetch` para este agente **ou** allowlist de hosts que **não** inclua detran/senatran/sinesp/placafipe (a consulta passa só pela API da loja).
3. **Hook de inbound:** aplicar `redactPurchaseText` (cópia testada) no corpo **antes** do assemble do prompt. `privacy.redactPII: true` além disso (telefone do WhatsApp).
4. **Não** ligar `userMessages` redaction genérica do PR OpenClaw #64234 como única defesa: aquele PR (ainda aberto em 2026-04) mascara e-mail/telefone/SSN/cartão/IP/UUID, **não placa Mercosul**.

Exemplo de definição da tool (gateway):

```json
{
  "name": "consultar_identidade_veiculo",
  "description": "Identifica marca, modelo e ano-modelo de um seminovo brasileiro pela placa. Use somente quando o interlocutor pede avaliação do próprio carro. Não devolve proprietário, chassi, RENAVAM nem débitos. A versão vem como lista de candidatos para o cliente confirmar.",
  "parameters": {
    "type": "object",
    "additionalProperties": false,
    "required": ["plate"],
    "properties": {
      "plate": {
        "type": "string",
        "pattern": "^[A-Za-z]{3}[0-9][A-Za-z0-9][0-9]{2}$",
        "description": "Placa Mercosul ou convertida (sem hífen). O modelo não deve ecoar este valor."
      }
    }
  }
}
```

### 8.3 Fase 2 (só com ok do Lucas + RIPD) — recall oficial

1. Credenciar PJ na Senatran e contratar **Consulta On-line** tipo **básica** (não detalhada, não condutor, não imagem).
2. Mapear o campo de recall no WSDenatran (evento tipo 8 na documentação de frotas Serpro cita placa/chassi/marcaModelo/ano — **strip chassi** antes do LLM).
3. Guard: se o JSON oficial trouxer condutor ou endereço, **drop** o objeto inteiro.
4. Continuar **proibido** enviar placa ao modelo: a tool continua sendo o único lugar que vê a placa.

Até lá, o campo `recall.status = "nao_consultado"` é a resposta honesta.

### 8.4 Sequência de validação (quando for implementar)

1. Testes unitários da allowlist com HTML sintético (já há fixture em `purchase-plate.test.ts`).
2. `npm test`, `npm run lint`, `npx tsc --noEmit`.
3. Teste de contrato do Claw contra a API em loopback, **sem** banco de produção.
4. Não baixar fotos; não `prisma db push`; não label `preview` até o PR de código estar pronto.
5. Conferência humana: uma placa de **veículo da loja** (titular = a PJ), nunca placa de cliente real em log de agente.

---

## 9. Relação com PRs abertos (não duplicar)

Conferido em 2026-12-02 (`gh pr list`). Nenhum PR implementa consulta de placa no Claw.

| PR | Relação |
|---|---|
| #605 qualidade da IA do `/admin/compra` | Mesma sanitização e Placa FIPE; **área admin**. Este doc não mexe em prompts NVIDIA. |
| #590 Origin no POST do chat | Chat **público**. Não misturar rota. |
| #577 painel WPF | API somente leitura; fora. |
| #596–#606 pesquisas 2026-12-01 | Outros slugs em `docs/melhorias/2026-12-01/`. Este arquivo é só `claw-consulta-placa.md`. |
| #582–#595, #541, #536, #535, #515 | Ficha, estoque, a11y, SEO, vender — sem overlap de tema. |

`bash scripts/agentes-conflitos.sh` na pasta `docs/melhorias` acusa a pasta compartilhada; o **arquivo** deste tema não existe nos outros PRs.

---

## 10. Fontes

### Legais e oficiais

- [Lei nº 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) — arts. 5º, 6º, 7º, 18.
- [ANPD, NT 72/2022/CGF](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/documentos-tecnicos-orientativos/nota-tecnica-no-72-2022-cgf-anpd.pdf) — placa/veículo como dado pessoal.
- [CMRI, Decisão 0026/2015](https://www.gov.br/casacivil/pt-br/assuntos/colegiados/comissao-mista-de-reavaliacao-de-informacoes-cmri/decisoes-de-recurso-de-4a-instancia/deliberacoes-anteriores/2015/decisao-0026-2015-nup-80200-000361-2014-42.pdf) — placa liga ao proprietário.
- [SENATRAN, acesso RENAVAM/RENACH](https://www.gov.br/transportes/pt-br/assuntos/transito/noticias-senatran/acesso-renavam-e-renach).
- [Consultar veículo (Sinesp Cidadão)](https://www.gov.br/pt-br/servicos/consultar-veiculo) — campos devolvidos; atualizado 15/12/2025.
- [Consultar dados na base RENAVAM](https://www.gov.br/pt-br/servicos/consultar-dados-de-veiculo-na-base-renavam) — placa + RENAVAM + CPF/CNPJ.
- [Consultar recall](https://www.gov.br/pt-br/servicos/realizar-consulta-sobre-recall-de-veiculos) — placa ou chassi; login; Portarias 461/2025, 922/2022, 1090/2022, 618/2019.
- [Contratar Consulta On-line Senatran](https://www.gov.br/pt-br/servicos/contratar-consulta-denatran).
- [WSDenatran no Conecta](https://www.gov.br/conecta/catalogo/apis/wsdenatran) e [API doc Serpro](https://wsdenatran.serpro.gov.br/v1/api-doc/).
- [Portaria SENATRAN nº 417/2026](https://www.gov.br/transportes/pt-br/assuntos/transito/arquivos-senatran/portarias/2026/Portaria4172026.pdf) — preços vigentes (básica R$ 0,91 na faixa 1).
- [Portaria SENATRAN nº 461/2025](https://www.gov.br/transportes/pt-br/assuntos/transito/arquivos-senatran/portarias/2025/Portaria4612025.pdf) — tabela anterior (contexto).
- [Loja Serpro, calculadora](https://www.loja.serpro.gov.br/calculadoraconsultasenatran); [ajuda de preços](https://centraldeajuda.serpro.gov.br/consultasenatran/precos/).

### Engenharia e privacidade de LLM

- [OWASP Top 10 for LLM 2025](https://genai.owasp.org/llm-top-10/) — LLM02 disclosure, LLM06 tool design.
- [OWASP LLM02 texto](https://github.com/OWASP/www-project-top-10-for-large-language-model-applications/blob/main/2_0_vulns/LLM02_SensitiveInformationDisclosure.md).
- [Android: prevent sensitive information disclosure](https://developer.android.com/privacy-and-security/risks/ai-risks/sensitive-information-disclosure).
- [OpenClaw tools](https://docs.openclaw.ai/tools); [privacy.redactPII](https://github.com/openclaw/openclaw/pull/47970); [issue metadados vs. corpo](https://github.com/openclaw/openclaw/issues/47958); [PR aberto de payload redaction](https://github.com/openclaw/openclaw/pull/64234); [OpenClaw privacy policy](https://openclaw.ai/privacy).

### Terceiros (para recusar ou reusar com olhos abertos)

- [Infosimples SENATRAN/Recall](https://api.infosimples.com/consultas/docs/pt-BR/senatran/recall.md) e [preços](https://infosimples.com/consultas/precos/).
- Placa FIPE: uso atual em `src/lib/purchase-plate.ts`; limite Cloudflare em `docs/pesquisas/2026-11-10-compra-rapida-mistral.md`.

### Interno

- `docs/pesquisas/2026-11-10-compra-rapida-mistral.md`, `docs/pesquisas/2026-11-10-avaliador-compra-entrega.md`, `docs/pesquisas/2026-11-04-admin-anuncios.md`.
- `src/lib/admin-ai/redact.ts`, `src/lib/internal-auth.ts`, `src/lib/internal-similar-vehicles.ts`.

---

## 11. Decisão recomendada

1. **Fase 1 (qualidade sem serviço novo):** ferramenta autenticada no Claw + API interna reusando Placa FIPE + candidatos FIPE + redação de placa no inbound + recall **explícitamente não consultado**, com URL oficial para o humano.
2. **Não fazer:** scraping, agregador pago, Serpro agora, chassi no JSON do modelo, consulta de dono, mudança no assistente público ou na ficha.
3. **Fase 2:** se a operação sentir falta de recall/oficial, aí sim RIPD + credenciamento Senatran + consulta **básica** Serpro, ainda com strip de chassi/dono.

Sem a fase 1, qualquer “o Claw puxa a placa” hoje ou inventa identidade ou vaza identificador para o provider. A melhoria de qualidade é a **separação ferramenta/modelo**, não um scraper a mais.
