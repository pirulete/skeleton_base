/**
 * Seed i18n EN — GENÉRICO (change 2026-10-31-i18n, Fase K, ola W6).
 *
 * Recorre las 6 entity types traducibles del skeleton (D9: page, section,
 * post, product, category, settings) vía `listEntities` + `getSourceFields`
 * (source-resolver, la MISMA fuente que usa el panel admin) y escribe filas
 * de `content_translations` (locale='en') con valores neutros marcados
 * `[EN] <fuente ES>`: entradas de ejemplo que dejan el pipeline completo
 * listo para que un humano las reescriba desde /admin/translations.
 *
 * CERO copy real en el archivo (a diferencia del seed de cavour): no hay
 * textos de marketing hardcodeados — el valor EN se deriva de la fuente ES,
 * por eso cualquier contenido (demo, real, futuro) queda sembrado.
 *
 * ⚠️ COPY PENDIENTE DE REVISIÓN HUMANA ANTES DE PROD: los valores `[EN]` son
 * marcadores visibles, no traducciones — la aprobación humana es paso de
 * aceptación del rollout (technical-design §16 equivalente / spec Fase K).
 *
 * Reglas (helper puro `buildRows`, testeado en tests/unit/i18n/seed-i18n-en.test.ts):
 * - field validado con `canTranslateField` → falla fuerte si no es traducible
 * - fuente no-string / ausente → se omite (fallback es)
 * - EN idéntico a ES (noop) → se omite (ruido que bloquearía el fallback)
 * - campos que YA tienen fila EN existente → NO se pisan (revisiones humanas)
 * - `es` NUNCA se escribe (TARGET_LOCALES = ['en'])
 *
 * Idempotente por la UNIQUE 4 (entity_type, entity_id, field, locale): el
 * upsert nunca duplica filas; el skip de existentes además preserva lo ya
 * revisado. Script manual/ops: NO se engancha a build ni hooks.
 *
 * Uso: pnpm run seed:i18n   (DATABASE_URL activa)
 */
import "dotenv/config";

import { ENTITY_TYPES, canTranslateField, type EntityType } from "@/lib/i18n/entity-fields";

/** Locale destino de escritura (los marcadores viajan solo en 'en'). */
const LOCALE_EN = "en";

/** Marcador visible de copy sin revisar. */
export const EN_MARKER = "[EN]";

/** Valor EN neutro: marcador + fuente ES (nunca copy propio del script). */
export function markerValue(source: string): string {
  return `${EN_MARKER} ${source}`;
}

export interface BuildResult {
  rows: Array<{
    entityType: EntityType;
    entityId: string;
    field: string;
    locale: string;
    value: string;
  }>;
  /** Campo con EN idéntico a ES: sin fila. */
  noop: number;
  /** Campo sin fuente string (ausente/null/no-string): sin fila. */
  missing: number;
}

/**
 * Construye rows planos `field → valor EN` para una entidad: valida cada field
 * con el registry, omite no-ops y fuentes no-string, y falla fuerte si el
 * field no es traducible. Puro: sin DB (unit tests lo ejercitan entero).
 */
export function buildRows(
  entityType: EntityType,
  entityId: string,
  enCopy: Record<string, string>,
  source: Record<string, string>,
): BuildResult {
  const rows: BuildResult["rows"] = [];
  let noop = 0;
  let missing = 0;

  for (const [field, enValue] of Object.entries(enCopy)) {
    if (!canTranslateField(entityType, field)) {
      throw new Error(`[seed-i18n-en] field no traducible: ${entityType}.${field}`);
    }
    const sourceValue = source[field];
    if (typeof sourceValue !== "string") {
      missing += 1;
      continue;
    }
    if (sourceValue === enValue) {
      noop += 1;
      continue;
    }
    rows.push({ entityType, entityId, field, locale: LOCALE_EN, value: enValue });
  }

  return { rows, noop, missing };
}

export interface GroupStat {
  group: string;
  written: number;
  noop: number;
  missing: number;
}

/**
 * Ejecuta el seed completo contra la DB y reporta conteos por entity type.
 * Dynamic imports: el módulo se importa en unit tests sin crear Pool.
 */
export async function seed(): Promise<{ stats: GroupStat[]; total: number }> {
  const { getSourceFields, listEntities } = await import("@/lib/i18n/source-resolver");
  const { listTranslationsForEntity, upsertTranslations } = await import(
    "@/lib/db/queries/translations"
  );

  console.log("🌱 Seed i18n EN (change 2026-10-31-i18n, Fase K, W6)…");
  console.log(`   ⚠️  COPY CON MARCADOR ${EN_MARKER} PENDIENTE DE REVISIÓN HUMANA ANTES DE PROD`);

  const stats: GroupStat[] = [];
  const allRows: BuildResult["rows"] = [];

  for (const entityType of ENTITY_TYPES) {
    const stat: GroupStat = { group: entityType, written: 0, noop: 0, missing: 0 };

    for (const entity of await listEntities(entityType)) {
      const fields = await getSourceFields(entityType, entity.id);
      if (!fields || fields.length === 0) continue;

      const source: Record<string, string> = {};
      for (const f of fields) source[f.field] = f.value;

      // No pisar campos que ya tienen fila EN (revisión humana existente).
      const existing = new Set(
        (await listTranslationsForEntity(entityType, entity.id, LOCALE_EN)).map((t) => t.field),
      );

      const enCopy: Record<string, string> = {};
      for (const f of fields) {
        if (!existing.has(f.field)) enCopy[f.field] = markerValue(f.value);
      }

      const result = buildRows(entityType, entity.id, enCopy, source);
      stat.written += result.rows.length;
      stat.noop += result.noop;
      stat.missing += result.missing;
      allRows.push(...result.rows);
    }

    stats.push(stat);
  }

  if (allRows.length > 0) await upsertTranslations(allRows);

  for (const stat of stats) {
    console.log(
      `✅ ${stat.group.padEnd(10)} marcadores=${String(stat.written).padStart(4)}  noop=${String(stat.noop).padStart(3)}  sin-fuente=${stat.missing}`,
    );
  }
  console.log(`📊 Total: ${allRows.length} filas → upsert en '${LOCALE_EN}' (re-ejecutar no duplica)`);
  console.log(`🌱 Seed completado. ⚠️ Revisar/editar marcadores ${EN_MARKER} en /admin/translations`);

  return { stats, total: allRows.length };
}

// Ejecutar solo cuando se invoca como CLI (no al importar en unit tests).
const invokedAsScript = process.argv[1]?.includes("seed-i18n-en");
if (invokedAsScript) {
  seed()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("❌ Seed falló:", error);
      process.exit(1);
    });
}
