import { db } from "@/lib/db";
import { auditLogs, users } from "@/lib/db/schema";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  GENERIC_ACTIONS,
  getAllCategoryConditions,
  getCategorySet,
  type AuditCategoryId,
} from "@/lib/audit/audit-categories";

type AuditLogRow = typeof auditLogs.$inferSelect;

/**
 * Fila de auditoría para el visor admin — shape `AuditLogSafe`
 * (technical-design §2.6). Solo lectura: aquí NO hay mutaciones.
 * `actorEmail` es el join ADITIVO O4 (left join a users, sin migración):
 * el visor muestra email del actor en vez de un UUID opaco.
 */
export type AuditLogSafe = Pick<
  AuditLogRow,
  "id" | "oldValues" | "newValues" | "metadata" | "ipAddress" | "createdAt"
> & {
  /** Renombrado de `userId` (§2.6). */
  actorId: string | null;
  /** Email del actor (join aditivo O4; null = actor borrado o anónimo). */
  actorEmail: string | null;
  /** Renombrado de `actionType` (§2.6). */
  action: string;
  entityName: string;
  entityId: string;
};

/** Select explícito con los alias del contrato del visor (§2.6) + join O4. */
const safeAuditColumns = {
  id: auditLogs.id,
  actorId: auditLogs.userId,
  actorEmail: users.email,
  action: auditLogs.actionType,
  entityName: auditLogs.entityName,
  entityId: auditLogs.entityId,
  oldValues: auditLogs.oldValues,
  newValues: auditLogs.newValues,
  metadata: auditLogs.metadata,
  ipAddress: auditLogs.ipAddress,
  createdAt: auditLogs.createdAt,
};

export type AuditListFilters = {
  actorId?: string;
  action?: string;
  /** Taxonomía (Fase 4): `other` = negación de todas las categorías. */
  category?: AuditCategoryId;
  /** Filtro por usuario afectado (Fase 4): entity_id o metadata->>'targetUserId'. */
  targetUserId?: string;
  from?: Date;
  to?: Date;
};

/**
 * Condición de una categoría: action específico **OR** (genérico CREATE/UPDATE/
 * DELETE + entity_name). Por eso los genéricos se filtran por entidad: comparten
 * action_type entre todas las entidades (patrón del filtro de StreetMove).
 */
function categoryCondition(category: AuditCategoryId): SQL | undefined {
  const set = getCategorySet(category);
  const byAction = set.actions.length > 0 ? inArray(auditLogs.actionType, set.actions) : undefined;
  const byGenericEntity =
    set.entities.length > 0
      ? and(
          inArray(auditLogs.actionType, [...GENERIC_ACTIONS]),
          inArray(auditLogs.entityName, set.entities)
        )
      : undefined;
  if (byAction && byGenericEntity) return or(byAction, byGenericEntity);
  return byAction ?? byGenericEntity;
}

/** Where compartido entre `listAuditLogs` y `countAuditLogs` (§2.6 + Fase 4). */
function buildAuditWhere(filters: AuditListFilters): SQL | undefined {
  const conditions: SQL[] = [];
  if (filters.actorId) conditions.push(eq(auditLogs.userId, filters.actorId));
  if (filters.action) conditions.push(eq(auditLogs.actionType, filters.action));
  if (filters.from) conditions.push(gte(auditLogs.createdAt, filters.from));
  if (filters.to) conditions.push(lte(auditLogs.createdAt, filters.to));

  if (filters.category === "other") {
    // Negación completa: nada de lo que ya cubre una categoría. Un action type
    // futuro aún no categorizado cae aquí (nunca se pierde un registro).
    const union = getAllCategoryConditions();
    const parts: SQL[] = [];
    if (union.actions.length > 0) parts.push(inArray(auditLogs.actionType, union.actions));
    if (union.entities.length > 0) {
      const genericCond = and(
        inArray(auditLogs.actionType, [...GENERIC_ACTIONS]),
        inArray(auditLogs.entityName, union.entities)
      );
      if (genericCond) parts.push(genericCond);
    }
    if (parts.length > 0) {
      const unionCond = or(...parts);
      if (unionCond) conditions.push(not(unionCond));
    }
  } else if (filters.category) {
    const cond = categoryCondition(filters.category);
    if (cond) conditions.push(cond);
  }

  if (filters.targetUserId) {
    // Dos patrones de "usuario afectado": la entidad ES el usuario (entity_id)
    // o el usuario va en el metadata (events que mutan otra entidad).
    const targetCond = or(
      eq(auditLogs.entityId, filters.targetUserId),
      sql`${auditLogs.metadata}->>'targetUserId' = ${filters.targetUserId}`
    );
    if (targetCond) conditions.push(targetCond);
  }

  return conditions.length ? and(...conditions) : undefined;
}

/** Cuenta logs con los mismos filtros que `listAuditLogs` (total paginado). */
export async function countAuditLogs(filters: AuditListFilters = {}): Promise<number> {
  const where = buildAuditWhere(filters);
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(auditLogs)
    .where(where);
  return row?.count ?? 0;
}

/** Lista paginada de auditoría (createdAt desc) — solo lectura (§2.6/§3.2). */
export async function listAuditLogs(
  opts: AuditListFilters & { limit?: number; offset?: number } = {}
): Promise<{ logs: AuditLogSafe[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = buildAuditWhere(opts);

  const rows = await db
    .select(safeAuditColumns)
    .from(auditLogs)
    // Join aditivo O4: email del actor para el visor (sin migración).
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(where)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
    .offset(offset);

  const total = await countAuditLogs(opts);
  return { logs: rows, total };
}
