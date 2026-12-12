# Auditoria de segurança do admin e das APIs

Data da leitura: 2026-12-02. Escopo: autenticação, autorização por rota, limite de uso, CSRF, cabeçalhos e validação de entrada, no recorte do OWASP ASVS 5.0.0. Nada deste documento foi aplicado no site. Visual, textos, layout e fluxos ficam como estão.

PRs abertos que já cobrem parte do mesmo assunto e não devem ser refeitos: [#589](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/589) (login: tempo da resposta e `Retry-After`), [#590](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/590) (chat: `Origin` no POST) e [#591](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/591) (upload de fotos de `/vender`: `Origin` e `Retry-After`). O código citado abaixo é o de `main` antes desses merges.

## Como a loja se defende hoje

O painel não é anônimo. O que segue já está certo e deve permanecer.

**Sessão do admin.** O cookie `session` é `httpOnly`, `SameSite=Lax`, `Secure` em produção e vale 7 dias (`src/lib/auth.ts`). O JWT é HS256 (`src/lib/jwt.ts`). Cada leitura da sessão confere um fingerprint SHA-256 da senha e do e-mail (`src/lib/admin-session-fingerprint.ts`, `getSession` em `src/lib/auth.ts`). Trocar senha ou e-mail invalida o token antigo sem lista de revogação. O teste em `src/lib/admin-reliability.test.ts` trava esse comportamento.

**Porta do painel.** `src/proxy.ts` exige JWT em `/admin/:path*` e `/api/admin/:path*` e responde 401 na API ou redireciona o HTML para `/admin/login`. As páginas do admin, fora o login, chamam `getSession()` e redirecionam. As Server Actions conferem a sessão antes de gravar (`requireAdmin()` ou o equivalente em `src/app/admin/**/actions.ts` e `commercial-actions.ts`). O Next.js recusa Server Action cross-site pela checagem de origem do próprio framework.

**APIs internas e cron.** `hasValidClawBearerAuth` (`src/lib/internal-auth.ts`) usa `timingSafeEqual`, recusa se `CLAW_LEADS_SECRET` não existe e não lê segredo `NEXT_PUBLIC_*`. O cron de reservas (`src/app/api/cron/reservas/route.ts`, agenda em `vercel.json`) recusa quando `CRON_SECRET` falta ou o `Authorization` não bate. O áudio interno vai só para o Whisper da OpenAI, com MIME e cabeçalho conferidos, e o log não grava o texto (`src/lib/internal-audio-transcribe.ts`).

**Mutações que já exigem origem de verdade.** `hasTrustedMutationOrigin` (`src/lib/admin-request-origin.ts`) só aceita `Origin` presente e igual ao `Host`. Já vale para upload de fotos do painel, IA do admin, compra/FIPE e o padrão que o funil repete à mão (`src/app/api/funil/route.ts`). Compra ainda limita JSON a 64 KB, exige `application/json` e aplica 60 pedidos por minuto por admin (`src/lib/purchase-http.ts`). A IA do admin faz o mesmo com 24 KB, allowlist de `feature` e 12 pedidos por minuto (`src/app/api/admin/ia/[feature]/route.ts`).

**Segredo e bootstrap.** Não há senha padrão no repositório. Sem `JWT_SECRET`, a sessão deriva de `SUPABASE_SERVICE_ROLE_KEY` (`src/lib/secrets.ts`). `ensureDefaultAdmin` não cria ninguém se `ADMIN_BOOTSTRAP_PASSWORD` estiver ausente ou tiver menos de 8 caracteres (`src/lib/ensure-admin.ts`). A senha legada `troque-esta-senha` só é migrada nesse bootstrap.

**Dados públicos.** Estoque e favoritos devolvem card, sem FIPE, placa, compra ou cidade do veículo (`src/app/api/estoque/route.ts`, `src/lib/public-vehicle-cards.ts`). O feed da Meta só inclui `status: disponivel` e não lê parâmetro para furar isso (`src/lib/catalog-feed-query.ts`). O CSV usa o endereço da loja em Linhares, não a cidade do carro (`src/lib/catalog-feed.ts`). Rascunhos filtram `adminId` da sessão (`src/app/api/admin/drafts/route.ts`). Health público responde só `{ ok: true|false }`; host, schema e contagem de admins ficam atrás da sessão (`src/app/api/health/route.ts`).

**Limites que já falham fechado.** Chat, funil, lead de venda, lead de procura e JPEG público usam contador compartilhado (Upstash ou banco) e, no caminho público crítico, bloqueiam se o contador cai (`src/lib/rate-limit.ts`). A chave do contador é hash, não o e-mail em claro (`src/lib/admin-login-limit.ts`).

**Cabeçalhos já presentes.** `next.config.mjs` manda `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` sem câmera, microfone e geolocalização, `X-Frame-Options: SAMEORIGIN` e `Content-Security-Policy: frame-ancestors 'self'`. `poweredByHeader` está desligado. Respostas autenticadas de JSON do admin, na maior parte, levam `Cache-Control: private, no-store`. Download de foto do admin também (`attachmentHeaders` em `src/lib/photo-archive-download.ts`).

**Texto livre antes da IA do painel.** `redactPurchaseText` (`src/lib/admin-ai/redact.ts`) tira e-mail, placa, CPF, chassi, telefone e rótulos de RENAVAM/CPF antes do parecer e da ajuda. O cache em memória da IA não usa placa nem documento como chave.

**IP na Vercel.** `clientIp` usa o primeiro valor de `x-forwarded-for` de propósito: a Vercel sobrescreve esse header e não repassa IP externo, para impedir spoofing. Há `x-vercel-forwarded-for` só quando existe outro proxy na frente. O site está na Vercel. Mudar para o último IP juntaria visitantes ou aceitaria valor forjado.

## Lacunas

São fatos do código. A prioridade e o que fazer com cada uma estão nas seções seguintes.

1. **O chat manda o texto do visitante ao modelo sem a redação da LGPD.** `sanitizeSensitiveText` (`src/lib/chat-guard.ts`) só limpa CPF, RG, CNPJ, agência, conta, PIX, IBAN, CVV, senha e cartão. Não tira placa, telefone, chassi nem RENAVAM. E essa função entra no lead e no JEV (`src/lib/chat-lead.ts`, `src/lib/chat-jev.ts`), não no prompt. `runChatTurn` chama o modelo com `mensagem: visitorMessage` e o histórico cru (`src/lib/chat-turn.ts`, linhas 533 e 1378, entre outros pontos do mesmo arquivo). `historyToGeminiContents` repassa esse texto (`src/lib/chat-gemini.ts`). O telefone fica de propósito para o modelo decidir `criar_lead` (`chatTurnMayCreateLead` em `src/lib/chat-guard.ts`). Placa, CPF, chassi e RENAVAM digitados na conversa seguem o mesmo caminho, inclusive no atalho de seguro que também chama `generate` com a mensagem crua.

2. **Logout não mata um JWT copiado.** Apagar o cookie (`src/app/api/auth/logout/route.ts`) só afeta aquele navegador. Não existe `sessionEpoch` no `model Admin` (`prisma/schema.prisma`). Quem já copiou o cookie usa a sessão até os 7 dias, ou até a senha mudar (aí o fingerprint cai). O ASVS 7.4.1 pede, para token autocontido, invalidar no servidor, recusar tokens anteriores a uma data por usuário, ou rotacionar um segredo por usuário. Hoje só a troca de senha/e-mail faz isso.

3. **Sete dias sem inatividade.** Não há timeout ocioso nem teto curto. O ASVS 7.3.1 (nível 2) e o 7.1.1 pedem esse limite documentado. O NIST SP 800-63B, citado pelo próprio ASVS, usa 12 horas como reautenticação do AAL2. O painel exporta telefone e placa (`src/app/api/admin/export/route.ts`) e abre CPF no fluxo comercial. Sete dias é janela longa para um cookie roubado num computador da loja.

4. **Origem frouxa ou ausente em mutação com cookie.** `isSameOriginRequest` devolve verdadeiro quando não há `Origin` (`src/lib/admin-request-origin.ts`). Usam essa função, e portanto aceitam POST/DELETE sem `Origin`: login, logout, rascunhos, upload de documentos, assinatura de upload, atividade do lead e dispensa de compatibilidade. O PATCH que marca o carro vendido (`src/app/api/admin/vehicles/[id]/sell/route.ts`) não consulta origem nenhuma. O login ainda aceita corpo que não é JSON (`request.formData()`), ou seja, um POST de formulário simples.

5. **O proxy não repete o fingerprint.** `jwtVerify` em `src/proxy.ts` só confere assinatura e prazo. Não fixa `algorithms: ["HS256"]`. Quem esquece `getSession()` numa rota nova passa no proxy com token já invalidado por troca de senha. Hoje as rotas de dados chamam `getSession()`, então isso é rede de proteção, não um furo aberto. O layout do admin também não chama `getSession()` (`src/app/admin/layout.tsx`). A página de login, que herda esse layout, dispara `ReservationExpiry`, e a action volta no meio se não houver sessão (`releaseExpiredReservations` em `src/app/admin/veiculos/commercial-actions.ts`). Não vaza dado. Vaza a chance de uma página nova esquecer a checagem.

6. **Corpo sem teto antes do parse.** O chat faz `request.json()` e só depois corta a mensagem em 800 caracteres (`src/lib/chat-http.ts`). A venda faz o mesmo (`sell/route.ts`). Um JSON enorme consome a função antes da validação. Compra e IA já leem com teto.

7. **CSP não limita script, base nem objeto.** A política atual é só `frame-ancestors 'self'`. O ASVS 3.4.3 (nível 2) pede, no mínimo, `object-src 'none'`, `base-uri 'none'` e allowlist ou nonce/hash para script. `X-Frame-Options` continua útil, mas o ASVS 3.4.6 trata esse header como obsoleto e não aceita só ele.

8. **`JWT_SECRET` pode ser a própria service role.** Se a variável não estiver definida na Vercel, forjar sessão e administrar o Storage são o mesmo segredo (`src/lib/secrets.ts`). Isso não dá para ver daqui sem ler o ambiente, e este trabalho não lê env de produção.

9. **401 de algumas fotos do admin sem `Cache-Control`.** O arquivo em si sai com `private, no-store`. O 401 de `src/app/api/admin/fotos/jpg/route.ts` e de `src/app/api/admin/veiculos/[id]/fotos/[photoId]/route.ts` não define o header. É pequeno: o corpo é só "Não autorizado".

## O que vale a pena

Cada item é um PR futuro, separado. Nenhum mexe em visual, texto de vitrine, layout ou fluxo que o visitante vê. Onde o arquivo já está em PR aberto, esperar o merge ou combinar com o Lucas.

### 1. Redigir a conversa antes do modelo

- Prioridade: alta.
- Ganho: placa, CPF, telefone, chassi e RENAVAM deixam de ir para Gemini e OpenRouter. A regra da loja passa a valer no único caminho público que hoje a fura. O visitante continua escrevendo do mesmo jeito e o lead continua sendo criado.
- Risco: médio, só no miolo do chat. Se o modelo deixar de ver o telefone, `criar_lead` precisa receber o número pelo servidor, não pelo argumento do modelo. Regex de placa pode marcar um trecho que não é placa; o padrão Mercosul/antigo é estreito. O [#590](https://github.com/lucasgabrielberto0911-cloud/garagem-site/pull/590) mexe em `src/lib/chat-http.ts`. A redação mora em `chat-turn.ts` / `chat-gemini.ts` / `chat-guard.ts`. Dá para fazer em paralelo se não editar `chat-http.ts`.
- Fontes: regra da loja (LGPD: não enviar esses dados à IA). OWASP ASVS 5.0.0 V8.2.3 (acesso por campo). A redação que já existe no painel é a referência interna (`redactPurchaseText`).

Plano:

1. Extrair o telefone no servidor com a mesma expressão de `chatTurnMayCreateLead`, só das falas do visitante, ignorando `wa.me` da loja.
2. Passar ao modelo mensagem e histórico já redigidos. Reusar a lógica de `redactPurchaseText` (placa, CPF, chassi, telefone, RENAVAM, e-mail) num helper de `src/lib/` que o chat e o admin possam importar sem puxar o cliente NVIDIA. Não apagar ano, preço nem km: o regex de documento longo (`\d{8,}`) não pode comer um preço de seminovo se ele tiver 5 ou 6 dígitos; preços brasileiros no chat costumam vir com ponto. Cobrir com teste o preço `64.900` e o ano `2020` intactos, e a placa `ABC1D23` removida.
3. Na hora de criar o lead, ignorar o telefone que o modelo devolver. Gravar o telefone extraído no passo 1. Sem telefone extraído, não criar lead, como hoje quando o número não fecha.
4. Testes em `chat-guard.test.ts` e `chat-turn` (ou o teste HTTP) com CPF, telefone, placa, chassi de 17 caracteres e a palavra RENAVAM, afirmando que o corpo enviado ao `generate` falso não contém os dígitos.

Exemplo, não aplicado:

```ts
// src/lib/sensitive-redaction.ts
export function redactForModel(value: string) {
  return value
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, "[e-mail removido]")
    .replace(/\b[A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2})\b/gi, "[placa removida]")
    .replace(/\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g, "[documento removido]")
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, "[chassi removido]")
    .replace(/(?:\+?55[\s.-]*)?(?:\(\d{2}\)|\b\d{2})[\s.-]*9?\d{4}[\s.-]*\d{4}\b/g, "[telefone removido]")
    .replace(/\b(?:renavam|chassi|cpf|telefone|celular|placa)\s*[:=]?\s*[\w.() +\/-]+/gi, "[dado pessoal removido]");
}
```

O `generate` passaria a receber `mensagem: redactForModel(visitorMessage)` e histórico mapeado pela mesma função. O telefone real fica numa variável local e só entra em `createLead`.

### 2. Encurtar a sessão e fazer o logout valer

- Prioridade: alta para o risco, média para a pressa. Combinar o número com o Lucas antes de codar. Sugestão: absoluto de 12 horas, igual ao marco de reautenticação que o ASVS aponta no NIST para AAL2. Sem idle de 30 minutos: a loja deixa o painel aberto durante o atendimento e um idle curto atrapalha a venda.
- Ganho: cookie copiado morre no mesmo dia. Sair do painel invalida também a cópia.
- Risco: quem está no meio de um cadastro entra de novo no dia seguinte. O rascunho automático já guarda o formulário; a mensagem de sessão expirada já existe. Exige coluna nova em `Admin` e migration em `supabase/migrations` com rollback. Não rodar isso em produção daqui.
- Fontes: OWASP ASVS 5.0.0 V7.3.1, V7.4.1 e V7.4.3. NIST SP 800-63B (reautenticação; o ASVS usa esse documento como referência do desvio que precisa ser justificado).

Plano:

1. `Admin.sessionEpoch Int @default(0)`.
2. Incluir `epoch` no JWT em `createSessionToken`. `getSession` só aceita se `epoch` bater com o banco. O fingerprint de senha continua.
3. Logout, troca de senha e troca de e-mail incrementam `epoch` na mesma transação em que a senha muda. Um incremento só já mata os outros aparelhos, que é o que o V7.4.3 pede como opção depois da troca de fator.
4. `SESSION_MAX_AGE` passa a 12 horas, no cookie e no `setExpirationTime`. Documentar o número neste arquivo ou em `docs/areas/infra.md` (isso fecha o V7.1.1).
5. Teste: token com epoch velho não volta sessão; logout incrementa; senha nova também.

Não colocar essa consulta no `proxy.ts`. O proxy roda em toda navegação do admin. `getSession` já bate no banco uma vez por request, com `cache()` do React. Duplicar a leitura no proxy gasta outra ida ao Postgres sem fechar furo que o passo 2 não feche.

### 3. Exigir `Origin` em toda mutação com cookie

- Prioridade: média. Não é um CSRF clássico explorável de outro site, no navegador atual. O cookie é `SameSite=Lax`, então o POST cross-site não leva a sessão. `Content-Type: application/json` dispara preflight, e a API não reflete `Access-Control-Allow-Origin`. O ganho real é o caso que o ASVS 3.5.1 trata como nível 1: não confiar na ausência de `Origin`, e não deixar o PATCH da venda fora do padrão. Também cobre formulário simples no login, que hoje aceita `formData`.
- Ganho: uma política só. Subdomínio same-site (se um dia existir) deixa de conseguir POST sem `Origin`.
- Risco: baixo no painel, que usa `fetch` do mesmo host (o navegador manda `Origin`). Testes que montam `Request` sem `Origin` passam a esperar 403. Não aplicar em API com Bearer (`/api/internal/*`, cron): o chamador é servidor e não manda `Origin`. Não editar `src/app/api/auth/login/route.ts` enquanto o #589 estiver aberto; a mesma troca entra nesse PR ou no seguinte, no mesmo arquivo. Não editar `chat-http.ts` nem `src/app/api/vender/photos/route.ts` enquanto #590 e #591 estiverem abertos.
- Fontes: OWASP ASVS 5.0.0 V3.5.1 e V3.5.2. [Cheat Sheet de CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) (SameSite é defesa em profundidade; `Origin` ausente não deve ser tratado como mesma origem em mudança de estado). O próprio teste `mutação autenticada exige Origin válido` em `src/lib/admin-reliability.test.ts` já descreve `hasTrustedMutationOrigin`.

Plano: trocar `isSameOriginRequest` por `hasTrustedMutationOrigin` no POST/PATCH/DELETE de logout, rascunhos, arquivos, assinatura de arquivo, atividade de lead, compatibilidade de pedidos e venda. Manter `isSameOriginRequest` para quem só precisa rejeitar origem hostil quando o header existe. No login, a mesma função, quando o #589 liberar o arquivo. Teste novo do PATCH de venda: sem `Origin` e com `Origin` de outro host respondem 403 antes de abrir transação.

### 4. Teste que impede rota admin sem sessão

- Prioridade: alta pelo custo, não pela falha atual. Não há rota admin encontrada sem `getSession` ou `withPurchaseAccess`. O valor é não deixar a próxima rota nascer só com o proxy.
- Ganho: o CI quebra se alguém exportar `POST`/`GET` em `src/app/api/admin/**/route.ts` ou `"use server"` em `src/app/admin/**` sem `getSession(`.
- Risco: baixo. Allowlist explícita só se um dia existir rota pública de propósito. Login da API fica em `/api/auth/login`, fora dessa pasta.
- Fontes: OWASP ASVS 5.0.0 V8.2.1 (função restrita a quem tem permissão). O proxy sozinho não implementa o fingerprint.

Plano: um teste em `src/lib/` que lê os arquivos (sem banco) e falha com o caminho. O mesmo teste pode exigir `hasTrustedMutationOrigin` nos métodos que não são GET, quando o item 3 tiver entrado. Antes disso, não misturar as duas exigências no mesmo assert, senão o teste fica vermelho de propósito no meio do caminho.

### 5. `object-src` e `base-uri` na CSP

- Prioridade: média, lote pequeno de cabeçalho.
- Ganho: fecha o pedaço barato do ASVS 3.4.3. `base-uri 'none'` impede `<base href>` injetado de reescrever links. `object-src 'none'` impede plugin/Flash legado. Não muda o que o visitante vê.
- Risco: baixo. Não incluir `script-src`, `form-action` nem nonce neste lote. Next, pixel da Meta e o clique do WhatsApp dependem de script e de navegação que uma allowlist apertada quebra sem medição. `form-action 'self'` quebraria qualquer formulário que postasse fora do host.
- Fontes: OWASP ASVS 5.0.0 V3.4.3 e V3.4.6. [Cheat Sheet de cabeçalhos](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).

Plano: em `next.config.mjs`, a política passa a `frame-ancestors 'self'; base-uri 'none'; object-src 'none'`. Teste que lê a string do config, para não regressar para só `frame-ancestors`. Medir no preview, com a label `preview` só no push final, a home, a ficha e o painel: pixel, WhatsApp e login.

### 6. Teto de corpo no chat e na venda

- Prioridade: média.
- Ganho: um POST grande morre em 413 antes do `JSON.parse` e antes da transação de venda.
- Risco: baixo se o teto for folgado. Chat: mensagem de 800 caracteres, histórico de 12 turnos e ids. 32 KB cabe. Venda: o corpo é o formulário comercial, não foto. 64 KB, igual à compra, cabe. Coordenar o chat com o #590 porque os dois tocam `chat-http.ts`.
- Fontes: OWASP ASVS 5.0.0 V4.2 (mensagem HTTP grande demais) e o padrão já usado em `purchaseBody` / rota de IA.

Plano: copiar o leitor com `getReader()` e teto de `purchase-http.ts`, sem compartilhar a função se isso puxar compra para o chat. 413 com `Retry-After` não é obrigatório aqui; 413 basta.

### 7. Confirmar `JWT_SECRET` na Vercel

- Prioridade: alta se estiver vazio; nenhum código se já existir.
- Ganho: vazar a service role deixa de permitir forjar o cookie do admin.
- Risco: ao definir um segredo novo, todo mundo entra de novo. Uma vez. Não imprimir o valor. Não alterar env por agente; o Lucas cola na Vercel.
- Fontes: `src/lib/secrets.ts`. OWASP ASVS 5.0.0, capítulo de criptografia: segredo de sessão separado do segredo de armazenamento.

Não há PR de código. Só a checagem.

## O que não vale a pena

**Tratar o CSRF do painel como emergência.** Com `SameSite=Lax`, POST cross-site não envia o cookie. JSON cross-origin não passa do preflight. O item 3 vale pela consistência e pelo login em formulário, não porque um site qualquer já consiga vender um carro. Um token CSRF paralelo ao `Origin` duplicaria o que `hasTrustedMutationOrigin` já faz e obrigaria todo `fetch` do painel a mudar.

**HSTS no `next.config.mjs`.** A Vercel já manda `Strict-Transport-Security: max-age=63072000` no domínio próprio, e `includeSubDomains; preload` em `*.vercel.app`. Encurtar ou duplicar não melhora. `includeSubDomains` no domínio da loja só vale se todo subdomínio for HTTPS para sempre. Fonte: [Encryption and TLS](https://vercel.com/docs/cdn-security/encryption) e [Response headers](https://vercel.com/docs/headers/response-headers).

**CSP com nonce em cada script, COOP e CORP.** Nonce no App Router, no pixel e nos scripts de terceiros é um projeto de medição, não um ajuste de cabeçalho. `Cross-Origin-Opener-Policy: same-origin` pode quebrar `window.open` do WhatsApp. CORP restritivo pode quebrar imagem e o feed. O ganho do item 5 é o que cabe agora.

**Comparação em tempo constante do `CRON_SECRET` como PR.** O exemplo oficial da Vercel é `authHeader !== \`Bearer ${cronSecret}\``. O ASVS 11.2.4 é nível 3. Pela rede, o tempo de uma string curta não entrega o segredo. O código já falha fechado se a env não existe. Se alguém for editar essa rota por outro motivo, aí sim usa o mesmo `timingSafeEqual` de `internal-auth.ts`. Sozinho, o diff não paga o review.

**Fingerprint dentro do proxy.** Segunda leitura do `Admin` em todo clique, no runtime do proxy, para repetir o que `getSession` faz. O item 4 pega o esquecimento futuro com teste, que é mais barato.

**Trocar a leitura do IP.** O primeiro `x-forwarded-for` está alinhado à Vercel, que sobrescreve o header. Passar ao último IP, como se a plataforma só acrescentasse, junta limites ou confia em valor do cliente. Fonte: [Request headers / x-forwarded-for](https://vercel.com/docs/headers/request-headers) e o comentário em `src/lib/client-ip.ts`.

**RBAC, IdP ou MFA pago.** Existe um papel: admin da loja. Rascunho já é por `adminId`. Cliente, venda e exportação são da operação inteira; separar "quem vê CPF" sem um segundo papel real só acrescenta negação falsa no balcão. Provedor de identidade pago está fora. TOTP caseiro só se o Lucas pedir: trava a entrada quando o celular fica na gaveta e não há segundo fator de recuperação hoje.

**Rate limit em todo GET do admin.** O operador legítimo é quem toma 429 no meio do cadastro. IA e compra já têm teto. Exportar 10 mil vendas exige sessão. O abuso anônimo que importa (chat, funil, leads, JPEG) já falha fechado.

**Rate limit novo em `/api/estoque`.** A resposta é `public, s-maxage=120`. A CDN absorve a URL repetida. Limitar por IP na função não segura quem varia lixo na query para furar o cache, e esse furo é custo de invocação, não vazamento: o filtro ignora parâmetro desconhecido e o JSON é o mesmo card público. Se um dia doer na cota, a correção é canonicalizar a query, não um balde de login.

**Algoritmo do JWT como PR isolado.** O `jose` 6 rejeita `alg: none`. Com segredo simétrico, o conjunto aplicável é HMAC. Confusão RS256/HS256 precisa de chave pública usada como HMAC; aqui a chave é simétrica (`src/lib/secrets.ts`). Fixar `algorithms: ["HS256"]` em `jwtVerify` e no proxy é uma linha certa e quase sem risco. Entra de carona no PR da sessão. Sozinho, não muda o ataque possível. Fonte: [VerifyOptions do jose](https://github.com/panva/jose/blob/main/docs/types/interfaces/VerifyOptions.md) (`algorithms` opcional; `none` nunca é aceito).

**Revogar sessão com denylist de jti.** `sessionEpoch` no usuário cobre logout e troca de senha com uma coluna. Uma tabela de tokens revogados cresce, precisa de limpeza e não é melhor para um painel de uma loja.

**Fechar o health público.** `{ ok: true|false }` não mostra host nem schema. O `count` do admin só diz se o banco responde. Monitor de uptime precisa desse 200. O ramo autenticado, com host e dica de pooler, fica para quem já entrou.

**Impedir a transcrição de áudio.** O áudio da operação pode falar um CPF. Não dá para redigir o som antes do Whisper. O código já evita NVIDIA, limita tipo e não loga a transcrição. O residual é o contrato com a OpenAI, não um filtro novo.

**Cache-Control no 401 das fotos.** O arquivo autenticado já é `private, no-store`. O 401 é uma frase. Não justifica PR. Se o item 5 tocar cabeçalhos, dá para acrescentar o header nesses dois 401.

## Ordem, se for implementar

1. Checagem operacional do `JWT_SECRET` (sem PR).
2. PR do chat: redação antes do modelo, sem mudar a tela. Esperar ou desviar de `chat-http.ts` por causa do #590.
3. PR da sessão: 12 horas, `sessionEpoch`, logout e `algorithms: ["HS256"]`. Só depois do Lucas aceitar as 12 horas.
4. PR de origem nas mutações com cookie, menos os arquivos dos PRs #589, #590 e #591.
5. PR do teste estático de `getSession` mais `base-uri` / `object-src`.
6. PR do teto de corpo, junto do chat se o #590 já tiver merged; senão, só a rota de venda.

Nenhum desses PRs leva label `preview` até o último push, e nenhum faz merge.

## Fontes

- OWASP ASVS 5.0.0: [V3 frontend](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md) (V3.4.3, V3.4.6, V3.5.1, V3.5.2), [V7 sessão](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x16-V7-Session-Management.md) (V7.1.1, V7.3.1, V7.4.1, V7.4.3), [V4 API](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x13-V4-API-and-Web-Service.md), [V8 autorização](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md). CSV oficial dos requisitos: [ASVS 5.0.0 en.csv](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv).
- [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- [OWASP REST Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) (cabeçalhos quando o cliente é o navegador).
- [jose VerifyOptions](https://github.com/panva/jose/blob/main/docs/types/interfaces/VerifyOptions.md).
- Vercel: [x-forwarded-for](https://vercel.com/docs/headers/request-headers), [HSTS](https://vercel.com/docs/cdn-security/encryption), [cron com CRON_SECRET](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs).
- Next.js: Server Actions verificam a origem da mutação. Documentação de segurança do framework: [Data Security](https://nextjs.org/docs/app/guides/data-security).
