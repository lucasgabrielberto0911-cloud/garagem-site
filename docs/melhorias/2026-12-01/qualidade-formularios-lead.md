# Qualidade dos formulários de lead (pesquisa)

**Data:** 2026-12-01 (entrega 2026-12-02)  
**Escopo desta entrega:** só pesquisa. Nenhum arquivo de código do site foi alterado. Visual, textos, layout e fluxos permanecem como estão.  
**Marca nas artes:** Garagem. Domínio: suagaragem.net.  
**Área:** leads / site institucional (`/pedido`, ficha, `/vender`, `/troca`, CTA “Avisar quando chegar”).  
**PRs abertos a não duplicar:** #593 (texto de formulário fora do pixel), #541 (`SellForm` / `/vender`), #584 (`WantedVehicleCta`). Também conferidos #577 e #582–#595.

## Resumo

Os formulários públicos de lead **já estão acima da média de revenda**: há rótulo associado, `autocomplete` nos dados da pessoa, `inputMode` no telefone e no dinheiro, validação própria (`noValidate`), erro em texto, foco no primeiro campo inválido, recibo de sucesso anunciado, honeypot, consentimento LGPD e evento de Lead **sem o texto digitado**.

A lacuna real não é “falta de formulário”. É inconsistência **entre** os três fluxos (pedido, vender, avise-me) e alguns pontos de WCAG 2.2 que ainda se resolvem **sem mudar o DNA** (atributos HTML, associação de dica já existente, teclado móvel). Qualquer resumo de erro estilo GOV.UK, dica extra visível, troca de copy ou unificação visual **não vale agora**: muda o padrão do site.

Não implementar até o Lucas autorizar código. Quando autorizar, um PR por tema, **só atributos e comportamento invisível**, sem novo serviço pago e sem mandar texto/PII para Meta, GA4 ou IA.

---

## Mapa dos formulários (o que existe hoje)

| Superfície | Arquivo | Grava lead? | Pixel / GA4 | Ocupação |
|---|---|---|---|---|
| Pedido “Não encontrou o modelo?” (ficha + `/pedido`) | `src/components/site/MissingModelForm.tsx` + `src/lib/wanted-lead.ts` | Sim (`nao-encontrou`) | `trackLead({ content_ids: [], content_name: "Não encontrou o modelo" })` — **sem** `search_string` | Livre |
| Avise-me (WhatsApp / atalho para `/pedido`) | `src/components/site/WantedVehicleCta.tsx` | Não (abre WhatsApp ou `/pedido`) | `SiteLeadHit` + `trackWhatsAppClick("avise-me")`. O CTA ainda passa `searchString`; o PR **#593** corta o envio ao pixel | **#584** no arquivo |
| Vender / avaliação | `src/components/site/SellForm.tsx` | Sim (`vender`) | `trackLead` com `content_name: "Vender/Trocar"` | **#541** no arquivo |
| Troca (wizard → WhatsApp) | `src/components/site/TradeForm.tsx` | Não (não grava no banco) | `trackTradeWhatsAppClick()` só com `label: "troca"` | Livre |
| Chat | `src/components/site/SiteChat.tsx` + `src/lib/chat-lead.ts` | Sim, via ferramenta | eventos de chat **sem texto** | Não é formulário HTML clássico |

Campos públicos do pedido compacto (contrato de e2e `e2e/pedido-compacto.spec.ts`): `phone`, `name`, `model`, `priceMax` + checkbox `consent`. Não remover, não reordenar, não acrescentar e-mail/ano/km na UI.

---

## O que já está bom e é válido

### Pedido (`MissingModelForm`)

