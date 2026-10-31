/**
 * Source-resolver del panel de traducciones (change 2026-10-31-i18n, Fase K — §3).
 * Server-only: resuelve (a) las entidades de un tipo para el picker y (b) los
 * campos ES aplanados de una entidad (source de edición), reutilizando las
 * queries existentes por tipo (sin imports de db directos).
 */
import {
  getCategoryById,
  getPageById,
  getPostById,
  getProductById,
  getSectionById,
  getSettingsMap,
  listCategories,
  listPages,
  listPosts,
  listProducts,
  listSectionsByPage,
} from "@/lib/db/queries/marketing";
import {
  ENTITY_FIELDS,
  SETTINGS_TRANSLATABLE_KEYS,
  type EntityType,
} from "@/lib/i18n/entity-fields";

export interface EntityOption {
  id: string;
  label: string;
}

export interface SourceField {
  field: string;
  value: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Aplana leaves string de un valor arbitrario en rutas dot con `prefix`.
 * Arrays → índice (`paragraphs.1`); objeto → clave; escalar no-string → skip.
 */
function flattenLeaves(
  value: unknown,
  prefix: string,
  out: SourceField[],
  depth = 0,
): void {
  if (depth > 8) return; // safety: configs arbitrarias no deben recursar sin límite
  if (typeof value === "string") {
    if (prefix) out.push({ field: prefix, value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      flattenLeaves(item, `${prefix}.${index}`, out, depth + 1),
    );
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      flattenLeaves(item, prefix ? `${prefix}.${key}` : key, out, depth + 1);
    }
  }
}

/** Aplana los campos base (columnas/arrays) de una fila genérica. */
function flattenRowFields(
  row: Record<string, unknown>,
  baseFields: readonly string[],
  out: SourceField[],
): void {
  for (const field of baseFields) {
    flattenLeaves(row[field], field, out);
  }
}

/** Fuente ES de marketing_settings: '$' para escalares, `${i}.label` para arrays de links. */
function settingsSourceFields(value: unknown): SourceField[] {
  if (typeof value === "string") return [{ field: "$", value }];
  if (Array.isArray(value)) {
    const out: SourceField[] = [];
    value.forEach((item, index) => {
      const label = (item as { label?: unknown } | null)?.label;
      if (typeof label === "string") out.push({ field: `${index}.label`, value: label });
    });
    return out;
  }
  return [];
}

/**
 * Campos ES aplanados de una entidad (GET detalle del panel).
 * null → la entidad no existe o no es traducible (GET → 404, PUT → 400).
 */
export async function getSourceFields(
  entityType: EntityType,
  entityId: string,
): Promise<SourceField[] | null> {
  // entityId es uuid salvo settings (key): un id malformado no debe llegar a
  // la query (PG lanzaría "invalid input syntax for uuid").
  if (entityType !== "settings" && !UUID_RE.test(entityId)) return null;
  const out: SourceField[] = [];
  const baseFields = ENTITY_FIELDS[entityType].baseFields;

  if (entityType === "settings") {
    if (!(SETTINGS_TRANSLATABLE_KEYS as readonly string[]).includes(entityId)) return null;
    const map = await getSettingsMap();
    if (!(entityId in map)) return null;
    return settingsSourceFields(map[entityId]);
  }

  const row =
    entityType === "page"
      ? await getPageById(entityId)
      : entityType === "section"
        ? await getSectionById(entityId)
        : entityType === "post"
          ? await getPostById(entityId)
          : entityType === "product"
            ? await getProductById(entityId)
            : await getCategoryById(entityId);
  if (!row) return null;

  if (entityType === "section") {
    flattenLeaves((row as { config?: unknown }).config, baseFields[0], out);
    return out;
  }
  flattenRowFields(row as unknown as Record<string, unknown>, baseFields, out);
  return out;
}

/** Entidades de un tipo para el picker `{id, label}` (§2.2 GET /entities). */
export async function listEntities(entityType: EntityType): Promise<EntityOption[]> {
  switch (entityType) {
    case "page":
      return (await listPages()).map((row) => ({ id: row.id, label: row.title }));
    case "section": {
      // Sin query de "todas las secciones" en el skeleton → pagina y concatena
      // (admin picker, pocos headers; orden = páginas por createdAt desc).
      const out: EntityOption[] = [];
      for (const page of await listPages()) {
        for (const section of await listSectionsByPage(page.id)) {
          out.push({ id: section.id, label: `${page.title} · ${section.blockType}` });
        }
      }
      return out;
    }
    case "post":
      return (await listPosts()).map((row) => ({ id: row.id, label: row.title }));
    case "product":
      return (await listProducts()).map((row) => ({ id: row.id, label: row.name }));
    case "category":
      return (await listCategories()).map((row) => ({ id: row.id, label: row.name }));
    case "settings": {
      const map = await getSettingsMap();
      return SETTINGS_TRANSLATABLE_KEYS.filter((key) => key in map).map((key) => ({
        id: key,
        label: key,
      }));
    }
  }
}
