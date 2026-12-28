import Image from "next/image"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { getCachedPosts } from "@/lib/marketing/cache"
import { postContentSchema } from "@/lib/marketing/schemas"
import { buildArticleJsonLd } from "@/lib/marketing/json-ld"
import { getBaseUrl } from "@/lib/marketing/sitemap-builder"
import { JsonLd } from "@/components/marketing/json-ld"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"
import type { Locale } from "@/lib/i18n/config"

export const dynamic = "force-dynamic"
import { Section } from "@/components/ui/section"
import { Badge } from "@/components/ui/badge"
import { PostContent } from "@/components/marketing/post-content"
import { formatDate } from "@/lib/marketing/format"

type Params = { params: Promise<{ slug: string }> }

/** Fallback defensivo (Fase 1.3): DB caída → lista vacía en vez de 500. */
async function safePosts(locale: Locale) {
  try {
    return await getCachedPosts(100, locale)
  } catch (error) {
    console.error("[public] blog (detalle) no disponible (DB caída):", error)
    return []
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const locale = await getLocale()
  const post = (await safePosts(locale)).find((p) => p.slug === slug)
  if (!post) return {}
  return {
    title: post.title,
    description: post.excerpt ?? undefined,
    alternates: localizedAlternates(`/blog/${slug}`, locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

export default async function BlogPostPage({ params }: Params) {
  const { slug } = await params
  const locale = await getLocale()
  const post = (await safePosts(locale)).find((p) => p.slug === slug)

  if (!post) {
    notFound()
  }

  // jsonb de pg → validado con Zod (render defensivo: contenido legacy inválido → vacío)
  const parsedContent = postContentSchema.safeParse(post.content)
  const content = parsedContent.success ? parsedContent.data : []

  return (
    <>
      {/* Fase 2.6: Article JSON-LD (rich result de artículos). */}
      <JsonLd
        data={buildArticleJsonLd({
          title: post.title,
          description: post.excerpt,
          url: `${getBaseUrl()}/blog/${slug}`,
          image: post.coverImage,
          datePublished: post.publishedAt ? new Date(post.publishedAt).toISOString() : null,
        })}
      />
      <Section className="mx-auto max-w-3xl">
      <article className="space-y-6">
        <header className="space-y-3">
          {post.publishedAt && <Badge variant="outline">{formatDate(post.publishedAt)}</Badge>}
          <h1 className="text-3xl font-bold tracking-tight text-balance text-foreground sm:text-4xl">
            {post.title}
          </h1>
          {post.excerpt && <p className="text-lg text-muted-foreground">{post.excerpt}</p>}
        </header>
        {post.coverImage && (
          <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-muted/40">
            <Image
              src={post.coverImage}
              alt=""
              fill
              unoptimized
              sizes="(max-width: 768px) 100vw, 768px"
              className="object-cover"
            />
          </div>
        )}
        <PostContent content={content} />
      </article>
      </Section>
    </>
  )
}
