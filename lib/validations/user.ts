import { z } from "zod";
import { emailSchema } from "@/lib/auth/schemas";

/**
 * Schemas del back-office de usuarios (Fase M §4).
 * La fuente de verdad de la MATRIZ rol→capacidad sigue siendo
 * `lib/auth/role-utils.ts`; aquí solo se valida el INPUT del admin.
 * Sin `phone` (out-of-scope por spec) ni `failedAttempts` (interno de auth).
 */
export const ROLES = ["USER", "EDITOR", "ADMIN", "SUPER_ADMIN"] as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Formato uuid v4-ish para params de ruta (Fase M §2.3): un id malformado
 * responde 404 (el lookup no filtra formato) — sin esto Drizzle/PG LANZA
 * `invalid input syntax for type uuid` → 500.
 */
export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export const adminCreateUserSchema = z.object({
  email: emailSchema,
  firstName: z.string().min(1, "El nombre es requerido"),
  lastName: z.string().min(1, "El apellido es requerido"),
  role: z.enum(ROLES).default("USER"),
});

export const userRoleSchema = z.object({
  role: z.enum(ROLES),
});

/** Sin TEMPORARY: el rol del admin no re-verifica emails (D3/§2.5). */
export const userStatusSchema = z.object({
  status: z.enum(["ACTIVE", "LOCKED"]),
});

export const userListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().min(1).max(200).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(["TEMPORARY", "ACTIVE", "LOCKED"]).optional(),
});

export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type UserRoleInput = z.infer<typeof userRoleSchema>;
export type UserStatusInput = z.infer<typeof userStatusSchema>;
export type UserListQueryInput = z.infer<typeof userListQuerySchema>;
