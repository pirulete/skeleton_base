import Link from "next/link"
import { redirect } from "next/navigation"

import { VerifyEmailForm } from "@/components/auth/verify-email-form"
import { auth } from "@/auth"
import { postLoginPath } from "@/lib/auth/post-login"
import { emailSchema } from "@/lib/auth/schemas"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

/**
 * Página de verificación de email (Fase L, D3). `searchParams` es Promise
 * (Next 16). El email se sanea con `emailSchema` (inválido → form sin
 * precarga). `?new=1` = tras register (OTP NO emitido → estado "sent" con
 * CTA de envío). Sesión no-TEMPORARY → funnel (un TEMPORARY sí debe poder
 * estar aquí: es su destino).
 */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; new?: string }>
}) {
  const session = await auth()
  if (session?.user && session.user.status !== "TEMPORARY") {
    redirect(postLoginPath(session.user))
  }

  const params = await searchParams
  const parsedEmail = emailSchema.safeParse(params.email ?? "")
  const email = parsedEmail.success ? parsedEmail.data : null
  const isNew = params.new === "1"

  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.verify.title}</h1>
      <p className="text-muted-foreground">{t.auth.verify.description}</p>
      <div className="w-full max-w-sm">
        <VerifyEmailForm email={email} isNew={isNew} />
      </div>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
