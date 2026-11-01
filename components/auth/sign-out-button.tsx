"use client"

import * as React from "react"
import { signOut } from "next-auth/react"
import { LogOut } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"

/**
 * Botón de cierre de sesión (Fase L, D4 — 2 pasos, sin lógica de decisión):
 * 1. `POST /api/auth/logout` (best-effort) — la route borra la sesión DB por
 *    sessionToken + audit; NECESITA la cookie JWT viva, por eso va primero.
 * 2. `signOut({redirectTo:"/"})` — limpia cookies y redirige.
 * El fallo del POST no bloquea el cierre de cookie (`.catch(()=>undefined)`).
 */
export function SignOutButton({ className }: { className?: string }) {
  const locale = useLocale()
  const t = getDictionary(locale)
  const [loggingOut, setLoggingOut] = React.useState(false)

  async function handleLogout() {
    setLoggingOut(true)
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined)
    await signOut({ redirectTo: "/" })
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleLogout}
      disabled={loggingOut}
      className={cn("gap-1.5 text-muted-foreground", className)}
    >
      <LogOut className="h-4 w-4" aria-hidden />
      {loggingOut ? t.auth.signOut.pending : t.auth.signOut.label}
    </Button>
  )
}
