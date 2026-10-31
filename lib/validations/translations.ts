/**
 * Schemas Zod del contrato de traducciones (change 2026-10-31-i18n, §2.2).
 * Fuente de verdad del contrato API (contract first).
 */
import { z } from "zod";
import { ENTITY_TYPES, type EntityType } from "@/lib/i18n/entity-fields";
import { TARGET_LOCALES } from "@/lib/i18n/config";

export const entityTypeSchema = z.enum(ENTITY_TYPES);
export type TranslationEntityType = z.infer<typeof entityTypeSchema> & EntityType;

/** uuid de la entidad O marketing_settings.key (varchar) → text, 1..200. */
export const entityIdSchema = z.string().min(1).max(200);

/** Solo locales objetivo de traducción; `es` (fuente) se rechaza con 400. */
export const localeSchema = z.enum(TARGET_LOCALES);

/**
 * Ruta dot desde la raíz de la entidad: 'title', 'config.hero.title',
 * 'navLinks.0.label', '$' (raíz escalar de settings).
 */
export const fieldPathSchema = z
  .string()
  .max(300)
  .regex(/^(\$|[A-Za-z0-9_]+(\.[A-Za-z0-9_]+|\[\d+\])*)$/, "Ruta de campo inválida");

export const translationRowSchema = z.object({
  field: fieldPathSchema,
  value: z.unknown(),
});

/** PUT upsert bulk: 1..100 filas de UNA entidad en un solo evento de auditoría. */
export const upsertBodySchema = z.object({
  entityType: entityTypeSchema,
  entityId: entityIdSchema,
  locale: localeSchema,
  rows: z.array(translationRowSchema).min(1).max(100),
});

export const rowQuerySchema = z.object({
  entityType: entityTypeSchema,
  entityId: entityIdSchema,
  field: fieldPathSchema,
  locale: localeSchema,
});

export const detailQuerySchema = z.object({
  entityType: entityTypeSchema,
  entityId: entityIdSchema,
  locale: localeSchema.optional().default("en"),
});

export const entitiesQuerySchema = z.object({
  entityType: entityTypeSchema,
});

export type UpsertBody = z.infer<typeof upsertBodySchema>;
export type DetailQuery = z.infer<typeof detailQuerySchema>;
export type RowQuery = z.infer<typeof rowQuerySchema>;
