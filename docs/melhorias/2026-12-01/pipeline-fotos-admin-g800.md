# Pipeline de fotos no admin: ordenação, capa, `-g800`, progresso e backfill

Pesquisa (sem mudança de código). Escopo: painel de veículos, upload, variantes e script de prévia `-g800`. Não altera visual, textos, layout nem fluxos públicos. Marca nas artes: **Garagem**. Não baixar Storage/fotos de produção.

PRs abertos conferidos em 2026-12-02: **não duplicar** #592 (ficha LCP 800 px), #591 (Origin no `/vender`), #536 (wizard / `PhotosSection.tsx`), #535 (prévia do anúncio). Esta frente é **admin + script offline**.

## Resumo

O pipeline do admin **já entrega** o que a loja precisa no dia a dia: arrastar para ordenar, primeira foto = capa, variantes WebP (`-card`, galeria 1280, `-g800` + preview 800 px nos uploads novos), barra de progresso por arquivo, retentativa manual, fila no IndexedDB e R2 para foto nova. A lacuna de qualidade não é “falta DnD”: é **(1)** progresso só por contagem de arquivos (`fetch` sem bytes), **(2)** `-g800` que pode falhar em silêncio, **(3)** o script atual de backfill **baixa o Storage** e não serve como cópia local.

---

## O que já está bom e é válido

Manter. Qualquer PR futuro deve encaixar nisso, sem redesenhar a grade nem trocar o contrato `photoUrls`.

