import { z } from "zod";

/**
 * Query schema del visor de auditoría (Fase M §4 / §2.6).
 * `z.coerce.date()` convierte strings ISO; una fecha inválida falla el
 * safeParse → 400 Zod en el route, nunca un crash de `new Date` silencioso.
 */
export const auditListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  actorId: z.string().uuid().optional(),
  action: z.string().min(1).max(50).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type AuditListQueryInput = z.infer<typeof auditListQuerySchema>;
