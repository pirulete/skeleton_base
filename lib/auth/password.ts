import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

/**
 * Valida que un hash sea bcrypt ($2a/$2b/$2y, 60 chars) antes de llamar a compare().
 *
 * bcrypt.compare() LANZA con hashes corruptos/truncados (fix CredentialsSignin F3):
 * este guard permite distinguir "contraseña incorrecta" (login normal) de
 * "hash inválido en DB" (dato corrupto que requiere intervención admin).
 */
export function isBcryptHash(hash: string | null | undefined): boolean {
  return (
    typeof hash === "string" &&
    hash.length === 60 &&
    /^\$2[aby]\$/.test(hash)
  );
}

/**
 * Wrapper de bcrypt.compare que loggea errores en vez de tragar silenciosamente
 * (fix CredentialsSignin F4). Nunca lanza: ante error, retorna false para que
 * el login falle con null (CredentialsSignin) pero quede rastro en logs.
 *
 * La contraseña NUNCA se loggea — solo el error del motor bcrypt.
 */
export async function comparePassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, hash);
  } catch (error) {
    console.error("[auth] Error comparando hash bcrypt:", error);
    return false;
  }
}

/**
 * Genera un password temporal de 16 chars (base64url de 12 bytes aleatorios,
 * A-Z/a-z/dígitos/`-`/`_`) — Fase M §4 (D3). Se muestra UNA sola vez en el
 * 201 de `POST /api/admin/users`; jamás se persiste en claro (solo su hash).
 *
 * O1 (design-review): base64url NO garantiza el triplet mayúscula/minúscula/
 * dígito que exige `passwordSchema` (el login valida contra ese schema ANTES
 * de bcrypt) — un temporal sin dígito recibiría 400 intermitente en el
 * login del usuario creado. Se regenera hasta cumplir los 3 regex (máx. 10
 * intentos; con 64 chars de charset la probabilidad de fallo por generación
 * es ~10^-2 → el throw es defensivo, jamás alcanzable con randomBytes real).
 * El guard de entropía mínima protege si el generador se sustituye.
 */
export function generateTemporaryPassword(): string {
  for (let attempt = 0; attempt < 10; attempt++) {
    const password = randomBytes(12).toString("base64url");
    if (password.length < 12 || new Set(password).size < 8) continue;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password)) {
      return password;
    }
  }
  throw new Error("[auth] No se pudo generar un password temporal que cumpla passwordSchema");
}