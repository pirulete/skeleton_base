/**
 * Contexto de locale para client components (change 2026-10-31-i18n, Fase K).
 *
 * Por qué context y no props: los client blocks viven tras el registry de
 * BlockRenderer (type `Record<string, Component>`) — threading de props
 * tocaría 10+ archivos. Server components NO leen context: para ellos va la
 * prop `locale` / `getLocale()`.
 *
 * `useLocale()` tiene default defensivo 'es' SIN provider: componentes como
 * contact-form se renderizan standalone en unit tests.
 */
"use client";

import * as React from "react";

import { DEFAULT_LOCALE, type Locale } from "./config";

const LocaleContext = React.createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return React.useContext(LocaleContext);
}
