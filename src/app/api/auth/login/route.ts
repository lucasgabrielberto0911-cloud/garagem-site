import { isSameOriginRequest } from "@/lib/admin-request-origin";
import {
  loginResponseHeaders,
  loginThrottleHeaders,
  passwordMatchesStoredHash,
} from "@/lib/admin-login-security";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE,
  createSessionToken,
  sessionCookieOptions,
} from "@/lib/auth";
import { ensureDefaultAdmin } from "@/lib/ensure-admin";
import { checkLoginRateLimit, clearLoginRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request))
    return NextResponse.json(
      { error: "Acesso inválido." },
      { status: 403, headers: loginResponseHeaders() },
    );
  try {
    const type = request.headers.get("content-type") || "";
    const body = await (type.includes("application/json")
      ? request.json()
      : request.formData().then((data) => Object.fromEntries(data))).catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Informe email e senha válidos." },
        { status: 400, headers: loginResponseHeaders() },
      );
    }
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password || email.length > 254 || password.length > 256) {
      return NextResponse.json(
        { error: "Email e senha são obrigatórios." },
        { status: 400, headers: loginResponseHeaders() },
      );
    }

    const forwarded = request.headers.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || "unknown";
    const rateKey = `${ip}:${email}`;
    const rate = await checkLoginRateLimit(rateKey);
    if (!rate.ok) {
      return NextResponse.json(
        {
          error: `Muitas tentativas. Aguarde ${rate.retryAfterSec}s e tente de novo.`,
        },
        {
          status: 429,
          headers: loginThrottleHeaders(rate.retryAfterSec ?? 60),
        },
      );
    }

    await ensureDefaultAdmin();

    const admin = await prisma.admin.findUnique({ where: { email } });
    const valid = await passwordMatchesStoredHash(password, admin?.passwordHash);

    if (!admin || !valid) {
      return NextResponse.json(
        { error: "Credenciais inválidas." },
        { status: 401, headers: loginResponseHeaders() },
      );
    }

    await clearLoginRateLimit(rateKey);

    const token = await createSessionToken(admin.id, admin.email);
    const response = NextResponse.json(
      {
        ok: true,
        admin: { id: admin.id, name: admin.name, email: admin.email },
      },
      { headers: loginResponseHeaders() },
    );

    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());

    return response;
  } catch (error) {
    console.error("Login error:", error);

    return NextResponse.json(
      {
        error:
          "Não foi possível entrar agora. Aguarde um momento e tente novamente.",
      },
      { status: 500, headers: loginResponseHeaders() },
    );
  }
}
