/**
 * Cookie firmada `tenant_slug` (Fase Q — activación del multi-tenancy;
 * design 2026-11-01-multitenancy §"Contrato para Fase Q/R").
 *
 * Mecanismo (patrón literal de `lib/auth/step-up.ts`): HMAC-SHA256 con
 * `NEXTAUTH_SECRET` sobre el slug; `timingSafeEqual` con chequeo de longitud
 * previo. Cualquier fallo ⇒ `null` (fail-closed) → `resolveTenantSlug` baja al
 * siguiente nivel de precedencia (retrocompat D3 total).
 *
 * **Por qué NO hay bind de membresía en el payload** (a diferencia de
 * educ-ate, que ata `slug:userId` porque allí existe `user_tenants`):
 * - D1 (feature-spec): el skeleton NO tiene tabla de membresías — no existe
 *   nada contra lo cual validar pertenencia, y crearla está fuera de alcance.
 * - En esta fase la cookie solo **selecciona** el schema de datos; la
 *   autorización sigue siendo la matriz rol→capacidad global
 *   (`lib/auth/role-utils.ts`) y el aislamiento lo impone `withTenant` +
 *   `assertTenantExists` (fila en `public.tenants`), no la cookie.
 * - Al no haber bind, la cookie es transferible: un valor robado sirve para
 *   elegir ese tenant, pero NO otorga ningún rol ni acceso que el ladrón ya
 *   no tuviera. El bind de membresía llegará junto al RBAC por tenant (futuro).
 *
 * - Sin timestamp en el payload: la vigencia la da el `maxAge` del navegador
 *   (30d) y el chequeo de `tenants.status='ACTIVE'` al momento de elegir;
 *   rotar `NEXTAUTH_SECRET` invalida todas las cookies (degradación segura).
 * - **Solo route handlers** emiten esta cookie (un RSC no puede setear
 *   cookies) → vive en `app/api/user/tenant/resolve`.
 * - `tenantCookieOptions()` centraliza los atributos de seguridad.
 */
import { createHmac, timingSafeEqual } from "crypto";
import { sanitizeTenantSlug } from "@/lib/db/tenant";

/** Mismo nombre que lee `lib/db/tenant.ts` → cero cambio de contrato. */
export const TENANT_COOKIE = "tenant_slug";

/** 30 días, alineado con `session.maxAge` del JWT. */
export const TENANT_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

function sign(payload: string): string {
  return createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "")
    .update(payload)
    .digest("hex");
}

/** `<slug>.<hex(HMAC-SHA256)>` — el valor lo emite solo el servidor. */
export function createTenantCookieValue(slug: string): string {
  return `${slug}.${sign(slug)}`;
}

/**
 * Verifica la firma (timing-safe) y sanitiza el slug (`^[a-z0-9_]{2,100}$`).
 * Devuelve el slug firmado o `null` (fail-closed: sin separador, firma
 * inválida/tampeada, slug no sanitizable ⇒ `null`, nunca un slug sin firmar).
 */
export function parseTenantCookieValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const sep = value.lastIndexOf(".");
  if (sep < 0) return null;
  const payload = value.slice(0, sep);
  const given = Buffer.from(value.slice(sep + 1));
  const expected = Buffer.from(sign(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return sanitizeTenantSlug(payload);
}

/**
 * Atributos de la cookie: httpOnly + sameSite=lax + secure en producción +
 * path raíz + maxAge 30d. `Set-Cookie` solo desde route handlers.
 */
export function tenantCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TENANT_COOKIE_MAX_AGE,
  };
}
