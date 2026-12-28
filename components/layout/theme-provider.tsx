"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"

/**
 * Provider de tema (Fase 4 — dark mode).
 *
 * - `attribute="class"`: next-themes escribe `class="dark|light"` en `<html>`
 *   (la variante `dark` de Tailwind v4 en globals.css es `&:is(.dark *)`).
 * - `defaultTheme="system"` + `enableSystem`: respeta la preferencia del SO
 *   hasta que el usuario elija explícitamente.
 * - `disableTransitionOnChange`: evita parpadeos al cambiar de tema.
 *
 * Se monta en el root layout (requiere `suppressHydrationWarning` en `<html>`:
 * el atributo de clase lo resuelve el cliente y no debe cascar el hydration).
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  )
}
