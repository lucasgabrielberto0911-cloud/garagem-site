import {
  loginResponseHeaders,
  loginThrottleHeaders,
  passwordMatchesStoredHash,
} from "@/lib/admin-login-security";
import { prisma } from "@/lib/prisma";
import { ensureDefaultAdmin } from "@/lib/ensure-admin";
import { checkLoginRateLimit, clearLoginRateLimit } from "@/lib/rate-limit";

export type AdminCredentialsResult =
  | {
      ok: true;
      admin: { id: string; name: string; email: string };
      headers: Record<string, string>;
    }
  | {
      ok: false;
      status: 400 | 401 | 429;
      error: string;
      headers: Record<string, string>;
    };

/**
 * Validação compartilhada de credenciais de administrador (usada pelo app
 * Garagem Vídeos com exatamente a mesma checagem de hash, rate limit e headers
 * de src/app/api/auth/login/route.ts).
 */
export async function authenticateAdminCredentials(input: {
  body: unknown;
  request: Request;
}): Promise<AdminCredentialsResult> {
  const { body, request } = input;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      error: "Informe email e senha válidos.",
      headers: loginResponseHeaders(),
    };
  }

  const record = body as Record<string, unknown>;
  const email =
    typeof record.email === "string" ? record.email.trim().toLowerCase() : "";
  const password = typeof record.password === "string" ? record.password : "";

  if (!email || !password || email.length > 254 || password.length > 256) {
    return {
      ok: false,
      status: 400,
      error: "Email e senha são obrigatórios.",
      headers: loginResponseHeaders(),
    };
  }

  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";
  const rateKey = `${ip}:${email}`;
  const rate = await checkLoginRateLimit(rateKey);
  if (!rate.ok) {
    return {
      ok: false,
      status: 429,
      error: `Muitas tentativas. Aguarde ${rate.retryAfterSec}s e tente de novo.`,
      headers: loginThrottleHeaders(rate.retryAfterSec ?? 60),
    };
  }

  await ensureDefaultAdmin();

  const admin = await prisma.admin.findUnique({ where: { email } });
  const valid = await passwordMatchesStoredHash(password, admin?.passwordHash);

  if (!admin || !valid) {
    return {
      ok: false,
      status: 401,
      error: "Credenciais inválidas.",
      headers: loginResponseHeaders(),
    };
  }

  await clearLoginRateLimit(rateKey);

  return {
    ok: true,
    admin: { id: admin.id, name: admin.name, email: admin.email },
    headers: loginResponseHeaders(),
  };
}
