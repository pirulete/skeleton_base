import { z } from "zod";
import { AUDIT_CATEGORY_IDS } from "@/lib/audit/audit-categories";

/**
 * Query schema del visor de auditoría (Fase M §4 / §2.6 + Fase 4).
 * `z.coerce.date()` convierte strings ISO; una fecha inválida falla el
 * safeParse → 400 Zod en el route, nunca un crash de `new Date` silencioso.
 *
 * Fase 4: `category` (taxonomía de `lib/audit/audit-categories.ts`, con
 * `other` = negación) y `targetUserId` (¿qué le pasó a ESTE usuario? — por
 * `entity_id` o por `metadata->>'targetUserId'`).
 */
export const auditListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  actorId: z.uuid().optional(),
  action: z.string().min(1).max(50).optional(),
  category: z.enum(AUDIT_CATEGORY_IDS).optional(),
  targetUserId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type AuditListQueryInput = z.infer<typeof auditListQuerySchema>;
