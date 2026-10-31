/**
 * SEO localizado (change 2026-10-31-i18n, Fase K — §7): hreflang + canonical.
 * `path` SIEMPRE unprefixed ('/', '/nosotros'); el prefijo '/en' se agrega
 * aquí. x-default → es (locale por defecto sin prefijo).
 */
import type { Metadata } from "next";

import { DEFAULT_LOCALE, type Locale } from "./config";
import { localizePath } from "./paths";

type Alternates = NonNullable<Metadata["alternates"]>;

/** hreflang/canonical por locale; la convención `/en` vive en `localizePath`. */
export function localizedAlternates(path: string, locale: Locale): Alternates {
  const base = path.startsWith("/") ? path : `/${path}`;
  const es = localizePath(base, DEFAULT_LOCALE);
  const en = localizePath(base, "en");
  return {
    canonical: locale === DEFAULT_LOCALE ? es : en,
    languages: {
      "x-default": es,
      es,
      en,
    },
  };
}

/** openGraph:locale por locale (es_LA | en_US). */
export function ogLocale(locale: Locale): string {
  return locale === "en" ? "en_US" : "es_LA";
}
