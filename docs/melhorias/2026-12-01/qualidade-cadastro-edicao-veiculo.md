# Qualidade do cadastro e da edição de veículo no admin

Pesquisa de 02/12/2026, sobre a `main` (`cbe0be89`). Nenhum código, visual, texto, layout ou fluxo do site foi alterado.

Escopo: validação, rascunho automático, prévia, campos obrigatórios e desfazer, no cadastro (`/admin/veiculos/novo`) e na edição (`/admin/veiculos/[id]`). Fotos, auditoria e formulários públicos de lead ficam nos documentos vizinhos da mesma pasta. Este texto não repete esses temas.

## Como ler

O painel já cobre o caminho feliz de quem anuncia um seminovo. O que falta não é um formulário novo. São três furos concretos, dois deles já em PR rascunho de outra pessoa, e uma proteção de servidor que ainda não existe. O resto (histórico de desfazer, clone da ficha pública, troca do jeito de marcar obrigatório) piora o painel ou duplica trabalho.

PRs abertos que este documento não deve atropelar:

| PR | O que já está em rascunho | Arquivos que um PR futuro não deve editar enquanto o rascunho estiver aberto |
| --- | --- | --- |
| [#536](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/536) | Etapa 2 passa a barrar cor, ano, km, combustível e câmbio vazios. Textos do cadastro e a cidade visível. | `CreateWizard.tsx`, `FipeFields.tsx`, `ReviewStep.tsx`, seções do wizard, `admin-vehicle-form-validate.ts`, `vehicle-location.ts`, e2e do wizard |
| [#535](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/535) | Prévia do card aberta na etapa 4, foto inteira em 4:3 sobre o próprio desfoque, sem barra preta. | `ListingPreview.tsx`, `VehicleFormSummary.tsx`, `listing-preview.test.ts` |
| [#596](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/596) | Pesquisa do pipeline de fotos e do backfill `-g800`. | Não reabrir upload, fila nem script de Storage aqui. |
| [#603](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/603) | Pesquisa da trilha de auditoria (preço, status, fotos). | Não propor tela nova de log neste tema. |

Os PRs #577 e #582 a #595 não tratam deste formulário, salvo #589 (login do admin), que é outro assunto.

## O que já está bom e deve continuar

### Validar no servidor, em português, e não publicar lixo

`validateVehicleListing` exige marca, modelo, combustível, câmbio, cor, cidade interna, km entre 0 e 999.999 e preço entre R$ 1 e R$ 9.999.999 (`src/lib/admin-vehicle-validate.ts`). A action de gravar repete essa checagem (`src/app/admin/veiculos/actions.ts`, por volta da linha 136). O navegador não é a última palavra.

Ano de fabricação e ano modelo aceitam inteiro de 1950 até o ano corrente + 1 ou + 2 (`src/lib/admin-vehicle-fields.ts`). Dado malformado na etapa 2 (ano `abc`, km negativo, portas fora de 0–6) já impede avançar. O teste `dados malformados não são tratados como campos vazios ao avançar` em `src/lib/admin-vehicle-form-validate.test.ts` trava isso.

Preço citado na legenda diferente do preço do anúncio bloqueia salvar quando o status é o de vitrine. Reservado e vendido ainda salvam, com aviso (`descriptionPriceMismatch` e o teste `preço divergente na legenda`). Criar já como reservado ou vendido é recusado: o anúncio nasce disponível. A edição pode mudar o status.

Foto é obrigatória. Envio ou borrão de placa em andamento bloqueia o submit com a frase "Espere o envio ou o borrão das fotos terminar." (`validateVehicleForm`).

O formulário usa `noValidate`. A mensagem é a do painel, não a bolha do navegador, que muda de idioma. Isso segue o padrão do GOV.UK: desligar a validação nativa e explicar o erro em texto ([Recover from validation errors](https://design-system.service.gov.uk/patterns/validation/)).

No submit, o código monta os erros, abre a etapa do primeiro, foca o campo (`focusAdminError` em `src/lib/admin-form-focus.ts`, com `prefers-reduced-motion`) e mostra o toast "Corrija os campos destacados." (`VehicleForm.tsx`). Cada etapa com erro ganha "(erro)" no rodapé da edição. A mensagem fica ao lado do campo (`Field.tsx`, `role="alert"`), que é o que a Nielsen Norman pede: erro junto do campo, depois que a pessoa tentou seguir, sem gritar enquanto ela ainda digita ([10 Design Guidelines for Reporting Errors in Forms](https://www.nngroup.com/articles/errors-forms-design-guidelines/), revisão de 12/12/2024; [4 Principles to Reduce Cognitive Load in Forms](https://www.nngroup.com/articles/4-principles-reduce-cognitive-load/)). O WCAG 2.2, critério 3.3.1, pede identificar o campo e descrever o erro em texto ([Understanding 3.3.1](https://www.w3.org/WAI/WCAG22/Understanding/error-identification)). As frases atuais fazem isso ("Informe a marca.", "KM deve ficar entre…").

Na etapa 4, a linha "Falta: …" (`PublishChecklist`) some quando não há pendência e cada item foca o campo. Vendido não entra nessa lista. A nota do Jev não bloqueia salvar (`src/lib/listing-present.ts`: "Nada aqui bloqueia salvar ou publicar.").

### Rascunho privado, separado de publicar

O rascunho não é o anúncio. `useVehicleDraftAutosave` grava na hora uma cópia local (cerca de 30 dias) e manda ao servidor depois de 1 segundo sem nova digitação. Há fila ordenada (`OrderedSave`), estado de falha em vermelho, retry ao voltar a rede, e conflito quando outra aba grava o mesmo rascunho: o texto desta tela fica, o servidor não é sobrescrito às cegas. Retomar pede confirmação ("Continuar" / "Descartar"). Publicar continua no botão Salvar / Cadastrar. Ctrl+S dispara esse botão, não um publish silencioso.

Isso é o modelo certo para conteúdo que o cliente vê: autosave só do rascunho, publicação explícita, status visível, cópia local, recuperação perguntada, conflito sem apagar o que está na tela. Fontes: [Don’t Prioritize Efficiency Over Expectations](https://www.nngroup.com/articles/efficiency-vs-expectations/) (autosave não substitui o Salvar), [Design Autosave and Draft Recovery](https://ux.tfmstyle.com/guide/design-autosave-and-draft-recovery), [UX: Autosave or explicit save](https://www.damianwajer.com/blog/autosave/). O Craft CMS separa rascunho provisório de elemento publicado pelo mesmo motivo ([Drafts & Revisions](https://craftcms.com/docs/5.x/system/drafts-revisions.html)); é referência de padrão, não sugestão de trocar de stack.

O aviso de saída com formulário sujo já existe (`useUnsavedChangesWarning`). Sessão expirada não apaga os campos, conforme o registro em `docs/admin/implementacao.md`.

A duplicação de anúncio cria rascunho sem fotos, placa, km, preço e cor (`actions.ts`, comentário da duplicação). Rascunho de venda passa por `safeAdminDraftPayload` e perde texto livre. Rascunho de veículo guarda a placa de propósito, para o operador retomar o que digitou. Isso fica no admin e no `localStorage` do aparelho. Não vai para o card público.

### Prévia que já respeita a regra do anúncio

`ListingPreview` usa `publicCardFacts`. Carro vendido ou aguardando entrega sai sem preço. Cidade não entra nos fatos do card, mesmo com o campo no tipo (`src/lib/public-card-facts.ts`). A prévia não recebe placa. O resumo textual da etapa 4 mostra a placa para quem está no admin (`identitySummary` em `src/lib/admin-form-sections.ts`); o cliente não vê essa linha.

A primeira foto é a capa. A etapa 1 pede para borrar placas visíveis antes de publicar. Remover foto abre confirmação e só sai da galeria publicada no Salvar (`VehiclePhotoManager.tsx`).

### Obrigatório já está marcado na maior parte dos campos

Marca, modelo, cor, ano de fabricação, ano modelo, quilometragem, câmbio e preço usam `required` no `Field`, com asterisco vermelho do token `brand`. Versão, motor, portas, garantia e vistoria ficam sem asterisco, e são de fato opcionais. A legenda colada avisa divergência e mantém o valor já digitado, com o botão "Usar valor da legenda" (`LegendPasteField.tsx`). Não substitui em silêncio.

### Desfazer nas ações que destroem

Não há uma pilha Ctrl+Z do formulário inteiro. As ações que apagam ou publicam estado já têm uma saída:

- Descartar rascunho pede confirmação e deixa os campos da tela.
- Excluir o anúncio exige digitar EXCLUIR (`VehicleActionsMenu.tsx`).
- Iniciar venda pede confirmação.
- Remover foto pede confirmação e só vale no Salvar.
- Lote "marcar vendido" na lista tem faixa de desfazer (`VehiclesTable.tsx`).
- Campo de texto usa o desfazer do navegador enquanto o foco está nele.
- Não salvar é o desfazer do que ainda não foi publicado. O rascunho guarda a volta.

A Nielsen trata desfazer como controle do usuário, visível, e não só um atalho escondido ([User Control and Freedom](https://www.nngroup.com/articles/user-control-and-freedom/)). Confirmação nomeada nas ações destrutivas cobre esse critério melhor do que um histórico genérico.

### Placa, CPF, telefone, chassi e RENAVAM não entram no julgamento da IA pelo caminho normal

`parseListingDraft` declara que ignora placa, cidade e custo (`src/lib/listing-quality.ts`). `listingStateText` manda ao Jev marca, modelo, versão, ano, km, câmbio, combustível, cor, preço, opcionais e legenda. Não há campo de placa, chassi, CPF ou telefone nesse texto (`src/lib/listing-present.ts`, `listingStateText`).

A legenda colada passa por `sanitizeLegendText` antes de ir para os campos (`src/lib/legend-parser.ts` e `LegendPasteField.tsx`). O teste "placa, CPF, telefone, chassi e RENAVAM colados não vão para o anúncio" segura esse filtro. A consulta FIPE não usa placa (`docs/pesquisas/2026-11-04-admin-anuncios.md`). O Jev só roda no Salvar, e só se o texto avaliado mudou (`src/lib/listing-score.ts`). Abrir a tela não chama IA.

Nada disso cria serviço pago.

## Lacunas

### 1. O asterisco da etapa 2 não segura o avanço

Em `validateVehicleForm`, quando `onlyStep === 2`, erros de cor, ano, ano modelo, km, combustível, câmbio e motor são apagados se o campo está vazio (`src/lib/admin-vehicle-form-validate.ts`, bloco `onlyStep === 2`). O teste `campos vazios da ficha podem avançar na etapa 2, mas impedem publicar` documenta o comportamento atual: a etapa deixa passar e o Salvar final barra.

Quem cadastra vê asterisco, aperta Próximo e só descobre a lista na hora de publicar. O critério 3.3.2 (Labels or Instructions) e a técnica H90 pedem que o sinal de obrigatório corresponda ao que o formulário realmente exige ([H90](https://www.w3.org/WAI/WCAG22/Techniques/html/H90)). Hoje o sinal e a etapa discordam. O servidor continua certo; o wizard mente no meio do caminho.

O PR #536 remove essa dispensa. Enquanto ele estiver aberto, não editar `admin-vehicle-form-validate.ts`.

### 2. Combustível é obrigatório e não mostra o asterisco

O `<select name="fuel">` tem `required`. O `Field` em volta não (`SpecsSection.tsx`, rótulo "Combustível"). Câmbio, ao lado, tem os dois. O `Field` também não copia `aria-required` para o controle (`src/components/admin/Field.tsx`). A técnica ARIA2 é complementar ao asterisco, não um substituto visual ([ARIA2](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA2)). Não há uma frase no início do formulário dizendo o que o asterisco significa, que é o exemplo da H90.

`SpecsSection.tsx` está no PR #536. `Field.tsx` é compartilhado com cliente, venda, depoimento e dados do site. Mexer nele muda o admin inteiro.

### 3. A prévia do card existe, e a ficha pública não é um segundo preview

A prévia é o card do estoque, atrás do botão "Ver como fica no site", só na etapa 4 (`VehicleFormSummary.tsx`, `showPreview` começa fechado). A moldura é `aspect-[4/3]` com `bg-asphalt` e a foto em `object-cover` (`ListingPreview.tsx`). Sem foto, o miolo é a cor sólida do asfalto, com o texto "Sem foto de capa". Com foto, o `object-cover` preenche cortando. A galeria pública da ficha preenche com a própria foto desfocada e a imagem nítida por cima (`VehicleGallery.tsx`), para não cortar nem deixar faixa.

O PR #535 abre essa prévia na etapa 4 e troca o corte por foto inteira sobre desfoque. É o ajuste certo, e é só no admin. A ficha pública não entra nesse PR.

O resumo da etapa 4 é texto (fotos, identidade com placa, ficha, legenda, preço e status). Não é um retrato da página `/estoque/[id]`.

### 4. A FIPE substitui campos já preenchidos sem comparar

O botão "Preencher dados do veículo" grava marca, modelo, versão, ano modelo e combustível na hora (`FipeFields.tsx`, `onSelect`). Não olha se o campo já tinha outro texto. `docs/admin/implementacao.md` diz que a consulta pede confirmação antes de substituir. O código do cadastro não faz essa comparação. A legenda, no mesmo formulário, faz: em divergência, mantém o campo e oferece "Usar valor da legenda".

`FipeFields.tsx` está no PR #536.

### 5. A action grava a legenda como veio no POST

O cliente limpa a legenda. A action faz `String(formData.get("description") || "").trim()` e grava (`actions.ts`). O Jev lê essa legenda já salva, dentro de `listingStateText`. Um POST direto, ou uma legenda antiga gravada antes do filtro, pode levar placa, telefone, CPF, chassi ou RENAVAM para a IA no Salvar seguinte. O campo de placa do formulário não entra nesse texto. O furo é a legenda e, no mesmo espírito, um opcional que alguém force pela API.

## O que vale a pena melhorar

Ordem: primeiro deixar os rascunhos #536 e #535 seguirem. O único código novo que não pisa neles é a limpeza da legenda no servidor.

### P1. Deixar o #536 fechar a etapa 2

- Prioridade: alta, e o trabalho já está escrito.
- Ganho: o asterisco passa a valer no Próximo. A pessoa corrige cor, ano, km, combustível e câmbio na etapa em que está, em vez de descobrir na publicação. Mensagens continuam as que já existem.
- Risco: quem hoje avança com a ficha vazia e preenche depois passa a ser barrado. O corpo do #536 assume esse risco. Não abrir um segundo PR no mesmo arquivo.
- Fonte: H90; GOV.UK validation (validar ao continuar, não a cada tecla); NN/g, erro ao lado do campo.
- Quando: revisão do #536. Sem código novo neste tema.

### P1. Deixar o #535 fechar a prévia do card

- Prioridade: alta, já em rascunho.
- Ganho: na etapa 4 a pessoa vê capa, título, chips e preço (ou a ausência de preço) sem um clique extra. Foto vertical deixa de ser cortada e o fundo sai da própria foto, no mesmo princípio da galeria pública. Sem faixa preta. Sem cidade. Sem parcela.
- Risco: baixo, restrito ao admin. Não copiar o componente público para dentro do painel e não alterar `VehicleGallery.tsx`.
- Fonte: o próprio padrão da galeria em `VehicleGallery.tsx`; `publicCardFacts` para vendido sem preço.
- Quando: revisão do #535. Não reimplementar `ListingPreview`.

### P2. Limpar a legenda no servidor antes de gravar e antes do Jev

- Prioridade: a mais alta entre o que ainda não tem PR.
- Ganho: placa, CPF, telefone, chassi e RENAVAM deixam de depender só do navegador. O texto que o Jev recebe é o mesmo texto já filtrado que o anúncio pode guardar. Não muda rótulo, etapa nem prévia.
- Risco: baixo se reutilizar `sanitizeLegendText`, que já tem teste para "suporte para placa" sem número e para telefone sem dígito. Inventar outro regex aumenta falso positivo (código de opcional parecido com chassi). Não apagar o campo `plate` do rascunho do veículo: ele é dado interno e a retomada precisa dele. Não incluir `plate` em `ListingDraft`.
- Arquivos, num PR futuro, fora dos rascunhos #535 e #536: `src/app/admin/veiculos/actions.ts` (a description que vai para o banco) e, como cinto, `listingStateText` ou o ponto único `scoreListingAfterSave`. Avisar no admin só se `found` não for vazio, com a mesma frase que a colagem já usa. Sem chamada extra de IA.
- Esboço, não aplicado:

```ts
import { sanitizeLegendText } from "@/lib/legend-parser";

const cleaned = sanitizeLegendText(description ?? "");
const descriptionForSave = cleaned.clean.trim() || null;
// cleaned.found segue só para o aviso já existente da legenda.
// listingStateText continua recebendo a legenda já limpa.
```

- Fonte: o comentário em `legend-parser.ts` ("nunca podem ir para o anúncio nem para a IA"); LGPD, dado de identificação no texto livre. A técnica não pede serviço novo.

### P3. Um asterisco coerente, depois que o #536 entrar

- Prioridade: média. Só faz sentido com a etapa 2 já honesta. Antes disso, enfeitar o asterisco continua mentindo.
- Ganho: combustível fica igual ao câmbio. Leitor de tela ouve "obrigatório" (`aria-required="true"` no controle quando `Field` recebe `required`). Uma linha no topo do wizard, uma vez: "Campos com * são obrigatórios para publicar." A H90 pede essa definição antes do primeiro uso.
- Risco: `Field.tsx` é compartilhado. A mudança tem de ser aditiva (não tirar o asterisco, não exigir `required` nativo em todo mundo). `noValidate` permanece, para a mensagem continuar em português. `SpecsSection.tsx` só depois do #536, para não cruzar o diff.
- O que não fazer neste item: reescrever os rótulos do admin para o padrão GOV.UK de "(opcional)" em cada campo livre. Ver a seção seguinte.
- Fonte: [H90](https://www.w3.org/WAI/WCAG22/Techniques/html/H90), [ARIA2](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA2), [Question pages do GOV.UK](https://design-system.service.gov.uk/patterns/question-pages/) (o princípio de deixar claro o que é exigido; a forma visual deles não é a deste painel).

### P3. Confirmar a FIPE só quando for trocar um valor diferente

- Prioridade: média, e só depois do #536, porque o arquivo é dele.
- Ganho: alinha o código com `docs/admin/implementacao.md` e com o que a legenda já faz. Evita perder uma versão digitada à mão.
- Risco: um diálogo em todo preenchimento atrasa o caso comum (campos vazios). A confirmação só aparece se marca, modelo, versão, ano modelo ou combustível já têm texto diferente da cotação. Campo vazio continua sendo preenchido direto. O botão "Preencher dados do veículo" permanece a ação explícita. Não é uma pilha de desfazer.
- Fonte: NN/g, heurística 3 (controle e saída de uma ação que substitui trabalho); o padrão já usado em `LegendPasteField.tsx`.

## O que não vale a pena

### Pilha de desfazer e refazer do formulário

O ganho é pequeno: texto já desfaz no campo, publicação só ocorre no Salvar, rascunho recupera a sessão, e as ações destrutivas já confirmam. O custo é alto. O estado mistura campos controlados, campos soltos no DOM (portas, garantia, vistoria, destaque, checkboxes), fotos, etapa e acessórios. Um Ctrl+Z global briga com o desfazer nativo do input. A Nielsen pede desfazer descobrível nas ações que mudam o sistema; aqui essas ações já têm diálogo. Um histórico de cinquenta snapshots ainda teria de conviver com o autosave e com o conflito de duas abas. Isso é outro produto, não um polimento.

### Clonar a ficha pública dentro do admin

A decisão de publicar se vê no card: capa, título, chips, preço ou silêncio no vendido. A frase "financiamento em até 60x" é da loja, não do carro. Mostrá-la em todo anúncio não pega erro de cadastro. Um clone da ficha (galeria, lightbox, WhatsApp, JSON-LD) duplica layout, fica velho no primeiro ajuste da página pública e empurra componente de admin para o site, ou o contrário. O anti-padrão do repositório é exatamente esse. O PR #535 entrega a prévia que muda a decisão. Parar aí.

Também não entra na prévia: valor de parcela, simulação, cidade do veículo, placa, "consignado", faixa preta, ou fundo sólido no lugar da foto. O lightbox público pode continuar com fundo preto. Isso não é tarefa deste cadastro.

### Trocar o asterisco por "(opcional)" em todo o painel

O GOV.UK evita asterisco e marca o opcional no rótulo, porque a maioria dos campos de serviço público é obrigatória ([Question pages](https://design-system.service.gov.uk/patterns/question-pages/)). Neste cadastro a maioria dos campos extras é opcional (versão, motor, portas, garantia, vistoria, vídeo, consignado). Marcar todos com "(opcional)" alonga o formulário no celular e muda `Field` em cliente, venda e depoimento. O asterisco já é a língua visual do admin. O conserto é fazê-lo verdadeiro (P1 do #536 e P3 do combustível), não inventar outra língua.

### Validar a cada tecla, ou um segundo painel de erros

A NN/g e o GOV.UK pedem para esperar a pessoa terminar o campo ou tentar continuar. Erro enquanto se digita o ano é hostil, sobretudo no celular. O wizard já foca o primeiro erro, pinta a etapa e repete a frase no campo. Um sumário no topo, no estilo [Error summary](https://design-system.service.gov.uk/components/error-summary/), repetiria a linha "Falta:" e o toast. Em quatro etapas, com um operador só, o foco no campo ganha do sumário. Manter as duas mensagens iguais se algum dia o sumário existir; não criar o componente agora.

### Travar o "Próximo" da edição do mesmo jeito que o do cadastro

Na edição o Salvar está em todas as etapas (`EditLayout.tsx`). Quem ajusta preço não precisa ser barrado por uma foto que ainda está subindo até a hora de gravar. O cadastro é que empurra a pessoa para a frente sem Salvar no meio. O furo está na etapa 2 do cadastro, já coberto pelo #536. Na edição, o Salvar inteiro continua a validação certa.

### Fazer o autosave publicar, ou esconder o botão Salvar

A Nielsen registra que as pessoas assumem que nada mudou para os outros até o Salvar. O rascunho atual diz, em texto pequeno, que não publicou. Trocar isso por "já está no ar" quebra o estoque público e a regra de `revalidatePublicStock` só na ação de verdade. Deixar o status como está: cinza quando salvou o rascunho, vermelho quando falhou. Aumentar o bloco visual mudaria o DNA do painel por um estado que já é legível.

### Criptografar o rascunho, tirar a placa dele, ou mandar o rascunho para outro serviço

A placa no rascunho do veículo é o que a pessoa digitou para retomar. Tirá-la faz ela digitar de novo e não protege o anúncio público, que já não mostra placa. Criptografia local sem gestão de chave é teatro. Mandar o payload a um serviço novo é serviço pago e aumenta superfície. O rascunho segue no Postgres do admin e no aparelho, com a expiração de 30 dias que já existe.

### Serviços e dependências que não cabem

Sem editor rich text, sem biblioteca de formulário, sem histórico operacional tipo CMS, sem preview token público da ficha, sem modelo novo de IA, sem parcela, sem evento de analytics com o texto do campo. O admin não dispara o pixel da Meta nem o GA4 com o que foi digitado; isso permanece assim (o PR #593 cobre os formulários públicos de lead, outro fluxo).

## Plano, se for implementar depois

Um PR por tema, sempre rascunho, depois que #535 e #536 saírem do caminho.

1. Nada, enquanto #536 e #535 estiverem abertos nos arquivos listados no início. Revisar esses rascunhos é o ganho maior.
2. PR curto de servidor: `sanitizeLegendText` na description (e nos opcionais, com o mesmo filtro) dentro da action, antes do `create`/`update` e portanto antes de `scoreListingAfterSave`. Teste em `legend-parser` já existe; acrescentar um teste de action ou de `listingStateText` provando que uma placa colada na legenda não aparece na string enviada ao Jev. Sem migration. Sem mudança de tela.
3. PR pequeno de obrigatório, só então: asterisco no combustível, `aria-required` no `Field`, uma frase no wizard. E2e do wizard conferindo que a etapa 2 não avança com combustível vazio (isso deve nascer no #536; o PR novo só não pode regredir).
4. PR da FIPE condicional, arquivo livre depois do #536: confirmar somente se algum dos cinco campos seria trocado. Teste de componente com campo vazio (preenche) e com versão diferente (pergunta).

Validação de cada PR futuro: `npm test`, `npm run lint`, `tsc`. Build pode depender de `DATABASE_URL` no ambiente do agente; o CI decide. Sem `prisma db push`, sem banco de produção, sem baixar foto do site ou do Storage.

## Fontes

- W3C, técnica H90, indicar obrigatório no rótulo e explicar o símbolo: https://www.w3.org/WAI/WCAG22/Techniques/html/H90
- W3C, técnica ARIA2, `aria-required` junto do indicador visível: https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA2
- W3C, WCAG 2.2, critério 3.3.1 Identificação do erro: https://www.w3.org/WAI/WCAG22/Understanding/error-identification
- Nielsen Norman Group, erros em formulário (revisão de 12/12/2024): https://www.nngroup.com/articles/errors-forms-design-guidelines/
- Nielsen Norman Group, heurística 3, controle e desfazer: https://www.nngroup.com/articles/user-control-and-freedom/
- Nielsen Norman Group, carga cognitiva e quando mostrar o erro: https://www.nngroup.com/articles/4-principles-reduce-cognitive-load/
- Nielsen Norman Group, autosave não substitui o Salvar: https://www.nngroup.com/articles/efficiency-vs-expectations/
- GOV.UK Design System, validação (incluindo desligar a validação nativa e esperar o continuar): https://design-system.service.gov.uk/patterns/validation/
- GOV.UK Design System, páginas de pergunta e campos opcionais: https://design-system.service.gov.uk/patterns/question-pages/
- GOV.UK Design System, sumário de erros (citado como padrão que este admin não precisa copiar agora): https://design-system.service.gov.uk/components/error-summary/
- Damian Wajer, autosave no rascunho e publicação explícita: https://www.damianwajer.com/blog/autosave/
- UX Handbook, estados do autosave, cópia local, conflito e não publicar sozinho: https://ux.tfmstyle.com/guide/design-autosave-and-draft-recovery
- Craft CMS 5, rascunho separado do publicado (padrão de CMS, não dependência): https://craftcms.com/docs/5.x/system/drafts-revisions.html

Código citado neste documento, na `main` de 02/12/2026: `src/lib/admin-vehicle-form-validate.ts`, `src/lib/admin-vehicle-form-validate.test.ts`, `src/lib/admin-vehicle-validate.ts`, `src/lib/admin-vehicle-fields.ts`, `src/components/admin/Field.tsx`, `src/components/admin/vehicle-form/sections/SpecsSection.tsx`, `src/components/admin/vehicle-form/VehicleForm.tsx`, `src/components/admin/vehicle-form/VehicleFormSummary.tsx`, `src/components/admin/ListingPreview.tsx`, `src/components/admin/useVehicleDraftAutosave.ts`, `src/components/admin/vehicle-form/FipeFields.tsx`, `src/lib/legend-parser.ts`, `src/lib/listing-present.ts`, `src/lib/listing-quality.ts`, `src/lib/public-card-facts.ts`, `src/app/admin/veiculos/actions.ts`.
