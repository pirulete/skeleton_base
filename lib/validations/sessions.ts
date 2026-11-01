import { z } from "zod";

/**
 * Schemas del back-office de sesiones (Fase O, E4).
 * Fuente única de verdad de capacidades: `lib/auth/role-utils.ts` — aquí
 * solo se valida el INPUT del admin (query list / body de settings).
 */
export const sessionListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  userId: z.string().uuid().optional(),
  /** active ⇒ expiresAt > now(); all ⇒ sin filtro de expiración. */
  status: z.enum(["active", "all"]).default("active"),
});

/** PUT /api/admin/session-settings — TTL del access token (minutos). */
export const sessionSettingsSchema = z.object({
  accessTokenTtl: z.number().int().min(1).max(1440),
});

/** Params de ruta [id] (uuid) — malformado ⇒ 400 (no 500 de PG). */
export const sessionIdParamsSchema = z.object({
  id: z.string().uuid("id debe ser un uuid válido"),
});

/** Params de ruta [userId] (uuid) para revoke por usuario. */
export const sessionUserIdParamsSchema = z.object({
  userId: z.string().uuid("userId debe ser un uuid válido"),
});

export type SessionListQueryInput = z.infer<typeof sessionListQuerySchema>;
export type SessionSettingsInput = z.infer<typeof sessionSettingsSchema>;
