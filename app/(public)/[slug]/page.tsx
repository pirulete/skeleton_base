import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { getCachedPage } from "@/lib/marketing/cache"
import { isReservedSlug } from "@/lib/marketing/reserved-slugs"
import { SectionBlock } from "@/components/marketing/section-block"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  if (isReservedSlug(slug)) return {}
  const locale = await getLocale()
  // Fallback defensivo (Fase 1.3): DB caída → metadata vacía en vez de 500.
  let data = null
  try {
    data = await getCachedPage(slug, locale)
  } catch (error) {
    console.error(`[public] metadata de /${slug} no disponible (DB caída):`, error)
  }
  if (!data) return {}
  return {
    title: data.page.seoTitle || data.page.title,
    description: data.page.seoDescription ?? undefined,
    alternates: localizedAlternates(`/${slug}`, locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

export default async function DynamicPage({ params }: Params) {
  const { slug } = await params

  if (isReservedSlug(slug)) {
    notFound()
  }

  const locale = await getLocale()
  // Fallback defensivo (Fase 1.3): DB caída → 404 en vez de 500 (mismo
  // comportamiento que "slug inexistente"; el sitio sigue navegable).
  let data = null
  try {
    data = await getCachedPage(slug, locale)
  } catch (error) {
    console.error(`[public] página /${slug} no disponible (DB caída):`, error)
  }
  if (!data) {
    notFound()
  }

  return (
    <div>
      {data.sections.map((section) => (
        <SectionBlock key={section.id} blockType={section.blockType} config={section.config} />
      ))}
    </div>
  )
}
