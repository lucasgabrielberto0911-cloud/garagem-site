import { NextResponse } from "next/server";
import { loginResponseHeaders } from "@/lib/admin-login-security";
import { hasTrustedVideosOrigin } from "@/lib/admin-request-origin";
import { authenticateAdminCredentials } from "@/lib/admin-credentials";
import {
  VIDEOS_SESSION_COOKIE,
  createVideosSessionToken,
  videosSessionCookieOptions,
} from "@/lib/videos-auth";

export async function POST(request: Request) {
  if (!hasTrustedVideosOrigin(request)) {
    return NextResponse.json(
      { error: "Origem inválida." },
      { status: 403, headers: loginResponseHeaders() },
    );
  }

  try {
    const type = request.headers.get("content-type") || "";
    const body = await (type.includes("application/json")
      ? request.json()
      : request.formData().then((data) => Object.fromEntries(data))
    ).catch(() => null);

    const auth = await authenticateAdminCredentials({ body, request });
    if (!auth.ok) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status, headers: auth.headers },
      );
    }

    const { admin } = auth;
    const token = await createVideosSessionToken(admin.id, admin.email);
    const response = NextResponse.json(
      {
        ok: true,
        admin: { id: admin.id, name: admin.name, email: admin.email },
      },
      { headers: auth.headers },
    );

    response.cookies.set(
      VIDEOS_SESSION_COOKIE,
      token,
      videosSessionCookieOptions(),
    );

    return response;
  } catch (error) {
    console.error("[videos/login] erro:", error);
    return NextResponse.json(
      { error: "Não foi possível entrar agora. Tente novamente." },
      { status: 500, headers: loginResponseHeaders() },
    );
  }
}
