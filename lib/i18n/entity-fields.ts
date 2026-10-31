/**
 * Registry de entidades traducibles (change 2026-10-31-i18n, Fase K — D9).
 * Fuente única que gobierna API + UI + seed: tipos, campos base y capacidad.
 *
 * Módulo puro y client-safe: sin imports de servidor (lo consumen los
 * componentes client del panel admin). `Capability` viaja como type-only y la
 * matriz rol→capacidad vive en `lib/auth/role-utils.ts` (sin `role === '…'`).
 */
import type { Capability } from "@/lib/auth/role-utils";

/** Entidades traducibles del skeleton (D9 — los tipos de dominio de cavour no se portan). */
export const ENTITY_TYPES = [
  "page",
  "section",
  "post",
  "product",
  "category",
  "settings",
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export interface EntityFieldSpec {
  /** Campos raíz traducibles (el primer segmento del `field` debe estar aquí). */
  baseFields: string[];
  /** Capacidad exigida por guardAdmin en TODOS los métodos (§2.2). */
  capability: Capability;
}

/** Keys de marketing_settings traducibles (panel, read path y seed comparten esta whitelist). */
export const SETTINGS_TRANSLATABLE_KEYS = ["siteName", "navLinks", "footerLinks"] as const;

export const ENTITY_FIELDS: Record<EntityType, EntityFieldSpec> = {
  page: {
    baseFields: ["title", "seoTitle", "seoDescription"],
    capability: "marketing.content",
  },
  section: {
    baseFields: ["config"],
    capability: "marketing.content",
  },
  post: {
    baseFields: ["title", "excerpt", "content"],
    capability: "marketing.content",
  },
  product: {
    baseFields: ["name", "description"],
    capability: "marketing.content",
  },
  category: {
    baseFields: ["name"],
    capability: "marketing.content",
  },
  settings: {
    // settings es especial: entityId = key; '$' reemplaza el escalar raíz y
    // las rutas (`0.label`) viajan DENTRO del value.
    baseFields: ["$"],
    capability: "marketing.settings",
  },
};

/** Segmentos rechazados en cualquier ruta (anti prototype-pollution, defense in depth). */
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

/** Formato de ruta dot/índice admitido (espejo de fieldPathSchema en Zod). */
const PATH_RE = /^(\$|[A-Za-z0-9_]+(\.[A-Za-z0-9_]+|\[\d+\])*)$/;

/** Rutas admitidas dentro del value de marketing_settings (§2.2). */
const SETTINGS_FIELD_RE = /^(\d+\.label|\$)$/;

export function isEntityType(value: unknown): value is EntityType {
  return typeof value === "string" && (ENTITY_TYPES as readonly string[]).includes(value);
}

/**
 * Capacidad exigida por entityType (§2.2): `settings` → `marketing.settings`
 * (EDITOR no puede esquivar la restricción de nav/siteName); el resto →
 * `marketing.content` (traducir es editar contenido).
 */
export function capabilityForEntity(entityType: EntityType): Capability {
  return ENTITY_FIELDS[entityType].capability;
}

/**
 * Whitlist de fields traducibles por tipo: el regex de Zod no bloquea
 * `__proto__` (segmentos alfanuméricos son válidos para él); aquí el primer
 * segmento debe pertenecer a `baseFields`, así que un segmento no registrado
 * nunca pasa (→ 400 en el endpoint).
 */
export function canTranslateField(entityType: EntityType, field: string): boolean {
  if (!ENTITY_FIELDS[entityType]) return false;
  if (!PATH_RE.test(field)) return false;
  if (entityType === "settings") return SETTINGS_FIELD_RE.test(field);
  if (field === "$") return false; // '$' es exclusivo de settings
  const segments = field.split(/[.[\]]+/).filter(Boolean);
  if (segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment))) return false;
  return ENTITY_FIELDS[entityType].baseFields.includes(segments[0]);
}
