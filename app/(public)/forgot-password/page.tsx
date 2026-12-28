import Link from "next/link"
import { redirect } from "next/navigation"

import { ForgotPasswordForm } from "@/components/auth/forgot-password-form"
import { auth } from "@/auth"
import { postLoginPath } from "@/lib/auth/post-login"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

/** Página de recuperación de contraseña (fix Fase 0.1 — solo email, pide código). */
export default async function ForgotPasswordPage() {
  const session = await auth()
  if (session?.user) redirect(postLoginPath(session.user))

  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.forgot.title}</h1>
      <p className="text-muted-foreground">{t.auth.forgot.description}</p>
      <div className="w-full max-w-sm">
        <ForgotPasswordForm />
      </div>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
