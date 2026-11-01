/**
 * Mapeo de errores de los endpoints auth → copy localizada (Fase L, §2).
 * Puro, sin clases, sin dependencias: la UI pasa el resultado por el dictionary
 * (los strings viven en es.ts/en.ts; aquí solo claves y retryAfter numérico).
 *
 * Contrato consumido (technical-design §2 — códigos reales leídos en los routes):
 * - 429: rate limit; `Retry-After` viaja en header SIEMPRE (los 8 endpoints lo
 *   setean vía getRateLimitHeaders o header explícito) y en body como `retryAfter`
 *   (register). Se consumen ambos.
 * - 403 + `code: "ACCOUNT_LOCKED"` (solo /api/auth/signin directo; signIn
 *   credentials jamás lo ve → se mantiene por simetría cavour).
 * - 400: validación (copy del server se muestra inline; la UI no diagnostica).
 * - 404: "Usuario no encontrado" — la UI NUNCA diagnostica, usa copy genérico
 *   (el server ya filtró; en resend-code es una fuga pre-existente, cubierta
 *   por rate limit — documentada en release-report, fuera de alcance aquí).
 * - resto (500/red): genérico.
 */
export interface AuthApiError {
  /** Clave de `t.auth.*` (no es copy: el form la resuelve vía dictionary). */
  messageKey: "rateLimited" | "locked" | "generic"
  /** Segundos de espera del rate limit, si el server los informó. */
  retryAfter?: number
}

/** Body shape de los 8 endpoints auth: `{error, code?, retryAfter?, details?}`. */
type AuthApiBody = {
  error?: string
  code?: string
  retryAfter?: number
} | null

export function mapAuthApiError(
  status: number,
  body: AuthApiBody,
  retryAfterHeader?: string | null,
): AuthApiError {
  if (status === 429) {
    const fromBody = typeof body?.retryAfter === "number" ? body.retryAfter : undefined
    const fromHeader = retryAfterHeader != null && retryAfterHeader !== "" ? Number(retryAfterHeader) : undefined
    const retryAfter = fromBody ?? (fromHeader !== undefined && Number.isFinite(fromHeader) ? fromHeader : undefined)
    return { messageKey: "rateLimited", retryAfter }
  }
  if (status === 403 && body?.code === "ACCOUNT_LOCKED") {
    return { messageKey: "locked" }
  }
  return { messageKey: "generic" }
}

/** Resuelve el mensaje final para mostrar inline (clave → dictionary). */
export function authErrorMessage(
  status: number,
  body: AuthApiBody,
  t: { rateLimited: string; locked: string; generic: string },
  retryAfterHeader?: string | null,
): string {
  const mapped = mapAuthApiError(status, body, retryAfterHeader)
  if (mapped.messageKey === "rateLimited") {
    return mapped.retryAfter !== undefined ? `${t.rateLimited} (${mapped.retryAfter}s)` : t.rateLimited
  }
  if (mapped.messageKey === "locked") return t.locked
  // 400: el server ya validó con copy anti-fuga intencional (§2, tabla) → inline.
  // 404/500: la UI jamás diagnostica ("Usuario no encontrado" etc.) → genérico.
  if (status === 400 && body?.error) return body.error
  return t.generic
}
