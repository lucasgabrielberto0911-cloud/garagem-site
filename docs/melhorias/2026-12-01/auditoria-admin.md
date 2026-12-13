# Auditoria do painel: quem mudou preço, status ou fotos, e quando

Data: 2026-12-01. Escopo: **somente pesquisa**. Nenhum código do site, visual, texto, layout ou fluxo foi alterado neste PR.

Pedido original: log de auditoria das ações no admin (quem mudou preço, status ou fotos, e quando) com tela de consulta. Pedido do Lucas: não mudar o padrão nem o DNA do site; entregar diagnóstico e plano, sem implementar.

Loja: Garagem (domínio suagaragem.net). Área: admin. PRs abertos conferidos (#577, #582–#595 e posteriores na lista): nenhum cobre tela de consulta de `AdminAudit` nem append-only da tabela. `bash scripts/agentes-conflitos.sh` sobre os arquivos atuais de auditoria não apontou sobreposição com esses PRs.

## Resumo

O painel **já grava** um histórico interno (`AdminAudit`) com autor, entidade, ação, JSON de mudanças e horário. Preço e status de anúncio entram nesse log na maior parte dos fluxos. Há uma lista nas últimas 50 linhas em **Minha conta**, recolhida, sem filtro.

O que o pedido pede e **ainda não existe** de forma utilizável: (1) evento explícito de **fotos**; (2) **consulta** com filtro por pessoa, período, tipo e anúncio; (3) trilha **append-only** no Postgres; (4) rótulos para `vehicle.price` e ações comerciais.

Não vale, neste momento, SIEM, hash-chain, segundo banco, produto pago de log nem tela nova no menu: isso muda o DNA do painel e custa cota Vercel/Hobby sem fechar a lacuna principal (consulta + fotos + imutabilidade leve).

---

## 1. O que já está bom e é válido

### 1.1 Modelo e isolamento

Tabela `AdminAudit` desde a migration `supabase/migrations/20261003000100_admin_workspace_v2.sql`: `id`, `adminId`, `entityId`, `action`, `changes` (JSON), `createdAt`. Índices em `(entityId, createdAt)` e `(createdAt)`. Comentário no Prisma: *“Histórico interno sem senhas, documentos ou dados de contato.”* RLS ligado; `anon`/`authenticated` sem GRANT (reforço em `20261021000100_rls_hardening.sql`). O layout do admin manda `noindex` (`src/app/admin/layout.tsx`). Isso atende o recorte “log da aplicação, não da vitrine” e o CWE-532 no sentido de **não** jogar o histórico para o público.

Helper único `recordAdminAudit` em `src/lib/admin-audit.ts`, usado dentro de `$transaction` nas actions — a linha de auditoria nasce ou some junto com a mutação (fail-closed da transação, alinhado ao OWASP A09:2025).

### 1.2 Quem / o quê / quando já existem no dado

| Evento | Onde | O que guarda | Serve para o pedido? |
|---|---|---|---|
| `vehicle.price` | `updateVehiclePrice` em `veiculos/actions.ts` | `price.before` / `price.after` + `adminId` + `createdAt` | **Sim**: preço rápido na lista |
| `vehicle.status` | `markVehicleAsSold`, `setVehicleStatus`, lote, API `sell` | `status.before` / `status.after` | **Sim**: status dedicado |
| `vehicle.update` | `updateVehicle` (Salvar anúncio) | preço e status antes/depois **sempre**, mesmo sem mudança | **Parcial**: preço/status no JSON; fotos não |
| `vehicle.create` | criação | preço e status atuais, sem contagem de fotos | Parcial |
| `vehicle.purchase` | `ops-actions.ts` | preço de compra before/after | Fora do pedido, mas válido |
| `sale.*`, `promissory.*`, `customer.*` | vendas, notas, clientes | ações comerciais; clientes **sem copiar contato** | Válido (LGPD); não é preço/status/fotos |
| `commercial.reserve` e `commercial.<op>` | `commercial-actions.ts` | reserva com `customerId`+sinal; demais ops só `{ operation }` | Status de reserva **indireto**; preço comercial **sem valor** |
| `VehiclePriceHistory` | selo “baixou o preço” | série de preços **sem autor** | **Não** substitui auditoria |

A lista em `AdminAuditHistory` (`src/components/admin/AdminAuditHistory.tsx`) já mostra **nome da conta** (join em `Admin`) e data em Brasília (`adminDate`). Exclui `site:*` (funil público misturado na mesma tabela). Senhas não entram (`admin.password-change` grava `{}`).

### 1.3 O que a pesquisa de mercado confirma que o repo já faz certo

- Trilha de transação de alto valor (preço, status, venda, exclusão) na mesma transação da mudança: [OWASP Top 10:2025 A09](https://github.com/OWASP/Top10/blob/master/2025/docs/en/A09_2025-Security_Logging_and_Alerting_Failures.md).
- Não logar contato de cliente no histórico: comentário do schema + `customer.update` só com nomes de campos. Alinha a [CWE-532](https://cwe.mitre.org/data/definitions/532.html) e à cheat sheet de logging da OWASP (*do not log too much*).
- Log de aplicação separado da vitrine; leitura só com sessão admin.

---

## 2. Lacunas (em relação ao pedido)

### 2.1 Fotos — a lacuna principal de dado

`updateVehicle` reconcilia fotos (`reconcileAdminPhotos`) e persiste create/update/delete, mas o `recordAdminAudit` seguinte só manda preço e status. Inclusão, remoção, reordenação e substituição **não geram evento**. Cadastro novo também não registra quantidade de fotos.

Consequência: a pergunta “quem tirou / trocou a capa, e quando?” **não tem resposta** no `AdminAudit`. URLs de Storage **não devem** ser a solução (egress, possível placa na imagem, CWE-532). O payload correto é contagem: `added`, `removed`, `reordered`, `replaced`, `beforeCount`, `afterCount`.

### 2.2 Preço e status — buracos de cobertura

- Ajuste de preço pela aba Operação (`commercial` `operation === "price"`): grava `VehiclePriceHistory` e um `commercial.price` **sem before/after**. Não grava `vehicle.price`. O histórico da conta, se mostrar a ação, cai no rótulo genérico “Alteração registrada” e **sem valor**.
- Reserva / cancelamento de reserva mudam `Vehicle.status` e só auditam `commercial.reserve` / `commercial.cancel-reservation`. Dá para inferir, mas um filtro “status” em `vehicle.status` **não vê** esses casos.
- `vehicle.update` registra preço/status mesmo quando iguais. Ruído na consulta; não distingue “só mudou a legenda”.

### 2.3 Tela de consulta — a lacuna principal de uso

O único UI é o card **recolhido** “Histórico de alterações” em `/admin/conta`:

- últimos **50** registros globais, sem paginação;
- sem filtro por tipo (preço / status / fotos), pessoa, período ou anúncio;
- sem link para o veículo;
- rótulos só para create/update/status/purchase/sale — **não** há `vehicle.price` nem `vehicle.photos`;
- `describe()` ignora qualquer chave que não seja preço/status/compra/venda.

Isso **não** é uma tela de consulta. O item não está no menu (`AdminShell`). A ajuda do painel (`ajuda-painel.ts`) não cita auditoria.

### 2.4 Integridade do log

OWASP A09:2025 pede trilha com controle de integridade (*append-only database tables or similar*). Hoje:

- Prisma e o role `postgres` da app **podem** `UPDATE`/`DELETE` em `AdminAudit` (e2e faz `deleteMany` na limpeza);
- não há trigger `BEFORE UPDATE OR DELETE`;
- não há índice `(action, createdAt)` nem `(adminId, createdAt)` — a consulta filtrada faria seq scan em volume maior;
- eventos de funil (`site:whatsapp` etc. em `/api/funil`) compartilham a tabela: mistura trilha de staff com telemetria.

### 2.5 LGPD na gravação (não na vitrine)

`recordAdminAudit` **não sanitiza** chaves. `commercial.reserve` guarda `customerId`. Não é CPF/telefone/placa, mas é identificador. Qualquer action futura que passe `plate` / URL de foto no JSON entra no log sem filtro. A regra do repo (não mandar placa, CPF, telefone, chassi, RENAVAM para IA) está ok hoje porque o log **não vai para IA**; o risco é persistir PII no Postgres se alguém estender o `changes` sem disciplina.

---

## 3. O que vale a pena melhorar

Prioridade = impacto na pergunta “quem / o quê / quando” × esforço, **sem** mudar DNA visual do site público e com mudança mínima no painel.

### P1 — Evento `vehicle.photos` na mesma transação do Salvar

| | |
|---|---|
| **Ganho** | Fecha a única dimensão do pedido que hoje é cega. Permite reconstruir “tirou 2, subiu 1, reordenou capa”. |
| **Risco** | Baixo se o JSON for só contagem (sem URL). Migration **não** é obrigatória. Volume: no máximo 1 linha extra por salvamento que mexeu em foto. |
| **DNA** | Zero na vitrine. No admin, nenhum layout novo se a consulta continuar no card atual (ver P1b). |
| **Fontes** | OWASP A09 (transações de alto valor); cheat sheet (*audit trails: data modification*); não logar demais. |

Esboço (futuro; **não aplicado**):

```ts
const photoChanges = summarizeAdminPhotoPlan(currentPhotos, photoPlan);
if (photoChanges) {
  await recordAdminAudit(tx, session.adminId, id, "vehicle.photos", photoChanges);
}
```

`summarizeAdminPhotoPlan` deriva de `reconcileAdminPhotos` já existente: se `create`, `deleteIds` e updates de `order`/`url` estiverem vazios, retorna `null`.

No cadastro: `photoCount` em `vehicle.create` **ou** um `vehicle.photos` com `beforeCount: 0`. Preferir o evento dedicado para o filtro “fotos” não precisar de JSON path.

### P1b — Consulta utilizável **no card que já existe**, sem rota nem item de menu

| | |
|---|---|
| **Ganho** | Atende “tela de consulta” sem redesenhar o painel: GET `?tipo=&admin=&de=&ate=&q=` na própria `/admin/conta`, lista paginada, rótulos de `vehicle.price` / `vehicle.photos`, link interno `/admin/veiculos/[id]` só se o id existir. |
| **Risco** | Médio de *scope creep* se virar página nova no `AdminShell` (quebra `e2e/admin-navegacao.spec.ts`, muda grupos do menu). Ficar em Minha conta **preserva DNA**. |
| **Fontes** | NIST SP 800-92: gerar log não basta; é preciso **analisar** o que importa. OWASP: não logar demais — filtrar preço/status/fotos por padrão, esconder `site:*`. |

Índices novos **só** se a lista filtrada for lenta; volume atual de uma loja pequena provavelmente cabe nos índices `(createdAt)` e `(entityId, createdAt)`. Medir antes.

### P1c — `vehicle.price` / `vehicle.status` nos fluxos que hoje só têm `commercial.*`

| | |
|---|---|
| **Ganho** | Filtro por ação fica verdadeiro: reserva, cancelamento e redução sugerida aparecem como status/preço, com before/after. |
| **Risco** | Duas linhas por operação (`commercial.reserve` + `vehicle.status`). Aceitável; não apagar o evento comercial (já tem e2e). |
| **Onde** | `commercial-actions.ts` nos ramos `price`, `reserve`, `cancel-reservation`. |

### P2 — Sanitizar na gravação (`recordAdminAudit`)

Lista fechada de chaves bloqueadas: `plate`, `placa`, `cpf`, `phone`, `telefone`, `chassis`, `chassi`, `renavam`, `email`, `url`, `photoUrl`, `photoUrls`, `thumbnailUrl`. Recursivo. Teste unitário com payload proibido.

| | |
|---|---|
| **Ganho** | Defesa permanente contra PII no JSON, inclusive se uma action futura errar. |
| **Risco** | Baixíssimo. Não muda UI. Pode omitir `customerId` de reserva se a política apertar — decidir com o Lucas (hoje identifica o cliente da reserva sem telefone). |
| **Fontes** | CWE-532; OWASP Logging Cheat Sheet (*sensitive data*); LGPD art. 6º, princípios da necessidade e da segurança (Lei 13.709/2018). |

### P2 — Trigger append-only (migration **escrita, não aplicada**)

```sql
CREATE OR REPLACE FUNCTION public.admin_audit_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AdminAudit é somente inclusão';
END;
$$;
CREATE TRIGGER admin_audit_append_only
  BEFORE UPDATE OR DELETE ON "AdminAudit"
  FOR EACH ROW EXECUTE FUNCTION public.admin_audit_append_only();
```

| | |
|---|---|
| **Ganho** | Integridade no motor, não no ORM. OWASP A09 cita explicitamente append-only. |
| **Risco** | **Quebra os e2e** que fazem `adminAudit.deleteMany` na limpeza. O job de migrations do CI aplica o SQL duas vezes: precisa rollback documentado e e2e passando a **não** apagar auditoria (ou usar role/setting de arquivo, no estilo `SET LOCAL`). Superuser ainda pode `DROP TRIGGER` — suficiente para Hobby, não para compliance bancário. |
| **Quando** | Depois que P1/P1b existirem e os testes de limpeza forem redesenhados. Não no mesmo PR que muda menu. |

### P3 — Índices `(action, createdAt)` e `(adminId, createdAt)`

Só depois de haver filtro real e se `EXPLAIN` no banco local mostrar seq scan. Sem consulta, o índice é custo de escrita à toa (NIST 800-92: logar o que importa, equilibrar recurso).

---

## 4. O que **não** vale a pena (e por quê)

| Ideia | Por quê não agora |
|---|---|
| **Página nova `/admin/auditoria` + item no menu** | Muda o DNA do painel (grupos do `AdminShell`, atalhos, e2e de navegação, guia da IA). O pedido de consulta cabe no card de Minha conta. Menu novo é PR próprio, com ok do Lucas. |
| **Hash-chain / assinatura RFC 3161 / segundo Postgres / S3 Object Lock** | Níveis 2–3 de imutabilidade ([Ionize cookbook](https://ionize.io/docs/cookbook/defensive-security/audit-log-immutability)). Ameaça real aqui é engano interno (“quem baixou o Civic?”), não atacante apagando trilha após comprometer o superuser do Supabase. Custo e operação desproporcionais ao Hobby; cria serviço/infra nova (vedado neste recorte). |
| **Produto pago de SIEM / log** | Regra do pedido: não criar serviço pago. A09 pede *alerting*; para uma loja com poucos atendentes, a consulta humana no card basta. |
| **Alertas em tempo real, SOC, DAST gerando alarme** | A09 lista isso para apps com ataque contínuo. Volume e equipe da Garagem não sustentam playbook de alerta sem maré de falso positivo (o próprio A09 avisa). |
| **Usar `VehiclePriceHistory` como auditoria** | Não tem `adminId`. Serve ao selo público. Misturar os dois corrompe o selo ou o log. Manter separado (cheat sheet: audit trail ≠ log operacional). |
| **Logar URL, bytes ou hash de cada foto** | Egress do Storage já estourou a cota; placa pode aparecer na foto; viola a regra de egress e CWE-532. Contagem resolve a pergunta de negócio. |
| **Logar placa / CPF / telefone / chassi / RENAVAM “para conferir”** | LGPD + regra do repo. O log já evita contato em clientes; não reabrir. |
| **Auditar cada visualização da própria lista** | OWASP cita *audit trail for log access*. Com 1–3 contas, cada refresh em Minha conta polui o mesmo stream que se quer ler. Só faria sentido com RBAC e volume de acessos. |
| **Migrar funil `site:*` para outra tabela neste ciclo** | Melhora conceitual (separar telemetria de trilha). Mexe em `/api/funil`, `admin-funnel`, carros parados. Fora do pedido; risco de regressão no dashboard. A consulta deve **continuar excluindo** `site:*`. |
| **FORCE RLS / revogar DELETE do role `postgres`** | A app **é** o owner. FORCE sem papel separado derruba o Prisma. Papel insert-only é P3+ com mudança de conexão — infra, não este tema. |
| **Enviar o histórico para a IA do painel** | A ajuda é estática (`ajuda-painel.ts`) de propósito. Mandar `changes` para modelo viola a regra de PII e o desenho atual. |
| **Simplificar o log para um `console.log`** | Qualidade: a tabela transacional já é o desenho certo. Não trocar por arquivo de Function (volátil no Hobby). |

---

## 5. Plano de implementação (quando o Lucas autorizar código)

Um PR, área `admin`, **sem** item novo de menu na primeira entrega. Migration só se for o trigger (arquivo em `supabase/migrations`, **não aplicar**). Preview Vercel desnecessário.

1. Extender `reconcileAdminPhotos` com `summarizeAdminPhotoPlan` (contagens, teste no `admin-photo-reconcile.test.ts`).
2. Em `updateVehicle` / `createVehicle`, gravar `vehicle.photos` na **mesma** transação; em `commercial-actions`, gravar `vehicle.price` / `vehicle.status` com before/after nos ramos que mudam esses campos.
3. Sanitizar em `recordAdminAudit` (teste com placa/CPF/telefone/chassi/RENAVAM/URL).
4. Completar rótulos e `describe` em `AdminAuditHistory`; paginar; filtros GET só na `/admin/conta` (tipo preço/status/fotos, conta, datas Brasília, busca marca/modelo/id). Manter card no tema atual (`Card`, `text-muted`). Não tocar `globals.css` nem o site público.
5. Só então: migration append-only + ajuste dos `deleteMany` de e2e (lixo de teste em tabela que não apaga mais — usar banco descartável ou não criar linhas órfãs).
6. Validação: `npm test`, `npm run lint`, `tsc`; e2e `admin-auditoria*.spec.ts` e `admin-navegacao` **sem** rota nova. `npm run build` pode falhar por `DATABASE_URL` local; CI decide.

Fora desse lote: índices, página `/admin/auditoria`, ajuda da IA, hash-chain.

---

## 6. Fontes

1. [OWASP Top 10:2025 A09 — Security Logging and Alerting Failures](https://github.com/OWASP/Top10/blob/master/2025/docs/en/A09_2025-Security_Logging_and_Alerting_Failures.md) — trilha de transação, append-only, não vazar PII no log, fail-closed.
2. [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) — o quê logar, separar audit de debug, proteção em repouso, não logar demais.
3. [NIST SP 800-92 — Guide to Computer Security Log Management](https://csrc.nist.gov/pubs/sp/800/92/final) — gerar, guardar, **analisar** e descartar; equilibrar volume × recurso.
4. [CWE-532: Insertion of Sensitive Information into Log File](https://cwe.mitre.org/data/definitions/532.html).
5. [Lei 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) — necessidade e segurança no tratamento.
6. [Ionize: Tamper-evident audit logs](https://ionize.io/docs/cookbook/defensive-security/audit-log-immutability) — níveis (trigger → banco separado → object lock); só o nível 1 cabe aqui.
7. [Append-only no Postgres (trigger)](https://docs.getimmutable.dev/trust/append-only) — por que o ORM não basta.
8. Código deste repo: `prisma/schema.prisma` (`AdminAudit`), `src/lib/admin-audit.ts`, `src/components/admin/AdminAuditHistory.tsx`, `src/app/admin/veiculos/actions.ts`, `commercial-actions.ts`, `src/lib/vehicle-price-history.ts`, `supabase/migrations/20261003000100_admin_workspace_v2.sql`.

---

## 7. Decisão sugerida

Não implementar agora. Quando for código: **P1 + P1b + P1c + sanitização**, sem página nova e sem serviço novo. Trigger append-only num PR seguinte, depois de redesenhar a limpeza dos e2e. Hash-chain, SIEM e menu novo ficam de fora.
