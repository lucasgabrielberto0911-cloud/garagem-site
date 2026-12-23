# Área: Garagem Vídeos (`videos.suagaragem.net`)

Aplicativo PWA isolado no mesmo repositório e projeto Vercel para envio direto de vídeos brutos do iPhone do dono da revenda para o Google Drive, preparado para uso em locais remotos com sinal fraco.

## Como funciona

1. **Roteamento por host (`src/proxy.ts` + `next.config.mjs` `beforeFiles` + `src/lib/videos-host.ts`)**
   - Quando o `Host` é `videos.suagaragem.net` (ou qualquer host listado em `VIDEOS_APP_HOSTS`), `src/proxy.ts` valida a allowlist, exige sessão JWT em `/` e `/api/videos/*`, aplica `X-Robots-Tag: noindex, nofollow` e delega o rewrite interno de `/` → `/videos-app`, `/login` → `/videos-app/login`, `/manifest.webmanifest` → `/videos-app/manifest.webmanifest` e os ícones para `/videos-icons/*` ao `rewrites().beforeFiles` de `next.config.mjs` via marcador de requisição definido pelo proxy após validar o host e autenticar quando necessário. Isso garante rewrite interno puro tanto na Vercel quanto em `next start --hostname 127.0.0.1` e evita conflito com `/manifest.webmanifest` do site principal.
   - Nesse host, **apenas** `/`, `/login`, `/api/videos/*`, manifest, ícones, `/videos-sw.js`, wordmark e `/_next/*` respondem; qualquer outro caminho (`/estoque`, `/admin`, `/videos-app`, etc.) retorna `404` simples sem renderizar o site.
   - No host principal (`www.suagaragem.net`), `/videos-app/*` e `/api/videos/*` retornam `404`. Se `videos.localhost` não estiver em `VIDEOS_APP_HOSTS`, o proxy também o bloqueia com `404` antes de `beforeFiles`.
   - O layout `src/app/videos-app/layout.tsx` não carrega GA4, Meta Pixel, chat, `PwaRegister` do site, header nem footer. Nenhum texto digitado no formulário é enviado a serviços de telemetria.

2. **Sessão e segurança (`src/lib/videos-auth.ts`, `src/lib/admin-credentials.ts`)**
   - `/login` reaproveita exatamente a mesma validação do painel admin (`bcrypt` contra `Admin`, rate limit em `AdminLoginAttempt`, fingerprint de `passwordHash + email`).
   - Emite o cookie host-only `videos_session` (`HttpOnly`, `Secure` em produção, `SameSite=Lax`, sem `Domain`, validade de **90 dias**) contendo JWT com `aud: "videos"` e `purpose: "videos"`.
   - O cookie do admin não vale em `videos.suagaragem.net` e o cookie `videos_session` é rejeitado no painel admin. Trocar a senha do admin invalida a sessão imediatamente via fingerprint.
   - Todas as mutações em `/api/videos/*` validam a sessão e `Origin` confiável do host de vídeos (`hasTrustedVideosOrigin`).

