/**
 * Dictionaries i18n hand-rolled (change 2026-10-31-i18n, Fase K — §3).
 * Carga estática síncrona (server y client): sin `import()` dinámico — los
 * dicts son objetos pequeños (~2-3 KB/locale) que solo cambian en deploy.
 */
import { DEFAULT_LOCALE, type Locale } from "../config";
import { en } from "./en";
import { es } from "./es";

export const dictionaries = { es, en } as const;

export type Dictionary = typeof es;

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
}

export { es, en };
