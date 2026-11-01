"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { changePasswordSchema } from "@/lib/validations/password"
import { postLoginPath } from "@/lib/auth/post-login"
import { authErrorMessage } from "@/components/auth/auth-api-errors"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"

/**
 * Form de cambio de password (Fase M, §5): 3 campos (patrón
 * forgot-password-form). El campo currentPassword muestra helper text
 * "contraseña temporal del administrador" (riesgo §9: el usuario TEMPORARY
 * necesita saber qué poner). Éxito → claim stale resuelto con una sesión
 * fresca: `router.replace(postLoginPath(session.user))` fuerza la
 * resolución del callback `session` (D2: TEMPORARY → ACTIVE).
 */
export function ChangePasswordForm() {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const form = event.currentTarget

    const parsed = changePasswordSchema.safeParse({
      currentPassword: new FormData(form).get("currentPassword"),
      newPassword: new FormData(form).get("newPassword"),
      confirmPassword: new FormData(form).get("confirmPassword"),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t.auth.invalidData)
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/user/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      })
      if (res.ok) {
        toast.success(t.auth.changePassword.successToast)
        // Claim stale (§9): pedir la sesión fresca ANTES de decidir el
        // destino — el callback `session` ya refresca status desde DB.
        const session = await fetch("/api/auth/session")
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
        router.replace(postLoginPath(session?.user ?? {}))
        router.refresh()
        return
      }
      const body = await res.json().catch(() => null)
      // 400 PASSWORD_INCORRECT: copy localizada (el código crudo no es user-facing).
      if (res.status === 400 && body?.error === "PASSWORD_INCORRECT") {
        setError(t.auth.changePassword.incorrectCurrent)
        return
      }
      setError(authErrorMessage(res.status, body, t.auth))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <Label htmlFor="cp-current">{t.auth.changePassword.currentPassword}</Label>
        <Input
          id="cp-current"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
        />
        <p className="text-xs text-muted-foreground">{t.auth.changePassword.currentHelper}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="cp-new">{t.auth.changePassword.newPassword}</Label>
        <Input id="cp-new" name="newPassword" type="password" autoComplete="new-password" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cp-confirm">{t.auth.changePassword.confirmPassword}</Label>
        <Input
          id="cp-confirm"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? t.auth.changePassword.submitting : t.auth.changePassword.submit}
      </Button>
    </form>
  )
}
