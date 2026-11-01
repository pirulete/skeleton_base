"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { signIn } from "next-auth/react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { loginSchema } from "@/lib/auth/schemas"
import { postLoginPath } from "@/lib/auth/post-login"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"

/**
 * Form de login (Fase L). `signIn("credentials", {redirect:false})` viaja por
 * `[...nextauth]` → `authorize()` que devuelve null ante cualquier fallo
 * (pass mala, user inexistente, LOCKED) → copy genérica sin diagnosticar (§2).
 * Sin callbackUrl: el destino lo decide `postLoginPath` (funnel único).
 */
export function LoginForm() {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const form = event.currentTarget

    const parsed = loginSchema.safeParse({
      email: new FormData(form).get("email"),
      password: new FormData(form).get("password"),
    })
    if (!parsed.success) {
      setError(t.auth.invalidData)
      return
    }

    setSubmitting(true)
    try {
      const data = await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
      })
      if (data?.error) {
        setError(t.auth.login.invalidCredentials)
        return
      }
      // Login OK: la sesión (status/role) viene de /api/auth/session y el
      // funnel decide el destino (TEMPORARY → verify-email, admin → /admin).
      const session = await fetch("/api/auth/session")
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
      router.push(postLoginPath(session?.user ?? {}))
      router.refresh()
    } catch {
      setError(t.auth.networkError)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <Label htmlFor="login-email">{t.auth.login.emailLabel}</Label>
        <Input id="login-email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="login-password">{t.auth.login.passwordLabel}</Label>
        <Input id="login-password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? t.auth.login.submitting : t.auth.login.submit}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <Link href={localizePath("/forgot-password", locale)} className="underline">
          {t.auth.login.forgotPassword}
        </Link>
        <span className="text-muted-foreground">
          {t.auth.login.noAccount}{" "}
          <Link href={localizePath("/register", locale)} className="underline">
            {t.auth.login.register}
          </Link>
        </span>
      </div>
      <p className="text-center text-sm text-muted-foreground">
        <Link href={localizePath("/", locale)} className="underline">
          {t.auth.back}
        </Link>
      </p>
    </form>
  )
}
