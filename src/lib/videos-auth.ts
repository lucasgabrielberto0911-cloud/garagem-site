import { cache } from "react";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { prisma } from "@/lib/prisma";
import { sessionFingerprint } from "@/lib/admin-session-fingerprint";
import { getJwtSecret } from "@/lib/secrets";

export const VIDEOS_SESSION_COOKIE = "videos_session";
export const VIDEOS_SESSION_MAX_AGE = 60 * 60 * 24 * 90; // 90 dias
export const VIDEOS_JWT_AUDIENCE = "videos";

export type VideosSessionPayload = JWTPayload & {
  adminId: string;
  email: string;
  fingerprint: string;
  purpose: typeof VIDEOS_JWT_AUDIENCE;
};

/** Assina JWT dedicado para o app de vídeos (aud + purpose distintos do admin). */
export async function signVideosToken(input: {
  adminId: string;
  email: string;
  fingerprint: string;
  expiresIn?: string;
}) {
  return new SignJWT({
    adminId: input.adminId,
    email: input.email,
    fingerprint: input.fingerprint,
    purpose: VIDEOS_JWT_AUDIENCE,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(VIDEOS_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(input.expiresIn ?? "90d")
    .sign(await getJwtSecret());
}

/** Verifica assinatura, audiência e propósito do token do app de vídeos. */
export async function verifyVideosSessionToken(
  token: string,
): Promise<VideosSessionPayload> {
  const { payload } = await jwtVerify(token, await getJwtSecret(), {
    audience: VIDEOS_JWT_AUDIENCE,
  });
  if (
    payload.purpose !== VIDEOS_JWT_AUDIENCE ||
    typeof payload.adminId !== "string" ||
    typeof payload.email !== "string" ||
    typeof payload.fingerprint !== "string"
  ) {
    throw new Error("Token inválido para o app de vídeos.");
  }
  return payload as VideosSessionPayload;
}

export async function createVideosSessionToken(adminId: string, email: string) {
  const admin = await prisma.admin.findUnique({
    where: { id: adminId },
    select: { passwordHash: true, email: true },
  });
  if (!admin || admin.email !== email) {
    throw new Error("Acesso não encontrado.");
  }
  return signVideosToken({
    adminId,
    email,
    fingerprint: sessionFingerprint(admin.passwordHash, admin.email),
  });
}

/** Cookie host-only (sem Domain) para não vazar para o domínio principal. */
export function videosSessionCookieOptions(maxAge = VIDEOS_SESSION_MAX_AGE) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

/** Valida sessão de vídeos contra o banco e o fingerprint da senha atual. */
export const getVideosSession = cache(async () => {
  const token = (await cookies()).get(VIDEOS_SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const session = await verifyVideosSessionToken(token);
    const admin = await prisma.admin.findUnique({
      where: { id: session.adminId },
      select: { passwordHash: true, email: true },
    });
    if (
      !admin ||
      session.fingerprint !==
        sessionFingerprint(admin.passwordHash, admin.email)
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
});
