import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { SignJWT } from "jose";

import { verifyToken } from "./jwt";
import { getJwtSecret } from "./secrets";
import { POST as loginPost } from "../app/api/auth/login/route";
import { POST as logoutPost } from "../app/api/auth/logout/route";
import { POST as draftsPost, DELETE as draftsDelete } from "../app/api/admin/drafts/route";
import { POST as filesPost } from "../app/api/admin/files/route";
import { POST as filesSignPost } from "../app/api/admin/files/sign/route";
import { POST as leadActivityPost } from "../app/api/admin/leads/[id]/activity/route";
import { POST as compatPost } from "../app/api/admin/pedidos/compatibilidade/route";
import { PATCH as sellPatch } from "../app/api/admin/vehicles/[id]/sell/route";
import { POST as internalSimilarPost } from "../app/api/internal/estoque/parecidos/route";
import { POST as internalWhatsappPost } from "../app/api/internal/leads/whatsapp/route";
import { POST as internalAudioPost } from "../app/api/internal/audio/transcrever/route";
import { GET as cronReservasGet } from "../app/api/cron/reservas/route";

const repoRoot = process.cwd();

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results.sort();
}

function rel(filePath: string) {
  return relative(repoRoot, filePath).replaceAll("\\", "/");
}

function parseSource(filePath: string) {
  const text = readFileSync(filePath, "utf8");
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return { text, sourceFile: ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind) };
}

function hasExportModifier(node: ts.Node) {
  return (
    ts.canHaveModifiers(node) &&
    Boolean(ts.getModifiers(node)?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword))
  );
}

function collectCallNames(node: ts.Node): Set<string> {
  const calls = new Set<string>();
  const visit = (current: ts.Node) => {
    if (ts.isCallExpression(current)) {
      if (ts.isIdentifier(current.expression)) {
        calls.add(current.expression.text);
      } else if (ts.isPropertyAccessExpression(current.expression)) {
        calls.add(current.expression.name.text);
      }
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return calls;
}

function getExportedFunctions(sourceFile: ts.SourceFile): Array<{ name: string; node: ts.Node }> {
  const found: Array<{ name: string; node: ts.Node }> = [];
  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && hasExportModifier(stmt)) {
      found.push({ name: stmt.name.text, node: stmt });
    } else if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          found.push({ name: decl.name.text, node: decl.initializer });
        }
      }
    }
  }
  return found;
}

function hasUseServerDirective(sourceFile: ts.SourceFile): boolean {
  const first = sourceFile.statements[0];
  return Boolean(
    first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === "use server",
  );
}

// Helpers equivalentes permitidos em rotas API do admin.
// Cada entrada precisa garantir getSession() e, para mutações, hasTrustedMutationOrigin().
const ALLOWED_SESSION_HELPERS = new Set(["getSession", "withPurchaseAccess"]);
const ALLOWED_MUTATION_ORIGIN_HELPERS = new Set(["hasTrustedMutationOrigin", "withPurchaseAccess"]);

// Única página sob src/app/admin/** que é pública por definição.
const ALLOWED_PUBLIC_ADMIN_PAGES = new Set(["src/app/admin/login/page.tsx"]);

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

test("CI guard: helper withPurchaseAccess exige getSession e hasTrustedMutationOrigin em mutações", () => {
  const { sourceFile } = parseSource(join(repoRoot, "src/lib/purchase-http.ts"));
  const fn = getExportedFunctions(sourceFile).find((item) => item.name === "withPurchaseAccess");
  assert.ok(fn, "withPurchaseAccess deve estar exportado em src/lib/purchase-http.ts");
  const calls = collectCallNames(fn.node);
  assert.ok(calls.has("getSession"), "withPurchaseAccess deve chamar getSession()");
  assert.ok(calls.has("hasTrustedMutationOrigin"), "withPurchaseAccess deve chamar hasTrustedMutationOrigin()");
});

