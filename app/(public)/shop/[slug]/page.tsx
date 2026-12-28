import Image from "next/image"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { getCachedProducts } from "@/lib/marketing/cache"
import { Section } from "@/components/ui/section"
import { buildProductJsonLd } from "@/lib/marketing/json-ld"
import { getBaseUrl } from "@/lib/marketing/sitemap-builder"
import { JsonLd } from "@/components/marketing/json-ld"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"
import type { Locale } from "@/lib/i18n/config"

export const dynamic = "force-dynamic"
import { Badge } from "@/components/ui/badge"
import { formatPrice } from "@/lib/marketing/format"

type Params = { params: Promise<{ slug: string }> }

/** Fallback defensivo (Fase 1.3): DB caída → lista vacía en vez de 500. */
async function safeProducts(locale: Locale) {
  try {
    return await getCachedProducts({ locale })
  } catch (error) {
    console.error("[public] shop (detalle) no disponible (DB caída):", error)
    return []
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const locale = await getLocale()
  const product = (await safeProducts(locale)).find((p) => p.slug === slug)
  if (!product) return {}
  return {
    title: product.name,
    description: product.description ?? undefined,
    alternates: localizedAlternates(`/shop/${slug}`, locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

export default async function ShopProductPage({ params }: Params) {
  const { slug } = await params
  const locale = await getLocale()
  const t = getDictionary(locale)
  const product = (await safeProducts(locale)).find((p) => p.slug === slug)

  if (!product) {
    notFound()
  }

  const images = Array.isArray(product.images) ? (product.images as string[]) : []
  const coverImage = images[0] ?? null
  // JSON-LD: la imagen debe ser absoluta (acepta rutas relativas del CMS).
  // Defensivo: una URL malformada del CMS no debe 500ar la página.
  let absoluteImage: string | null = null
  if (coverImage) {
    try {
      absoluteImage = new URL(coverImage, getBaseUrl()).toString()
    } catch {
      absoluteImage = null
    }
  }

  return (
    <>
      {/* Fase 2.6: Product JSON-LD (sin offers: el skeleton no tiene moneda
          configurada — ver buildProductJsonLd). */}
      <JsonLd
        data={buildProductJsonLd({
          name: product.name,
          description: product.description,
          url: `${getBaseUrl()}/shop/${slug}`,
          image: absoluteImage,
          price: product.price,
        })}
      />
      <Section>
      <div className="mx-auto grid max-w-5xl gap-8 lg:grid-cols-2">
        {coverImage ? (
          <div className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted/40">
            <Image
              src={coverImage}
              alt=""
              fill
              unoptimized
              sizes="(max-width: 1024px) 100vw, 512px"
              className="object-cover"
            />
          </div>
        ) : (
          <div className="flex aspect-square items-center justify-center rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
            {t.states.shopPage.noImage}
          </div>
        )}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-foreground">{product.name}</h1>
            {product.categoryName && <Badge variant="secondary">{product.categoryName}</Badge>}
          </div>
          <p className="text-3xl font-bold text-foreground">{formatPrice(product.price)}</p>
          {product.description && (
            <p className="text-muted-foreground">{product.description}</p>
          )}
        </div>
      </div>
      </Section>
    </>
  )
}
