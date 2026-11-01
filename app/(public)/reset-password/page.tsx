import Link from "next/link"
import { redirect } from "next/navigation"

import { ResetPasswordForm } from "@/components/auth/reset-password-form"
import { auth } from "@/auth"
import { postLoginPath } from "@/lib/auth/post-login"
import { emailSchema } from "@/lib/auth/schemas"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

/**
 * Reset de contraseña en 2 pasos (Fase L, D2). El email llega por `?email=`
 * (saneado con `emailSchema`; inválido → form sin precarga y el paso 1 lo pide).
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>
}) {
  const session = await auth()
  if (session?.user) redirect(postLoginPath(session.user))

  const params = await searchParams
  const parsedEmail = emailSchema.safeParse(params.email ?? "")
  const email = parsedEmail.success ? parsedEmail.data : null

  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.reset.title}</h1>
      <p className="text-muted-foreground">{t.auth.reset.step1.description}</p>
      <div className="w-full max-w-sm">
        <ResetPasswordForm email={email} />
      </div>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