test("CI guard: toda rota em src/app/api/admin/** e src/app/api/upload/** exige sessão e Origin estrito nas mutações", () => {
  const routeFiles = [
    ...walkFiles(join(repoRoot, "src/app/api/admin")),
    ...walkFiles(join(repoRoot, "src/app/api/upload")),
  ].filter((file) => file.endsWith("/route.ts"));

  assert.ok(routeFiles.length > 0, "esperava rotas admin/upload para auditar");

  const failures: string[] = [];
  for (const file of routeFiles) {
    const fileRel = rel(file);
    const { sourceFile } = parseSource(file);
    const handlers = getExportedFunctions(sourceFile).filter((item) => HTTP_METHODS.has(item.name));
    assert.ok(handlers.length > 0, `${fileRel} deve exportar ao menos um handler HTTP`);

    for (const handler of handlers) {
      const calls = collectCallNames(handler.node);
      const checksSession = [...ALLOWED_SESSION_HELPERS].some((name) => calls.has(name));
      if (!checksSession) {
        failures.push(`${fileRel}#${handler.name}: falta checagem de sessão (getSession ou helper da allowlist)`);
      }
      if (MUTATING_METHODS.has(handler.name)) {
        const checksOrigin = [...ALLOWED_MUTATION_ORIGIN_HELPERS].some((name) => calls.has(name));
        if (!checksOrigin) {
          failures.push(`${fileRel}#${handler.name}: mutação sem hasTrustedMutationOrigin`);
        }
        if (calls.has("isSameOriginRequest")) {
          failures.push(`${fileRel}#${handler.name}: não usar isSameOriginRequest em mutação (use hasTrustedMutationOrigin)`);
        }
      }
    }
  }

  assert.deepEqual(failures, [], `Falhas de guarda de segurança:\n${failures.join("\n")}`);
});

test("CI guard: rotas de autenticação (/api/auth/**) exigem hasTrustedMutationOrigin nas mutações", () => {
  const routeFiles = walkFiles(join(repoRoot, "src/app/api/auth")).filter((file) =>
    file.endsWith("/route.ts"),
  );
  assert.ok(routeFiles.length > 0);

  const failures: string[] = [];
  for (const file of routeFiles) {
    const fileRel = rel(file);
    const { sourceFile } = parseSource(file);
    for (const handler of getExportedFunctions(sourceFile).filter((item) => MUTATING_METHODS.has(item.name))) {
      const calls = collectCallNames(handler.node);
      if (!calls.has("hasTrustedMutationOrigin")) {
        failures.push(`${fileRel}#${handler.name}: falta hasTrustedMutationOrigin`);
      }
      if (calls.has("isSameOriginRequest")) {
        failures.push(`${fileRel}#${handler.name}: não usar isSameOriginRequest em mutação`);
      }
    }
  }

  assert.deepEqual(failures, [], failures.join("\n"));
});

test("CI guard: toda página em src/app/admin/**/page.tsx (fora login) chama getSession()", () => {
  const pageFiles = walkFiles(join(repoRoot, "src/app/admin")).filter((file) =>
    file.endsWith("/page.tsx"),
  );
  assert.ok(pageFiles.length > 0);

  const failures: string[] = [];
  for (const file of pageFiles) {
    const fileRel = rel(file);
    if (ALLOWED_PUBLIC_ADMIN_PAGES.has(fileRel)) continue;
    const { sourceFile } = parseSource(file);
    const calls = collectCallNames(sourceFile);
    if (!calls.has("getSession")) {
      failures.push(`${fileRel}: página do admin sem chamada a getSession()`);
    }
  }

  assert.deepEqual(failures, [], failures.join("\n"));
});

