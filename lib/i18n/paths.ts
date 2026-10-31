/**
 * Helpers puros de rutas i18n (change 2026-10-31-i18n, Fase K — D1).
 * Sin imports de servidor → testables en Jest y usables desde proxy.ts,
 * server components y client components por igual.
 *
 * Convención: `es` vive sin prefijo (`/nosotros`), `en` con prefijo `/en/*`.
 * Los slugs son compartidos entre locales.
 */
import { DEFAULT_LOCALE, type Locale } from "./config";

const EN_PREFIX = "/en";

function isExternalHref(path: string): boolean {
  // URLs absolutas con esquema (http:, https:, mailto:) o protocol-relative (//cdn).
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path);
}

/** Locale detectado del primer segmento del path: exactamente `en` → 'en', resto → 'es'. */
export function detectLocale(pathname: string): Locale {
  const [first] = pathname.split("/").filter(Boolean);
  return first === "en" ? "en" : DEFAULT_LOCALE;
}

/** '/en/nosotros' → '/nosotros'; '/en' y '/en/' → '/'; paths sin prefijo intactos. */
export function stripLocalePrefix(path: string): string {
  if (path === EN_PREFIX) return "/";
  if (path.startsWith(`${EN_PREFIX}/`)) return path.slice(EN_PREFIX.length);
  return path;
}

/**
 * Prefija un path con `/en` si locale === 'en' (idempotente: strip primero).
 * Preserva hash (`/#contacto` → `/en#contacto`) y no toca URLs externas.
 */
export function localizePath(path: string, locale: Locale): string {
  if (isExternalHref(path)) return path;
  const hashIndex = path.indexOf("#");
  const base = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : path.slice(hashIndex);
  const stripped = stripLocalePrefix(base);
  if (locale !== "en") return stripped + hash;
  return (stripped === "/" ? EN_PREFIX : `${EN_PREFIX}${stripped}`) + hash;
}

/** Href del OTRO locale para el switcher: '/en/nosotros' (en) → '/nosotros'. */
export function toggleLocaleHref(pathname: string, locale: Locale): string {
  return localizePath(pathname, locale === "en" ? DEFAULT_LOCALE : "en");
}

/**
 * Decisión de rewrite del proxy (technical-design §2.1): `/en/*` → route ES.
 * Devuelve null si el path no está bajo `/en` exacto (el matcher ya no lo
 * debería llamar; defensa para `/en-mexico`, `/enfoo`, etc.).
 */
export function resolveProxyRewrite(
  pathname: string,
  search = "",
): { target: string; locale: Locale } | null {
  if (pathname !== EN_PREFIX && !pathname.startsWith(`${EN_PREFIX}/`)) return null;
  const rest = pathname.slice(EN_PREFIX.length);
  const target = rest === "" || rest === "/" ? "/" : rest;
  // /preview/* nunca se localiza (D8: preview siempre es; sin redirect ni 404).
  const locale =
    target === "/preview" || target.startsWith("/preview/")
      ? DEFAULT_LOCALE
      : "en";
  return { target: target + search, locale };
}
