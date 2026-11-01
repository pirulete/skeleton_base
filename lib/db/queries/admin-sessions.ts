import { db } from "@/lib/db";
import { sessions, users } from "@/lib/db/schema";
import { and, desc, eq, gt, sql, type SQL } from "drizzle-orm";

/**
 * Queries del back-office de sesiones (Fase O, E4).
 * Patrón `queries/users.ts`: select explícito de columnas seguras —
 * `token` JAMÁS sale de aquí (columna sensible fuera del select).
 * `status` es DERIVADO (expiresAt > now ⇒ active), no una columna.
 */
export type SessionSafe = {
  id: string;
  userId: string;
  userEmail: string | null;
  deviceInfo: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  status: "active" | "expired";
};

/** Select explícito — jamás incluye `sessions.token`. */
const safeSessionColumns = {
  id: sessions.id,
  userId: sessions.userId,
  userEmail: users.email,
  deviceInfo: sessions.deviceInfo,
  ipAddress: sessions.ipAddress,
  createdAt: sessions.createdAt,
  lastActivityAt: sessions.lastActivityAt,
  expiresAt: sessions.expiresAt,
};

export type SessionListFilters = {
  userId?: string;
  /** active (default) ⇒ expiresAt > now(); all ⇒ sin filtro. */
  status?: "active" | "all";
};

/** Where compartido entre `listSessions` y `countSessions`. */
function buildSessionsWhere(filters: SessionListFilters): SQL | undefined {
  const conditions: SQL[] = [];
  if (filters.userId) conditions.push(eq(sessions.userId, filters.userId));
  if ((filters.status ?? "active") === "active") {
    conditions.push(gt(sessions.expiresAt, new Date()));
  }
  return conditions.length ? and(...conditions) : undefined;
}

/** Cuenta sesiones con los mismos filtros que `listSessions` (total paginado). */
export async function countSessions(filters: SessionListFilters = {}): Promise<number> {
  const where = buildSessionsWhere(filters);
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(sessions)
    .where(where);
  return row?.count ?? 0;
}

/** Lista paginada (lastActivityAt desc) con join O4 a users y sin `token`. */
export async function listSessions(
  opts: SessionListFilters & { limit?: number; offset?: number } = {}
): Promise<{ sessions: SessionSafe[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = buildSessionsWhere(opts);

  const rows = await db
    .select(safeSessionColumns)
    .from(sessions)
    // Join aditivo (patrón O4): email del dueño para el panel.
    .leftJoin(users, eq(sessions.userId, users.id))
    .where(where)
    .orderBy(desc(sessions.lastActivityAt))
    .limit(limit)
    .offset(offset);

  const total = await countSessions(opts);
  return {
    sessions: rows.map((row) => ({
      ...row,
      status: row.expiresAt.getTime() > Date.now() ? ("active" as const) : ("expired" as const),
    })),
    total,
  };
}

/**
 * Revoca 1 sesión por id (DELETE físico — el jwt callback relee DB ⇒
 * el siguiente request cae a login). Vacío = id inexistente → 404.
 * Retorna `{id, userId}` (userId = dueño, para el audit batch).
 */
export async function revokeSessionById(
  id: string
): Promise<Array<{ id: string; userId: string }>> {
  return db
    .delete(sessions)
    .where(eq(sessions.id, id))
    .returning({ id: sessions.id, userId: sessions.userId });
}

/** Revoca TODAS las sesiones de un usuario. Retorna las filas borradas. */
export async function revokeSessionsByUserId(
  userId: string
): Promise<Array<{ id: string }>> {
  return db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ id: sessions.id });
}

/** Sesiones no expiradas (expiresAt > now) — card del dashboard. */
export async function countActiveSessions(): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(sessions)
    .where(gt(sessions.expiresAt, new Date()));
  return row?.count ?? 0;
}
