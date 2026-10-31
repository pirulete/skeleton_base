/**
 * Helper puro de i18n (change 2026-10-31-i18n, Fase K): aplica traducciones
 * por campo sobre filas de entidades, con fallback a `es` por hoja.
 * Sin DB, sin Next → 100% unit-testeable.
 *
 * Convención de `field` (technical-design §2.2/§4.1):
 * - fila: ruta dot desde la RAÍZ de la entidad ('title', 'config.hero.title',
 *   'navLinks.0.label'); índice numérico = posición en array.
 * - marketing_settings: `entityId` = key; '$' = reemplaza el escalar raíz;
 *   '0.label' = ruta dentro del value.
 */

export type TranslationRow = {
  entityId: string;
  field: string;
  value: unknown;
};

const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

/** Divide una ruta dot en segmentos seguros; null si es inválida/maliciosa. */
function parsePath(path: string): string[] | null {
  if (path === "") return null;
  const segments = path.split(".");
  for (const segment of segments) {
    if (segment === "" || FORBIDDEN_SEGMENTS.has(segment)) return null;
  }
  return segments;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Setea una ruta dot sobre `target` (clonando ramas en el camino).
 * Anti prototype-pollution: segmentos __proto__/constructor/prototype → no-op.
 * Índices numéricos dentro de arrays crean posiciones con undefined.
 */
export function setByPath(target: unknown, path: string, value: unknown): unknown {
  const segments = parsePath(path);
  if (!segments) return target;

  if (segments.length === 1) {
    const [key] = segments;
    if (FORBIDDEN_SEGMENTS.has(key)) return target;
    if (Array.isArray(target)) {
      const clone = [...target];
      clone[Number(key)] = value;
      return clone;
    }
    if (isRecord(target)) return { ...target, [key]: value };
    return target;
  }

  const [head, ...rest] = segments;
  if (Array.isArray(target)) {
    const index = Number(head);
    if (Number.isNaN(index)) return target;
    const clone = [...target];
    clone[index] = setByPath(clone[index], rest.join("."), value);
    return clone;
  }
  if (isRecord(target)) {
    return { ...target, [head]: setByPath(target[head], rest.join("."), value) };
  }
  return target;
}

/**
 * Aplica traducciones a filas de entidades columnares/con config.
 * Cada fila se clona solo si tiene traducciones; merge por hoja: la hoja
 * traducida se setea y el resto del objeto queda en `es` (fallback garantizado).
 */
export function withTranslations<T extends { id: string }>(
  rows: T[],
  translations: TranslationRow[],
): T[] {
  if (translations.length === 0) return rows;

  const byEntity = new Map<string, TranslationRow[]>();
  for (const t of translations) {
    const list = byEntity.get(t.entityId);
    if (list) list.push(t);
    else byEntity.set(t.entityId, [t]);
  }

  return rows.map((row) => {
    const rowTranslations = byEntity.get(row.id);
    if (!rowTranslations) return row;

    let clone: unknown = { ...row };
    for (const t of rowTranslations) {
      clone = setByPath(clone, t.field, t.value);
    }
    return clone as T;
  });
}

/**
 * Traducciones de marketing_settings: `entityId` es la key; '$' reemplaza el
 * escalar raíz del map; otra ruta se aplica dentro del value de esa key.
 * Claves sin traducción quedan intactas (fallback es). Una key huérfana
 * (no existe en el map) es INERTE: nunca crea claves nuevas.
 */
export function withSettingsTranslations(
  map: Record<string, unknown>,
  translations: TranslationRow[],
): Record<string, unknown> {
  if (translations.length === 0) return map;

  const result: Record<string, unknown> = { ...map };
  for (const t of translations) {
    const key = t.entityId;
    if (!(key in result)) continue; // huérfano → inerte (no crea claves nuevas)
    if (t.field === "$") {
      result[key] = t.value;
      continue;
    }
    result[key] = setByPath(result[key], t.field, t.value);
  }
  return result;
}
