"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { emailSchema, verifyEmailSchema, passwordSchema } from "@/lib/auth/schemas"
import { authErrorMessage } from "@/components/auth/auth-api-errors"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"

/**
 * Reset de contraseña en 2 pasos (Fase L, D2 — vía alterna a /forgot-password):
 * paso 1 `{email, code}` → POST /verify-reset-code (pre-check de UX, NO consume
 * el código) + CTA resend con cooldown;
 * paso 2 `{email, code, newPassword, confirmPassword}` → POST /reset-password
 * (validación autoritativa del código + consumo único + server setea TEMPORARY
 * + borra sesiones) → push /login con copy "inicia sesión; se te pedirá
 * verificar tu email".
 * Paso 2 usa `passwordSchema` de lib (más estricto que el route min-8 → seguro).
 * Fix Fase 0.1: el código viaja SIEMPRE en el body del paso 2.
 */
export function ResetPasswordForm({ email }: { email: string | null }) {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [step, setStep] = React.useState<1 | 2>(1)
  const [emailValue, setEmailValue] = React.useState(email ?? "")
  const [code, setCode] = React.useState("")
  const [newPassword, setNewPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [cooldown, setCooldown] = React.useState(0)

  React.useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown((c) => c - 1), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  async function handleVerifyCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const parsed = verifyEmailSchema.safeParse({ email: emailValue.trim(), code: code.trim() })
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t.auth.invalidData)
      return
    }
    setPending(true)
    try {
      const res = await fetch("/api/auth/verify-reset-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      })
      if (res.ok) {
        setStep(2)
        return
      }
      const body = await res.json().catch(() => null)
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setPending(false)
    }
  }

  async function handleResend() {
    if (cooldown > 0 || sending) return
    setError(null)
    const parsed = emailSchema.safeParse(emailValue.trim())
    if (!parsed.success) {
      setError(t.auth.verify.invalidEmail)
      return
    }
    setSending(true)
    try {
      const res = await fetch("/api/auth/resend-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: parsed.data }),
      })
      if (res.ok) {
        // Body genérico (D5); solo se dispara el toast.
        toast.success(t.auth.reset.sentToast)
        const retryAfter = Number(res.headers.get("Retry-After"))
        setCooldown(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60)
        return
      }
      // 400/429 → copy genérica vía authErrorMessage (el server ya no
      // distingue existencia del email, D5).
      const body = await res.json().catch(() => null)
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setSending(false)
    }
  }

  async function handleReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (newPassword !== confirmPassword) {
      setError(t.auth.passwordsMismatch)
      return
    }
    const parsed = passwordSchema.safeParse(newPassword)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t.auth.invalidData)
      return
    }
    setPending(true)
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailValue.trim(),
          // Fix Fase 0.1: el route exige y valida el código server-side
          // (consumo único) — sin él, un POST directo tomaba la cuenta.
          code: code.trim(),
          newPassword,
          confirmPassword,
        }),
      })
      if (res.ok) {
        // El server setea TEMPORARY: se avisa que habrá que verificar el email.
        toast.success(t.auth.reset.successToast)
        router.push(localizePath("/login", locale))
        return
      }
      const body = await res.json().catch(() => null)
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setPending(false)
    }
  }

  if (step === 1) {
    return (
      <form className="space-y-4" onSubmit={handleVerifyCode} noValidate>
        <div className="space-y-2">
          <Label htmlFor="reset-email">{t.auth.reset.step1.emailLabel}</Label>
          <Input
            id="reset-email"
            name="email"
            type="email"
            autoComplete="email"
            value={emailValue}
            onChange={(e) => setEmailValue(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="reset-code">{t.auth.reset.step1.codeLabel}</Label>
          <Input
            id="reset-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? t.auth.reset.step1.submitting : t.auth.reset.step1.submit}
        </Button>
        <div className="flex items-center justify-between text-sm">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResend}
            disabled={cooldown > 0 || sending}
          >
            {cooldown > 0
              ? t.auth.reset.cooldown.replace("{seconds}", String(cooldown))
              : t.auth.reset.resend}
          </Button>
          <Link href={localizePath("/login", locale)} className="underline">
            {t.auth.reset.backToLogin}
          </Link>
        </div>
      </form>
    )
  }

  return (
    <form className="space-y-4" onSubmit={handleReset} noValidate>
      <p className="text-sm text-muted-foreground">{t.auth.reset.step2.description}</p>
      <div className="space-y-2">
        <Label htmlFor="reset-new">{t.auth.reset.step2.newPassword}</Label>
        <Input
          id="reset-new"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="reset-confirm">{t.auth.reset.step2.confirmPassword}</Label>
        <Input
          id="reset-confirm"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t.auth.reset.step2.submitting : t.auth.reset.step2.submit}
      </Button>
    </form>
  )
}
