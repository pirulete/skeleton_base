import { sql } from "drizzle-orm";
import { db } from "./index";
import { findTenantBySlug } from "./queries/tenant-queries";
// Import circular deliberado (cookie.ts ⇄ tenant.ts): ambas referencias se
// resuelven DENTRO de funciones (nunca en el top-level del módulo), así que
// el ciclo se cierra en tiempo de llamada. Evita duplicar `sanitizeTenantSlug`.
import { parseTenantCookieValue } from "@/lib/tenant/cookie";

/**
 * Resolución de tenant por request + mecanismo `withTenant` (Fase P — scaffold
 * dormante, change 2026-11-01-multitenancy, technical-design §1/§2/§6).
 *
 * Regla de oro (ARCHITECTURE.md): NUNCA `SET search_path` global — contamina el
 * Pool compartido. `withTenant`/`withPublic` son los Únicos lugares donde se
 * emite `SET` de search_path en runtime, y siempre `SET LOCAL` dentro de una
 * transacción (se revierte en COMMIT/ROLLBACK → la conexión vuelve limpia al pool).
 *
 * Seguridad anti-spoof (D4 / technical-design §6):
 * - Kill-switch `TENANT_ALLOW_HEADER` **default OFF** (secure by default): el
 *   header `x-tenant-slug` solo se lee si ∈ {`1`,`true`}.
 * - Subdominio solo contra `NEXT_PUBLIC_TENANT_BASE_DOMAIN` configurado (o
 *   `<slug>.localhost[:puerto]` en dev) — nunca cualquier `Host` arbitrario.
 * - Todo slug pasa por `sanitizeTenantSlug` (`^[a-z0-9_]{2,100}$`) antes de
 *   salir de `resolveTenantSlug` y antes de cualquier `sql.raw` (anti
 *   path-injection en `search_path`).
 * - `assertTenantExists` valida contra `public.tenants` → sin fila = 404.
 *
 * - Cookie `tenant_slug` **firmada** (Fase Q, `lib/tenant/cookie.ts`):
 *   HMAC-SHA256 + `timingSafeEqual`, fail-closed ⇒ un valor sin firmar o
 *   tampeado se ignora y se baja al siguiente nivel de precedencia.
 *
 * Ningún route handler invoca la resolución todavía (la Fase Q firma la cookie
 * y agrega el CRUD de tenants, pero no cablea consumidores): `db` base sigue
 * byte-igual y el wiring con `withTenant` llega en Fase R, en el route handler
 * como primera línea antes del primer query (nunca proxy/Edge ni lazy mágico).
 */

const SLUG_RE = /^[a-z0-9_]{2,100}$/;
const HEADER_NAME = "x-tenant-slug";
// ≡ TENANT_COOKIE (lib/tenant/cookie.ts). Const local a propósito: el import de
// cookie.ts es circular y solo debe resolverse dentro de funciones, no aquí.
const COOKIE_NAME = "tenant_slug";

/** Valida que un slug sea un identificador seguro (anti path-injection en search_path). */
export function sanitizeTenantSlug(slug: string | null | undefined): string | null {
  if (!slug || !SLUG_RE.test(slug)) return null;
  return slug;
}

/** Kill-switch del header: `x-tenant-slug` solo se lee con TENANT_ALLOW_HEADER ∈ {1,true} (default OFF). */
function isHeaderAllowed(): boolean {
  const v = process.env.TENANT_ALLOW_HEADER;
  return v === "1" || v === "true";
}

/**
 * Resuelve el tenant del request (orden de precedencia — D4):
 * 1. header `x-tenant-slug` (solo si `TENANT_ALLOW_HEADER` ∈ {1,true}; default OFF)
 * 2. subdominio `<slug>.<NEXT_PUBLIC_TENANT_BASE_DOMAIN>` o `<slug>.localhost[:puerto]` (dev)
 * 3. cookie `tenant_slug` **firmada** (HMAC-SHA256 — Fase Q: la crudeza de P
 *    quedó resuelta; valor sin firmar/tampeado ⇒ `null` y se baja al nivel 4)
 * 4. env `TENANT_DEFAULT_SLUG` (vacío ⇒ `null`)
 * 5. `null` = single-tenant (default real)
 *
 * Candidato malformado ⇒ se ignora y se baja al siguiente (nunca se devuelve un
 * slug sin sanitizar). No valida contra la DB: los handlers (Q/R) llaman
 * `assertTenantExists` después, antes de cualquier query.
 */
