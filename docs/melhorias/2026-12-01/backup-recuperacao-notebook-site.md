# Backup e recuperação: notebook da loja (Windows + OpenClaw) e site

Data: 2026-12-01. Área: `infra` / operação. **Só pesquisa.** Não muda visual, textos, layout nem fluxos do site.

Marca nas artes: **Garagem**. Domínio: `suagaragem.net`. Este texto é runbook interno; não cria ocorrência visível da marca no site.

## Resumo

O site já tem um “espelho” forte do **código** (GitHub + Vercel). O que falta, e é o que realmente derruba a loja, é um plano 3-2-1 para: (1) o **Postgres de produção** e os **objetos** (fotos no R2, legado e documentos no Supabase Storage); (2) o **notebook Windows** que hospeda o OpenClaw; (3) **segredos** que a Vercel não devolve depois de marcados como Secret. Durabilidade do provedor (R2 “onze noves”, Postgres gerenciado) **não** é backup: não protege exclusão acidental, conta comprometida nem ransomware.

Este documento separa o que já vale, as lacunas, o que vale melhorar, o que **não** vale, e um plano de implantação com comandos de exemplo. Nada disso cria serviço pago novo. PITR do Supabase (~US$ 100/mês) e backup comercial de SaaS ficam explícitos como **fora** do escopo.

PRs abertos conferidos antes de escrever (`#577`, `#582`–`#595` e os de pesquisa `#596`–`#622`): nenhum cobre backup/recuperação. `#577` é o painel WPF Windows (só leitura); `#620` é pesquisa de web search do Claw. Este arquivo é só `docs/melhorias/2026-12-01/backup-recuperacao-notebook-site.md`.

---

## 1. Mapa do que existe hoje (código e provedores)

Inventário a partir do repositório. O notebook físico **não** foi inspecionado nesta pesquisa; a seção 2 traz a lista para o Lucas preencher numa tarde.

### 1.1 Site (fonte da verdade e o que é regenerável)

| Ativo | Onde vive | Já é cópia? | Regenerável? |
| --- | --- | --- | --- |
| Código Next.js, Prisma, migrations, e2e | GitHub `garagem-site` | Sim: remoto Git + clones | Sim, a partir do Git |
| Schema e SQL | `prisma/schema.prisma`, `supabase/migrations/` | No Git | Sim |
| Deploy, Functions `gru1`, domínio | Vercel Hobby | Não é backup; é o runtime | Redeploy a partir do Git |
| Variáveis de ambiente | Vercel (Production / Preview / Development) | Parcial: Config dá para ler; **Secret é write-only** | Só se houver cofre fora da Vercel |
| Postgres (estoque, clientes, vendas, leads, depoimentos, settings, auditoria, promissórias, FIPE…) | Supabase `sa-east-1` | Só se o plano for Pro+ (backup diário 7 dias). **Free: zero backup automático** | Não. Dump lógico é a cópia |
| Fotos **novas** | Cloudflare R2 (`R2_BUCKET`, ADR 0005) | Durabilidade alta, **sem versionamento S3** | Não. Objeto sobrescrito some |
| Fotos **legado** | Bucket público `veiculos` (Supabase Storage) | Dump do banco **não** inclui bytes | Não; download consome egress |
| Comprovantes / docs de veículo | Bucket privado `documentos` (`docs/documentos-privados.md`) | Idem | Não |
| Metadados de Storage | Tabelas do schema `storage` no projeto | Dump padrão da CLI **exclui** schemas gerenciados | Recriar buckets + relistar objetos |
| Cache ISR / `unstable_cache` | Vercel | Não precisa backup | Revalidate / TTL 3600 s |
| Feed Meta `/api/meta/catalog.csv` | Gerado na hora + CDN | Não | Recalcula do banco |
| Redis Upstash (rate limit) | Opcional | Não | Contador em memória se faltar |
| Issues/PRs/Actions do GitHub | GitHub | Código sim; metadados do forge **não** estão no `git clone` | Aceitável perder; código não |

Modelos Prisma que concentram **dado de negócio irrecuperável** se o banco sumir: `Vehicle`, `Photo`, `VehicleCost`, `VehicleDocument`, `Customer`, `Sale`, `LeadVenda`, `Testimonial`, `SiteSettings`, `CommercialDocument`, `PromissoryNote`, `AfterSaleTask`, `PurchaseEvaluation`, `AdminDraft`, `AdminAudit`, entre outros (`prisma/schema.prisma`). Depoimentos (`Testimonial`) entram no dump: **não** se “otimiza” backup omitindo-os.

### 1.2 O que o dump do Supabase **não** cobre

