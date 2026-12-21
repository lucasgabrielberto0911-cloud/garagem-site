import bcrypt from "bcryptjs";

/**
 * Hash bcrypt (custo 10) só para equalizar o tempo quando o e-mail não existe.
 * Não corresponde a senha de produção; o valor é público de propósito.
 * @see https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
 */
export const DUMMY_ADMIN_PASSWORD_HASH =
  "$2b$10$ifL8tA3UqbmakeJJGXDLDuesOXxyeuzVY5M5XnBH26LdPS88dPw5y";

const PRIVATE_NO_STORE = "private, no-store";

export function loginResponseHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  return { "Cache-Control": PRIVATE_NO_STORE, ...extra };
}

export function loginThrottleHeaders(retryAfterSec: number): Record<string, string> {
  return loginResponseHeaders({
    "Retry-After": String(Math.max(1, retryAfterSec)),
  });
}

/** Sempre compara com bcrypt (hash real ou dummy) para não vazar existência do admin. */
export async function passwordMatchesStoredHash(
  password: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  const hash =
    typeof storedHash === "string" && storedHash.startsWith("$2")
      ? storedHash
      : DUMMY_ADMIN_PASSWORD_HASH;
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}