- Rótulo visível com `htmlFor` / `id` estável (`pedido-telefone`, etc.).
- `type="tel"` + `inputMode="tel"` + `autoComplete="tel"` no WhatsApp; `autoComplete="name"` no nome; modelo com `autoComplete="off"` (não é dado da pessoa — alinhado a WCAG 1.3.5).
- `aria-invalid` e `aria-describedby` só quando há erro; `noValidate` + `onInvalid` evita o balão nativo do browser.
- Validação no cliente e no servidor (`parseWantedLeadForm`): telefone BR, nome ≥ 3, modelo ≥ 2, teto opcional, consentimento obrigatório (LGPD art. 7º, I).
- Foco no primeiro campo inválido após o submit; `fieldset disabled` enquanto envia; `aria-busy` no botão.
- Recibo “Pedido recebido” com `aria-live="polite"`, `tabIndex={-1}` e `focusFormFeedback`.
- Honeypot `website` oculto (`HoneypotWebsiteField`).
- Texto livre **não** entra no pixel neste formulário (comentário e `trackLead` sem `search_string`; coberto em `src/lib/wanted-lead.test.ts`).
- Teclado móvel: `useFormViewport` em `src/lib/form-feedback.ts` evita que header / barra / consentimento cubram o campo.
- Rascunho em `/pedido` (sessionStorage) com anúncio de status.

### Vender (`SellForm`) — ler, não mexer enquanto #541 estiver aberto

- `Field` já injeta `aria-invalid` / `aria-describedby`; borda de erro visível (`border-brand-light`).
- `autoComplete="name"` e `tel`; `inputMode="tel"` / `numeric`; placa com `autoComplete="off"` e dica persistente (`plate-hint`).
- Recibo, fila offline, honeypot, `beforeunload` com fotos, CTA WhatsApp paralelo.

### Troca (`TradeForm`)

- Wizard com dica persistente ligada ao campo (`aria-describedby` inclui hint **e** erro).
- `inputMode="numeric"` em ano e km; `autoComplete="off"` nos dados do **carro** (correto: 1.3.5 não pede autocomplete de veículo alheio).
- Erro visual forte, progresso com `role="progressbar"`, fallback se o WhatsApp não abrir.
- Aviso explícito para não colocar placa, CPF nem telefone nas observações.

### Infraestrutura compartilhada