test("CI guard: toda Server Action exportada em src/app/admin/** verifica getSession() ou requireAdmin()", () => {
  const adminTsFiles = walkFiles(join(repoRoot, "src/app/admin")).filter(
    (file) => file.endsWith(".ts") || file.endsWith(".tsx"),
  );

  const failures: string[] = [];
  let checkedActions = 0;

  for (const file of adminTsFiles) {
    const { sourceFile } = parseSource(file);
    if (!hasUseServerDirective(sourceFile)) continue;

    const fileRel = rel(file);
    let requireAdminCallsGetSession = false;
    for (const stmt of sourceFile.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === "requireAdmin") {
        requireAdminCallsGetSession = collectCallNames(stmt).has("getSession");
      }
    }

    for (const fn of getExportedFunctions(sourceFile)) {
      checkedActions += 1;
      const calls = collectCallNames(fn.node);
      const valid = calls.has("getSession") || (calls.has("requireAdmin") && requireAdminCallsGetSession);
      if (!valid) {
        failures.push(`${fileRel}#${fn.name}: Server Action sem verificação de sessão (getSession/requireAdmin)`);
      }
    }
  }

  assert.ok(checkedActions > 0, "esperava encontrar Server Actions em src/app/admin/**");
  assert.deepEqual(failures, [], failures.join("\n"));
});