A documentação oficial é explícita:

- Planos Free **não** têm backup automático nem PITR. Recomendação do próprio Supabase: `supabase db dump` periódico + cópia off-site.
- Backups diários (Pro: 7 dias; Team: 14; Enterprise: até 30) **não incluem objetos** do Storage: só metadados. Restaurar um dump antigo **não** traz foto apagada depois do dump.
- `supabase db dump` (CLI atual) exclui schemas gerenciados (`auth`, `storage`, extensões). O dump padrão **não traz dados** — é preciso `--data-only` (e um dump de schema, ou as migrations do Git).
- Apagar o **projeto** no Dashboard apaga também os backups que o Supabase guardava.

### 1.3 Notebook Windows + OpenClaw (servidor da loja)

Papel típico desta máquina (a confirmar no inventário): Gateway OpenClaw 24/7, sessão de canais (ex.: WhatsApp do agente), memória/workspace do assistente, e arquivos da operação (contratos, PDFs, fotos originais, planilhas). O app WPF do `#577` ainda é Draft; se for instalado depois, o JSON de config local entra no inventário.

Caminhos oficiais (Windows / MSIX):

| Dado | Caminho padrão | Observação |
| --- | --- | --- |
| Estado e config | perfil do **agente isolado**: `%USERPROFILE%\.openclaw` (`openclaw.json`, SQLite, `credentials/`, `secrets.json`) | Não é o perfil do usuário que clica no ícone |
| Workspace (memória, `AGENTS.md`, `SOUL.md`, `MEMORY.md`) | `~\.openclaw\workspace` (configurável) | Pode ir para Git **privado** sem credenciais |
| Arquivos do app | pacote MSIX somente leitura | Reinstala da loja/MSIX; não backupar o binário |
| Arquivos `clawctl backup` | `%USERPROFILE%\.openclaw-backups` do **usuário que invocou** | Mesmo disco ≠ 3-2-1 |
| Proteção pré-restore | `%USERPROFILE%\.openclaw-backups\before-restore` | Não é off-site |

Regras do OpenClaw que esta loja **já deve tratar como lei**:

- **Nunca** copiar `.sqlite`, `-wal`, `-shm` ou `-journal` com o Gateway ligado. Cópia crua corrompe. Usar `openclaw backup create` / `clawctl backup` (API de backup do SQLite).
- O `.tar.gz` do `clawctl` no pacote Windows **não é criptografado**. Contém tokens, sessões e histórico. Guardar como se fosse o cofre.
- `clawctl teardown --force` e remoção do MSIX podem **apagar o perfil do agente**. Backup **antes**.
- Git do workspace: **não** commitar `~\.openclaw`. Schedule `openclaw backup git` com `--push` **redige segredos** por padrão; restore desse remoto exige reautenticar canais.

Windows 11 é requisito do MSIX oficial (sessão isolada). Windows 10 perdeu suporte em 14/10/2025: notebook antigo é risco de recuperação (sem patch) além de backup.

---

## 2. O que já é válido

1. **Código no Git** com `main` protegida por fluxo de PR. Restaurar o site “vazio” é `git clone` + env + `npm ci` + Prisma generate + apontar para o banco. Isso já é a cópia 1 e 2 do código (máquina de quem desenvolve + GitHub).
2. **Migrations versionadas** em `supabase/migrations/` (não `prisma db push` em produção). O esquema reconstroi-se sem o dump de schema, desde que o histórico SQL esteja no Git.
3. **Fotos novas no R2** (ADR 0005): zero egress na leitura pública pelo R2; durabilidade 11 noves **contra falha de disco da Cloudflare**, não contra `DeleteObject` ou token vazado.
4. **Proibição de download de fotos de produção por agentes** (`AGENTS.md`): protege a cota de egress. Backup de foto é tarefa **humana/ops**, não de agente de PR.
5. **Cache, feed Meta, Redis de rate limit** são derivados. Não competem com dump do banco.
6. **CLI nativa do OpenClaw** (`backup create --verify`, `clawctl backup` / `restore --dry-run`) já é o caminho certo; não inventar `Copy-Item` em cima do SQLite.
7. **Vercel Hobby reconstrói** o runtime a partir do Git. Não há “servidor da loja” a clonar para o site público.
8. **Depoimentos, 404 personalizada, ficha sem o bloco “Encontre seu próximo seminovo”** etc. são DNA do site: backup **não** altera isso; só preserva `Testimonial` e settings no dump.

---

## 3. Lacunas (o que falta para ser recuperável)

