# API interna de gastos de veículos (Claw)

Endpoints internos para o **Claw** (OpenClaw no notebook da loja) consultar veículos do estoque administrativo e lançar gastos com comprovante anexado — somente após confirmação explícita do Lucas no Telegram.

Por padrão o recurso nasce **desligado**: sem a variável `CLAW_GASTOS_TOKEN` configurada, todas as rotas recusam com `401 Unauthorized` (sem corpo).

---

## Variável de ambiente: `CLAW_GASTOS_TOKEN`

- **Nome:** `CLAW_GASTOS_TOKEN` (exclusivamente no servidor — **nunca** use prefixo `NEXT_PUBLIC_`).
- **Menor privilégio:** é um segredo dedicado apenas aos endpoints `/api/internal/gastos/*`. O `CLAW_LEADS_SECRET` usado em leads/áudio/estoque **não** autoriza lançamento de gastos.
- **Como gerar um valor longo aleatório:**
  ```bash
  openssl rand -hex 32
  ```
  (64 caracteres hexadecimais / 256 bits de entropia; nunca commite o valor em código, `.env` versionado ou testes).
- **Onde configurar na Vercel:**
  1. Acesse o projeto na Vercel → **Settings → Environment Variables**.
  2. Crie `CLAW_GASTOS_TOKEN` (marque **Production** e, se for testar em staging, **Preview**).
  3. Faça **Redeploy** após salvar.
  4. Configure o mesmo token no cofre/ambiente do OpenClaw no notebook da loja.
- **Rotação do token:**
  1. Gere um novo token com `openssl rand -hex 32`.
  2. Atualize `CLAW_GASTOS_TOKEN` na Vercel e faça **Redeploy**.
  3. Atualize o token na configuração do OpenClaw.
  4. Valide com uma chamada `GET /api/internal/gastos/veiculos?q=test` (deve retornar `200`; o token antigo passa a retornar `401` imediatamente).
- **Para desligar rapidamente:** remova `CLAW_GASTOS_TOKEN` na Vercel e faça Redeploy (todas as rotas passam a retornar `401`).

---

## Pré-requisito de banco (migration pendente)

Antes de ligar o recurso em produção, o Lucas precisa aplicar a migration manualmente no **SQL Editor do Supabase**:

- Migration: [`supabase/migrations/20261201220000_vehicle_cost_idempotency.sql`](../supabase/migrations/20261201220000_vehicle_cost_idempotency.sql)
- Rollback: [`supabase/rollback/20261201220000_vehicle_cost_idempotency.sql`](../supabase/rollback/20261201220000_vehicle_cost_idempotency.sql)

Enquanto a migration não for aplicada:
- O painel administrativo (`/admin/veiculos/[id]`, lançamento manual e PDF de gastos) continua funcionando normalmente.
- O `POST /api/internal/gastos` **falha fechado com `503`** (sem gravar nada e sem deixar arquivo órfão), avisando que a migration de idempotência está pendente.

---

## Limite de corpo da Vercel (4,5 MB) e os dois fluxos de upload

Na **Vercel Hobby**, o corpo máximo de requisição de uma Serverless Function é **4,5 MB** (acima disso a borda da Vercel retorna `413 FUNCTION_PAYLOAD_TOO_LARGE` antes de chegar ao Next.js; o aumento beta para 20 MiB exige Functions de 4 GB Performance, indisponível no plano Hobby). Já o bucket privado `documentos` no Supabase aceita comprovantes de até **12 MB**.

Por isso a API oferece dois fluxos:

1. **Fluxo simples (1 passo — recomendado para comprovantes de até ~4 MB):**
   - O Claw comprime/limita fotos a ≤ 4 MB e envia `POST /api/internal/gastos` em `multipart/form-data` com o campo `receipt`.
   - O servidor valida magic bytes (PDF/JPEG/PNG/WEBP), tamanho ≤ 12 MB, faz upload no bucket privado `documentos` (`${vehicleId}/${Date.now()}-${uuid}.${ext}`) e grava o gasto dentro de `withAdminStorageLock`.
2. **Fluxo em 2 passos (para PDFs ou fotos entre ~4 MB e 12 MB):**
   - **Passo 1:** `POST /api/internal/gastos/upload` com JSON `{ vehicleId, type, size, name? }` → devolve `{ ok: true, signedUrl, token, path, receiptRef, receiptName, maxBytes }`.
   - **Passo 2:** o Claw envia o arquivo diretamente à `signedUrl` do Supabase Storage (sem passar pela Vercel Function).
   - **Passo 3:** o Claw envia `POST /api/internal/gastos` (como `multipart/form-data` ou `application/json`) passando `receiptRef` e `receiptName` (sem `receipt`). O servidor valida que `receiptRef` é uma referência privada (`private://documentos/...`) pertencente ao `vehicleId` informado.

