import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import type { UserStatus } from "@/lib/db/schema";
import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";

type UserRow = typeof users.$inferSelect;

/** Roles válidos — derivado del enum del schema (input del admin, Fase M §3.1). */
export type UserRole = UserRow["role"];

/**
 * Fila de usuario SIN `passwordHash` — shape `UserSafe` (technical-design §2.1).
 * El select explícito de columnas es la garantía: el hash jamás sale de aquí.
 */
export type UserSafe = Pick<
  UserRow,
  "id" | "email" | "firstName" | "lastName" | "role" | "status" | "createdAt" | "updatedAt"
>;

/** Select explícito de columnas seguras — nunca incluye `passwordHash`. */
const safeUserColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  role: users.role,
  status: users.status,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export type UserListFilters = {
  search?: string;
  role?: UserRole;
  status?: UserStatus;
};

/**
 * Escapa `\`, `%` y `_` del término de búsqueda: en ILIKE el carácter de
 * escape por defecto de Postgres es `\`, así que el patrón resultante
 * matchea literalmente (technical-design §9).
 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Where compartido entre `listUsers` y `countUsers` (mismo filtrado, un solo builder). */
function buildUsersWhere(filters: UserListFilters): SQL | undefined {
  const conditions: SQL[] = [];

  const search = filters.search?.trim();
  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    const match = or(
      ilike(users.email, pattern),
      ilike(users.firstName, pattern),
      ilike(users.lastName, pattern)
    );
    if (match) conditions.push(match);
  }
  if (filters.role) conditions.push(eq(users.role, filters.role));
  if (filters.status) conditions.push(eq(users.status, filters.status));

  return conditions.length ? and(...conditions) : undefined;
}

/** Cuenta usuarios con los mismos filtros que `listUsers` (total paginado). */
export async function countUsers(filters: UserListFilters = {}): Promise<number> {
  const where = buildUsersWhere(filters);
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(where);
  return row?.count ?? 0;
}

/** Lista paginada de usuarios (createdAt desc) sin `passwordHash` (§2.1). */
export async function listUsers(
  opts: UserListFilters & { limit?: number; offset?: number } = {}
): Promise<{ users: UserSafe[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = buildUsersWhere(opts);

  const rows = await db
    .select(safeUserColumns)
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(limit)
    .offset(offset);

  const total = await countUsers(opts);
  return { users: rows, total };
}

/** Usuario por id sin `passwordHash` (GET /api/admin/users/[id]). */
export async function getUserByIdSafe(id: string): Promise<UserSafe | null> {
  const [row] = await db
    .select(safeUserColumns)
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Crea usuario por admin (D3): nace `TEMPORARY` + `emailVerifiedAt` seteado
 * (claim derivado mustChangePassword = true en el primer login) y el hash
 * llega ya calculado — el route hace `bcrypt.hash(temp, 10)` fuera de la tx.
 * El email se normaliza a minúsculas (defensa en profundidad, igual que
 * `queries/auth.ts`). `.returning` con columnas seguras: sin `passwordHash`.
 */
export async function createUserByAdmin(data: {
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  passwordHash: string;
}): Promise<UserSafe> {
  const [row] = await db
    .insert(users)
    .values({
      email: data.email.toLowerCase(),
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role,
      passwordHash: data.passwordHash,
      status: "TEMPORARY",
      emailVerifiedAt: new Date(),
    })
    .returning(safeUserColumns);
  return row;
}

/** Cambia el rol por id (`.returning` sin passwordHash). `null` = fila ya no existe. */
export async function updateUserRole(userId: string, role: UserRole): Promise<UserSafe | null> {
  const [row] = await db
    .update(users)
    .set({ role, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning(safeUserColumns);
  return row ?? null;
}

/**
 * Cambia el estado por id (TEMPORARY/ACTIVE/LOCKED). Por **id**, sin reutilizar
 * `updateStatus(email)` de `queries/auth.ts` (tiene otros consumidores).
 * `null` = fila ya no existe (la ruta ya devolvió 404 en su check previo).
 */
export async function updateUserStatus(
  userId: string,
  status: UserStatus
): Promise<UserSafe | null> {
  const [row] = await db
    .update(users)
    .set({ status, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning(safeUserColumns);
  return row ?? null;
}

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

/**
 * Cuenta usuarios agrupados por rol (dashboard admin, Fase O E7).
 * Los 4 roles del enum siempre presentes (default 0) — el view-model
 * del dashboard asume los 4 chips sin null-checks.
 */
export async function countUsersByRole(): Promise<Record<UserRole, number>> {
  const rows = await db
    .select({ role: users.role, count: sql<number>`count(*)::int` })
    .from(users)
    .groupBy(users.role);

  const result: Record<UserRole, number> = {
    USER: 0,
    EDITOR: 0,
    ADMIN: 0,
    SUPER_ADMIN: 0,
  };
  for (const row of rows) {
    result[row.role] = row.count;
  }
  return result;
}

/**
 * Lookup por emails (broadcast admin, Fase 2.7) — una sola query con inArray.
 * El email vive lowercase en DB (convención de registro), así que se
 * normaliza antes de comparar. Solo columnas seguras (sin passwordHash).
 */
export async function getUsersByEmails(emails: string[]) {
  if (emails.length === 0) return [];
  const normalized = [...new Set(emails.map((email) => email.trim().toLowerCase()))];
  return await db
    .select({ id: users.id, email: users.email, firstName: users.firstName })
    .from(users)
    .where(inArray(users.email, normalized));
}
