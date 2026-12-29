import { count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import type { Tenant } from "@/lib/db/schema";

/**
 * Registro de tenants sobre `db` base = `public.tenants` (D1/Fase P +
 * CRUD Fase Q — change 2026-11-01-multitenancy, technical-design §2).
 *
 * Puras, sin caché (el caché de tenants no existe: un TTL en memoria sería
 * inútil/inoconsistente en serverless y staleness de `status` rompería el
 * suspend/re-activate del back-office), sin `user_tenants` (D1 — RBAC por
 * tenant = futuro).
 */

/** Lookup mínimo por slug (consume `resolveTenantSlug`/`assertTenantExists`). */
export async function findTenantBySlug(slug: string): Promise<Tenant | null> {
  const row = await db.query.tenants.findFirst({ where: eq(tenants.slug, slug) });
  return row ?? null;
}

/** Lista paginada ordenada por createdAt desc (back-office /admin/tenants). */
export async function listTenants(
  opts: { limit?: number; offset?: number } = {}
): Promise<{ tenants: Tenant[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);

  const rows = await db.query.tenants.findMany({
    orderBy: [desc(tenants.createdAt)],
    limit,
    offset,
  });

  const [{ total }] = await db
    .select({ total: count() })
    .from(tenants);

  return { tenants: rows, total };
}

/** Fila por id (uuid malformado ⇒ el driver lanza → el endpoint lo traduce a 404). */
export async function getTenantById(id: string): Promise<Tenant | null> {
  const row = await db.query.tenants.findFirst({ where: eq(tenants.id, id) });
  return row ?? null;
}

/**
 * Inserta el registro del tenant (status ACTIVE por default de columna).
 * La UNIQUE de `slug` la traduce el endpoint a 409 (patrón galleries 23505).
 */
export async function createTenant(data: { slug: string; name?: string }): Promise<Tenant> {
  const [row] = await db
    .insert(tenants)
    .values({ slug: data.slug, name: data.name })
    .returning();
  return row;
}

/** Patch parcial (Drizzle ignora `undefined`); siempre renueva updatedAt. */
export async function updateTenant(
  id: string,
  data: { name?: string | null; status?: string }
): Promise<Tenant | null> {
  const [row] = await db
    .update(tenants)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return row ?? null;
}