---

## Endpoints

Todos os endpoints exigem:
- `Authorization: Bearer $CLAW_GASTOS_TOKEN`
- Respondem com `Cache-Control: no-store`
- Rate limit por IP (`60 req / 10 min`, incluindo tentativas com token inválido; excedido → `429` com `Retry-After`)

### 1. Buscar veículo do estoque (`GET /api/internal/gastos/veiculos?q=...`)

Busca em todo o estoque do admin (inclui `em_preparacao`, `disponivel`, `reservado`, `vendido`), por marca, modelo, versão, ano e cor, com tokens em AND sem diferenciar acento ou maiúsculas (limite 10).

Nunca devolve placa, chassi, RENAVAM, CPF, nome de dono nem preço de compra.

```bash
curl -sS -H "Authorization: Bearer $CLAW_GASTOS_TOKEN" \
  "https://www.suagaragem.net/api/internal/gastos/veiculos?q=kicks+2019"
```

Resposta `200`:
```json
{
  "ok": true,
  "vehicles": [
    {
      "id": "cm...",
      "label": "Nissan Kicks SV 1.6 2019 · Prata",
      "year": 2019,
      "status": "em_preparacao"
    }
  ]
}
```

### 2. Lançar gasto — fluxo simples (`POST /api/internal/gastos`)

- Cabeçalho obrigatório: `Idempotency-Key` (16–128 chars `[A-Za-z0-9_-]`).
- Campos `multipart/form-data`:
  - `vehicleId`: ID do veículo retornado na busca
  - `kind`: `despachante` | `documentacao` | `ipva` | `mecanica` | `estetica` | `laudo` | `transporte` | `outro`
  - `amount`: decimal com ponto e até 2 casas (ex.: `"350.00"`, `> 0` e `<= 1000000`)
  - `incurredAt`: `YYYY-MM-DD` (entre `2000-01-01` e `hoje + 1 dia` no fuso de Brasília)
  - `description`: texto até 500 chars (**obrigatório** quando `kind="outro"`)
  - `receipt`: arquivo opcional (PDF, JPEG, PNG ou WEBP — validado por magic bytes; até 12 MB no código, ~4 MB na Vercel Hobby)

```bash
curl -sS -X POST "https://www.suagaragem.net/api/internal/gastos" \
  -H "Authorization: Bearer $CLAW_GASTOS_TOKEN" \
  -H "Idempotency-Key: claw-gasto-20261201-a1b2c3d4" \
  -F "vehicleId=cm..." \
  -F "kind=mecanica" \
  -F "amount=350.00" \
  -F "incurredAt=2026-12-01" \
  -F "description=Troca de pastilhas" \
  -F "receipt=@comprovante.pdf"
```

Respostas:
- `201`: `{ "ok": true, "costId": "...", "receiptUrl": "private://documentos/...", "duplicate": false }`
- `200` (mesma `Idempotency-Key` + mesmo payload): `{ "ok": true, "costId": "...", "receiptUrl": "private://documentos/...", "duplicate": true }`
- `409` (mesma `Idempotency-Key` + payload diferente): `{ "ok": false, "error": "..." }`
- `404` (`vehicleId` inexistente), `400` (validação), `413` (> 12 MB), `429` (rate limit), `503` (migration pendente ou Storage indisponível).

### 3. Preparar upload assinado — fluxo em 2 passos (`POST /api/internal/gastos/upload`)

```bash
curl -sS -X POST "https://www.suagaragem.net/api/internal/gastos/upload" \
  -H "Authorization: Bearer $CLAW_GASTOS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"vehicleId":"cm...","type":"application/pdf","size":6200000,"name":"nota-oficina.pdf"}'
```

Depois do `PUT` na `signedUrl`, conclua chamando `POST /api/internal/gastos` com `receiptRef` e `receiptName`:

```bash
curl -sS -X POST "https://www.suagaragem.net/api/internal/gastos" \
  -H "Authorization: Bearer $CLAW_GASTOS_TOKEN" \
  -H "Idempotency-Key: claw-gasto-20261201-e5f6g7h8" \
  -H "Content-Type: application/json" \
  -d '{"vehicleId":"cm...","kind":"mecanica","amount":"350.00","incurredAt":"2026-12-01","description":"Troca de pastilhas","receiptRef":"private://documentos/cm.../...pdf","receiptName":"nota-oficina.pdf"}'
```
