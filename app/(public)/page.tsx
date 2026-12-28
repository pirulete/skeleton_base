import Link from "next/link"
import type { Metadata } from "next"

import { getCachedPage } from "@/lib/marketing/cache"
import { SectionBlock } from "@/components/marketing/section-block"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"
import { localizePath } from "@/lib/i18n/paths"
import type { Locale } from "@/lib/i18n/config"
import type { Dictionary } from "@/lib/i18n/dictionaries"

export const dynamic = "force-dynamic"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  return {
    alternates: localizedAlternates("/", locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

/**
 * Home data-driven: renderiza la página publicada con slug "home" desde la DB.
 * Si no existe → fallback al hero estático (retrocompatibilidad).
 */
export default async function HomePage() {
  const locale = await getLocale()
  const t = getDictionary(locale)
  // Fallback defensivo (Fase 1.3): DB caída → hero estático en vez de 500.
  let data = null
  try {
    data = await getCachedPage("home", locale)
  } catch (error) {
    console.error("[public] home no disponible (DB caída):", error)
  }

  if (!data) {
    return <StaticFallback t={t} locale={locale} />
  }

  return (
    <div>
      {data.sections.map((section) => (
        <SectionBlock key={section.id} blockType={section.blockType} config={section.config} />
      ))}
    </div>
  )
}

function StaticFallback({ t, locale }: { t: Dictionary; locale: Locale }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-bold">{t.home.fallbackTitle}</h1>
      <p className="max-w-md text-muted-foreground">{t.home.fallbackDescription}</p>
      <div className="flex gap-4">
        <Link
          href={localizePath("/login", locale)}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          {t.home.login}
        </Link>
        <Link
          href={localizePath("/register", locale)}
          className="rounded-md border border-border px-4 py-2 text-sm font-medium"
        >
          {t.home.register}
        </Link>
      </div>
    </main>
  )
}
