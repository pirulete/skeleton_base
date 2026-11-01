import Link from "next/link"
import { redirect } from "next/navigation"

import { LoginForm } from "@/components/auth/login-form"
import { auth } from "@/auth"
import { postLoginPath } from "@/lib/auth/post-login"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

export default async function LoginPage() {
  const session = await auth()
  if (session?.user) redirect(postLoginPath(session.user))

  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.login.title}</h1>
      <p className="text-muted-foreground">{t.auth.login.description}</p>
      <div className="w-full max-w-sm">
        <LoginForm />
      </div>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
