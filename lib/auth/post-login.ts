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
  /** Fase N (D6): pendiente de aceptar T&C — claim `session.user.requiresTermsAcceptance`. */
  requiresTermsAcceptance?: boolean | null;
}

/**
 * Ruta destino tras un login exitoso.
 * Orden (D6, ratificado en technical-design §1):
 * 1. LOCKED → `/` — defensivo: `authorize()` ya bloquea LOCKED (contrato-first).
 * 2. `mustChange === true` → `/change-password` — **rama activa desde Fase M**:
 *    el claim `mustChangePassword` (D1, derivado TEMPORARY + email verificado)
 *    llega a la sesión como `session.user.mustChange` y la ruta/endpoint ya
 *    existen (`app/(public)/change-password` + `POST /api/user/change-password`).
 * 3. TEMPORARY → `/verify-email?email=…` (encodeURIComponent).
 * 4. `requiresTermsAcceptance === true` → `/terminos-y-condiciones` — Fase N (D6): claim
 *    solo es true para ACTIVE, así que va después de TEMPORARY y ANTES del
 *    check admin (un admin sin aceptar también es redirigido, sin bypass).
 * 5. ACTIVE + `admin.access` → `/admin` (hasCapability, jamás comparación directa).
 * 6. resto → `/dashboard`.
 */
export function postLoginPath(user: PostLoginUser): string {
  if (user.status === "LOCKED") return "/";
  if (user.mustChange === true) return "/change-password";
  if (user.status === "TEMPORARY") {
    return `/verify-email?email=${encodeURIComponent(user.email ?? "")}`;
  }
  if (user.requiresTermsAcceptance === true) {
    return "/terminos-y-condiciones";
  }
  if (user.status === "ACTIVE" && hasCapability(user.role ?? "", "admin.access")) {
    return "/admin";
  }
  return "/dashboard";
}
