# Infra fora do repo: restaurar a VM `garagem-dev` (GCP) quando precisar

**Data:** 2026-12-01 (redação 2026-12-02)  
**Área:** infra (fora deste repositório; o site em produção continua na Vercel Hobby + Supabase `sa-east-1`)  
**Escopo:** só pesquisa. Nenhum código do site, nenhum `gcloud` contra o projeto da loja, nenhum `.env`, nenhuma chave.  
**Snapshot citado:** `garagem-dev-final-20261201` (a VM `garagem-dev` foi apagada).  
**Marca:** Garagem (domínio `suagaragem.net`; Instagram `@suagaragem1`).

Este documento descreve **quando** e **como** voltar a ter uma máquina de desenvolvimento no Google Cloud, com tamanho certo, custo previsível, Spot só onde cabe, desligamento automático, acesso via Tailscale, e alternativas que não cobram VM. Não muda o DNA do site.

---

## 1. O que já é válido

| Fato | Por que importa |
| --- | --- |
| Produção do site **não** depende da VM. Deploy é Vercel (`gru1`) e banco é Supabase (`sa-east-1`). | Restaurar ou não a VM **não** tira o site do ar nem o admin. |
| A VM foi **apagada**; o snapshot `garagem-dev-final-20261201` permanece. Snapshot padrão **não some** com a instância. | Dá para recriar disco + VM depois. Instant snapshot (local) **morreria** com o disco; este caso é snapshot remoto (standard/archive). |
| Snapshot de disco **não** é Machine Image. Restaura **dados do disco**, não machine type, IP, labels, metadados, service account nem regras de firewall. | Recriar exige escolher de novo tipo, zona, rede e acesso. |
| Com a instância em `TERMINATED` (parada), **não** se cobra vCPU/RAM; **continua** cobrando Persistent Disk provisionado e o próprio snapshot. | “Deixar parada para sempre” ainda custa disco. |
| Spot no GCP pode terminar com `STOP` (padrão) ou `DELETE`. Com `STOP`, disco e config ficam; com `DELETE` e `auto-delete` no boot, o disco some. | Para uma VM de trabalho, `STOP` é o único modo seguro. |
| Egress de fotos de produção / Storage Supabase é **proibido** para agentes e scripts (AGENTS.md). A VM de dev **não** deve baixar o estoque real. | Restaurar a VM não autoriza pipeline contra produção. |
| Este repo já documenta CI, preview sob demanda e `DATABASE_URL` só local (`docs/areas/infra.md`, `docs/ops.md`). | A VM é ferramenta humana/agente local, não substituto da Vercel. |

PRs abertos conferidos em 2026-12-02 (`#577`, `#582`–`#612` e seguintes): nenhum trata de restaurar `garagem-dev` nem de snapshot GCP. Há vários PRs de pesquisa em `docs/melhorias/2026-12-01/<outro-slug>.md` — **este arquivo é outro slug**; não editar os outros.

---

## 2. Lacunas (não dá para fechar daqui)

Sem `gcloud` autenticado no projeto da loja, **não** foi possível ler o snapshot. Antes de qualquer recreate, o responsável precisa anotar:

1. `diskSizeGb` e `sourceDisk` (zona antiga do disco).
2. `storageBytes` (tamanho cobrado do snapshot, comprimido).
3. `storageLocations` (região do backup; restore para outra região gera taxa de rede).
4. Tipo de disco original (`pd-standard` / `pd-balanced` / `pd-ssd`).
5. Machine type antigo (se ainda existir no histórico de billing, logs de auditoria ou print).
6. Se havia **disco extra** além do boot — um snapshot de boot **não** traz o segundo disco.
7. Se Tailscale já estava instalado no guest (estado em disco sobrevive ao restore).
8. Se havia IP externo reservado (IP efêmero morre com o delete da VM).

Comandos (humano, no Cloud Shell do **projeto certo**; não colar saída com chaves):

