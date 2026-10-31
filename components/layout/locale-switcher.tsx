/**
 * Switcher de idioma ES|EN (change 2026-10-31-i18n, Fase K).
 * Botones reales (`<a>`, funciona sin JS): ES → path sin prefijo,
 * EN → path con prefijo `/en`. Es lo que hace navegable `/` → `/en` (AC2).
 * Preserva path + search + hash y se OCULTA bajo `/preview` (D8: preview es).
 */
"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import type { Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { localizePath } from "@/lib/i18n/paths";

const subscribeNoop = () => () => {};

/** search + hash viven solo en el cliente: server snapshot vacío, cliente lee window. */
function useLocationSuffix(): string {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => window.location.search + window.location.hash,
    () => "",
  );
}

/**
 * ⚠️ Anclas `<a>` REALES, sin `next/link`: el locale se resuelve en el server
 * por rewrite (proxy.ts) y el árbol de ruta de `/en` (→ `/`) es IDÉNTICO al
 * del actual — Next 16 responde a esa navegación soft un flight vacío y el
 * contenido quedaría en el locale anterior hasta un reload. La navegación de
 * documento completo garantiza `/en` servido con x-locale (AC2). Además
 * funciona sin JS (mismo contrato que antes).
 */
export function LocaleSwitcher({ locale }: { locale: Locale }) {
  const pathname = usePathname() || "/";
  const suffix = useLocationSuffix();

  if (pathname === "/preview" || pathname.startsWith("/preview/")) return null;

  const t = getDictionary(locale);
  const hrefs = {
    es: localizePath(pathname, "es") + suffix,
    en: localizePath(pathname, "en") + suffix,
  };
  const baseClass = "text-xs transition-colors";
  const activeClass = "text-foreground";
  const inactiveClass = "text-muted-foreground hover:text-foreground";

  return (
    <div className="flex items-center gap-1" aria-label={t.common.langLabel}>
      <a
        href={hrefs.es}
        hrefLang="es"
        lang="es"
        aria-current={locale === "es" ? "true" : undefined}
        className={`${baseClass} ${locale === "es" ? activeClass : inactiveClass}`}
      >
        {t.common.langEs}
      </a>
      <a
        href={hrefs.en}
        hrefLang="en"
        lang="en"
        aria-current={locale === "en" ? "true" : undefined}
        className={`${baseClass} ${locale === "en" ? activeClass : inactiveClass}`}
      >
        {t.common.langEn}
      </a>
    </div>
  );
}
