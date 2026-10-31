/**
 * Resolución server-side del locale (change 2026-10-31-i18n, Fase K).
 * Solo servidor: lee el header `x-locale` que setea proxy.ts.
 *
 * Regla de oro (technical-design D2): `headers()` se lee FUERA de las
 * funciones cacheadas; el locale se pasa como argumento a `unstable_cache`.
 */
import { headers } from "next/headers";

import {
  DEFAULT_LOCALE,
  isLocale,
  X_LOCALE_HEADER,
  type Locale,
} from "./config";

/** Locale de la request actual; default 'es' si no hay header o es inválido. */
export async function getLocale(): Promise<Locale> {
  const raw = (await headers()).get(X_LOCALE_HEADER);
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}

/**
 * Variante tolerante para contextos sin request activa (build, not-found en
 * edge-cases): devuelve DEFAULT_LOCALE en vez de lanzar.
 */
export async function getLocaleSafe(): Promise<Locale> {
  try {
    return await getLocale();
  } catch {
    return DEFAULT_LOCALE;
  }
}
