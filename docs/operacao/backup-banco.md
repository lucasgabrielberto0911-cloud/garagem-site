# Backup e restauração do banco (Supabase) e do Storage — Garagem

Runbook operacional do site da **Garagem** (`suagaragem.net`). Este documento explica, em linguagem simples, **o que é salvo**, **onde fica**, **com que frequência rodar**, **como testar sem tocar em produção**, **como restaurar em emergência** e **quais cuidados de LGPD são obrigatórios**.

> **Por que este runbook existe?**  
> O plano **Supabase Free** não oferece backup automático nem PITR. E mesmo no plano pago, durabilidade de disco do provedor (Supabase ou Cloudflare R2) **não substitui backup**: não protege contra exclusão acidental, erro humano, conta comprometida ou ransomware.

---

## 1. O que é salvo (e o que NÃO entra no dump)

### 1.1 Banco PostgreSQL (`public`)

O script [`scripts/backup/run-backup.ts`](../../scripts/backup/run-backup.ts) faz um **backup lógico completo** do schema `public`, incluindo:

- **Estrutura (`schema.sql`)**: tabelas, índices, chaves estrangeiras, políticas RLS e funções/triggers do schema `public` (como os triggers de imutabilidade do avaliador de compra `purchase_revision_immutable` e `purchase_policy_immutable`).
- **Dados (`data.sql`)**: todas as linhas de todas as tabelas de negócio, incluindo `Vehicle`, `Photo`, `VehicleCost`, `VehicleDocument`, `Customer`, `Sale`, `Admin`, `LeadVenda`, `Testimonial` (depoimentos), `SiteSettings`, `CommercialDocument`, `PromissoryNote`, `AfterSaleTask`, `PurchaseEvaluation`, `PurchaseEvaluationRevision`, `AdminAudit`, entre outras.
- **Roles (`roles.sql`, opcional)**: incluído quando `BACKUP_INCLUDE_ROLES=1` (ou com `BACKUP_DB_ENGINE=supabase-cli`, seguindo a documentação oficial da Supabase).
- **Manifesto (`manifest.json`) e checksum (`.sha256`)**: data UTC, tamanho, hash SHA-256, lista de tabelas com a **contagem exata de linhas** (obtida em transação `READ ONLY` + `REPEATABLE READ`) e contagem de objetos/bytes de Storage. O manifesto **não** guarda nenhum dado pessoal nem credencial.

### 1.2 O que o dump do banco NÃO cobre (documentação oficial Supabase)

Conforme a documentação do Supabase:

1. **Schemas gerenciados internos** (`auth`, `storage`, `realtime`, `supabase_functions`, `vault`, `extensions`, `pgbouncer`) ficam fora do dump lógico padrão.
   - **Nota importante da Garagem**: o login do painel administrativo usa a tabela `public."Admin"` com JWT próprio — o site **não** depende de `auth.users` do Supabase.
   - As políticas RLS de `public` são restauradas junto com `schema.sql` (e também ficam versionadas em `supabase/migrations/20261021000100_rls_hardening.sql`).
2. **Objetos binários do Storage** (fotos e PDFs) **não** entram no `pg_dump` nem no `supabase db dump`. Eles são copiados separadamente via API S3 / `rclone`.
3. **Cache ISR, feed da Meta e Redis de rate limit** são derivados do banco e se reconstroem sozinhos — não precisam de backup.
4. **Variáveis Secret da Vercel** são *write-only* (`vercel env pull` não devolve valores secretos). Guarde todas no **cofre de segredos** (KeePassXC ou Bitwarden + cópia física lacrada com o sócio).

### 1.3 Storage (fotos e documentos)

