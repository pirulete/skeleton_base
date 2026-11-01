"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { emailSchema, verifyEmailSchema } from "@/lib/auth/schemas"
import { authErrorMessage } from "@/components/auth/auth-api-errors"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { useLocale } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"

/**
 * Form de verificación de email (Fase L, D3). Props `{email, isNew}`:
 * - `?new=1` (tras register, que NO emite OTP) → estado `sent` con CTA
 *   "enviar código" (sin auto-dispatch: el usuario ve el estado y decide).
 * - Sin `?new=1` (tras forgot-password, que SÍ emite OTP) → modo código+resend.
 * Cooldown de resend = estado + `useEffect` interval (sin hook nuevo, O-focus).
 * resend-code en dev devuelve `code` en el body → la UI consume SOLO
 * `data.message` (O3) — nunca renderiza `data.code`.
 */
export function VerifyEmailForm({ email, isNew }: { email: string | null; isNew: boolean }) {
  const locale = useLocale()
  const t = getDictionary(locale)
  const router = useRouter()
  const [emailValue, setEmailValue] = React.useState(email ?? "")
  const [code, setCode] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [verifying, setVerifying] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const [sent, setSent] = React.useState(!isNew)
  const [cooldown, setCooldown] = React.useState(0)

  React.useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown((c) => c - 1), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  async function handleVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const parsed = verifyEmailSchema.safeParse({ email: emailValue.trim(), code: code.trim() })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      setError(issue?.path[0] === "email" ? t.auth.verify.invalidEmail : (issue?.message ?? t.auth.invalidData))
      return
    }
    setVerifying(true)
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      })
      if (res.ok) {
        toast.success(t.auth.verify.successToast)
        router.push(localizePath("/login", locale))
        return
      }
      const body = await res.json().catch(() => null)
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setVerifying(false)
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
        // Solo data.message (O3): el body de dev trae `code` y jamás se renderiza.
        await res.json().catch(() => null)
        toast.success(t.auth.verify.sentToast)
        setSent(true)
        const retryAfter = Number(res.headers.get("Retry-After"))
        setCooldown(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60)
        return
      }
      const body = await res.json().catch(() => null)
      if (res.status === 404) {
        // El server ya filtró; la UI no diagnostica (§2).
        setError(t.auth.generic)
        return
      }
      setError(authErrorMessage(res.status, body, t.auth, res.headers.get("Retry-After")))
    } catch {
      setError(t.auth.networkError)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      {isNew && !sent && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
          {t.auth.verify.newCodeHint}
        </div>
      )}
      <form className="space-y-4" onSubmit={handleVerify} noValidate>
        <div className="space-y-2">
          <Label htmlFor="verify-email-input">{t.auth.verify.emailLabel}</Label>
          <Input
            id="verify-email-input"
            name="email"
            type="email"
            autoComplete="email"
            value={emailValue}
            onChange={(e) => setEmailValue(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="verify-code">{t.auth.verify.codeLabel}</Label>
          <Input
            id="verify-code"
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
        <Button type="submit" className="w-full" disabled={verifying}>
          {verifying ? t.auth.verify.verifying : t.auth.verify.verify}
        </Button>
      </form>
      <div className="flex items-center justify-between text-sm">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleResend}
          disabled={cooldown > 0 || sending}
        >
          {cooldown > 0
            ? t.auth.verify.cooldown.replace("{seconds}", String(cooldown))
            : isNew && !sent
              ? t.auth.verify.newCodeCta
              : t.auth.verify.resend}
        </Button>
        <Link href={localizePath("/login", locale)} className="underline">
          {t.auth.verify.login}
        </Link>
      </div>
    </div>
  )
}
