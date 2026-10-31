import { db } from "@/lib/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { contentTranslations } from "@/lib/db/schema";
import type { NewContentTranslation } from "@/lib/db/schema";

/**
 * Queries de traducciones de contenido (change 2026-10-31-i18n, technical-design §5).
 * Puras y SIN caché: `localizeRows` NO vive aquí (va en lib/marketing/cache.ts
 * en W3 para evitar el ciclo de orden con with-translations — decisión §4.1).
 * Este módulo solo importa schema + tipos (sin lib/i18n).
 */

/** Fila de traducción mínima que consume el read path (merge por hoja en cache.ts). */
export type TranslationFieldValue = {
  entityId: string;
  field: string;
  value: unknown;
};

const SELECTED = {
  entityId: contentTranslations.entityId,
  field: contentTranslations.field,
  value: contentTranslations.value,
};

/**
 * Lee las traducciones de varias entidades de un mismo tipo para un locale.
 * El read path público solo la llama con locale !== 'es' (D4: `es` jamás
 * consulta la tabla) — el filtrado por locale lo hace la query.
 */
export async function getTranslationsFor(
  entityType: string,
  entityIds: string[],
  locale: string,
): Promise<TranslationFieldValue[]> {
  if (entityIds.length === 0) return [];
  return db
    .select(SELECTED)
    .from(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, entityType),
        inArray(contentTranslations.entityId, entityIds),
        eq(contentTranslations.locale, locale),
      ),
    );
}

/**
 * Upsert idempotente por la clave UNIQUE 4 (entity_type, entity_id, field, locale).
 * Re-ejecutar no duplica filas: el conflicto actualiza value + updated_at.
 * `value: sql`excluded.value`` toma el valor POR FILA del INSERT (nunca rows[0].value:
 * en multi-row el `set` de Drizzle es estático y pisaría todos los values).
 */
export async function upsertTranslations(
  rows: NewContentTranslation[],
): Promise<NewContentTranslation[]> {
  if (rows.length === 0) return [];
  return db
    .insert(contentTranslations)
    .values(rows)
    .onConflictDoUpdate({
      target: [
        contentTranslations.entityType,
        contentTranslations.entityId,
        contentTranslations.field,
        contentTranslations.locale,
      ],
      set: { value: sql`excluded.value`, updatedAt: new Date() },
    })
    .returning();
}

/** Borra una traducción concreta (revertir a es). Retorna true si borró 1 fila. */
export async function deleteTranslation(
  entityType: string,
  entityId: string,
  field: string,
  locale: string,
): Promise<boolean> {
  const deleted = await db
    .delete(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, entityType),
        eq(contentTranslations.entityId, entityId),
        eq(contentTranslations.field, field),
        eq(contentTranslations.locale, locale),
      ),
    )
    .returning({ id: contentTranslations.id });
  return deleted.length > 0;
}

/** Todas las traducciones de una entidad (panel admin: detalle por fila). */
export async function listTranslationsForEntity(
  entityType: string,
  entityId: string,
  locale: string,
): Promise<TranslationFieldValue[]> {
  return db
    .select(SELECTED)
    .from(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, entityType),
        eq(contentTranslations.entityId, entityId),
        eq(contentTranslations.locale, locale),
      ),
    );
}
