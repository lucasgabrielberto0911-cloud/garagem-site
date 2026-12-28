import { NextResponse } from "next/server";
import { hasTrustedVideosOrigin } from "@/lib/admin-request-origin";
import {
  VIDEOS_SESSION_COOKIE,
  videosSessionCookieOptions,
} from "@/lib/videos-auth";

export async function POST(request: Request) {
  if (!hasTrustedVideosOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(VIDEOS_SESSION_COOKIE, "", {
    ...videosSessionCookieOptions(0),
    maxAge: 0,
  });
  return response;
}
