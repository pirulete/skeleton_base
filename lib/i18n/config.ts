/**
 * Configuración de i18n público (change 2026-10-31-i18n, Fase K — D1).
 * Módulo puro y client-safe: sin imports de servidor (lo consumen proxy.ts,
 * componentes client y server components).
 *
 * Decisiones binding (technical-design §1):
 * - `es` es el locale por defecto y la fuente de verdad (nunca se traduce).
 * - `en` viaja como prefijo `/en/*` reescrito por proxy.ts (header `x-locale`).
 * - Locale solo por URL: sin cookie, sin `accept-language`, sin geo.
 */
export const LOCALES = ["es", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "es";

/** Locales objetivo de traducción (escritura en content_translations). */
export const TARGET_LOCALES = ["en"] as const;

/** Header que setea proxy.ts para comunicar el locale resuelto al render. */
export const X_LOCALE_HEADER = "x-locale";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}
