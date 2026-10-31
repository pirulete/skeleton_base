import Link from "next/link"

import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizePath } from "@/lib/i18n/paths"
import { getLocaleSafe } from "@/lib/i18n/server"

/**
 * 404 localizado del sitio público (Fase K — R7: no existía).
 * `getLocaleSafe` porque notFound() puede dispararse sin request activa
 * (build / edge-cases) y headers() lanzaría.
 */
export default async function PublicNotFound() {
  const locale = await getLocaleSafe()
  const t = getDictionary(locale)

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-bold">{t.notFound.title}</h1>
      <p className="max-w-md text-muted-foreground">{t.notFound.description}</p>
      <Link href={localizePath("/", locale)} className="text-sm underline">
        {t.notFound.back}
      </Link>
    </main>
  )
}