- Máscara de telefone BR (`formatPhoneBR`) e validação (`isValidBrazilPhone`).
- Eventos de funil sem PII no chat (`buildChatEventPayload`).
- Política interna: não mandar texto de formulário para Meta/GA4 (reforço no PR #593).

Isso já atende, na prática, WCAG 2.2 **3.3.1** (erro em texto) e boa parte de **3.3.2** (rótulo visível) nos fluxos que gravam lead.

---

## O que tem lacuna

Inventário **técnico**, sem propor mudar o desenho da tela nesta entrega.

### 1. Teclado e autofill incompletos (invisível)

| Campo | Hoje | Lacuna |
|---|---|---|
| Nome (pedido) | `autoComplete="name"` | Sem `maxLength={80}` no input (a validação já corta em 80). Sem `enterKeyHint`. |
| Telefone (pedido) | `tel` / `inputMode="tel"` | Sem `maxLength` da máscara `(00) 00000-0000`. Sem `enterKeyHint`. |
| Valor máximo | `inputMode="numeric"` | Sem `autoComplete="off"` explícito (browser às vezes sugere cartão). Sem `enterKeyHint="done"`. |
| Ano em `/vender` | `inputMode="numeric"` | Sem `autoComplete="off"` (risco de autofill de “ano de nascimento”). Sem `type` explícito além do default. |
| Consentimento (pedido) | checkbox com `aria-invalid` | Sem `aria-required="true"` (o `required` nativo está no HTML, mas o form é `noValidate`). |

### 2. Dica só aparece no erro (pedido)

No pedido, `aria-describedby` aponta **só** para a mensagem de erro. Não há dica persistente ligada ao campo (formato do WhatsApp). Em `/troca` e na placa de `/vender`, a dica já existe e continua visível. WCAG 3.3.2 / 3.3.3 pedem instrução de formato **antes** do erro, não só depois.

**Atenção:** colocar um parágrafo de dica novo **muda o visual**. Não fazer isso enquanto o DNA estiver congelado. Se no futuro houver dica, ela precisa ser o texto que **já existe** (placeholder não conta como rótulo — ver fontes).

### 3. Asterisco sem legenda de obrigatório

O `*` do pedido e do vender está `aria-hidden`. Leitor de tela não ouve “obrigatório”. Falta `aria-required` ou a frase já comum “campos com * são obrigatórios”. **Uma frase nova é mudança de texto** — fora do DNA agora.

### 4. CTA “Avise-me” (`WantedVehicleCta`)

- Rótulos só `sr-only`; o usuário vê só o placeholder. Placeholder **não** substitui rótulo visível (WCAG 3.3.2 Understanding; Nielsen Norman).
- Sem `id`, sem erro, sem sucesso (o “sucesso” é o WhatsApp abrir).
- Ainda passa `searchString` (modelo + faixa) para `SiteLeadHit`. O corte no pixel está no PR **#593** (`funnel-events.ts`), não neste arquivo.

Arquivo ocupado pelo **#584**. Qualquer melhoria aqui espera esse PR e, mesmo depois, **rótulo visível muda o layout** do bloco.

### 5. Resumo de erros (GOV.UK)

O pedido foca o primeiro campo; o vender também. Não há um bloco “Há um problema” no topo com links. O Design System do GOV.UK considera isso o padrão de 2024–2026 para formulários governamentais.

**No site da Garagem isso seria um bloco novo em vermelho no topo do form** — muda layout e copy. **Não vale enquanto o DNA estiver congelado.**

### 6. `role="alert"` em cada campo

Pedido e vender usam `role="alert"` na mensagem de cada campo. Vários alertas no mesmo submit competem no leitor. O GOV.UK (nov 2022 / frontend v4.4.0) colocou `role="alert"` **só** no resumo interno, não no root e não em cada linha. Ajustar isso **sem** criar o resumo é uma mudança de anúncio, não de visual — candidato futuro de baixo risco, mas precisa teste com NVDA/VoiceOver.

### 7. Inconsistência de borda de erro

Vender e troca pintam o input inválido (`ring-brand-light`). O pedido só troca o texto abaixo. Não é “errado”; é DNA diferente. **Não unificar só por unificar.**

---

## O que vale a pena melhorar (quando houver autorização de código)

Prioridade: impacto no preenchimento no celular × risco de mudar o que o Lucas mandou preservar. Ganho esperado é **qualitativo** (conclusão, teclado certo, menos erro de DDD), não uma meta inventada de conversão.

### P1 — Atributos HTML só no pedido (`MissingModelForm`)

- **O quê:** `maxLength` alinhado à validação; `enterKeyHint="next"|"done"`; `autoComplete="off"` no teto; `autoCapitalize="words"` no nome/modelo; `spellCheck={false}` no telefone; `aria-required` no consentimento. **Zero** mudança de classe, copy, ordem ou evento.
- **Ganho:** teclado iOS/Android mais adequado; menos overflow; autofill não polui valor; 1.3.5 e 3.3.2 reforçados sem o usuário “ver” diferença.
- **Risco:** baixo. `enterKeyHint` é ignorado se o SO não suportar. `maxLength` no telefone precisa caber a máscara atual `(00) 00000-0000` (15 caracteres) — usar 16 com folga, nunca cortar DDD.
- **Não tocar:** `trackLead`, nomes dos campos, e2e de ordem `phone, name, model, priceMax`.
- **Arquivo ocupado?** Não.
- **Fontes:** [HTML autofill (WHATWG)](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill); [H98 autocomplete (W3C)](https://www.w3.org/WAI/WCAG22/Techniques/html/H98); [MDN `inputmode`](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/inputmode); [MDN `enterkeyhint`](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/enterkeyhint).

### P1b — `/vender`: `autoComplete="off"` no ano (e só isso)

- **O quê:** o ano do **carro** não é `bday-year`. Hoje o Chrome pode sugerir ano de nascimento.
- **Ganho:** menos lixo no campo ano.
- **Risco:** médio **político**, não técnico — o arquivo está no **#541**. Esperar o merge. Não reestilizar.
- **Fontes:** mesma H98: autocomplete só para dados **da pessoa**.

### P2 — Anúncio de erro sem mudar o layout (pedido)

- **O quê:** manter o texto de erro atual; considerar um único live region no form em vez de `role="alert"` em cada `FieldError`. Continuar focando o primeiro campo (já é o fluxo).
- **Ganho:** leitor de tela não dispara 4 alertas de uma vez no submit vazio (telefone, nome, modelo, consentimento).
- **Risco:** médio de regressão de a11y — precisa conferir NVDA + TalkBack. O e2e `pedido-compacto` usa `getByText("Informe um telefone com DDD.")` e foco no telefone: **preservar essas mensagens**.
- **Fontes:** [WCAG 3.3.1](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html); [GOV.UK Error summary — mudança JAWS nov/2022](https://design-system.service.gov.uk/components/error-summary/).

### P3 — Depois do #593: garantir que “Avise-me” não vaze texto

- **O quê:** conferir no preview que `searchString` do CTA não chega mais em `fbq`/`gtag`. Se #593 mergear, o arquivo do CTA pode continuar passando a prop (compatibilidade); o corte fica na camada de evento.
- **Ganho:** cumpre a regra da loja (texto digitado fora de Meta/GA4) sem mudar a tela.
- **Risco:** baixo se #593 já testou o payload. Não reabrir o CTA enquanto #584 estiver aberto.
- **Fontes:** política do repo (`AGENTS.md` / funil); [WCAG 1.3.5](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) não pede mandar o valor a terceiros — pede identificar o propósito **no HTML**.

### P4 — Só se o Lucas pedir mudança visível

Itens **de qualidade real**, mas **fora** do congelamento de DNA:

| Item | Por que é qualidade | Por que não agora |
|---|---|---|
| Dica persistente de DDD no pedido | 3.3.2 / 3.3.3 | Texto e espaço novos |
| Frase “campos com * são obrigatórios” | nome acessível do obrigatório | Copy nova |
| Resumo de erros no topo | GOV.UK 2024–2026; foco no resumo | Bloco novo, muda foco (quebra e2e atual) |
| Rótulo visível no Avise-me | placeholder ≠ label | Layout do bloco na home/estoque |
| Unificar `Field` de vender + pedido | menos divergência | #541 + visual diferente de propósito |
| Mensagens de erro mais específicas (“no formato (27)…”) | 3.3.3 Error Suggestion | **Muda texto** que o e2e fixa |

---

## O que **não** vale a pena (e por quê)

1. **Redesenhar os forms, unificar visual, trocar uppercase, chips, espaçamento.** Congelado pelo Lucas. Qualidade ≠ outro layout.
2. **Resumo de erros GOV.UK agora.** É o ouro da a11y de formulário, mas é um componente visual novo + copy “Há um problema” + muda o alvo de foco (hoje o e2e exige o telefone focado). Guardar para um PR próprio, se um dia for pedido.
3. **Campo de e-mail, ano, km no pedido compacto.** Já existem no parser (`yearMin`, `email`, …) e foram **retirados da UI de propósito** (`wanted-lead.test.ts`: quatro campos). Recolocar é regressão de produto.
4. **Autocomplete em modelo/marca/placa.** 1.3.5 é só propósito de dados **do usuário**. Placa com `off` está certo. Modelo com `off` está certo.
5. **Serviço pago de validação de telefone, CEP, autocomplete de endereço.** Proibido criar serviço pago novo. A máscara local basta.
6. **Mandar modelo, faixa, nome ou telefone para Meta/GA4 “para otimizar”.** Regra da loja + #593. Lead institucional usa `content_name` fixo.
7. **Mandar placa, CPF, telefone, chassi, RENAVAM para IA** (chat, NVIDIA, etc.). LGPD. O form de troca já pede para não escrever isso nas notas.
8. **Trocar o fluxo do wizard de `/troca` nem o recibo de `/vender`.** Já são os fluxos mais cuidados. Mexer é risco alto e overlap com #541.
9. **`autocomplete="tel-national"` no lugar de `tel`.** Em tese combina com número sem +55; na prática iOS/Android preenchem melhor `tel`. Trocar é experimento, não ganho comprovado.
10. **Biblioteca de forms (React Hook Form, Formik) ou design system externo.** Custo, bundle e pressão para mudar o visual. O site já tem validação própria.
11. **`inputmode="numeric"` no telefone.** Perde `+` `(` `)` e é pior com a máscara atual. `inputMode="tel"` já está correto.
12. **Mostrar parcela, simulação ou valor de entrada no form de lead.** Financiamento no site é “em até 60x”, sem valor de parcela.
13. **Ocupar `WantedVehicleCta.tsx` ou `SellForm.tsx` em paralelo.** #584 e #541. `scripts/agentes-conflitos.sh` já acusa overlap.
14. **Página 404, depoimentos, bloco “Encontre seu próximo seminovo”, fotos, pixel AddToCart.** Fora desta frente.

---

## Fontes (boas práticas atuais)

- [WCAG 2.2 — 3.3.1 Error Identification](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html)
- [WCAG 2.2 — 3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)
- [WCAG 2.2 — 3.3.3 Error Suggestion](https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html)
- [WCAG 2.2 — 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html)
- [Técnica H98: `autocomplete`](https://www.w3.org/WAI/WCAG22/Techniques/html/H98)
- [WHATWG HTML — Autofill](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill)
- [MDN `inputmode`](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/inputmode)
- [MDN `enterkeyhint`](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/enterkeyhint)
- [GOV.UK Design System — Error summary](https://design-system.service.gov.uk/components/error-summary/) (orientação 2024–2026; `role="alert"` interno desde nov/2022)
- [GOV.UK — Text input / autocomplete](https://design-system.service.gov.uk/components/text-input/)
- [Nielsen Norman Group — Placeholders in Form Fields Are Harmful](https://www.nngroup.com/articles/form-design-placeholders/) (placeholder não substitui rótulo)
- [WebAIM — Creating Accessible Forms](https://webaim.org/techniques/forms/)

---

## Plano de implementação (só depois de autorização; não aplicado)

Objetivo: P1 sem alterar DNA. Um PR, área leads, draft, sem label `preview` até o teste final.

1. Esperar #541 / #584 se a mudança encostar em vender ou avise-me. O P1 do **pedido** pode seguir sozinho.
2. Rodar `gh pr list` e `bash scripts/agentes-conflitos.sh src/components/site/MissingModelForm.tsx`.
3. Alterar **somente** atributos nos `<input>` já existentes do pedido. Não criar componente compartilhado se isso puxar estilo do vender para o pedido.
4. Não editar `parseWantedLeadForm` (mensagens e regras ficam). Não editar `trackLead`.
5. Estender `src/lib/wanted-lead.test.ts` com `renderToStaticMarkup` / leitura de source: `autocomplete="tel"`, `enterkeyhint`, `maxLength`, ausência de `search_string` no `trackLead`.
6. Não mexer em `e2e/pedido-compacto.spec.ts` a menos que um atributo quebre seletor (não deveria: rótulos iguais).
7. `npm test`, `npm run lint`, `npx tsc --noEmit`. Build: se `DATABASE_URL` não for local, o CI decide.

Exemplo **ilustrativo** (não está no código; atributos no input que já existe):

```tsx
<input
  id={ids.phone}
  name="phone"
  required
  type="tel"
  inputMode="tel"
  autoComplete="tel"
  enterKeyHint="next"
  maxLength={16}
  // value, onChange, placeholder, className e aria de erro: iguais aos de hoje
/>
```

Para o teto: `autoComplete="off"` + `enterKeyHint="done"`, mantendo `inputMode="numeric"` e a máscara `R$`.

Para o ano em `/vender` (P1b, depois do #541): `autoComplete="off"` no input `year`, sem mudar `Field` nem classes.

---

## Como testar (quando houver código; nesta entrega não há)

- `/pedido?q=Corolla` e ficha: quatro campos, máscara de telefone, submit vazio ainda mostra “Informe um telefone com DDD.” e foca o telefone.
- Autofill Safari/Chrome: nome e telefone da pessoa; modelo e valor **não** devem puxar cartão/endereço.
- Teclado iOS: telefone com teclado de telefone; valor com numérico; Enter no último campo = enviar (`done`).
- Pixel: Lead com `content_name` fixo, sem modelo digitado (DevTools > Facebook Pixel / dataLayer).
- Não baixar fotos de produção; e2e com fixture.

---

## Conclusão

O site **já tem** formulário de lead acessível o bastante para não justificar um redesenho. O que ainda falta de qualidade verdadeira é, na maior parte, **atributo HTML** e **disciplina de pixel** (#593) — não um novo layout, não um novo texto, não um novo campo.

Nesta entrega: documento apenas. Código do site intacto.
