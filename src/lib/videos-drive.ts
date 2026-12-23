import type { DriveListedFile, LoteManifest } from "@/lib/videos-manifest";

export const DEFAULT_VIDEOS_DRIVE_FOLDER_ID =
  "1CgUWqq7NEQZAqYun0ykjsui3YoPfP0El";

export const OFFICIAL_GOOGLE_OAUTH_TOKEN_URL =
  "https://oauth2.googleapis.com/token";
export const OFFICIAL_GOOGLE_DRIVE_API_BASE = "https://www.googleapis.com";
export const OFFICIAL_GOOGLE_DRIVE_UPLOAD_BASE =
  "https://www.googleapis.com/upload";

export type GoogleDriveEndpoints = {
  oauthTokenUrl: string;
  apiBase: string;
  uploadBase: string;
};

type CachedToken = {
  accessToken: string;
  expiresAt: number;
};

let cachedToken: CachedToken | null = null;
let inflightTokenPromise: Promise<string> | null = null;

export function clearDriveTokenCacheForTests() {
  cachedToken = null;
  inflightTokenPromise = null;
}

export function getVideosDriveRootFolderId(
  env: Record<string, string | undefined> = process.env,
): string {
  const custom = env.VIDEOS_DRIVE_FOLDER_ID?.trim();
  return custom || DEFAULT_VIDEOS_DRIVE_FOLDER_ID;
}

export function isVideosDriveConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.GOOGLE_DRIVE_CLIENT_ID?.trim() &&
      env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() &&
      env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim(),
  );
}

/**
 * URLs do Google Drive configuráveis por env apenas fora de produção
 * (mesmo padrão de CHAT_FORCE_FALLBACK com VERCEL_ENV=production).
 */
export function resolveGoogleDriveEndpoints(
  env: Record<string, string | undefined> = process.env,
): GoogleDriveEndpoints {
  const isProd = env.VERCEL_ENV === "production";
  const stripSlash = (url: string) => url.replace(/\/+$/, "");

  const oauthTokenUrl =
    !isProd && env.GOOGLE_OAUTH_TOKEN_URL?.trim()
      ? env.GOOGLE_OAUTH_TOKEN_URL.trim()
      : OFFICIAL_GOOGLE_OAUTH_TOKEN_URL;

  const apiBase = stripSlash(
    !isProd && env.GOOGLE_DRIVE_API_BASE?.trim()
      ? env.GOOGLE_DRIVE_API_BASE.trim()
      : OFFICIAL_GOOGLE_DRIVE_API_BASE,
  );

  const uploadBase = stripSlash(
    !isProd && env.GOOGLE_DRIVE_UPLOAD_BASE?.trim()
      ? env.GOOGLE_DRIVE_UPLOAD_BASE.trim()
      : OFFICIAL_GOOGLE_DRIVE_UPLOAD_BASE,
  );

  return { oauthTokenUrl, apiBase, uploadBase };
}

export class DriveApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DriveApiError";
    this.status = status;
  }
}

/** Troca o refresh token por access token com cache em memória (nunca loga nem expõe). */
export async function getDriveAccessToken(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!isVideosDriveConfigured(env)) {
    throw new DriveApiError("Configuração do Google Drive pendente.", 503);
  }

  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt - 60_000 > now) {
    return cachedToken.accessToken;
  }

  if (inflightTokenPromise) {
    return inflightTokenPromise;
  }

  const endpoints = resolveGoogleDriveEndpoints(env);
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID!.trim();
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET!.trim();
  const refreshToken = env.GOOGLE_DRIVE_REFRESH_TOKEN!.trim();

  inflightTokenPromise = (async () => {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });

    const response = await fetchImpl(endpoints.oauthTokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new DriveApiError(
        `Falha ao autenticar no Google Drive (${response.status}).`,
        502,
      );
    }

    const data = (await response.json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof data.access_token !== "string" || !data.access_token) {
      throw new DriveApiError("Resposta OAuth inválida do Google Drive.", 502);
    }

    const expiresInSec =
      typeof data.expires_in === "number" && data.expires_in > 60
        ? data.expires_in
        : 3600;
    cachedToken = {
      accessToken: data.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
    };
    return data.access_token;
  })();

  try {
    return await inflightTokenPromise;
  } finally {
    inflightTokenPromise = null;
  }
}

export async function createDriveLoteFolder(input: {
  name: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; name: string }> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;
  const token = await getDriveAccessToken(env, fetchFn);
  const { apiBase } = resolveGoogleDriveEndpoints(env);
  const rootFolderId = getVideosDriveRootFolderId(env);

  const response = await fetchFn(
    `${apiBase}/drive/v3/files?supportsAllDrives=true&fields=id,name`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        name: input.name,
        mimeType: "application/vnd.google-apps.folder",
        parents: [rootFolderId],
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) {
    throw new DriveApiError(
      `Não foi possível criar a pasta do lote no Drive (${response.status}).`,
      502,
    );
  }

  const data = (await response.json()) as { id?: unknown; name?: unknown };
  if (typeof data.id !== "string" || !data.id) {
    throw new DriveApiError("Drive não retornou o ID da pasta do lote.", 502);
  }

  return {
    id: data.id,
    name: typeof data.name === "string" && data.name ? data.name : input.name,
  };
}

