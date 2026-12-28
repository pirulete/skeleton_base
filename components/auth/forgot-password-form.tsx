"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { forgotPasswordSchema } from "@/lib/auth/schemas"
import { authErrorMessage } from "@/components/auth/auth-api-errors"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"

/**
 * Form de recuperación de contraseña (fix anti-account-takeover Fase 0.1):
 * SOLO solicita el código (`{email}` email-only + strict). La contraseña NO
 * se toca aquí — la mutación vive exclusivamente en `/reset-password`, que
 * exige el código OTP server-side. Éxito → SIEMPRE copy genérico no-fugas
 * (el 200 no distingue email existente) → redirect a
 * `/reset-password?email=…` para ingresar el código (O5).
 */
export function ForgotPasswordForm() {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const form = event.currentTarget

    const parsed = forgotPasswordSchema.safeParse({
      email: new FormData(form).get("email"),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t.auth.invalidData)
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      })
      if (res.ok) {
        // Copy SIEMPRE genérica (anti-enumeración): el server responde 200
        // aunque el email no exista. El email del redirect es el local (O5).
        toast.success(t.auth.forgot.successToast)
        router.push(
          `${localizePath("/reset-password", locale)}?email=${encodeURIComponent(parsed.data.email)}`
        )
        return
      }
      const body = await res.json().catch(() => null)
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <Label htmlFor="forgot-email">{t.auth.forgot.emailLabel}</Label>
        <Input id="forgot-email" name="email" type="email" autoComplete="email" required />
      </div>
      <p className="text-sm text-muted-foreground">{t.auth.forgot.helper}</p>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? t.auth.forgot.submitting : t.auth.forgot.submit}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={localizePath("/reset-password", locale)} className="underline">
          {t.auth.forgot.haveCode} {t.auth.forgot.reset}
        </Link>
      </p>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={localizePath("/", locale)} className="underline">
          {t.auth.back}
        </Link>
      </p>
    </form>
  )
}