```bash
gcloud config get-value project
gcloud compute snapshots describe garagem-dev-final-20261201 \
  --format='yaml(name,status,diskSizeGb,storageBytes,storageBytesStatus,sourceDisk,sourceDiskId,storageLocations,creationTimestamp,archiveSizeBytes)'
```

Se `status` não for `READY`, não restaurar.

---

## 3. O que vale melhorar e o que **não** vale

### Vale

- Tratar o snapshot como **fonte da verdade** e a VM como **efêmera**: sobe quando precisa, snapshot novo se o disco mudou, **apaga** a instância (não só para) se o intervalo for de dias/semanas.
- Restaurar com **tamanho de CPU/RAM adequado ao Next.js 16 + Prisma + Postgres local/e2e**, não o menor tipo da lista.
- **Sem IP público** + Tailscale (ou IAP TCP forwarding, que é nativo e grátis no GCP). Fechar `0.0.0.0/0:22`.
- **Instance schedule** no fuso `America/Sao_Paulo` (horário comercial) **e** um watchdog de ociosidade no guest.
- Alerta de orçamento no Cloud Billing (não é serviço pago novo; é controle).
- Manter **pelo menos dois** backups: o snapshot `…-final-20261201` **imutável** + um snapshot incremental depois de cada sessão que alterou o disco.

### Não vale

| Ideia | Por quê |
| --- | --- |
| VM 24×7 “para não esquecer” | Custo de CPU em São Paulo é alto; o site não precisa dela. |
| Restaurar como `e2-micro` Always Free | Always Free só em `us-west1` / `us-central1` / `us-east1`; 1 GB RAM não roda este stack com qualidade. |
| Spot para sessão SSH interativa longa | Preempção (aviso 0 s por padrão, shutdown ≤ 30 s) derruba `next dev`, Playwright e Docker no meio. |
| `--instance-termination-action=DELETE` em Spot | Apaga a VM; com `auto-delete` no disco, perde o trabalho. |
| Copiar o snapshot para Machine Image “porque é mais completo” agora | Custo extra; só vale **depois** de uma VM estável, para clonar config+disco juntos. |
| Cloud Workstations / Coder pago / Gitpod Team | Viola “não criar serviço pago novo”. |
| Recriar a VM para **produção** ou para o banco real | Produção é Vercel + Supabase; `prisma db push` e seed contra produção continuam proibidos. |
| Abrir SSH na internet “só um dia” | Superfície de ataque; IAP/Tailscale resolvem melhor. |
| Restaurar em Oracle/AWS a partir deste snapshot | Snapshot GCE não é imagem portátil; seria rebuild, não restore. |
| Baixar fotos de `suagaragem.net` / Storage na VM “para ter o estoque local” | Egress já estourou; usar fixture `public/branding/placeholder-car.png`. |

---

## 4. Prioridade, ganho e risco

| # | Ação | Prioridade | Ganho | Risco |
| --- | --- | --- | --- | --- |
| P0 | Inspecionar o snapshot (`diskSizeGb`, zona, bytes) e **não apagá-lo** | Imediata | Sem isso não há volta | Snapshot único = ponto único de falha |
| P0 | Budget alert (ex.: US$ 15 e US$ 40 / mês no projeto) | Imediata | Evita surpresa de disco/VM esquecida | Alerta não desliga sozinho |
| P1 | Runbook de recreate **sem IP público**, Tailscale ou IAP, `pd-balanced` no mesmo tamanho do snapshot | Alta, **só quando houver trabalho que a VM resolva melhor que o laptop/Cursor Cloud** | Ambiente conhecido de volta | Escolher machine type pequeno demais → swap e builds ruins |
| P1 | Instance schedule (seg–sex, ex. 08:00–19:00 `America/Sao_Paulo`) + `STOP` | Alta no dia do restore | Corta ~70% das horas se alguém esquecer a VM ligada | Schedule falha se o Compute Engine Service Agent não tiver `roles/compute.instanceAdmin.v1` |
| P2 | Watchdog de ociosidade no guest (sem sessão SSH/Tailscale por 90–120 min → `shutdown -h now`) | Média | Cobre feriado e “deixei o `tmux` aberto” | Desliga sessão longa sem SSH (CI local); ajustar allowlist |
| P2 | Segundo snapshot após a primeira sessão boa; o `…-final-20261201` fica **somente leitura** | Média | Cadeia incremental barata | Apagar o snapshot antigo cedo demais move dados para o próximo e pode encarecer |
| P3 | Spot **só** para job batch (backfill local, compile overnight) com `STOP`, nunca como VM “do dia a dia” | Baixa | Até ~76% na CPU em `southamerica-east1` (e2-medium, lista 2026-12-01) | Preempção; Spot **não** tem desconto sustentado, preço muda até 1×/dia |
| — | Deixar VM parada meses | Não fazer | Zero | Disco zonal em SP: ~US$ 0,06/GiB-mês (`pd-standard`) ou ~US$ 0,15/GiB-mês (`pd-balanced`) **enquanto o disco existir** |

