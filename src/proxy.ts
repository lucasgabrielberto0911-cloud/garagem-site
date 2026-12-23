import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getJwtSecret } from "@/lib/secrets";
import { resolveStockLegacyRedirect } from "@/lib/stock-legacy-redirect";
import {
  isInternalVideosPath,
  isReservedLocalVideosHost,
  isVideosAppHost,
  isVideosBeforeFilesHost,
  resolveRequestHost,
  resolveVideosHostAction,
} from "@/lib/videos-host";
import {
  VIDEOS_JWT_AUDIENCE,
  VIDEOS_SESSION_COOKIE,
} from "@/lib/videos-auth";
import { isVideosScopedPayload } from "@/lib/auth";

const SESSION_COOKIE = "session";

function isPublicAdminPath(pathname: string) {
  return pathname === "/admin/login" || pathname === "/api/admin/login";
}

function videosNotFoundResponse(isApi: boolean) {
  if (isApi) {
    return NextResponse.json(
      { error: "Não encontrado." },
      { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } },
    );
  }
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>404 — Garagem Vídeos</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0D0D0F;color:#F7F5F2;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}a{display:inline-block;margin-top:16px;padding:12px 20px;background:#D91519;color:#F7F5F2;text-decoration:none;font-weight:700;border-radius:6px}</style></head><body><main><h1>404</h1><p>Página não encontrada em Garagem Vídeos.</p><a href="/">Voltar para o envio</a></main></body></html>`;
  return new NextResponse(html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

async function handleVideosHost(
  request: NextRequest,
  pathname: string,
  host: string,
) {
  const action = resolveVideosHostAction(pathname);

  if (action.type === "not-found") {
    return videosNotFoundResponse(action.isApi);
  }

  // Usa request.url (mesma origem de initUrl no Next.js) para redirects e para o
  // fallback de rewrite em hosts dinâmicos de runtime (fora de `beforeFiles`).
  const buildInternalUrl = (destPathname: string, keepSearch = false) => {
    const url = new URL(destPathname, request.url);
    if (keepSearch && request.nextUrl.search) {
      url.search = request.nextUrl.search;
    }
    return url;
  };

  if (action.requiresAuth) {
    const token = request.cookies.get(VIDEOS_SESSION_COOKIE)?.value;
    const isApi = action.type === "next" && action.isApi;

    if (!token) {
      if (isApi) {
        return NextResponse.json(
          { error: "Não autorizado." },
          { status: 401, headers: { "X-Robots-Tag": "noindex, nofollow" } },
        );
      }
      const response = NextResponse.redirect(buildInternalUrl("/login"));
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      return response;
    }

    try {
      const { payload } = await jwtVerify(token, await getJwtSecret(), {
        audience: VIDEOS_JWT_AUDIENCE,
      });
      if (
        payload.purpose !== VIDEOS_JWT_AUDIENCE ||
        typeof payload.adminId !== "string"
      ) {
        throw new Error("invalid purpose");
      }
    } catch {
      if (isApi) {
        const response = NextResponse.json(
          { error: "Não autorizado." },
          { status: 401, headers: { "X-Robots-Tag": "noindex, nofollow" } },
        );
        response.cookies.set(VIDEOS_SESSION_COOKIE, "", {
          httpOnly: true,
          path: "/",
          maxAge: 0,
        });
        return response;
      }
      const response = NextResponse.redirect(buildInternalUrl("/login"));
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      response.cookies.set(VIDEOS_SESSION_COOKIE, "", {
        httpOnly: true,
        path: "/",
        maxAge: 0,
      });
      return response;
    }
  }

  if (action.type === "rewrite") {
    // Para hosts configurados em `beforeFiles` (`videos.suagaragem.net` e
    // `videos.localhost`), deixa o Next.js aplicar o rewrite interno logo após
    // o proxy. Isso evita o loopback HTTP do `next start --hostname 127.0.0.1`
    // (onde NextURL normaliza 127.0.0.1 -> localhost e diverge de initUrl).
    const response = isVideosBeforeFilesHost(host)
      ? NextResponse.next()
      : NextResponse.rewrite(buildInternalUrl(action.destination, true));
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = resolveRequestHost(request.headers, request.url);

  if (isVideosAppHost(host)) {
    return handleVideosHost(request, pathname, host);
  }

  // Bloqueia `videos.localhost` quando não estiver habilitado em `VIDEOS_APP_HOSTS`,
  // impedindo que chegue às regras `beforeFiles` em produção.
  if (isReservedLocalVideosHost(host)) {
    return NextResponse.json(
      { error: "Não encontrado." },
      { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } },
    );
  }

  // Host principal nunca expõe a área interna nem as APIs do subdomínio de vídeos.
  if (isInternalVideosPath(pathname)) {
    return NextResponse.json(
      { error: "Não encontrado." },
      { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } },
    );
  }

  if (pathname === "/estoque" || pathname.startsWith("/estoque/")) {
    const repeatedCgSlug = pathname.match(
      /^\/estoque\/honda-cg-160-start-160-start-(\d{4}-c[a-z0-9]{20,32})$/i,
    );
    if (repeatedCgSlug) {
      const destination = request.nextUrl.clone();
      destination.pathname = `/estoque/honda-cg-160-start-${repeatedCgSlug[1]}`;
      return NextResponse.redirect(destination, 301);
    }

    const legacyStockLanding = resolveStockLegacyRedirect(
      pathname,
      request.nextUrl.searchParams,
    );
    if (legacyStockLanding) {
      const destination = request.nextUrl.clone();
      destination.pathname = legacyStockLanding;
      destination.search = "";
      return NextResponse.redirect(destination, 308);
    }
  }

  if (
    pathname !== "/admin" &&
    !pathname.startsWith("/admin/") &&
    !pathname.startsWith("/api/admin/")
  ) {
    return NextResponse.next();
  }

  if (isPublicAdminPath(pathname)) {
    return NextResponse.next();
  }

  const isAdminApi = pathname.startsWith("/api/admin");
  const token = request.cookies.get(SESSION_COOKIE)?.value;

  if (!token) {
    if (isAdminApi) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }

  try {
    const { payload } = await jwtVerify(token, await getJwtSecret());
    if (isVideosScopedPayload(payload)) {
      throw new Error("Token de vídeos rejeitado no admin.");
    }
    return NextResponse.next();
  } catch {
    if (isAdminApi) {
      const response = NextResponse.json(
        { error: "Não autorizado." },
        { status: 401 },
      );
      response.cookies.set(SESSION_COOKIE, "", {
        httpOnly: true,
        path: "/",
        maxAge: 0,
      });
      return response;
    }

    const response = NextResponse.redirect(
      new URL("/admin/login", request.url),
    );
    response.cookies.set(SESSION_COOKIE, "", {
      httpOnly: true,
      path: "/",
      maxAge: 0,
    });
    return response;
  }
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/estoque",
    "/estoque/:path*",
    "/((?!_next/static|_next/image|_next/webpack-hmr).*)",
  ],
};
