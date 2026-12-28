import Link from "next/link"
import type { Metadata } from "next"

import { getCachedProducts } from "@/lib/marketing/cache"
import { Section, SectionHeader } from "@/components/ui/section"

export const dynamic = "force-dynamic"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/marketing/block-states"
import { formatPrice } from "@/lib/marketing/format"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"
import { localizePath } from "@/lib/i18n/paths"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const t = getDictionary(locale)
  return {
    title: t.meta.shop.title,
    description: t.meta.shop.description,
    alternates: localizedAlternates("/shop", locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

export default async function ShopPage() {
  const locale = await getLocale()
  const t = getDictionary(locale)
  // Fallback defensivo (Fase 1.3): DB caída → empty state en vez de 500.
  let products: Awaited<ReturnType<typeof getCachedProducts>> = []
  try {
    products = await getCachedProducts({ locale })
  } catch (error) {
    console.error("[public] shop no disponible (DB caída):", error)
  }

  return (
    <Section>
      <SectionHeader
        title={t.states.shopPage.title}
        subtitle={t.states.shopPage.subtitle}
        centered
      />
      {products.length === 0 ? (
        <EmptyState title={t.states.shopPage.emptyTitle} hint={t.states.shopPage.emptyHint} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product) => (
            <Card key={product.id} className="gap-3">
              <CardHeader className="gap-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{product.name}</CardTitle>
                  {product.categoryName && <Badge variant="secondary">{product.categoryName}</Badge>}
                </div>
                <p className="text-xl font-bold text-foreground">{formatPrice(product.price)}</p>
              </CardHeader>
              <CardContent>
                {product.description && <CardDescription>{product.description}</CardDescription>}
              </CardContent>
              <CardFooter>
                <Button asChild variant="outline" size="sm" className="w-full">
                  <Link href={localizePath(`/shop/${product.slug}`, locale)}>{t.states.shopPage.detail}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </Section>
  )
}