export async function resolveTenantSlug(req: Request): Promise<string | null> {
  if (isHeaderAllowed()) {
    const headerSlug = sanitizeTenantSlug(req.headers.get(HEADER_NAME));
    if (headerSlug) return headerSlug;
  }

  const subdomain = sanitizeTenantSlug(extractSubdomain(req.headers.get("host") ?? ""));
  if (subdomain) return subdomain;

  const cookieSlug = parseTenantCookieValue(
    parseCookie(req.headers.get("cookie"), COOKIE_NAME)
  );
  if (cookieSlug) return cookieSlug;

  return sanitizeTenantSlug(process.env.TENANT_DEFAULT_SLUG);
}

/**
 * Extrae el slug de subdominio (`acme` desde `acme.example.com` con
 * `NEXT_PUBLIC_TENANT_BASE_DOMAIN=example.com`, o desde `acme.localhost:3000`).
 * Solo acepta EXACTAMENTE un label antes del dominio base configurado —
 * `a.b.base`, host sin sufijo o dominio base no configurado ⇒ `null`.
 * El resultado pasa siempre por `sanitizeTenantSlug`.
 */
export function extractSubdomain(host: string): string | null {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  const base = (process.env.NEXT_PUBLIC_TENANT_BASE_DOMAIN ?? "").trim().toLowerCase();
  let rest: string | null = null;
  if (base && hostname.endsWith(`.${base}`)) {
    rest = hostname.slice(0, -base.length - 1);
  } else if (hostname.endsWith(".localhost")) {
    rest = hostname.slice(0, -".localhost".length);
  }
  if (!rest) return null;
  return sanitizeTenantSlug(rest);
}

/** Lee un valor del header `cookie` (solo extrae el valor; la verificación de firma la hace `parseTenantCookieValue` en `resolveTenantSlug`). */
export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      const value = part.slice(idx + 1).trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

/** Tipo de transacción Drizzle (los query helpers tenant-domain reciben `tx` inyectado — contrato Q/R). */
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Transacción tenant-scoped: `SET LOCAL search_path TO <slug>, public` y llama
 * `fn(tx)` sobre esa MISMA conexión. Lanza antes de tocar el pool si el slug no
 * es sanitizable (AC-7: nunca ejecuta SQL con slug malformado).
 */
export async function withTenant<T>(slug: string, fn: (tx: DbTx) => Promise<T>): Promise<T> {
  const clean = sanitizeTenantSlug(slug);
  if (!clean) {
    throw new Error(`[tenant] slug inválido para withTenant: ${JSON.stringify(slug)}`);
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL search_path TO ${sql.raw(clean)}, public`);
    return fn(tx);
  });
}

/** Transacción public-scoped (auth/tenants/audit): `SET LOCAL search_path TO public`. */
export async function withPublic<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL search_path TO public`);
    return fn(tx);
  });
}

/** Error tipado para tenant inexistente (404 en API / redirect en páginas). */
export class TenantNotFoundError extends Error {
  readonly status = 404;
  constructor(slug: string) {
    super(`Tenant no encontrado: ${slug}`);
    this.name = "TenantNotFoundError";
  }
}

/**
 * Lanza `TenantNotFoundError` (404) si el slug no corresponde a un tenant con
 * fila en `public.tenants`. Se valida TODO slug resuelto (incluido el de env —
 * defensa en profundidad: env es server-side y no spoofeable, pero un slug sin
 * fila no debe ejecutar queries). AC-7.
 *
 * Sin caché (YAGNI en P — dormante, cero callers): una caché en memoria sería
 * inútil/inoconsistente en serverless multi-instancia y metería staleness de
 * `status` en Q. Si Q/R necesita TTL, se añade ahí junto a su wiring.
 */
export async function assertTenantExists(slug: string): Promise<void> {
  const tenant = await findTenantBySlug(slug);
  if (!tenant) throw new TenantNotFoundError(slug);
}