| Peça | Onde | Por que vale |
| --- | --- | --- |
| Capa = índice 0 | `VehiclePhotoManager` (`makeCover`), `admin-photo-reconcile.ts` (`order` pela posição do formulário), lista pública `order asc` | Contrato único admin ↔ ficha ↔ card ↔ JSON-LD. E2E `e2e/admin-veiculo-wizard.spec.ts` e `e2e/ordem-fotos-blob.spec.ts`. |
| Arrastar pela alça + teclado | `PhotoGrid.tsx` + `usePhotoSort.ts` + `photo-sort.ts` | Pointer events na alça (`touch-action: none` só nela), hit-test por geometria (não `elementFromPoint`, para não perder o item sob o rodapé do wizard), scroll de borda, Home/End/setas, foco que acompanha a foto. |
| Enquadramento 4:3 da capa | `CoverFrameEditor`, `encodeFramedCardSet`, `POST /api/upload/cover-frame` | Recorte editorial sem mudar a galeria. |
| Variantes no upload novo | `POST /api/upload` → `encodeGalleryImage` (1280, q78) + `encodeCardImage` (480×360) + `prepareGalleryUploadPath` (`id-g800.webp` + `id-g800-preview.webp`, 800 px, q74, `withoutEnlargement`) | Nome `-g800` só quando o preview foi gravado (PR #213). Site já resolve `800-contain-q80` para o preview. |
| Fila, progresso, retry, pausa | `photo-upload-jobs.ts`, UI em `VehiclePhotoManager` | Estados `queued/uploading/done/error`; “Tentar de novo” / “Reenviar”; pausar fila; recuperação IndexedDB (`admin-photo-queue-store.ts`) marca envio interrompido como erro. |
| Um arquivo por vez | `runJobs` | Comentário explícito: limita memória de decode no celular. Correto para seminovos (HEIC/JPEG grandes). |
| `uploadId` estável | `uploadImageDirect` + `createPhotoMasterId` | Base de idempotência se o retry for automático depois. |
| 413 → URL assinada / staging R2 | `upload-image-direct.ts` | Hobby da Vercel; com R2 não grava público no Supabase. Testes em `upload-image-direct.test.ts`. |
| Objetos imutáveis | `upsert: false`, cópia byte a byte no lote legado | Retomada só com conteúdo idêntico; falha não reescreve URL. `legacy-gallery-preview.ts` + testes. |
| Trava de banco | `assertSafeDatabaseUrl()` no script atual | Recusa host `*.supabase.co` sem `ALLOW_REMOTE_DB`. **Não** trava o Storage. |
| Egress público | proxy `/fotos/v1/...`, `unoptimized: true`, E2E com `placeholder-car.png` | Não religar `next/image` pago. Docs: `docs/ops.md`, `docs/areas/fotos.md`. |
| Placa | blur só no retângulo marcado pelo admin | Não enviar placa/CPF/telefone/chassi/RENAVAM a IA. |

O diagnóstico do Kicks (`docs/pesquisas/2026-11-09-ordem-kicks-storage-blob.md`) mostra capa **editorial** (interior na posição 0), não bug de ordenação. Trocar capa é operação no painel, não rewrite do pipeline.

---

## Lacunas (código atual)

1. **Progresso de bytes inexistente no POST principal.** `uploadImageDirect` usa `fetch("/api/upload")`. O Fetch Standard não expõe progresso de *upload* do corpo; só de download da resposta. A barra usa `done/total` de arquivos (`summarizePhotoUploads`). Em 4 fotos, 0% até a primeira acabar. Sensação de “travou” no 3G. Fonte: [MDN `XMLHttpRequest.upload`](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload), [UploadKit — progress bars](https://uploadkit.dev/blog/file-upload-progress-bars).
2. **Retry só manual.** 429/502/503/rede caem em `error` + toast. Não há backoff, jitter, teto de tentativas nem `Retry-After`. O #591 trata Origin/`Retry-After` em `/vender`, não no admin.
3. **`-g800` pode sumir sem o operador perceber.** `prepareGalleryUploadPath` engole qualquer erro e devolve `${id}.webp`. Galeria publica, LCP mobile da ficha não ganha o preview 800 px (justamente o que o #592 quer usar na capa).
4. **Backfill oficial baixa o bucket.** `scripts/backfill-gallery-previews.ts` chama `storage.download` / `storage.upload` via `getSupabaseAdmin()`. `assertSafeDatabaseUrl` não impede Storage de produção. Isso viola a regra de egress (Cached Egress do Supabase já estourou; `AGENTS.md`). `legacyGalleryPlan` só aceita origin `PHOTO_STORAGE_ORIGIN` (Supabase); fotos R2/`*.r2.dev` **não entram** no lote.
5. **Percentual ARIA é só arquivos.** O E2E exige `aria-valuenow="100"` no fim (`admin-veiculo-wizard.spec.ts`). Qualquer progresso por bytes precisa manter 100% quando `complete` e não mentir 100% durante o `sharp` no servidor.
6. **Capa “errada” no anúncio** continua sendo escolha humana. Não há lacuna de DnD.

---

## O que vale a pena (prioridade)

### P0 — Script `-g800` só em cópia local (nunca Storage de produção)

**Ganho:** gerar `*-g800.ext` (cópia imutável da galeria) e `*-g800-preview.webp` (800 px, q74, sem enlarge) no disco; opcionalmente atualizar Postgres **local**. Libera LCP da ficha sem egress. O núcleo `backfillLegacyGallery` / `encodeGalleryPreview` já existe — falta um *driver* de filesystem e travas de host.

**Risco:** alto se alguém apontar o script para produção. Mitigação: `--dir` obrigatório; recusar URL; recusar host `*.supabase.co`, `suagaragem.net`, `*.r2.dev`, `*.r2.cloudflarestorage.com`; `--write-db` só com `assertSafeDatabaseUrl` **e** URL de foto em `127.0.0.1`/`localhost`; zero `download`/`list`/`remove` do SDK; não importar `getSupabaseAdmin` / `downloadR2Photo`.

**Fontes:** `docs/gallery-preview-backfill.md`; `legacy-gallery-preview.ts`; regra de egress em `AGENTS.md`; imutabilidade `upsert: false`.

**Plano (PR futuro, área `admin`/`fotos`, sem UI pública):**

1. Biblioteca pura (testável) `planLocalG800File` / `applyLocalG800File` com IO injetável (`read`/`exists`/`put`).
2. `scripts/backfill-g800-local.ts` + `npm run photos:g800-local -- --dir=./copia`.
3. Desativar `--apply` do script antigo que chama Storage (manter dry-run/rollback de URL no banco local).
4. Atualizar `docs/gallery-preview-backfill.md`.

Esboço do plano de arquivo (espelha o lote legado; não reencoda a galeria 1280):

```ts
// legado: a.webp → copia imutável a-g800.webp + a-g800-preview.webp
// pronto: a-g800.webp sem preview → só gera o preview
// skip: *-card, *-preview, *-zoom, *-hd
```

Operação humana: dump autorizado da cópia de teste (nunca `curl` de `suagaragem.net` / Storage). Conferir um anúncio no banco local + ficha local. Só então um responsável, fora deste script, publica no R2 se for o caso.

### P1 — Não engolir falha do preview no upload novo

**Ganho:** todo anúncio novo nasce com `-g800`. Alinha admin com #592 sem mexer na ficha neste PR.

**Risco:** médio. Retry 1× no put do preview; se ainda falhar, **não** mentir o nome `-g800`. Preferível publicar galeria no path legado `${id}.webp` (já é o fallback) **e** registrar falha visível no job (toast “prévia 800 px falhou; a foto entrou, rode o backfill local depois”) em vez de silêncio. Não falhar o anúncio inteiro por preview — a loja precisa conseguir cadastrar.

**Fontes:** mesmo contrato de `readyGalleryPath`; UploadKit (fase *processing* distinta de *uploading*).

### P1 — Retry automático só transitório, no mesmo `uploadId`

**Ganho:** 429 da Vercel, 503, queda de rede no 4G de Linhares. O operador não perde o lote.

**Risco:** médio. Nunca retry em 400/401/403/413/422. Máximo 3 tentativas, teto de tempo, **full jitter**, `Retry-After` como piso (não como “todo mundo no mesmo segundo”). Reusar `uploadId` para não duplicar objeto (`upsert: false` já tolera duplicate). 413 continua no caminho assinado.

**Fontes:** [Browser timeout & retry](https://www.media-processing-workflows.com/upload-fundamentals-browser-apis/browser-timeout-retry-logic/), [Exponential backoff + jitter](https://www.media-processing-workflows.com/frontend-ux-chunking-progress-tracking/upload-error-recovery-patterns/implementing-exponential-backoff-for-failed-chunks/), [HTML image uploaders (idempotency)](https://macmyths.com/a-practical-guide-to-html-image-uploaders/).

Esboço:

```ts
function shouldRetryUpload(status: number | null, attempt: number) {
  if (attempt >= 2) return false;
  if (status === null) return true; // rede
  if ([400, 401, 403, 404, 409, 413, 422].includes(status)) return false;
  return status === 408 || status === 429 || (status >= 500 && status <= 504);
}
```

Manter o botão **Tentar de novo** para o que restar (erro permanente ou 3 falhas). Não mudar copy além do necessário à acessibilidade da barra.

### P2 — Progresso por bytes no POST, teto 95% até o JSON

**Ganho:** a barra anda durante o envio. ARIA `progressbar` já existe; [WAI-ARIA 1.2 `progressbar`](https://www.w3.org/TR/wai-aria-1.2/#progressbar) pede `aria-valuenow` verdadeiro.

**Risco:** baixo/médio. `XMLHttpRequest` só no browser; testes Node continuam no `fetch`. Listeners em `xhr.upload` **antes** de `send()` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload)). Reservar 5% para `sharp` (UploadKit): bytes na rede ≤ 95%, 100% só com URL gravada. Ajustar o E2E do wizard para continuar exigindo `100` no fim, não durante o hang.

Não mudar layout da zona de drop, cores (`brand` na barra já está correta — vermelho, sem dourado) nem o fluxo “espere o envio antes de salvar”.

### P2 — Travar o script legado

Mesmo PR do P0: `--apply` que chama `storage.download` deve **falhar fechado** com mensagem apontando `photos:g800-local`. Dry-run no Postgres local pode listar elegíveis sem baixar bytes.

---

## O que não vale a pena (e por quê)

| Ideia | Por que não |
| --- | --- |
| Trocar `PhotoGrid` por `@dnd-kit` / HTML5 DnD nativo | Já há gesto testado (toque + mouse + teclado + scroll de borda). Biblioteca nova muda DNA do admin, bundle e risco de regressão no wizard (#536 mexe em `PhotosSection`). |
| Upload paralelo de N fotos | Decode HEIC/JPEG simultâneo estoura RAM no celular. O serial é decisão de qualidade, não preguiça. |
| TUS / chunks / resumable S3 para ~850 KB | Complexidade de idempotência e de Function Hobby sem ganho: o gargalo é decode + `sharp`, não o PUT de 1 MB. |
| `next/image` / loader pago / CDN nova | Cota Hobby já 402; `unoptimized: true` é regra. Sem serviço pago novo. |
| IA escolhendo capa (frente vs interior) | LGPD (placa na foto), custo, e o Kicks mostra que o problema é editorial. Operador usa “Definir como capa”. |
| Backfill baixando produção “só um lote” | Egress. Proibido. Só cópia local já existente. |
| Mexer na ficha, `stock-query`, visor `object-cover` | #592 e regras de ficha. Fora desta frente. |
| `immutable` em `-card.webp` | Backfill regrava o mesmo path (`docs/ops.md`). |
| Unificar R2 + legado Supabase num PR só | `docs/areas/fotos.md`: não unificar sem plano. |
| Barra/cores/textos novos na grade, chips, “Encontre seu seminovo” | Fora; DNA do site. |
| Enviar nome de arquivo ou formulário para Meta/GA4 | Já vedado (#593). Jobs de upload não são lead. |

---

## Ordem sugerida para um PR de código (depois desta pesquisa)

1. P0 + P2 (trava): script local + desligar download no script antigo + testes de host proibido e imutabilidade. **Zero UI.**  
2. P1 preview: retry do put `-g800-preview` + falha visível no job, sem mudar layout.  
3. P1 retry HTTP + P2 XHR: `upload-image-direct` injetável, testes 503→sucesso e 400 sem retry; E2E do wizard ainda verde.

Cada um = 1 Draft PR. Não juntar com ficha/estoque/vender. `revalidatePublicStock()` só quando o painel **publicar** URL nova (já é o fluxo de salvar anúncio; o script local não chama revalidate de produção).

### Como testar o futuro PR de código (não nesta entrega)

- Unit: plano de arquivo local (skip/ready/legacy), preview 800 px / proporção / EXIF, objeto imutável diverge, hosts de produção recusados, jitter/`Retry-After`, 503 com `uploadId` estável, 413 inalterado.
- `npm test`, `npm run lint`, `npx tsc --noEmit`. Build pode falhar só por `DATABASE_URL` do agente.
- E2E existente do wizard (progresso 100%, arraste, capa). Não baixar foto de produção; fixture `public/branding/placeholder-car.png`.
- Script: diretório temporário com WebP sintético (`sharp` create); nunca `DATABASE_URL` remota.

---

## Fontes

Código e docs deste repo: `VehiclePhotoManager.tsx`, `PhotoGrid.tsx`, `usePhotoSort.ts`, `photo-upload-jobs.ts`, `upload-image-direct.ts`, `gallery-preview-store.ts`, `gallery-preview-path.ts`, `image-variants.ts` (`GALLERY_PREVIEW_QUALITY = 74`), `legacy-gallery-preview.ts`, `scripts/backfill-gallery-previews.ts`, `docs/gallery-preview-backfill.md`, `docs/areas/fotos.md`, `docs/ops.md`, `docs/pesquisas/2026-11-02-egress-storage-fotos.md`, `docs/pesquisas/2026-11-09-ordem-kicks-storage-blob.md`, `e2e/admin-veiculo-wizard.spec.ts`.

Web (2025–2026):

- [MDN — `XMLHttpRequest.upload`](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload) — progresso de bytes; listeners antes de `send()`.
- [UploadKit — File upload progress bars](https://uploadkit.dev/blog/file-upload-progress-bars) — fases queued/uploading/processing/complete; `fetch` sem upload progress; teto ~95% até o processamento.
- [MPW — timeout e retry no browser](https://www.media-processing-workflows.com/upload-fundamentals-browser-apis/browser-timeout-retry-logic/) — full jitter, `maxAttempts` + orçamento de tempo, `Retry-After`.
- [MPW — backoff em falhas transitórias](https://www.media-processing-workflows.com/frontend-ux-chunking-progress-tracking/upload-error-recovery-patterns/implementing-exponential-backoff-for-failed-chunks/) — não retry 413; jitter contra thundering herd.
- [Guia prático de upload HTML](https://macmyths.com/a-practical-guide-to-html-image-uploaders/) — XHR + progresso; retry só transitório; chave de idempotência.
- [WAI-ARIA 1.2 `progressbar`](https://www.w3.org/TR/wai-aria-1.2/#progressbar) — `aria-valuenow` / `valuetext`.
- [Fetch Standard](https://fetch.spec.whatwg.org/) — ausência de eventos de progresso de request body (por isso XHR no POST do admin, não “por moda”).
