import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import type { Tenant } from "@/lib/db/schema";

/**
 * Lookup mínimo de tenants sobre `db` base = `public.tenants` (D1/Fase P —
 * change 2026-11-01-multitenancy, technical-design §2).
 *
 * Sin caché (YAGNI en P: cero callers; el TTL llegará junto al wiring de Q/R),
 * sin `list*`, sin `user_tenants`: el registro/CRUD de tenants es Fase Q.
 */
export async function findTenantBySlug(slug: string): Promise<Tenant | null> {
  const row = await db.query.tenants.findFirst({ where: eq(tenants.slug, slug) });
  return row ?? null;
}