| Origem | Bucket | Tipo | Estratégia no script | Atenção ao egress |
| --- | --- | --- | --- | --- |
| **Cloudflare R2** | `garagem-estoque` | Fotos públicas novas | `rclone copy --checksum --fast-list` (incremental, **somente leitura**) → HD local criptografado | **Egress = 0** (R2 não cobra saída) |
| **Supabase Storage** | `documentos` | Documentos privados de veículos (PDF/imagens) | Opt-in (`BACKUP_SUPABASE_STORAGE_BUCKETS=documentos`) via S3 + `rclone copy --checksum`; pode ser incluído no pacote criptografado off-site | **Consome cota de egress** (5 GB/mês no Free). Como `documentos` é pequeno e o `rclone copy` é incremental, só baixa arquivos novos |
| **Supabase Storage** | `veiculos` | Fotos legado | **Não incluir na rotina diária** | Egress do Supabase já estourou em 26/10/2026. Priorize migrar para o R2; se precisar copiar legado, faça uma única cópia planejada |

> **Por que `rclone copy` e nunca `rclone sync`?**  
> O `sync` apaga no destino o que foi removido na origem — se alguém apagar fotos por acidente no R2, o `sync` destruiria a cópia do backup na madrugada seguinte. O `copy` só acrescenta arquivos novos ou alterados.

---

## 2. Onde fica salvo (regra 3-2-1-1)

| Cópia | Mídia | Onde fica | Proteção |
| --- | --- | --- | --- |
| **1 (primária)** | Nuvem do provedor | Supabase (`sa-east-1`) + Cloudflare R2 | Produção (não conta como backup) |
| **2 (local)** | HD externo USB (HD A) | Na loja, conectado ao notebook apenas na janela de backup | **BitLocker To Go** + pacote `.tar.gz.age` (ou `.gpg`) |
| **3 (off-site + offline)** | Off-site privado | **Opção A (recomendada)**: segundo HD (HD B) em rodízio semanal na casa de um sócio.<br>**Opção B**: nuvem privada via `rclone crypt` (Google Drive 15 GB ou Backblaze B2 10 GB grátis) somente para o pacote do banco + documentos privados | Criptografado **antes** de sair da máquina; sem pasta sincronizada no Explorer (evita ransomware cifrar o off-site) |

- **Nunca** deixe o HD USB conectado o dia inteiro (ransomware cifra discos montados).
- **Nunca** use artefato do GitHub Actions como destino de backup (artefatos ficam expostos a quem tem acesso ao repositório e não cumprem isolamento LGPD).

---

## 3. Frequência, retenção e tempos estimados

### 3.1 Calendário recomendado

| Rotina | Frequência | Horário sugerido | Onde roda |
| --- | --- | --- | --- |
| Backup lógico Postgres + manifesto + criptografia | **Diário** | 02:30 | Notebook da loja (Agendador de Tarefas) |
| Espelho incremental R2 (`garagem-estoque`) | **Diário** | 03:00 | Notebook da loja (`rclone copy`) |
| Envio do pacote criptografado para off-site | **Diário** | 03:30 | Automático no final do `run-backup.ts` |
| Rodízio/desconexão do HD externo | **Semanal** (ou após o job) | Manhã | Humano (Lucas / sócio) |
| **Drill de restauração** em Postgres local | **Trimestral** (e sempre na semana da implantação) | Janela calma | PC da loja com Docker ou CI sintético |

### 3.2 Política de retenção GFS (padrão configurável)

O script aplica retenção automática em `BACKUP_LOCAL_DIR`:

- **7 backups diários** (`BACKUP_RETENTION_DAILY=7`)
- **4 backups semanais** — 1 por semana ISO (`BACKUP_RETENTION_WEEKLY=4`)
- **6 backups mensais** — 1 por mês (`BACKUP_RETENTION_MONTHLY=6`)

Regras de segurança da retenção:
- O backup mais recente **nunca** é removido.
- Arquivos fora do padrão `garagem-backup-YYYYMMDDTHHMMSSZ.tar.gz.(age|gpg)` são ignorados.
- Quando um pacote expira, seus arquivos acompanhantes (`.sha256` e `.manifest.json`) são removidos junto.

### 3.3 RPO, RTO e tempos estimados

