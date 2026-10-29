import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { count, eq } from "drizzle-orm";

/**
 * Cuenta cuántos usuarios tienen rol SUPER_ADMIN.
 * Helper puro — lo consumirá el endpoint de gestión de roles (Fase C)
 * para impedir degradar el último SUPER_ADMIN (regla 409).
 */
export async function countSuperAdmins(): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(users)
    .where(eq(users.role, 'SUPER_ADMIN'));
  return row?.count ?? 0;
}
