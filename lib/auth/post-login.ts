/**
 * Funnel post-login (Fase L, D6) — decide a dónde va el usuario tras
 * autenticarse (o al visitar una página auth con sesión existente).
 * Puro y client-safe: sin IO; importa solo role-utils (nunca `role === '...'`).
 */
import { hasCapability } from "./role-utils";

export interface PostLoginUser {
  status?: string | null;
  role?: string | null;
  mustChange?: boolean | null;
  email?: string | null;
}

/**
 * Ruta destino tras un login exitoso.
 * Orden (D6, ratificado en technical-design §1):
 * 1. LOCKED → `/` — defensivo: `authorize()` ya bloquea LOCKED (contrato-first).
 * 2. `mustChange === true` → `/change-password` — **no-op hasta Fase M**
 *    (@future Fase M: el claim no existe en la sesión todavía y ningún call
 *    site lo emite; el flag se llama `mustChange` por decisión del spec).
 * 3. TEMPORARY → `/verify-email?email=…` (encodeURIComponent).
 * 4. ACTIVE + `admin.access` → `/admin` (hasCapability, jamás comparación directa).
 * 5. resto → `/dashboard`.
 */
export function postLoginPath(user: PostLoginUser): string {
  if (user.status === "LOCKED") return "/";
  if (user.mustChange === true) return "/change-password";
  if (user.status === "TEMPORARY") {
    return `/verify-email?email=${encodeURIComponent(user.email ?? "")}`;
  }
  if (user.status === "ACTIVE" && hasCapability(user.role ?? "", "admin.access")) {
    return "/admin";
  }
  return "/dashboard";
}