**Regra de ouro:** se o intervalo até o próximo uso for **> 48 h**, apague a **instância** (disco pode ir embora se houver snapshot fresco). Se for **hoje à tarde**, só `stop`.

---

## 5. Tamanho certo (não o menor)

O stack local típico deste repo: Node (Next.js 16 / React 19), `prisma generate`, Postgres, às vezes Playwright, às vezes Docker. Qualidade > “cabe no micro”.

| Tipo | vCPU | RAM | Quando usar | Quando não |
| --- | --- | --- | --- | --- |
| `e2-medium` | 2 compartilhados (burst) | 4 GiB | Só terminal, lint, testes unitários, `next dev` leve **sem** Docker/e2e | Build + Playwright + Postgres juntos: swap, OOM, qualidade ruim |
| **`e2-standard-2` (padrão recomendado)** | 2 | 8 GiB | Dev diário: `next dev` + Prisma + Postgres + lint/test | Se a sessão for só `gcloud` / git |
| `e2-standard-4` | 4 | 16 GiB | `npm run build` + e2e paralelo, Docker Compose pesado | Custa ~2× o `e2-standard-2`; não deixar 24×7 |
| `e2-micro` / Always Free | ~0,25 | 1 GiB | **Não** para este repo | Sempre |

Disco de boot: **igual a `diskSizeGb` do snapshot** (mínimo legal do restore). Não reduzir. Ampliar só se o filesystem antigo já estava cheio; depois é preciso expandir o FS no guest ([documentação de restore](https://docs.cloud.google.com/compute/docs/disks/restore-snapshot)).

Tipo de disco: `pd-balanced` se o original era SSD/balanced (I/O de `node_modules` e `.next`). `pd-standard` só se o snapshot veio de HDD e o orçamento apertar — builds ficam piores.

Região: **mesma zona do `sourceDisk`**, de preferência `southamerica-east1` (latência ao Supabase `sa-east-1` e à Vercel `gru1`). Restaurar nos EUA barateia CPU e **piora** round-trip ao banco; só faz sentido se a VM **nunca** apontar para o Postgres de produção (não deve apontar).

---

## 6. Custo (lista, sem imposto, conferida 2026-12-01/02)

Fontes: [usage.ai southamerica-east1](https://instances.usage.ai/gcp/compute/region/southamerica-east1) (catálogo GCP, 2026-12-01), [vmprices e2-medium](https://vmprices.com/gcp/e2-medium/), [gcloud-compute disk SP](https://gcloud-compute.com/southamerica-east1.html), [Disk and image pricing](https://cloud.google.com/compute/disks-image-pricing), [Spot pricing](https://cloud.google.com/spot-vms/pricing). Recalcular no [Pricing Calculator](https://cloud.google.com/products/calculator) no dia do restore.

### CPU/RAM — `southamerica-east1`, Linux

| Tipo | On-demand / h | Spot / h (lista) | 176 h/mês (8 h × 22 dias) on-demand | 176 h Spot | 730 h (24×7) on-demand |
| --- | --- | --- | --- | --- | --- |
| e2-medium | US$ 0,0532 | ~US$ 0,011 | ~US$ 9,4 | ~US$ 1,9 | ~US$ 38,8 (+ disco) |
| e2-standard-2 | US$ 0,1064 | ~US$ 0,022 | ~US$ 18,7 | ~US$ 3,9 | ~US$ 77,7 |
| e2-standard-4 | US$ 0,2127 | ~US$ 0,0441 | ~US$ 37,4 | ~US$ 7,8 | ~US$ 155 |

E2 **não** tem sustained-use discount. Compromisso de 1 ano **não vale** para uma VM que deve ficar desligada a maior parte do tempo.

### Disco e snapshot (continuam com a VM parada)

| Recurso | Ordem de grandeza em SP | Nota |
| --- | --- | --- |
| `pd-standard` zonal | ~US$ 0,06 / GiB-mês | 50 GiB ≈ US$ 3/mês **parado** |
| `pd-balanced` zonal | ~US$ 0,15 / GiB-mês | 50 GiB ≈ US$ 7,5/mês **parado** |
| Snapshot standard | cobrado pelo **comprimido** (`storageBytes`), mínimo 1 h; incremental | Barato comparado ao disco provisionado; **não apagar** o `…-final-20261201` |
| IP externo estático | taxa de IP **não usado** se reservar e a VM estiver off | Evitar: usar Tailscale/IAP e IP efêmero só se precisar de saída; melhor **sem IP externo** |
| Always Free 30 GiB `pd-standard` | só regiões US listadas | Não cobre SP |

**Cenário recomendado (uso esporádico):** snapshot sempre ligado (centavos a poucos dólares) + VM `e2-standard-2` criada na segunda e **apagada** na sexta, 8–10 h/dia → ordem de **US$ 5–20** na semana de uso, depois só snapshot.

**Cenário ruim:** `e2-standard-2` 24×7 + 80 GiB `pd-balanced` em SP → ~US$ 78 + ~US$ 12 = **~US$ 90/mês** sem necessidade.

---

## 7. Plano de volta (quando precisar)

Pré-condições: billing ativo, IAM `roles/compute.instanceAdmin.v1` (ou equivalente) na conta humana, snapshot `READY`, **não** usar chave de serviço no chat.

### 7.1 Inspecionar

```bash
gcloud compute snapshots describe garagem-dev-final-20261201
# Anotar: diskSizeGb, sourceDisk (zona), storageLocations
```

### 7.2 Recriar a VM (exemplo — preencher zona e tamanho reais)

Sem IP externo, Spot **desligado**, disco pelo menos do tamanho do snapshot, `STOP` se um dia virar Spot.

```bash
ZONE="southamerica-east1-a"          # conferir no sourceDisk
DISK_GB="INSIRA_diskSizeGb"          # não menor que o snapshot
PROJECT="$(gcloud config get-value project)"

gcloud compute instances create garagem-dev \
  --zone="${ZONE}" \
  --machine-type=e2-standard-2 \
  --source-snapshot=garagem-dev-final-20261201 \
  --boot-disk-size="${DISK_GB}GB" \
  --boot-disk-type=pd-balanced \
  --boot-disk-device-name=garagem-dev \
  --boot-disk-auto-delete \
  --network-interface=no-address,network=default,subnet=default \
  --shielded-secure-boot \
  --shielded-vtpm \
  --shielded-integrity-monitoring \
  --maintenance-policy=MIGRATE \
  --labels=role=dev,loja=garagem,shutdown=schedule \
  --metadata=enable-oslogin=TRUE \
  --scopes=cloud-platform \
  --provisioning-model=STANDARD
```

`--network-interface=no-address` exige outra via de SSH (IAP ou Tailscale). Se o guest **ainda não** tiver Tailscale, use IAP na **primeira** subida (firewall `iap.googleapis.com/ports/22` apenas), instale Tailscale, depois remova IAP se quiser.

Primeiro SSH via IAP (grátis no GCP, sem VM extra):

```bash
gcloud compute ssh garagem-dev --zone="${ZONE}" --tunnel-through-iap
```

Firewall mínimo (não abrir 22 para o mundo):

```bash
gcloud compute firewall-rules create allow-iap-ssh \
  --allow=tcp:22 \
  --source-ranges=35.235.240.0/20 \
  --target-tags=iap-ssh \
  --description="SSH só via Identity-Aware Proxy"
```

(A VM precisa da tag `iap-ssh` se a regra usar target tags.)

Documentação: [restore snapshot](https://docs.cloud.google.com/compute/docs/disks/restore-snapshot), [IAP SSH](https://docs.cloud.google.com/compute/docs/connect/ssh-best-practices/network-access).

### 7.3 Depois do boot

1. Confirmar que **não** há `DATABASE_URL` de produção no guest. Se houver, não usar; apontar para Postgres local.
2. `df -h` — espaço livre; não baixar fotos de produção.
3. Tailscale (secção 9).
4. Ligar instance schedule (secção 8).
5. Testar `node -v`, `npm test` num pacote pequeno — qualidade da máquina, não “pingou o SSH”.

### 7.4 Encerrar a sessão (barato de verdade)

Se o disco **mudou** (pacotes, keys Tailscale novas, clones):

```bash
gcloud compute instances stop garagem-dev --zone="${ZONE}"
gcloud compute disks snapshot garagem-dev --snapshot-names="garagem-dev-$(date -u +%Y%m%d)" --zone="${ZONE}"
# Esperar READY. Só então:
gcloud compute instances delete garagem-dev --zone="${ZONE}" --delete-disks=all
```

O snapshot `garagem-dev-final-20261201` **permanece**. Não usar `--auto-delete` no snapshot.

Se o disco **não** mudou: pode apagar a instância direto; o snapshot original basta.

---

## 8. Desligamento automático

### 8.1 Instance schedule (preferido, nativo)

[Documentação](https://docs.cloud.google.com/compute/docs/instances/schedule-instance-start-stop). A política é **regional** e só vale para VMs da mesma região. Atraso de até **15 minutos**. Máximo 1 start e 1 stop por hora. Precisa conceder `roles/compute.instanceAdmin.v1` ao **Compute Engine Service Agent** (`service-PROJECT_NUMBER@compute-system.iam.gserviceaccount.com`) — se faltar, o horário “não faz nada” sem alerta óbvio; conferir audit logs.

```bash
REGION="southamerica-east1"

gcloud compute resource-policies create instance-schedule garagem-dev-horario-loja \
  --region="${REGION}" \
  --timezone="America/Sao_Paulo" \
  --vm-start-schedule="0 8 * * 1-5" \
  --vm-stop-schedule="0 19 * * 1-5" \
  --description="Liga 08h e desliga 19h, dias úteis, horário de Brasília"

gcloud compute instances add-resource-policies garagem-dev \
  --zone="${ZONE}" \
  --resource-policies=garagem-dev-horario-loja
```

Spot + schedule: o start **não reserva capacidade**. Se não houver Spot às 08:00, a VM não liga. Mais um motivo para **STANDARD** no dia a dia.

### 8.2 Watchdog no guest (complemento)

O schedule não vê “ninguém usando”. Um timer systemd barato:

```ini
# /etc/systemd/system/garagem-idle-shutdown.service
[Unit]
Description=Desliga se não houver sessão há 2h
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/garagem-idle-shutdown.sh
```

```ini
# /etc/systemd/system/garagem-idle-shutdown.timer
[Unit]
Description=Checa ociosidade a cada 15 min
[Timer]
OnBootSec=15min
OnUnitActiveSec=15min
Persistent=true
[Install]
WantedBy=timers.target
```

```bash
#!/usr/bin/env bash
# /usr/local/sbin/garagem-idle-shutdown.sh
# Sem PII. Só conta sessões tty/sshd/tailscaled ativas.
set -euo pipefail
if who | grep -q .; then exit 0; fi
if ss -tnp | grep -qE 'sshd|tailscale'; then exit 0; fi
# load médio < 0,05 e uptime > 2h
awk '{exit !($1 < 0.05)}' /proc/loadavg || exit 0
UP=$(awk '{print int($1)}' /proc/uptime)
[[ "${UP}" -gt 7200 ]] || exit 0
/sbin/shutdown -h now "ocioso 2h"
```

Não commitar este script neste repo de site (infra fora). Guardar no disco da VM / num gist privado da loja.

### 8.3 O que não usar

- Cloud Scheduler + Cloud Functions “para um VM”: funciona, mas é peça a mais e pode gerar custo mínimo de invocação; instance schedule já cobre.
- Preemptible clássico + “religa no crontab”: luta contra o produto; use STANDARD + stop.

---

## 9. Tailscale

Prática atual ([install GCE](https://tailscale.com/docs/install/cloud/gce), [arquitetura GCP](https://tailscale.com/docs/reference/reference-architectures/gcp)):

1. Instalar o **agente na própria VM** (não subnet router, a menos que precise alcançar Cloud SQL privado — a loja usa Supabase público gerenciado; **não** anunciar rota para o banco de produção).
2. `--accept-dns=false` no GCE, para o guest continuar com o DNS do Google.
3. Firewall: UDP **41641** de entrada ajuda conexão direta; **não** precisa de TCP 22 público.
4. Remover `default-allow-ssh` da internet.
5. Tailscale SSH (ACL no tailnet) ou SSH normal na `100.x` / `*.ts.net`.
6. Auth key **reutilizável tagged** só se a VM for recriada com frequência; senão login interativo uma vez — o estado no disco do snapshot reaproveita o nó.
7. ACL: só o usuário da loja (e Grok Bot **se** o tailnet Premium/Enterprise estiver ligado ao Cursor, ver skill Tailscale). Plano pessoal grátis cobre 3 usuários / 100 dispositivos — suficiente para uma VM.

Subnet router: **não** vale para esta VM única. Vale para expor um recurso gerenciado sem agente; aumenta superfície e exige IP forwarding.

Após restore de snapshot, o nó Tailscale pode aparecer “offline” até o daemon subir; se a chave expirou, `tailscale up` de novo. Não imprimir auth keys neste repositório.

**IAP vs Tailscale:** IAP é grátis e basta para um humano com `gcloud`. Tailscale é melhor para Cursor/VS Code Remote, celular e vários dispositivos sem instalar SDK Google. Podem coexistir no primeiro dia.

---

## 10. Spot — só com regra clara

[Spot VMs](https://docs.cloud.google.com/compute/docs/instances/spot) / [create-use-spot](https://docs.cloud.google.com/compute/docs/instances/create-use-spot):

- Desconto variável, até ~91% no catálogo; em SP, e2-medium lista ~79% em 2026-12-01. Preço pode mudar **1× por dia**.
- Preempção: metadado `preempted=TRUE`; shutdown **≤ 30 s** (pior que VM normal, 120 s).
- `termination-action=STOP` (padrão): VM some da cobrança de CPU, disco continua.
- Não há garantia de religar no horário.
- Preempção < 1 min: CPU não é cobrada (OS premium ainda é).

**Uso aceitável:** job de backfill **local** (fixture), compile overnight, com disco persistente e snapshot recente.  
**Uso inaceitável:** sessão de edição, `next dev`, Playwright, qualquer coisa que um humano está olhando.

Flag, se um dia fizer sentido:

```bash
--provisioning-model=SPOT \
--instance-termination-action=STOP \
--max-run-duration=6h
```

`--max-run-duration` evita VM Spot esquecida até a preempção.

---

## 11. Alternativas **grátis** (não restauram o snapshot, mas cobrem o trabalho)

Nenhuma substitui bit a bit o disco `garagem-dev`. Escolha pela **tarefa**, não por nostalgia da VM.

| Alternativa | Custo | Serve para | Não serve para | Qualidade |
| --- | --- | --- | --- | --- |
| **Cursor Cloud Agent** (já usado neste repo) | Incluído no fluxo atual | PRs, testes CI-like, docs | Ambiente Linux **persistente** da loja, GUI, Docker longo | Alta para código; não é a VM |
| **GitHub Actions** (CI já no repo) | Minutos inclusos do plano | `npm test` / lint / build no PR | SSH interativo | Alta; é a fonte da verdade de qualidade |
| **Laptop / VS Code local** | Energia | Melhor DX se a máquina tiver ≥ 16 GB | Se o PC for fraco | Máxima se o hardware aguentar |
| **GCP Cloud Shell** | Grátis: 5 GB `$HOME`, cota ~50 h/semana, sessão max 12 h, inativo ~40 min (não interativo) | `gcloud`, git, scripts leves | `node_modules` + `.next` + Playwright; `$HOME` some após **120 dias** sem uso | Baixa para este stack |
| **Always Free `e2-micro` (US)** | 0 de CPU se couber na cota | Bastion / Tailscale subnet minúsculo | Next 16 + Prisma | Inaceitável como dev box |
| **Oracle Always Free** (home region): 2 OCPU Ampere + 12 GB **ou** 2× E2.1.Micro AMD; 200 GB block | 0 se Always Free | Dev box ARM razoável | **Não restaura** snapshot GCE; Playwright/Chromium em ARM é frágil; Prisma precisa engine `linux-arm64` | Média; rebuild do zero |
| **GitHub Codespaces** (conta **pessoal**): 120 core-hours + 15 GB-mês | 0 até a cota; org **não** inclui cota grátis | Devcontainer deste repo, se alguém criar um | Org da loja sem billing; e2e pesado estoura 120 h rápido (4 cores = 30 h de relógio) | Alta enquanto a cota durar |
| **IAP + Cloud Shell** só para ligar/desligar | 0 | Operar o projeto GCP | Compilar o site | — |

**Recomendação operacional:**

1. Trabalho no site → Cursor Cloud + CI (já é o padrão).
2. Precisa de Linux persistente com as ferramentas da VM antiga → restore GCP **temporário** (secções 5–9).
3. Precisa de Linux persistente **sem** gastar GCP e aceita rebuild → Oracle Ampere Always Free, **sem** copiar dados pessoais/PII para lá.
4. Cloud Shell **não** é substituto da `garagem-dev`.

Não contratar Cloud Workstations, Gitpod pago, Coder SaaS, nem “dev container na Vercel”.

---

## 12. Segurança e LGPD (obrigatório no restore)

- A VM **não** é lugar para planilha de CPF, foto de documento, placa, chassi, RENAVAM, telefone de cliente.
- Não colar `.env` de produção. Não apontar Prisma para o Postgres de produção.
- Não instalar minerador / painel web aberto na 0.0.0.0.
- Logs do serial console podem vazar hostname; não imprimir secret no `metadata`.
- Firewall: IAP range e/ou UDP 41641; nada de 22/80/443 públicos sem necessidade.
- Snapshot: quem tem `compute.snapshots.useReadOnly` no projeto consegue **clonar o disco inteiro** (histórico de git local, `~/.ssh`, npm tokens). Restringir IAM.

---

## 13. Plano de implementação (fora deste repo)

Nada disto entra em `src/`. Ordem quando o Lucas decidir que a VM precisa voltar:

1. **Congelar o snapshot** `garagem-dev-final-20261201` (label `retention=keep`, IAM só admin).
2. Budget alerts no billing account.
3. `snapshots describe` → preencher `DISK_GB` e `ZONE` neste runbook (cópia privada, não precisa voltar ao git).
4. Recreate com `e2-standard-2`, `no-address`, OS Login, IAP.
5. Validar qualidade: `npx prisma generate`, `npm test`, um `npm run lint` — se OOM, subir para `e2-standard-4`, **não** “simplificar o projeto”.
6. Tailscale up; fechar SSH público.
7. Instance schedule 08–19 BRT + timer de ociosidade.
8. Primeira sessão útil → novo snapshot datado; **não** apagar o `final`.
9. Ao terminar a necessidade: `stop` → snapshot se mudou → `delete` da instância.
10. Só então considerar Machine Image (paga armazenamento extra) se o restore “na mão” for frequente.

Critério de pronto: SSH só por IAP/Tailscale; `gcloud compute instances describe` mostra `TERMINATED` fora do horário; billing do dia seguinte sem CPU inesperado; snapshot `READY`.

---

## 14. Fontes

1. Restore de snapshot (disco e instância): https://docs.cloud.google.com/compute/docs/disks/restore-snapshot  
2. Como snapshots funcionam (standard vs instant vs archive): https://docs.cloud.google.com/compute/docs/disks/snapshots  
3. `gcloud compute snapshots describe`: https://docs.cloud.google.com/sdk/gcloud/reference/compute/snapshots/describe  
4. Machine images vs snapshot: https://cloud.google.com/compute/docs/machine-images  
5. Instance schedule start/stop: https://docs.cloud.google.com/compute/docs/instances/schedule-instance-start-stop  
6. Spot: comportamento e preempção: https://docs.cloud.google.com/compute/docs/instances/spot e https://docs.cloud.google.com/compute/docs/instances/create-use-spot  
7. Preço Spot (oficial): https://cloud.google.com/spot-vms/pricing  
8. Preço disco/snapshot: https://cloud.google.com/compute/disks-image-pricing  
9. Always Free (e2-micro US, 30 GiB pd-standard): https://docs.cloud.google.com/free/docs/free-cloud-features  
10. Lista e2 em São Paulo (2026-12-01): https://instances.usage.ai/gcp/compute/region/southamerica-east1  
11. e2-medium por região (2026-12-01): https://vmprices.com/gcp/e2-medium/  
12. Disco zonal SP: https://gcloud-compute.com/southamerica-east1.html  
13. SSH sem internet / IAP: https://docs.cloud.google.com/compute/docs/connect/ssh-best-practices/network-access  
14. Tailscale em GCE: https://tailscale.com/docs/install/cloud/gce  
15. Tailscale — arquitetura de referência GCP: https://tailscale.com/docs/reference/reference-architectures/gcp  
16. Cloud Shell quotas (5 GB, 50 h/semana, 12 h, 120 dias): https://docs.cloud.google.com/shell/docs/quotas-limits  
17. Oracle Always Free (Ampere 2 OCPU / 12 GB, 200 GB): https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm  
18. GitHub Codespaces (120 core-hours conta pessoal; org sem cota): https://docs.github.com/en/billing/concepts/product-billing/github-codespaces  
19. Regras internas: `AGENTS.md`, `docs/areas/infra.md`, `docs/ops.md` (Vercel Hobby, sem produção, sem egress de fotos).

Preços de lista mudam. No dia do restore, repetir o Calculator e `gcloud compute snapshots describe`.

---

## 15. Resumo executivo

A `garagem-dev` **não precisa existir o tempo todo**. O snapshot `garagem-dev-final-20261201` é o backup; a VM deve nascer `e2-standard-2` (8 GiB) na zona do disco, **sem IP público**, com IAP e/ou Tailscale, ligar em horário comercial e **sumir** depois do uso para não pagar Persistent Disk parado. Spot não é o modo interativo. Cloud Shell, `e2-micro` e “VM 24×7 barata” destroem qualidade ou vazam custo. Enquanto o trabalho couber em Cursor Cloud + CI, **não restaurar**.
