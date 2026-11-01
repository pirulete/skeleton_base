import Link from "next/link"
import { redirect } from "next/navigation"

import { ChangePasswordForm } from "@/components/auth/change-password-form"
import { auth } from "@/auth"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

/**
 * Página de cambio de password (Fase M, D10 — vive en (public) para el
 * chrome público igual que /login y /verify-email). Sin sesión → /login;
 * LOCKED → /login (defensivo: authorize ya lo bloquea, pero la cookie vieja
 * podría llegar). TEMPORARY sin claim → su flujo es /verify-email → redirect.
 * ACTIVE también puede estar aquí (cambio voluntario).
 */
export default async function ChangePasswordPage() {
  const session = await auth()
  if (!session?.user) redirect("/login")
  if (session.user.status === "LOCKED") redirect("/login")
  if (session.user.status === "TEMPORARY" && session.user.mustChange !== true) {
    redirect(`/verify-email?email=${encodeURIComponent(session.user.email ?? "")}`)
  }

  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.changePassword.title}</h1>
      <p className="text-muted-foreground">{t.auth.changePassword.description}</p>
      <div className="w-full max-w-sm">
        <ChangePasswordForm />
      </div>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