3. **Upload direto resumable para o Google Drive (`src/lib/videos-drive.ts`, `src/lib/videos-uploader.ts`)**
   - Os bytes dos vídeos **nunca** passam pelas funções da Vercel.
   - `POST /api/videos/lotes`: cria a subpasta `AAAA-MM-DD_HHMM_<descricao-curta>` (horário `America/Sao_Paulo`, descrição sem acento) dentro da pasta raiz `GARAGEM VIDEOS BRUTOS`.
   - `POST /api/videos/lotes/:id/sessoes`: confirma no Drive que `:id` é uma subpasta ativa da raiz, inicia a sessão resumable com `Origin` da requisição e devolve **apenas** a URL `Location` (nunca o access token).
   - O navegador envia pedaços múltiplos de `256 KiB` via `XMLHttpRequest` (`Content-Range`, `upload.onprogress`), adaptando o tamanho de `8 MiB` até `64 MiB` em rede boa ou reduzindo até `2 MiB` em falhas/rede lenta, com até 2 arquivos em paralelo.
   - A fila é salva em IndexedDB (`garagem-videos-queue-v1`) com fingerprint (`nome::tamanho::lastModified`), `loteId`, `sessionUrl` e `bytesConfirmados`. Em quedas de rede ou recarregamento, consulta o estado com `PUT` vazio (`Content-Range: bytes */TOTAL`) e continua do próximo byte confirmado (`308` + header `Range`). Sessões expiradas (`404`/`410`) recriam sessão apenas para o arquivo afetado. Um `308` sem Range exige consulta de offset e a conclusão exige `200` ou `201`. Se o IndexedDB falhar, a fila continua em memória e tenta persistir novamente.
   - `POST /api/videos/lotes/:id/concluir`: lista os arquivos reais presentes na pasta do Drive, junta com os metadados opcionais lidos no aparelho (codec, resolução, duração, avisos), grava/sobrescreve `manifest.json` e dispara o webhook opcional.

## Variáveis de ambiente (apenas nomes)

| Variável | Onde | Finalidade |
|---|---|---|
| `GOOGLE_DRIVE_CLIENT_ID` | Servidor | Client ID OAuth do Google Drive (obrigatória para ativar envios) |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Servidor | Client Secret OAuth do Google Drive |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Servidor | Refresh token com escopo `https://www.googleapis.com/auth/drive` |
| `VIDEOS_DRIVE_FOLDER_ID` | Servidor (opcional) | ID da pasta raiz no Drive (padrão: `1CgUWqq7NEQZAqYun0ykjsui3YoPfP0El`) |
| `VIDEOS_APP_HOSTS` | Servidor (opcional) | Lista separada por vírgula de hosts adicionais para preview/teste (ex.: `videos.localhost`) |
| `VIDEOS_WEBHOOK_URL` | Servidor (opcional) | Endpoint HTTP/HTTPS chamado após gravar o `manifest.json` |
| `VIDEOS_WEBHOOK_SECRET` | Servidor (opcional) | Segredo HMAC-SHA256 enviado no header `X-Garagem-Signature: sha256=<hex>` |
| `GOOGLE_OAUTH_TOKEN_URL` | Somente fora de produção | Override do endpoint OAuth em testes (ignorado com `VERCEL_ENV=production`) |
| `GOOGLE_DRIVE_API_BASE` | Somente fora de produção | Override da API do Drive em testes (ignorado com `VERCEL_ENV=production`) |
| `GOOGLE_DRIVE_UPLOAD_BASE` | Somente fora de produção | Override da API de upload do Drive em testes (ignorado com `VERCEL_ENV=production`) |

Sem as três variáveis OAuth, o build funciona normalmente, a tela inicial mostra **Configuração pendente** e as rotas `/api/videos/lotes*` respondem `503`.

## Formato do `manifest.json`

Gravado na raiz da subpasta do lote no Google Drive:

```json
{
  "versao": 1,
  "loteId": "folder-id-no-drive",
  "nome": "2026-12-13_1830_civic-prata-2020",
  "descricao": "Civic prata 2020",
  "criadoEm": "2026-12-13T21:30:00.000Z",
  "concluidoEm": "2026-12-13T21:34:12.000Z",
  "status": "completo",
  "arquivos": [
    {
      "nome": "IMG_1234.MOV",
      "driveFileId": "file-id-no-drive",
      "tamanho": 184549376,
      "md5": "d41d8cd98f00b204e9800998ecf8427e",
      "mimeType": "video/quicktime",
      "original": true,
      "codec": "HEVC",
      "largura": 2160,
      "altura": 3840,
      "duracao": 28.4,
      "avisos": []
    }
  ],
  "totalBytes": 184549376,
  "origem": "garagem-videos",
  "webhook": {
    "ok": true,
    "status": 200
  }
}
```

