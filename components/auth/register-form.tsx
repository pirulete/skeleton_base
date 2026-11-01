"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { registerSchema } from "@/lib/auth/schemas"
import { authErrorMessage } from "@/components/auth/auth-api-errors"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"

/**
 * Form de registro (Fase L). Usa `registerSchema` de lib (client más estricto
 * que el route: min 8 + complejidad + names 2-50 — O4, seguro). El route crea
 * TEMPORARY sin emitir OTP (D3) → redirect a `/verify-email?…&new=1` donde el
 * usuario dispara el resend. 429 consume Retry-After (header + body — O1).
 */
export function RegisterForm() {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const form = event.currentTarget

    const parsed = registerSchema.safeParse({
      email: new FormData(form).get("email"),
      firstName: new FormData(form).get("firstName"),
      lastName: new FormData(form).get("lastName"),
      password: new FormData(form).get("password"),
      confirmPassword: new FormData(form).get("confirmPassword"),
    })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t.auth.invalidData)
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: parsed.data.email,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          password: parsed.data.password,
        }),
      })
      if (res.status === 201) {
        toast.success(t.auth.register.successToast)
        router.push(
          `${localizePath("/verify-email", locale)}?email=${encodeURIComponent(parsed.data.email)}&new=1`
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
        <Label htmlFor="register-email">{t.auth.register.emailLabel}</Label>
        <Input id="register-email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="register-first">{t.auth.register.firstName}</Label>
          <Input id="register-first" name="firstName" autoComplete="given-name" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="register-last">{t.auth.register.lastName}</Label>
          <Input id="register-last" name="lastName" autoComplete="family-name" required />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="register-password">{t.auth.register.password}</Label>
        <Input id="register-password" name="password" type="password" autoComplete="new-password" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="register-confirm">{t.auth.register.confirmPassword}</Label>
        <Input id="register-confirm" name="confirmPassword" type="password" autoComplete="new-password" required />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? t.auth.register.submitting : t.auth.register.submit}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {t.auth.register.haveAccount}{" "}
        <Link href={localizePath("/login", locale)} className="underline">
          {t.auth.register.login}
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