| Lacuna | Efeito se acontecer hoje | Gravidade |
| --- | --- | --- |
| Sem runbook de backup no repo (este doc é a primeira peça) | Ninguém sabe o que copiar às 2h da manhã | Alta |
| Plano do Supabase não documentado no ops (Free vs Pro) | Se for Free, **zero** histórico; um `DROP` ou projeto pausado demais perde tudo | Crítica até conferir |
| Sem dump lógico off-site do `public` | Conta Supabase comprometida ou projeto apagado = loja sem estoque, clientes, vendas | Crítica |
| Storage fora do dump | Banco restaurado com URLs de foto que 404 | Alta |
| R2 sem versionamento / sem segunda conta | Upload que sobrescreve `-card.webp` (backfill) ou token com permissão de delete | Alta |
| Secrets da Vercel irrecuperáveis pelo `vercel env pull` | Rebuild do projeto sem o cofre = chat, R2, JWT, Resend, OpenRouter mortos | Alta |
| OpenClaw só no notebook, archive no mesmo `%USERPROFILE%` | HD/ransomware/furto leva Gateway + WhatsApp do agente | Alta |
| Sem teste de restore | “Backup completed” não prova arquivo que abre | Alta (CISA/NIST) |
| Arquivos da loja (contratos, originais de foto, Excel) fora de biblioteca do File History | File History padrão **não** pega pastas soltas em `D:\` ou Desktop bagunçado | Média–alta |
| Sem cópia **offline** (HD desconectado) | Ransomware cifra o que está montado, inclusive o USB “sempre plugado” | Alta |
| LGPD: dumps com CPF/telefone/placa em claro no HD | Incidente vira vazamento, não só perda | Alta |
| GitHub Issues/PRs não espelhados | Aceitável; mas Actions secrets também não exportam | Baixa |

RPO/RTO sugeridos para a Garagem (a calibrar com o Lucas, não são SLA contratual):

| Cenário | RPO alvo | RTO alvo | Comentário |
| --- | --- | --- | --- |
| Site no ar (código + Vercel) | 0 (Git) | poucas horas | Redeploy; DNS já no registrador |
| Banco (cadastro do dia) | ≤ 24 h | mesmo dia | Dump noturno; Pro cobre 7 dias se já pago |
| Foto publicada | até o último sync R2→HD | horas a 1 dia | R2 zero egress para puxar |
| OpenClaw / memória | ≤ 24 h | horas | `clawctl restore`; re-parear canal se o archive for redigido |
| Notebook inteiro (Windows) | 1 semana (imagem) + File History contínuo | 1 dia com máquina reserva | Imagem não substitui dump do banco na nuvem |

---

## 4. O que vale melhorar (prioridade × ganho × risco)

| # | Melhoria | Prioridade | Ganho | Risco / esforço | Paga? |
| --- | --- | --- | --- | --- | --- |
| P0 | Inventário de 1 página (seção 2 preenchida) + cofre de segredos (Bitwarden/KeePass **já em uso**, ou envelope lacrado) | P0 | Sem isso o resto não restaura | Baixo | Não |
| P0 | Confirmar no Dashboard se o projeto Supabase é **Pro** (backup diário 7 dias) ou Free | P0 | Define se o dump é a **única** rede | 5 min | Não |
| P1 | Dump lógico criptografado diário do `public` → HD externo + cópia off-site | P1 | Recupera estoque/clientes/vendas | Médio; cuidado com senha do dump | Não |
| P1 | `clawctl backup` (Gateway parado se quiser ponto quieto) → HD + off-site criptografado | P1 | Recupera o “servidor” OpenClaw | Médio; archive contém credenciais | Não |
| P1 | File History no Windows para Documentos/Desktop/fotos originais + **uma** pasta explícita da loja; HD **desconectado** depois do job | P1 | Arquivos da operação | Baixo | HD USB (hardware, não SaaS) |
| P1 | Sync **somente leitura** R2 → pasta no HD (`rclone copy`), **sem** passar pelo site/Supabase | P1 | Fotos novas | Médio; token R2 com permissão mínima | Não (R2 já existe) |
| P2 | Segunda cópia R2 em **outro** bucket, token **sem** delete no bucket de produção, opcional bucket lock só em prefixo de archive | P2 | Conta Cloudflare única ainda é ponto único; lock em produção pode quebrar overwrite de card | Médio; testar overwrite de `-card.webp` | Não |
| P2 | `git bundle` mensal do repo no HD (terceira mídia do código) | P2 | GitHub fora do ar / conta | Baixo | Não |
| P2 | Drill trimestral de restore (seção 7) com ata | P2 | Única prova de que o backup serve | Tempo da loja; restaurar **fora** de produção | Não |
| P3 | Workspace OpenClaw em Git **privado** sem credenciais | P3 | Memória/instruções do agente | Não puxar `credentials/` | Não |
| P3 | Imagem de sistema Windows (Backup and Restore / “Create a system image”) **mensal** em HD dedicado | P3 | Recria o notebook; não substitui dumps | Grande, lento | Não |

Nenhuma linha cria Resend extra, Upstash extra, PITR, Backblaze Computer Backup pago, nem “backup as a service”.

---

## 5. O que **não** vale melhorar (e por quê)

| Ideia | Por que não |
| --- | --- |
| PITR Supabase (~US$ 100/mês por 7 dias) | Serviço pago novo. Dump diário + Pro (se já existir) cobre o RPO da loja. Reavaliar só se um `DELETE` acidental no meio do dia virar rotina. |
| Backup comercial de GitHub (Cloudback etc.) | Código já tem 3-2-1 barato (`clone` + `git bundle`). Issues não pagam o preço. |
| Espelhar Functions Storage / deploys da Vercel | Runtime regenera do Git. Retenção Hobby já é curta de propósito (`docs/ops.md`). |
| Backupar ISR, `.next`, `node_modules` | Lixo; aumenta RTO. |
| `pg_dump` via agente de IA / CI contra produção | Viola regra 7 do `AGENTS.md`. Dump é **ops humano** na máquina da loja ou num PC de confiança. |
| Baixar o bucket `veiculos` inteiro “para conferir” pelo site ou SDK | Egress já estourou (26/10/2026). Se precisar de legado, **uma** cópia planejada com o coordenador, para HD, não para o chat. |
| Copiar SQLite do OpenClaw com Explorador de Arquivos | Corrompe. |
| Mandar dump (CPF, telefone, placa, chassi, RENAVAM) para ChatGPT/Gemini/OpenClaw “organizar o SQL” | LGPD. Restauração é local. |
| OneDrive/Google Drive **como única** cópia, com pasta sincronizada no notebook | Ransomware cifra o que o cliente de sync vê. Versões do OneDrive ajudam 30 dias, mas o atacante pode reduzir o limite de versões. Serve como **uma** perna off-site se a pasta de backup for **não sincronizada de volta** (rclone crypt, não o ícone azul no Explorer). |
| USB **sempre** no notebook | Não é off-site nem offline. É o mesmo computador. |
| Bucket lock **indefinido no bucket de produção** `garagem-estoque` | O pipeline **regrava** cards `-card.webp` (cache 30 dias sem `immutable`, `docs/ops.md`). Lock de overwrite quebra o backfill. Lock só em bucket/prefixo de **arquivo** de backup. |
| Novo produto pago de BaaS, NAS caro, fita LTO | Fora do pedido; 3-2-1 grátis abaixo cobre o porte. |
| Backupar o pixel Meta, o feed, ou o GA4 | Config de anúncio se documenta no cofre (IDs já estão em `docs/ops.md` / `.env.example` sem segredos). Eventos não se restauram. |
| Trocar o DNA do site “para facilitar backup” | Fora de escopo. |

---

## 6. Regra 3-2-1 aplicada à Garagem (opções grátis)

CISA: **3** cópias, **2** mídias, **1** off-site; backup automático; criptografia; teste de restore; cópia que sobreviva sem internet. Complemento útil (não obrigatório): **1** cópia offline/desconectada (às vezes chamado 3-2-1-1).

### 6.1 Código do site

| Cópia | Mídia | Onde |
| --- | --- | --- |
| 1 (primária) | SSD do notebook / CI | working tree |
| 2 | Nuvem Git | GitHub |
| 3 | HD USB | `garagem-site.bundle` mensal |

```powershell
# No PC que já clona o repo (não precisa ser o servidor OpenClaw)
git fetch origin
git bundle create D:\Backups\garagem\garagem-site-$(Get-Date -Format yyyyMMdd).bundle --all
# Teste: git clone D:\Backups\garagem\garagem-site-YYYYMMDD.bundle D:\RestoreTest\site
```

Terceira mídia alternativa **grátis**: o mesmo bundle no Google Drive (15 GB) ou Backblaze B2 (10 GB grátis) via `rclone`, **sem** ligar sync bidirecional na pasta de trabalho.

### 6.2 Banco Postgres

| Cópia | Mídia | Onde |
| --- | --- | --- |
| 1 | Disco do provedor | Supabase (live) +, se Pro, retentores diários 7 dias **no mesmo vendor** |
| 2 | HD USB criptografado (BitLocker To Go) | `garagem-pg-YYYYMMDD.sql.age` ou `.gpg` |
| 3 | Off-site | rclone crypt → Google Drive **ou** B2 **ou** segundo HD na casa do sócio |

O backup diário do Pro **não conta** como mídia 2 distinta: é o mesmo fornecedor. O dump no HD é que fecha o 3-2-1.

### 6.3 Fotos

| Cópia | Mídia | Onde |
| --- | --- | --- |
| 1 | R2 | bucket de produção |
| 2 | HD USB | `rclone copy` do R2 (egress R2 = 0) |
| 3 | Off-site | segundo HD **ou** B2/Drive só das chaves/objetos pequenos; fotos pesadas cabem melhor no HD |

Legado Supabase: **não** entrar no hábito de baixar. Prioridade: ir migrando publicação para R2 (já é a política). Uma cópia única do legado, se ainda restar anúncio só lá, é projeto combinado — não este PR.

Documentos privados (`documentos/`): mesmo critério do banco (LGPD). S3-compatível do Storage existe, mas o download **sai da cota de egress**. Preferir não espelhar em massa; o PDF também pode estar no HD da loja (origem do scan).

### 6.4 OpenClaw + arquivos do notebook

| Cópia | Mídia | Onde |
| --- | --- | --- |
| 1 | SSD interno | perfil isolado + workspace |
| 2 | HD USB | `clawctl backup` + File History |
| 3 | Off-site criptografado | rclone crypt / segundo HD em outro endereço |

File History (grátis, Windows): Control Panel → System and Security → File History → HD externo. Incluir pastas da loja numa **biblioteca** (o padrão pega Documentos, Desktop, Imagens — não pega `C:\OpenClaw` solto). **Não** substitui `clawctl backup`.

restic (grátis, open source) no Windows usa **VSS** (`--use-fs-snapshot`) para arquivos travados. Bom para Documentos + archive do OpenClaw **já gerado**. Não substitui a API SQLite do OpenClaw para o estado live.

### 6.5 Segredos (a terceira cópia que todo mundo esquece)

Lista mínima (valores **só** no cofre, nunca neste repo, nunca no chat):

- `DATABASE_URL` / `DIRECT_URL`
- `JWT_SECRET`, senha admin
- `SUPABASE_SERVICE_ROLE_KEY`, anon (anon é pública no cliente, mas documentar)
- `R2_ACCOUNT_ID`, `R2_API_TOKEN`
- `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `JEV_API_KEY`, `RESEND_API_KEY`
- Token GitHub, Cloudflare, Vercel
- Senha do repositório restic / age / BitLocker
- Chave de recuperação BitLocker do notebook
- Token/sessão de canais do OpenClaw (estão **dentro** do archive)