| Operação | Tempo estimado | Meta operacional (referência) |
| --- | --- | --- |
| Backup lógico do banco + criptografia | 15 s a 2 min | RPO banco: **≤ 24 h** |
| Sync incremental R2 (somente fotos novas do dia) | 30 s a 3 min (1ª carga: 10–40 min) | RPO fotos: **≤ 24 h** |
| Drill de restauração em Postgres local | 1 a 3 min | Validado a cada trimestre |
| Recuperação completa em projeto Supabase novo | 30 min a 2 h (incluindo DNS/env Vercel) | RTO site + banco: **mesmo dia** |

---

## 4. Preparação e variáveis de ambiente

### 4.1 Ferramentas necessárias na máquina de backup (Windows 11 ou Linux)

1. **Node.js 20+** (já presente no repositório com `tsx`).
2. **Cliente PostgreSQL 16/17** (`pg_dump` e `psql` — versão igual ou mais nova que o Postgres do Supabase) **ou** `supabase` CLI se optar por `BACKUP_DB_ENGINE=supabase-cli`.
3. **Criptografia**: [`age`](https://github.com/FiloSottile/age) (**recomendado**, pois usa chave pública para criptografar sem expor a chave privada na máquina de backup) **ou** `gpg` (GnuPG com AES-256).
4. **`rclone`** (necessário para espelhar R2, copiar `documentos` do Supabase S3 ou enviar o pacote criptografado para off-site).
5. **`tar`** (já vem nativo no Windows 10/11 e Linux).

### 4.2 Gerando o par de chaves `age` (recomendado)

```bash
# 1. Gere o par de chaves uma única vez numa máquina segura:
age-keygen -o garagem-backup-identity.txt

# A saída mostra a chave PÚBLICA ("public key: age1...").
# - Guarde `garagem-backup-identity.txt` (CHAVE PRIVADA) SOMENTE no cofre (KeePassXC/Bitwarden)
#   e numa cópia impressa lacrada com o sócio. APAGUE da área de trabalho.
# - Use SOMENTE a chave PÚBLICA (`age1...`) na variável BACKUP_AGE_RECIPIENT da máquina de backup.
```

> **Vantagem de segurança**: mesmo que o notebook da loja ou o destino off-site sejam comprometidos, ninguém consegue descriptografar backups antigos sem a chave privada que está no cofre.

### 4.3 Variáveis de ambiente do backup (`run-backup.ts`)

Todas as credenciais são lidas **exclusivamente em tempo de execução**. O script falha fechado se faltar qualquer variável obrigatória e mascara todas as senhas/tokens em logs e erros.

| Variável | Obrigatória | Exemplo / descrição |
| --- | --- | --- |
| `BACKUP_DATABASE_URL` | **Sim** | Connection string **direta** (porta `5432`, nunca Transaction Pooler `6543`). Idealmente com um usuário Postgres **somente leitura** |
| `BACKUP_LOCAL_DIR` | **Sim** | Pasta no HD externo criptografado (ex.: `D:\Backups\garagem\pg` ou `/mnt/hd-garagem/pg`) |
| `BACKUP_CRYPTO_TOOL` | Não (padrão `age`) | `age` (recomendado) ou `gpg` |
| `BACKUP_AGE_RECIPIENT` | Sim se `age` | Chave pública `age1...` (aceita várias separadas por vírgula) |
| `BACKUP_GPG_PASSPHRASE` | Sim se `gpg` simétrico | Frase forte (mín. 16 caracteres) guardada no cofre. Passada via `stdin`, nunca em argumentos |
| `BACKUP_DB_ENGINE` | Não (padrão `pg_dump`) | `pg_dump` ou `supabase-cli` |
| `BACKUP_INCLUDE_ROLES` | Não (`0` em `pg_dump`, `1` em `supabase-cli`) | `1` para incluir `roles.sql` |
| `BACKUP_R2_ENABLED` | Não (`0`) | `1` para espelhar fotos novas do R2 |
| `BACKUP_R2_ACCOUNT_ID` | Se R2=1 | Account ID da Cloudflare |
| `BACKUP_R2_ACCESS_KEY_ID` | Se R2=1 | Chave de token R2 com permissão **apenas Object Read Only** no bucket `garagem-estoque` |
| `BACKUP_R2_SECRET_ACCESS_KEY` | Se R2=1 | Segredo do token R2 somente leitura |
| `BACKUP_R2_BUCKET` | Se R2=1 | `garagem-estoque` |
| `BACKUP_R2_LOCAL_MIRROR_DIR` | Se R2=1 | Pasta local no HD externo para as fotos (ex.: `D:\Backups\garagem\r2-estoque`) |
| `BACKUP_SUPABASE_STORAGE_BUCKETS` | Não | Ex.: `documentos` (atenção ao egress; evite `veiculos` diariamente) |
| `BACKUP_SUPABASE_S3_ENDPOINT` | Se Supabase Storage | `https://<ref>.storage.supabase.co/storage/v1/s3` |
| `BACKUP_SUPABASE_S3_REGION` | Se Supabase Storage | `sa-east-1` |
| `BACKUP_SUPABASE_S3_ACCESS_KEY_ID` | Se Supabase Storage | Chave S3 do Supabase (Storage → Settings) |
| `BACKUP_SUPABASE_S3_SECRET_ACCESS_KEY` | Se Supabase Storage | Segredo S3 do Supabase |
| `BACKUP_SUPABASE_STORAGE_LOCAL_DIR` | Se Supabase Storage | Pasta local no HD externo para espelho do Storage |
| `BACKUP_INCLUDE_PRIVATE_DOCS_IN_ARCHIVE` | Não (`1`) | `1` inclui `documentos` dentro do pacote criptografado off-site |
| `BACKUP_OFFSITE_REMOTE` | Não | Remote rclone privado (ex.: `gdrive-crypt:garagem-backups/pg` ou `b2-crypt:garagem-backups/pg`) |
| `BACKUP_RCLONE_CONFIG` | Não | Caminho explícito de `rclone.conf` (se não estiver no padrão) |
| `BACKUP_RETENTION_DAILY` | Não (`7`) | Quantidade de backups diários a manter |
| `BACKUP_RETENTION_WEEKLY` | Não (`4`) | Quantidade de backups semanais (ISO) a manter |
| `BACKUP_RETENTION_MONTHLY` | Não (`6`) | Quantidade de backups mensais a manter |

### 4.4 Como rodar o backup manualmente

```bash
# 1. Conferência sem gravar nada (--dry-run):
npx tsx scripts/backup/run-backup.ts --dry-run

# 2. Execução completa:
npx tsx scripts/backup/run-backup.ts
```

Ao final, serão gravados em `BACKUP_LOCAL_DIR`:
- `garagem-backup-YYYYMMDDTHHMMSSZ.tar.gz.age` (pacote criptografado)
- `garagem-backup-YYYYMMDDTHHMMSSZ.tar.gz.age.sha256` (checksum SHA-256)
- `garagem-backup-YYYYMMDDTHHMMSSZ.tar.gz.age.manifest.json` (contagens e metadados sem dados pessoais)

---

## 5. Como testar (sem encostar em produção)

### 5.1 Testes unitários e de criptografia (sem precisar de Docker nem banco)

Valida mascaramento de senhas, proteção anti-produção, validação fail-closed de variáveis, parsing/comparação de manifesto, política GFS (7/4/6), bloqueio de path traversal no `tar` e um ciclo real de empacotamento + criptografia `gpg` AES-256 + SHA-256 + detecção de adulteração + descriptografia:

```bash
npx tsx --test scripts/backup/backup.test.ts
```

### 5.2 Teste automatizado ponta a ponta com Postgres descartável (dados 100% sintéticos)

Sobe um container Postgres 17 local descartável, popula dados fictícios óbvios (placa `ABC1D23`, CPF `123.456.789-09` fictício), executa `run-backup.ts`, testa bloqueio de arquivo adulterado e executa `restore-drill.ts` validando tabelas, contagens, storage sintético e trigger de imutabilidade:

```bash
# 1. Subir Postgres 17 descartável na porta 55432
docker run --rm --name pg-backup-drill \
  -e POSTGRES_PASSWORD=postgres \
  -p 55432:5432 -d postgres:17-alpine

# 2. Criar dois bancos vazios (origem sintética e destino descartável)
docker exec pg-backup-drill psql -U postgres -c "CREATE DATABASE drill_source;"
docker exec pg-backup-drill psql -U postgres -c "CREATE DATABASE drill_target;"

# 3. Rodar o teste ponta a ponta completo
DRILL_SOURCE_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/drill_source" \
DRILL_TARGET_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/drill_target" \
npx tsx scripts/backup/drill-e2e.ts

# 4. Derrubar e descartar o container (LGPD: não deixar banco de teste sobrando)
docker stop pg-backup-drill
```

> Este mesmo fluxo roda automaticamente no GitHub Actions pelo workflow [`.github/workflows/backup-drill-ci.yml`](../../.github/workflows/backup-drill-ci.yml) usando um container `postgres:17` efêmero — **zero acesso à produção**.

### 5.3 Drill trimestral com um backup real (somente em Postgres local!)

O script [`scripts/backup/restore-drill.ts`](../../scripts/backup/restore-drill.ts) **recusa rodar** se `RESTORE_DATABASE_URL` apontar para qualquer host Supabase ou remoto. Ele só aceita `127.0.0.1` / `localhost` / container local:

```bash
# 1. Subir Postgres local descartável
docker run --rm --name pg-restore-check \
  -e POSTGRES_PASSWORD=postgres \
  -p 55433:5432 -d postgres:17-alpine

# 2. Rodar o drill apontando para o backup real e a chave privada do cofre
RESTORE_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55433/postgres" \
BACKUP_LOCAL_DIR="/caminho/do/hd/pg" \
BACKUP_AGE_IDENTITY_FILE="/caminho/seguro/garagem-backup-identity.txt" \
npx tsx scripts/backup/restore-drill.ts --reset-public

# 3. Conferir que saiu "DRILL APROVADO ... 0 divergências" e apagar o container:
docker stop pg-restore-check
```

Anote a ata do drill (1 página no cofre interno): **data**, **arquivo testado**, **tempo total**, **tabelas/linhas conferidas**, **erros encontrados** e **qualquer senha que faltou no cofre**.

---

## 6. Como restaurar em emergência (desastre real)

Use este roteiro **somente** se o banco de produção foi perdido ou corrompido (nunca para teste):

1. **Crie um projeto Supabase NOVO** (em `sa-east-1`), vazio, com uma senha forte nova guardada no cofre.
2. **Defina `PRODUCTION_PROJECT_REF`** com o ref do projeto antigo para garantir que o script continue bloqueando qualquer escrita acidental no projeto antigo.
3. **Execute o restore no projeto NOVO** informando as flags explícitas de recuperação remota e repetindo o hostname exato do projeto novo:
   ```bash
   PRODUCTION_PROJECT_REF="<ref-do-projeto-antigo>" \
   RESTORE_DATABASE_URL="postgresql://postgres:<NOVA_SENHA>@db.<NOVO_REF>.supabase.co:5432/postgres?sslmode=require" \
   BACKUP_AGE_IDENTITY_FILE="/caminho/seguro/garagem-backup-identity.txt" \
   npx tsx scripts/backup/restore-drill.ts \
     --archive "/caminho/do/backup/garagem-backup-YYYYMMDDTHHMMSSZ.tar.gz.age" \
     --allow-remote-disaster-recovery \
     --confirm-host "db.<NOVO_REF>.supabase.co"
   ```
4. **Reaplique o hardening de RLS** caso algum role padrão do novo projeto tenha permissões extras:
   ```bash
   psql "$NOVO_DIRECT_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261021000100_rls_hardening.sql
   ```
5. **Recrie os buckets de Storage** no projeto novo (`documentos` privado, 12 MB, MIME restrito — ver [`docs/documentos-privados.md`](../documentos-privados.md)) e restaure os arquivos com `rclone copy` a partir do backup local.
   - Se o bucket R2 (`garagem-estoque`) também foi perdido, crie um bucket R2 novo e envie as fotos do HD local com `rclone copy`.
6. **Atualize `DATABASE_URL` e `DIRECT_URL`** (e `R2_PUBLIC_URL` se mudou) na **Vercel** e dispare um redeploy.
7. **Valide o site público e o admin** (`/`, `/estoque`, ficha de carro, depoimentos, login admin) e edite/salve um veículo ou acione a revalidação para atualizar o cache ISR.
8. **Se o incidente envolveu invasão ou ransomware**: rotacione **todas** as credenciais (Postgres, `JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_API_TOKEN`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `RESEND_API_KEY`, `JEV_API_KEY` e chave `age`).

---

## 7. LGPD — regras obrigatórias para backups

O backup lógico do banco contém **dados pessoais** de clientes e leads (`Customer`, `Sale`, `LeadVenda`, `CommercialDocument`, `PromissoryNote`, `PurchaseEvaluation` — incluindo nome, telefone, CPF, documentos e placas/chassi em avaliações). Por isso:

1. **Criptografia obrigatória antes de sair da máquina**: nenhum `.sql` em claro pode ser gravado em nuvem, pendrive sem BitLocker, e-mail ou área de trabalho. O `run-backup.ts` gera os arquivos temporários em diretório privado `0700`, criptografa antes de copiar ao destino e sobrescreve/remove os temporários no bloco `finally`.
2. **Controle de acesso mínimo**: acesso ao HD de backup, ao destino off-site e à chave privada `age`/passphrase `gpg` é restrito **apenas aos sócios autorizados** que já administram a loja.
3. **Proibição absoluta de envio para IA ou logs**: nunca cole dumps, linhas de SQL, nomes, CPFs, telefones ou placas reais em ferramentas de IA (ChatGPT, Gemini, OpenClaw etc.) nem em issues/PRs.
4. **Retenção limitada à necessidade**: mantenha a política configurada (padrão 7 diários, 4 semanais, 6 mensais — ~6 meses de histórico máximo), alinhada à política de privacidade e obrigações fiscais/comerciais.
5. **Descarte seguro após drills**: após rodar um restore drill local com backup real, **apague imediatamente o container/banco local de teste** (`docker stop` com `--rm`).
6. **Eliminação de titular (direito LGPD)**: se um titular solicitar exclusão de dados quando não houver obrigação legal de guarda, exclua no banco principal e documente que cópias criptografadas expiram automaticamente pela janela de retenção (e não devem ser restauradas sem reaplicar a exclusão).

---

## 8. Sobre o workflow opcional no GitHub Actions

O repositório inclui [`.github/workflows/backup-manual.yml`](../../.github/workflows/backup-manual.yml) **DESLIGADO por padrão** (apenas `workflow_dispatch` manual, com `schedule` comentado e **nenhum secret criado**).

**Recomendação da pesquisa (`backup-recuperacao-notebook-site.md`)**: prefira rodar o backup **no notebook da loja** (com HD externo BitLocker + off-site), evitando colocar credenciais de produção no GitHub Actions.

Se o Lucas decidir ativar o workflow do GitHub Actions no futuro como camada extra:
- Crie um usuário Postgres **somente leitura** dedicado ao backup.
- Configure **somente** destino externo privado criptografado (`BACKUP_OFFSITE_REMOTE` via `rclone`) + chave pública `age` (`BACKUP_AGE_RECIPIENT`).
- **Nunca** adicione `actions/upload-artifact` no workflow: artefatos do GitHub Actions podem ser baixados por qualquer colaborador/token com leitura do repositório e ficam armazenados na infraestrutura do GitHub, não constituindo destino privado LGPD.