/** Confirma que o loteId existe, é uma pasta ativa e tem como pai a pasta raiz configurada. */
export async function assertDriveLoteFolder(input: {
  loteId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<{ id: string; name: string }> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;
  const token = await getDriveAccessToken(env, fetchFn);
  const { apiBase } = resolveGoogleDriveEndpoints(env);
  const rootFolderId = getVideosDriveRootFolderId(env);

  const response = await fetchFn(
    `${apiBase}/drive/v3/files/${encodeURIComponent(input.loteId)}?supportsAllDrives=true&fields=id,name,mimeType,parents,trashed`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (response.status === 404) {
    throw new DriveApiError("Pasta do lote não encontrada.", 404);
  }
  if (!response.ok) {
    throw new DriveApiError(
      `Não foi possível validar a pasta do lote (${response.status}).`,
      502,
    );
  }

  const data = (await response.json()) as {
    id?: unknown;
    name?: unknown;
    mimeType?: unknown;
    parents?: unknown;
    trashed?: unknown;
  };

  const parents = Array.isArray(data.parents) ? data.parents : [];
  if (
    data.trashed === true ||
    data.mimeType !== "application/vnd.google-apps.folder" ||
    !parents.includes(rootFolderId)
  ) {
    throw new DriveApiError("Pasta do lote fora da pasta raiz autorizada.", 403);
  }

  return {
    id: typeof data.id === "string" ? data.id : input.loteId,
    name: typeof data.name === "string" ? data.name : input.loteId,
  };
}

/** Inicia sessão resumable no Drive com header Origin e devolve SOMENTE a URL Location. */
export async function createDriveResumableSession(input: {
  loteId: string;
  nome: string;
  tamanho: number;
  mimeType: string;
  origin: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;
  const token = await getDriveAccessToken(env, fetchFn);
  const { uploadBase } = resolveGoogleDriveEndpoints(env);

  const response = await fetchFn(
    `${uploadBase}/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,size,md5Checksum,mimeType`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        Origin: input.origin,
        "X-Upload-Content-Length": String(input.tamanho),
        "X-Upload-Content-Type": input.mimeType,
      },
      body: JSON.stringify({
        name: input.nome,
        parents: [input.loteId],
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) {
    throw new DriveApiError(
      `Não foi possível criar sessão de envio no Drive (${response.status}).`,
      502,
    );
  }

  const location = response.headers.get("location")?.trim();
  if (!location) {
    throw new DriveApiError("Drive não retornou URL da sessão resumable.", 502);
  }

  return location;
}

export async function listDriveLoteFiles(input: {
  loteId: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<DriveListedFile[]> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;
  const token = await getDriveAccessToken(env, fetchFn);
  const { apiBase } = resolveGoogleDriveEndpoints(env);

  const files: DriveListedFile[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({
      q: `'${input.loteId}' in parents and trashed = false`,
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      pageSize: "200",
      fields: "nextPageToken,files(id,name,size,md5Checksum,mimeType)",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const response = await fetchFn(`${apiBase}/drive/v3/files?${params}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new DriveApiError(
        `Não foi possível listar arquivos do lote (${response.status}).`,
        502,
      );
    }

    const data = (await response.json()) as {
      nextPageToken?: unknown;
      files?: Array<{
        id?: unknown;
        name?: unknown;
        size?: unknown;
        md5Checksum?: unknown;
        mimeType?: unknown;
      }>;
    };

    for (const item of data.files ?? []) {
      if (typeof item.id !== "string" || typeof item.name !== "string") continue;
      const parsedSize =
        typeof item.size === "number"
          ? item.size
          : typeof item.size === "string"
            ? Number.parseInt(item.size, 10) || 0
            : 0;
      files.push({
        id: item.id,
        name: item.name,
        size: parsedSize,
        md5Checksum:
          typeof item.md5Checksum === "string" ? item.md5Checksum : null,
        mimeType:
          typeof item.mimeType === "string"
            ? item.mimeType
            : "application/octet-stream",
      });
    }

    if (typeof data.nextPageToken === "string" && data.nextPageToken) {
      pageToken = data.nextPageToken;
    } else {
      break;
    }
  }

  return files;
}

/** Grava ou sobrescreve manifest.json dentro da pasta do lote no Google Drive. */
export async function upsertDriveManifestFile(input: {
  loteId: string;
  manifest: LoteManifest;
  existingFileId?: string | null;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;
  const token = await getDriveAccessToken(env, fetchFn);
  const { uploadBase } = resolveGoogleDriveEndpoints(env);
  const jsonContent = JSON.stringify(input.manifest, null, 2);

  if (input.existingFileId) {
    const response = await fetchFn(
      `${uploadBase}/drive/v3/files/${encodeURIComponent(input.existingFileId)}?uploadType=media&supportsAllDrives=true&fields=id`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: jsonContent,
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      throw new DriveApiError(
        `Não foi possível atualizar manifest.json (${response.status}).`,
        502,
      );
    }
    const data = (await response.json()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : input.existingFileId;
  }

  const boundary = `garagem_manifest_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: "manifest.json",
    parents: [input.loteId],
    mimeType: "application/json",
  });
  const multipartBody = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    metadata,
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    jsonContent,
    `--${boundary}--`,
  ].join("\r\n");

  const response = await fetchFn(
    `${uploadBase}/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
      signal: AbortSignal.timeout(15_000),
    },
  );

  if (!response.ok) {
    throw new DriveApiError(
      `Não foi possível salvar manifest.json (${response.status}).`,
      502,
    );
  }

  const data = (await response.json()) as { id?: unknown };
  if (typeof data.id !== "string" || !data.id) {
    throw new DriveApiError("Drive não retornou ID do manifest.json.", 502);
  }
  return data.id;
}