`vercel env pull` **não** recupera Secret; placeholder `[SENSITIVE]` não é credencial. Papel impresso no envelope na casa de um sócio conta como off-site offline (NIST NCCoE: “go bag”).

---

## 7. Frequência e teste de restauração

### 7.1 Calendário

| Job | Quando | O que |
| --- | --- | --- |
| File History | Contínuo (Windows) | Bibliotecas da loja → HD A |
| `clawctl backup` | Diário (Agendador de Tarefas, 02:00) | Archive em `D:\Backups\openclaw\` |
| Dump Postgres | Diário 02:30 (PC da loja, **humano/ops**, não CI) | Arquivo criptografado |
| `rclone copy` R2 | Diário 03:00 (incremental) | Fotos novas |
| `rclone copy` archives | Diário 03:30 | Dump + OpenClaw → off-site crypt |
| Desconectar HD A | Após o job **ou** usar HD B intercalado | Offline contra ransomware |
| `git bundle` | Mensal | Código |
| Imagem de sistema | Mensal | Notebook |
| Drill de restore | Trimestral | Seção 7.2 |
| Conferir Dashboard backups Pro | Mensal | Se o plano for Pro: ainda há 7 dias listados |

Agendador: tarefa “Executar se o usuário estiver ou não conectado”, falhar visível (e-mail do próprio Windows ou um `.log` na Área de trabalho). Sem Gateway OpenClaw no PATH do SYSTEM: a tarefa deve rodar como o usuário que instalou o MSIX, ou `clawctl pwsh --command '...'`.

Para ponto **quieto** do OpenClaw (pacote Windows: backup normal **não** para o Gateway e **não** é snapshot global atômico):

```powershell
clawctl gateway-service stop
clawctl backup D:\Backups\openclaw\
clawctl gateway-service start
```

Se parar o Gateway no horário comercial, o assistente cai. Preferir madrugada.

### 7.2 Drill (não restaurar em cima da produção)

CISA pede teste de restore completo e parcial e rollback de pelo menos 7 dias. Protocolo enxuto para a loja:

1. Pasta `D:\RestoreTest\YYYY-MM-DD\` **vazia**. Originais intactos.
2. **Um arquivo** da semana (contrato PDF) via File History → “Restore to…”. Abrir o PDF.
3. **Uma pasta** de um mês atrás (retenção). Se não existir, a retenção está curta demais.
4. **Dump**: `psql` só em Postgres **local** (Docker/`127.0.0.1`). Contar `Vehicle` e `Testimonial`. Comparar com o admin **sem** escrever em produção.
5. **OpenClaw**: `clawctl restore "D:\Backups\openclaw\....tar.gz" --dry-run` e, em trimestre alternado, restore real **só** se houver máquina reserva. Pacote Windows: restore para o Gateway e deixa o serviço **parado** até conferir.
6. **R2**: restaurar **uma** foto fixture para um prefixo `restore-test/` no bucket, abrir URL, apagar o prefixo de teste.
7. Ata: data, o que, de onde, minutos, erros, senhas que faltaram. Uma página.

Não usar o drill para “simular perda” apagando produção.

---

## 8. Plano de implementação (ops, sem mudar o site)

Ordem: cofre → inventário → HD → dump → OpenClaw → fotos R2 → off-site → drill. Cada passo é independente; o site em produção **não** muda.

### Passo 0 — Conferências (30 min)

- [ ] Plano Supabase: Dashboard → Settings / Billing. Anotar Free ou Pro.
- [ ] Dashboard → Database → Backups: há lista de dias? (Pro) ou vazio (Free)?
- [ ] Cloudflare R2: bucket `garagem-estoque` (nome em `.env.example`), token com escopo.
- [ ] Notebook: Windows 10 ou 11? BitLocker ligado? OpenClaw via MSIX (`clawctl status`) ou Node solto (`openclaw --version`)?
- [ ] HD USB ≥ 1 TB, se possível dois. BitLocker To Go.
- [ ] Quem guarda o HD 3 (off-site): casa, não a loja.

### Passo 1 — Cofre de segredos

KeePassXC (grátis) no HD + cópia no envelope, **ou** Bitwarden pessoal já usado. Entradas: lista da seção 6.5. Não colar valores em issue/PR.

### Passo 2 — File History + pastas da loja

1. Mover (ou incluir em biblioteca) contratos, originais de foto, planilhas para `%USERPROFILE%\Documents\Garagem\`.
2. Ligar File History no HD A.
3. Restaurar um arquivo de teste no mesmo dia (prova de que o destino funciona).

### Passo 3 — Dump Postgres (exemplo)

A CLI atual: dump padrão **sem dados**. Schema no Git; dados com `--data-only`. Restaurar em projeto novo exige `ALTER DEFAULT PRIVILEGES … REVOKE` **antes** (doc da CLI).

```bash
# Na máquina de ops, projeto linkado. NÃO commitar o .sql
# --remote usa o projeto linkado; a senha não deve ir para log de agente
supabase db dump --remote -f schema.sql
supabase db dump --remote --data-only --use-copy -f data.sql

