import Link from "next/link"

import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"

export default async function RegisterPage() {
  const locale = await getLocale()
  const t = getDictionary(locale)
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.auth.register.title}</h1>
      <p className="text-muted-foreground">{t.auth.register.description}</p>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.auth.back}
      </Link>
    </main>
  )
}
