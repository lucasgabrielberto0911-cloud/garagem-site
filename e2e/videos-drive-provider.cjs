/* eslint-disable @typescript-eslint/no-require-imports */
// Carregado apenas pelo servidor Playwright: simula OAuth, Google Drive e webhook
// sem nenhuma rede externa e sem modo de teste na aplicação.
const fs = require("node:fs");
const crypto = require("node:crypto");

const DRIVE_ORIGIN = "http://mock-videos-drive.invalid";
const WEBHOOK_ORIGIN = "http://mock-videos-webhook.invalid";
const UPLOAD_SESSION_ORIGIN = "https://mock-drive-upload.invalid";
const ROOT_FOLDER_ID =
  process.env.VIDEOS_DRIVE_FOLDER_ID || "1CgUWqq7NEQZAqYun0ykjsui3YoPfP0El";
const STATE_FILE = process.env.E2E_VIDEOS_MOCK_STATE_FILE || "";

function readState() {
  if (!STATE_FILE) {
    return {
      folders: {},
      sessions: {},
      completedFiles: {},
      manifests: {},
      webhooks: [],
    };
  }
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {
      folders: {},
      sessions: {},
      completedFiles: {},
      manifests: {},
      webhooks: [],
    };
  }
}

function writeState(state) {
  if (!STATE_FILE) return;
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

function extractMultipartJsonBody(bodyText) {
  const parts = String(bodyText).split(/\r?\n\r?\n/);
  // No multipart/related do manifest: metadata no 1º bloco, JSON do manifest no último
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const trimmed = parts[i].replace(/\r?\n--[a-z0-9_]+--\s*$/i, "").trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        // tenta o bloco anterior
      }
    }
  }
  return null;
}

const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);

  if (url.startsWith(WEBHOOK_ORIGIN)) {
    const headers = new Headers(init?.headers);
    const rawBody = typeof init?.body === "string" ? init.body : "";
    const state = readState();
    state.webhooks.push({
      url,
      signature: headers.get("x-garagem-signature"),
      body: rawBody ? JSON.parse(rawBody) : null,
      rawBody,
      receivedAt: new Date().toISOString(),
    });
    writeState(state);
    return Response.json({ ok: true }, { status: 200 });
  }

  if (!url.startsWith(DRIVE_ORIGIN)) {
    return originalFetch(input, init);
  }

  const parsed = new URL(url);
  const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  const headers = new Headers(init?.headers);

  // 1. OAuth token exchange
  if (parsed.pathname === "/token" && method === "POST") {
    return Response.json({
      access_token: "e2e-fake-drive-access-token",
      expires_in: 3600,
      token_type: "Bearer",
    });
  }

  // Confere Bearer token fictício nas rotas do Drive
  if (headers.get("authorization") !== "Bearer e2e-fake-drive-access-token") {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Criar pasta do lote (POST /drive/v3/files)
  if (parsed.pathname === "/drive/v3/files" && method === "POST") {
    const body = JSON.parse(String(init?.body || "{}"));
    const state = readState();
    const id = `e2e_lote_${crypto.randomBytes(6).toString("hex")}`;
    state.folders[id] = {
      id,
      name: body.name,
      mimeType: body.mimeType,
      parents: body.parents || [ROOT_FOLDER_ID],
      trashed: false,
    };
    writeState(state);
    return Response.json({ id, name: body.name });
  }

  // 3. Listar arquivos de uma pasta (GET /drive/v3/files?q=...)
  if (parsed.pathname === "/drive/v3/files" && method === "GET") {
    const q = parsed.searchParams.get("q") || "";
    const match = q.match(/'([^']+)' in parents/);
    const loteId = match ? match[1] : "";
    const state = readState();
    const files = Object.values(state.completedFiles || {}).filter(
      (file) => file.loteId === loteId,
    );
    const existingManifest = state.manifests?.[loteId];
    if (existingManifest?.fileId) {
      files.push({
        id: existingManifest.fileId,
        name: "manifest.json",
        size: String(JSON.stringify(existingManifest.content).length),
        md5Checksum: "e2e-manifest-md5",
        mimeType: "application/json",
      });
    }
    return Response.json({ files });
  }

  // 4. Validar pasta do lote (GET /drive/v3/files/:id)
  if (parsed.pathname.startsWith("/drive/v3/files/") && method === "GET") {
    const fileId = decodeURIComponent(parsed.pathname.slice("/drive/v3/files/".length));
    const state = readState();
    const folder = state.folders?.[fileId];
    if (!folder) {
      return Response.json({ error: "not found" }, { status: 404 });
    }
    return Response.json(folder);
  }

  // 5. Iniciar sessão resumable (POST /upload/drive/v3/files?uploadType=resumable)
  if (
    parsed.pathname === "/upload/drive/v3/files" &&
    method === "POST" &&
    parsed.searchParams.get("uploadType") === "resumable"
  ) {
    const body = JSON.parse(String(init?.body || "{}"));
    const loteId = Array.isArray(body.parents) ? body.parents[0] : "";
    const totalBytes = Number.parseInt(headers.get("x-upload-content-length") || "0", 10);
    const mimeType = headers.get("x-upload-content-type") || "application/octet-stream";
    const origin = headers.get("origin") || "";
    const sessionId = `sess_${crypto.randomBytes(6).toString("hex")}`;
    const fileId = `e2e_file_${crypto.randomBytes(6).toString("hex")}`;
    const location = `${UPLOAD_SESSION_ORIGIN}/session/${sessionId}`;

    const state = readState();
    state.sessions[sessionId] = {
      sessionId,
      fileId,
      loteId,
      name: body.name,
      size: totalBytes,
      mimeType,
      origin,
    };
    writeState(state);

    return new Response(null, {
      status: 200,
      headers: {
        Location: location,
        "Access-Control-Expose-Headers": "Location",
      },
    });
  }

  // 6. Criar manifest.json (POST /upload/drive/v3/files?uploadType=multipart)
  if (
    parsed.pathname === "/upload/drive/v3/files" &&
    method === "POST" &&
    parsed.searchParams.get("uploadType") === "multipart"
  ) {
    const manifest = extractMultipartJsonBody(init?.body || "");
    const state = readState();
    const manifestFileId = `e2e_manifest_${crypto.randomBytes(5).toString("hex")}`;
    if (manifest?.loteId) {
      state.manifests[manifest.loteId] = {
        fileId: manifestFileId,
        content: manifest,
      };
      writeState(state);
    }
    return Response.json({ id: manifestFileId });
  }

  // 7. Atualizar manifest.json (PATCH /upload/drive/v3/files/:id?uploadType=media)
  if (
    parsed.pathname.startsWith("/upload/drive/v3/files/") &&
    method === "PATCH"
  ) {
    const manifestFileId = decodeURIComponent(
      parsed.pathname.slice("/upload/drive/v3/files/".length),
    );
    const manifest = JSON.parse(String(init?.body || "{}"));
    const state = readState();
    if (manifest?.loteId) {
      state.manifests[manifest.loteId] = {
        fileId: manifestFileId,
        content: manifest,
      };
      writeState(state);
    }
    return Response.json({ id: manifestFileId });
  }

  return Response.json({ error: "mock drive route not found" }, { status: 404 });
};