test("JWT: proxy e lib/jwt fixam algorithms: ['HS256'] e verifyToken rejeita algoritmos fora da lista", async () => {
  const proxyCode = readFileSync(join(repoRoot, "src/proxy.ts"), "utf8");
  const jwtCode = readFileSync(join(repoRoot, "src/lib/jwt.ts"), "utf8");
  assert.match(proxyCode, /jwtVerify\([\s\S]*algorithms:\s*\[\s*["']HS256["']\s*\]/);
  assert.match(jwtCode, /jwtVerify\([\s\S]*algorithms:\s*\[\s*["']HS256["']\s*\]/);

  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "segredo-ficticio-apenas-para-teste-jwt-hs256";
  try {
    const secret = await getJwtSecret();
    const hs256 = await new SignJWT({ adminId: "admin-ficticio" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(secret);
    const verified = await verifyToken<{ adminId: string }>(hs256);
    assert.equal(verified.adminId, "admin-ficticio");

    for (const alg of ["HS384", "HS512"] as const) {
      const otherAlgToken = await new SignJWT({ adminId: "admin-ficticio" })
        .setProtectedHeader({ alg })
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(secret);
      await assert.rejects(() => verifyToken(otherAlgToken), `algoritmo ${alg} deve ser rejeitado`);
    }
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("CSP: next.config.mjs inclui frame-ancestors 'self', base-uri 'none' e object-src 'none' e o site não usa <base>/<object>/<embed>", async () => {
  const configMod = await import("../../next.config.mjs");
  assert.equal(typeof configMod.default.headers, "function", "next.config.mjs deve exportar headers()");
  const rules = await configMod.default.headers!();
  const globalRule = rules.find((rule: { source: string }) => rule.source === "/(.*)");
  assert.ok(globalRule, "regra global /(.*) deve existir em next.config.mjs");

  const cspHeader = globalRule.headers.find(
    (header: { key: string; value: string }) => header.key === "Content-Security-Policy",
  );
  assert.ok(cspHeader, "cabeçalho Content-Security-Policy deve estar presente");

  const directives = cspHeader.value
    .split(";")
    .map((part: string) => part.trim())
    .filter(Boolean);

  assert.ok(directives.includes("frame-ancestors 'self'"), `CSP deve manter frame-ancestors 'self': ${cspHeader.value}`);
  assert.ok(directives.includes("base-uri 'none'"), `CSP deve incluir base-uri 'none': ${cspHeader.value}`);
  assert.ok(directives.includes("object-src 'none'"), `CSP deve incluir object-src 'none': ${cspHeader.value}`);
  assert.ok(
    !directives.some((directive: string) => directive.startsWith("script-src")),
    "script-src restritivo não entra nesta etapa sem nonce",
  );

  // Confirma ausência de tags <base>, <object> e <embed> em src/ e public/
  const filesToScan = [
    ...walkFiles(join(repoRoot, "src")),
    ...walkFiles(join(repoRoot, "public")),
  ].filter((file) => /\.(tsx|jsx|html|svg)$/.test(file));

  const forbiddenTagMatches: string[] = [];
  for (const file of filesToScan) {
    const content = readFileSync(file, "utf8");
    if (/<(?:base|object|embed)\b/i.test(content)) {
      forbiddenTagMatches.push(rel(file));
    }
  }
  assert.deepEqual(forbiddenTagMatches, [], `Tags proibidas encontradas em: ${forbiddenTagMatches.join(", ")}`);
});

test("Mutações autenticadas por cookie rejeitam ausência de Origin, Origin externo e Sec-Fetch-Site hostil com 403", async () => {
  type CallCase = {
    name: string;
    run: (headers: Record<string, string>) => Promise<Response>;
  };

  const cases: CallCase[] = [
    {
      name: "POST /api/auth/login",
      run: (headers) =>
        loginPost(
          new Request("https://garagem.test/api/auth/login", {
            method: "POST",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({ email: "teste@example.test", password: "senha-ficticia-123" }),
          }),
        ),
    },
    {
      name: "POST /api/auth/logout",
      run: (headers) =>
        logoutPost(
          new Request("https://garagem.test/api/auth/logout", {
            method: "POST",
            headers: { host: "garagem.test", ...headers },
          }),
        ),
    },
    {
      name: "POST /api/admin/drafts",
      run: (headers) =>
        draftsPost(
          new Request("https://garagem.test/api/admin/drafts", {
            method: "POST",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({ key: "vehicle:new", payload: { fields: {} }, photoUrls: [] }),
          }),
        ),
    },
    {
      name: "DELETE /api/admin/drafts",
      run: (headers) =>
        draftsDelete(
          new Request("https://garagem.test/api/admin/drafts?key=vehicle:new", {
            method: "DELETE",
            headers: { host: "garagem.test", ...headers },
          }),
        ),
    },
    {
      name: "POST /api/admin/files",
      run: (headers) =>
        filesPost(
          new Request("https://garagem.test/api/admin/files", {
            method: "POST",
            headers: { host: "garagem.test", ...headers },
          }),
        ),
    },
    {
      name: "POST /api/admin/files/sign",
      run: (headers) =>
        filesSignPost(
          new Request("https://garagem.test/api/admin/files/sign", {
            method: "POST",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({ type: "application/pdf", size: 1024 }),
          }),
        ),
    },
    {
      name: "POST /api/admin/leads/[id]/activity",
      run: (headers) =>
        leadActivityPost(
          new Request("https://garagem.test/api/admin/leads/lead-ficticio/activity", {
            method: "POST",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({ note: "Contato fictício" }),
          }),
          { params: Promise.resolve({ id: "lead-ficticio" }) },
        ),
    },
    {
      name: "POST /api/admin/pedidos/compatibilidade",
      run: (headers) =>
        compatPost(
          new Request("https://garagem.test/api/admin/pedidos/compatibilidade", {
            method: "POST",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({}),
          }),
        ),
    },
    {
      name: "PATCH /api/admin/vehicles/[id]/sell",
      run: (headers) =>
        sellPatch(
          new Request("https://garagem.test/api/admin/vehicles/veiculo-ficticio/sell", {
            method: "PATCH",
            headers: { host: "garagem.test", "content-type": "application/json", ...headers },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ id: "veiculo-ficticio" }) },
        ),
    },
  ];

  const badHeaderSets: Array<{ label: string; headers: Record<string, string> }> = [
    { label: "sem Origin", headers: {} },
    { label: "Origin externo", headers: { origin: "https://atacante.test" } },
    { label: "Origin null", headers: { origin: "null" } },
    {
      label: "Origin igual mas Sec-Fetch-Site cross-site",
      headers: { origin: "https://garagem.test", "sec-fetch-site": "cross-site" },
    },
    {
      label: "Origin igual mas Sec-Fetch-Site same-site",
      headers: { origin: "https://garagem.test", "sec-fetch-site": "same-site" },
    },
  ];

  for (const item of cases) {
    for (const bad of badHeaderSets) {
      const response = await item.run(bad.headers);
      assert.equal(response.status, 403, `${item.name} (${bad.label}) deveria responder 403`);
    }
  }
});

test("Origin certo permite seguir no logout e login exige application/json", async () => {
  for (const extra of [{}, { "sec-fetch-site": "same-origin" }] as Array<Record<string, string>>) {
    const logoutRes = await logoutPost(
      new Request("https://garagem.test/api/auth/logout", {
        method: "POST",
        headers: { host: "garagem.test", origin: "https://garagem.test", ...extra },
      }),
    );
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), { ok: true });
    assert.match(logoutRes.headers.get("set-cookie") ?? "", /session=;/);
  }

  for (const contentType of [
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=----teste",
    "text/plain",
  ]) {
    const formLoginRes = await loginPost(
      new Request("https://garagem.test/api/auth/login", {
        method: "POST",
        headers: {
          host: "garagem.test",
          origin: "https://garagem.test",
          "sec-fetch-site": "same-origin",
          "content-type": contentType,
        },
        body: "email=teste%40example.test&password=senha-ficticia",
      }),
    );
    assert.equal(formLoginRes.status, 400, `login deve rejeitar ${contentType} com 400`);
  }

  const jsonLoginBadBody = await loginPost(
    new Request("https://garagem.test/api/auth/login", {
      method: "POST",
      headers: {
        host: "garagem.test",
        origin: "https://garagem.test",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({ email: "", password: "" }),
    }),
  );
  assert.equal(jsonLoginBadBody.status, 400);
  assert.match((await jsonLoginBadBody.json()).error, /obrigatórios/i);
});

test("Rotas internas com token Bearer e cron não exigem Origin", async () => {
  const prevClaw = process.env.CLAW_LEADS_SECRET;
  const prevCron = process.env.CRON_SECRET;
  process.env.CLAW_LEADS_SECRET = "segredo-ficticio-claw-teste";
  process.env.CRON_SECRET = "segredo-ficticio-cron-teste";

  try {
    // Sem Bearer e sem Origin -> 401 (não 403)
    const noAuthSimilar = await internalSimilarPost(
      new Request("https://garagem.test/api/internal/estoque/parecidos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    assert.equal(noAuthSimilar.status, 401);

    const noAuthWhatsapp = await internalWhatsappPost(
      new Request("https://garagem.test/api/internal/leads/whatsapp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    assert.equal(noAuthWhatsapp.status, 401);

    const noAuthAudio = await internalAudioPost(
      new Request("https://garagem.test/api/internal/audio/transcrever", {
        method: "POST",
      }),
    );
    assert.equal(noAuthAudio.status, 401);

    const noAuthCron = await cronReservasGet(
      new Request("https://garagem.test/api/cron/reservas", {
        method: "GET",
      }),
    );
    assert.equal(noAuthCron.status, 401);

    // Com Bearer válido e SEM Origin -> passa da autenticação e cai na validação do corpo (400, não 403)
    const authedSimilar = await internalSimilarPost(
      new Request("https://garagem.test/api/internal/estoque/parecidos", {
        method: "POST",
        headers: {
          authorization: "Bearer segredo-ficticio-claw-teste",
          "content-type": "application/json",
        },
        body: "{json-invalido",
      }),
    );
    assert.equal(authedSimilar.status, 400);

    const authedWhatsapp = await internalWhatsappPost(
      new Request("https://garagem.test/api/internal/leads/whatsapp", {
        method: "POST",
        headers: {
          authorization: "Bearer segredo-ficticio-claw-teste",
          "content-type": "application/json",
        },
        body: "{json-invalido",
      }),
    );
    assert.equal(authedWhatsapp.status, 400);
  } finally {
    if (prevClaw === undefined) delete process.env.CLAW_LEADS_SECRET;
    else process.env.CLAW_LEADS_SECRET = prevClaw;
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
  }
});