## Webhook `lote.concluido`

Quando `VIDEOS_WEBHOOK_URL` está definida, o servidor faz `POST` JSON com timeout de 5 segundos:

```json
{
  "evento": "lote.concluido",
  "loteId": "...",
  "nome": "...",
  "descricao": "...",
  "manifestFileId": "...",
  "arquivos": [...],
  "totalBytes": 184549376,
  "status": "completo"
}
```

- Se `VIDEOS_WEBHOOK_SECRET` existir, o header `X-Garagem-Signature` traz `sha256=<hmac-sha256-hex>` do corpo bruto.
- Qualquer erro ou timeout do webhook **não falha** `/concluir`: o resultado é salvo em `manifest.json` no campo `webhook: { ok, status }`.

## Limitações conhecidas do iOS / Safari PWA

- **Segundo plano:** o iOS suspende execuções web/PWA quando a tela bloqueia ou o app vai para segundo plano. Por isso o app exibe aviso fixo e ativa Wake Lock (`navigator.wakeLock`) enquanto há envio ativo, readquirindo em `visibilitychange`.
- **Conversão silenciosa no seletor de Fotos:** o seletor nativo de fotos do iOS pode converter vídeos HEVC 4K para H.264 720p dependendo do ajuste do aparelho. O app usa `accept` amplo sem `capture`, lê as caixas MP4/MOV (`moov/trak/tkhd/stsd`) via `File.slice` (início e fim) e avisa sem bloquear quando detecta H.264 ≤ 720p ou nome `trim.*`, orientando a escolher pelo app **Arquivos**.
- **Handles de arquivo após fechar o PWA:** o Safari/iOS pode invalidar a referência ao `File` salvo no IndexedDB depois que o app é encerrado pelo sistema. Quando isso ocorre, o app pede para re-selecionar os mesmos arquivos, casa pelo fingerprint (`nome::tamanho::lastModified`) e continua do offset confirmado no Google Drive via `308`/`Range` sem recomeçar do zero. Se a cópia compactada tiver desaparecido, apenas esse vídeo reinicia com nova sessão e aviso na fila.

## Opção experimental: "Rede fraca"

- Botão **Rede fraca: compactar no iPhone antes de enviar** (padrão **DESLIGADO** — o comportamento padrão sempre envia o vídeo original).
- Só é habilitado quando `VideoEncoder.isConfigSupported` (WebCodecs) e `MediaRecorder` confirmam suporte a 1080p ~10 Mbps no aparelho.
- Quando ligado, gera uma cópia 1080p (~10 Mbps) preservando o áudio com sufixo `_compactado-1080p.mp4` e marca `original: false` no `manifest.json`. Se a compactação falhar ou não reduzir o tamanho, o envio cai automaticamente para o arquivo original.

## Próximos passos (ainda não implementados)

1. **Conversão automática no box disparada por webhook:**
   - Um serviço no box recebe `POST lote.concluido` (validando `X-Garagem-Signature`), lê o `manifest.json` da pasta no Google Drive e baixa os vídeos originais.
   - Para cada arquivo original, converte com `ffmpeg` usando `libx265`, `-crf 23`, `-preset medium`, `-tag:v hvc1` e áudio copiado (`-c:a copy`), mantendo **tanto o original quanto o convertido** na pasta do lote (ou subpasta definida pelo pipeline) e registrando o resultado.
2. **Integração do bot VÍDEOS com os lotes:**
   - Listar subpastas dentro de `GARAGEM VIDEOS BRUTOS` (`'1CgUWqq7NEQZAqYun0ykjsui3YoPfP0El' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`) via Drive API.
   - Em cada subpasta, localizar e baixar `manifest.json` para inspecionar `status`, `descricao`, `arquivos` (`driveFileId`, `md5`, `original`, `avisos`) e baixar os vídeos por `driveFileId` conferindo integridade pelo `md5`.