# Criptografar (age é simples; gpg também serve)
age -r "$AGE_RECIPIENT" -o "garagem-pg-$(date +%Y%m%d).tar.age" schema.sql data.sql
shred -u schema.sql data.sql
```

PowerShell equivalente de empacotar depois do dump:

```powershell
tar -cf garagem-pg.sql.tar schema.sql data.sql
# age.exe ou Gpg4win; apagar os .sql em claro
```

Restore **local** (teste):

```bash
# Postgres descartável na loja, nunca a URL de produção
psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql   # ou prisma migrate / SQL do repo
psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f data.sql
psql "$LOCAL_DATABASE_URL" -c 'select count(*) from "Vehicle";'
psql "$LOCAL_DATABASE_URL" -c 'select count(*) from "Testimonial";'
```

Se o plano já for Pro: o dump **continua** necessário (vendor lock-in). O botão Restore do Dashboard **substitui** o banco do projeto e tira o site do ar durante o processo — não é o drill.

### Passo 4 — OpenClaw

MSIX:

```powershell
clawctl backup --list
clawctl backup D:\Backups\openclaw\
# Conferir que o .tar.gz NÃO ficou só em %USERPROFILE%\.openclaw-backups no SSD interno
clawctl restore "D:\Backups\openclaw\SEU-ARQUIVO.tar.gz" --dry-run
```

Node / docs upstream:

```bash
openclaw backup create --output /d/Backups/openclaw --verify
```

Agendar diário no Gateway (se o Control UI estiver estável):

```bash
openclaw backup enable --to offsite --every 24h --keep-daily 7 --keep-weekly 4 --keep-monthly 12
```

`--to offsite` exige location configurada **com criptografia**. Sem isso, o `clawctl` + rclone crypt no HD cumpre o mesmo papel sem serviço novo.

Workspace em Git privado (opcional, sem segredos):

- Remote privado.
- `.gitignore` recusando `credentials/`, `*.sqlite`, `secrets.json`, `oauth.json`.
- Memória e `AGENTS.md` do agente: sim.

### Passo 5 — rclone do R2 para o HD (fotos novas)

Token **somente leitura** no bucket de produção, distinto do `R2_API_TOKEN` de upload da Vercel. Se o token de produção vazar, o backup ainda não apaga o R2.

```ini
# rclone.conf (exemplo; endpoint R2)
[garagem-r2]
type = s3
provider = Cloudflare
access_key_id = ...
secret_access_key = ...
endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
acl = private
```

```powershell
rclone copy garagem-r2:garagem-estoque D:\Backups\r2-estoque --checksum --fast-list
```

**Não** usar `rclone sync` contra o HD se a intenção é guardar histórico: `sync` apaga no destino o que saiu da origem. `copy` só acrescenta. Para histórico de overwrite, restic no diretório local depois do `copy`.

### Passo 6 — Off-site grátis

Opção A — segundo HD na casa do sócio, rodízio semanal (melhor contra ransomware e contra “Drive lotou”).

Opção B — `rclone crypt` no Google Drive pessoal (15 GB). Cabe dump + OpenClaw; **não** cabe o estoque fotográfico inteiro. Fotos ficam nos HDs.

Opção C — Backblaze B2, 10 GB grátis, restic:

```powershell
# Variáveis só na sessão; não imprimir
$env:B2_ACCOUNT_ID="..."
$env:B2_ACCOUNT_KEY="..."
restic -r b2:garagem-backups:restic init
restic -r b2:garagem-backups:restic backup --use-fs-snapshot D:\Backups\pg D:\Backups\openclaw
restic -r b2:garagem-backups:restic check
```

Perder a senha do restic = backup inútil. A senha vai no cofre da seção 6.5.

Google Drive/OneDrive **com o cliente de sync na mesma pasta do File History** não conta como mídia distinta de verdade (mesmo ataque vê os dois).

### Passo 7 — Vercel / DNS / GitHub (sem código no site)

- Documentar no cofre: conta Vercel, domínio, Cloudflare DNS.
- Recriar projeto: GitHub → Import → colar env do cofre → `regions gru1` (`vercel.json` já no Git).
- Rotacionar qualquer Secret que tenha vazado no dump em claro.
- GitHub: 2FA; não precisa de app pago.

### Passo 8 — Primeiro drill na mesma semana da implantação

Seguir 7.2. Se o dump não restaura `Testimonial` ou `Vehicle`, o `--data-only` falhou ou o schema divergiu: corrigir **antes** de considerar o P1 fechado.

---

## 9. LGPD (obrigatório no backup)

O dump contém cliente, lead, telefone, documentos comerciais. Placa/chassi podem aparecer em avaliação de compra.

- Criptografar em repouso (BitLocker no HD, age/restic no arquivo).
- Acesso: só o sócio que já acessa o admin.
- **Não** enviar dump nem archive OpenClaw a modelo de IA.
- Retenção: alinhar à política de privacidade do site; dumps de 90+ dias no HD off-site bastam para a loja. Não acumular SQL em claro no Desktop.
- Restore de teste em banco local: apagar o Postgres de teste depois, ou não apontar para a internet.

---

## 10. Ordem de recuperação em desastre (checklist)

**A) Site fora do ar, banco ok**  
Vercel redeploy a partir de `main`. Conferir env. ISR se reconstruir sozinho.

**B) Banco corrompido, projeto Supabase existe**  
Se Pro: Dashboard → Backups → restore (downtime). Se Free ou backup Pro insuficiente: criar projeto **novo** ou local, aplicar migrations do Git, `psql` do dump, apontar `DATABASE_URL` (humano, não agente), `revalidatePublicStock` depois via painel ao editar um carro.

**C) Bucket R2 vazio**  
`rclone copy` do HD para um bucket novo; atualizar `R2_PUBLIC_URL` se o domínio público mudar. Legado Supabase: só o que ainda estiver lá.

**D) Notebook roubado / HD morto**  
Windows 11 numa máquina reserva → MSIX OpenClaw → `clawctl restore` do HD B (off-site) → File History dos documentos. Trocar **todas** as senhas (o archive e o notebook tinham tokens). Site público **não** depende desse notebook.

**E) Ransomware no notebook**  
Não pagar como plano A. Restaurar do HD **que estava desconectado** ou do rclone crypt. Não religar o HD A que estava plugado na hora do ataque. Rotacionar JWT, R2, Supabase, GitHub, canais OpenClaw.

**F) Conta GitHub perdida**  
`git bundle` + working copies. Recriar remoto. Issues/PRs antigos: perda aceitável.

---

## 11. Fontes

Boas práticas e 3-2-1:

- [CISA — Back Up Business Data](https://www.cisa.gov/audiences/small-and-medium-businesses/secure-your-business/back-up-business-data) (3-2-1, automático, teste, 7 dias de rollback, offline)
- [NIST NCCoE — Protecting Data from Ransomware (MSP)](https://www.nccoe.nist.gov/sites/default/files/legacy-files/msp-protecting-data-extended.pdf) (RPO/RTO, go-bag de credenciais, drill)
- Verizon DBIR 2025 citado pela CISA: ransomware em 44% dos incidentes investigados

Windows:

- [Microsoft Support — File History](https://support.microsoft.com/en-us/windows/experience/backup-recovery/backup-and-restore-with-file-history)
- [Microsoft Support — Backup, restore and recovery in Windows](https://support.microsoft.com/en-us/windows/experience/backup-recovery/backup-restore-and-recovery-in-windows)
- Fim do suporte Windows 10: 14/10/2025 (mesmo hub da Microsoft)

OpenClaw:

- [docs.openclaw.ai — Backups](https://docs.openclaw.ai/install/backups) (`backup create --verify`, não copiar SQLite live, schedule, git redigido)
- [Where things live on disk](https://docs.openclaw.ai/help/faq/where-things-live-on-disk)
- [openclaw/openclaw-windows-packaging](https://github.com/openclaw/openclaw-windows-packaging) (`clawctl backup` / `restore`, archive **sem** criptografia, perfil isolado)

Site / nuvem:

- [Supabase — Database Backups](https://supabase.com/docs/guides/platform/backups) (Free vs Pro, Storage fora do dump, apagar projeto apaga backup)
- [Supabase FAQ — Free plan backups](https://supabase.com/kb/faqs/platform/free-plan-backups)
- [Supabase CLI — `supabase db dump`](https://supabase.com/docs/reference/cli/supabase-db-dump) (padrão sem dados; schemas `auth`/`storage` excluídos)
- [Supabase Pricing — PITR](https://supabase.com/pricing) (add-on pago; **não** recomendado aqui)
- [Cloudflare R2 — Durability](https://developers.cloudflare.com/r2/reference/durability/) (11 noves ≠ undelete)
- [Cloudflare R2 — Bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/) (não ligar no prefixo que o backfill regrava)
- [Vercel — Environment variables / Secrets](https://vercel.com/docs/environment-variables/sensitive-environment-variables) e [CLI `env pull`](https://vercel.com/docs/cli/env) (Secret irrecuperável)

Ferramentas grátis:

- [restic — Backing up / VSS no Windows](https://restic.readthedocs.io/en/latest/040_backup.html)
- [Backblaze — restic + B2](https://www.backblaze.com/docs/cloud-storage-integrate-restic-with-backblaze-b2) (10 GB free no B2; Computer Backup é outro produto)

Repo Garagem:

- `AGENTS.md` (produção intocável, egress de fotos, marca)
- `docs/ops.md`, `docs/areas/infra.md`, `docs/areas/fotos.md`
- `docs/decisions/0005-fotos-r2.md`, `docs/documentos-privados.md`
- `docs/runbooks/migrations-supabase.md`
- `.env.example` (nomes das variáveis, sem valores secretos)
- `prisma/schema.prisma`

---

## 12. Tarefas prontas (issues / ops, não este PR)

1. Preencher o inventário do notebook (Win10/11, caminho real do OpenClaw, pastas da loja, tamanho do R2).
2. Confirmar plano Supabase (Free vs Pro) e print da tela Backups no cofre interno (não no Git).
3. Comprar/formatar HD USB com BitLocker (hardware; não é SaaS).
4. Implantar passos 1–8 numa janela fora do expediente.
5. Primeiro drill com ata; repetir no trimestre.
6. Token R2 de leitura só para backup, separado do token da Vercel.
7. **Não** abrir PR de código no site para “script de dump no CI”.

---

## 13. Fora deste documento

Qualquer mudança de UI, texto, ficha, estoque, chat, pixel, GA4, financiamento (continua “em até 60x”, sem valor de parcela), depoimentos, 404, ou DNA visual. Backup é operação; o site continua como está.
