import Link from "next/link"
import type { Metadata } from "next"

import { getCachedPosts } from "@/lib/marketing/cache"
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
import { formatDate } from "@/lib/marketing/format"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo"
import { getLocale } from "@/lib/i18n/server"
import { localizePath } from "@/lib/i18n/paths"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const t = getDictionary(locale)
  return {
    title: t.meta.blog.title,
    description: t.meta.blog.description,
    alternates: localizedAlternates("/blog", locale),
    openGraph: { locale: ogLocale(locale) },
  }
}

export default async function BlogPage() {
  const locale = await getLocale()
  const t = getDictionary(locale)
  // Fallback defensivo (Fase 1.3): DB caída → empty state en vez de 500.
  let posts: Awaited<ReturnType<typeof getCachedPosts>> = []
  try {
    posts = await getCachedPosts(20, locale)
  } catch (error) {
    console.error("[public] blog no disponible (DB caída):", error)
  }

  return (
    <Section>
      <SectionHeader
        title={t.states.blogPage.title}
        subtitle={t.states.blogPage.subtitle}
        centered
      />
      {posts.length === 0 ? (
        <EmptyState
          title={t.states.blogPage.emptyTitle}
          hint={t.states.blogPage.emptyHint}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {posts.map((post) => (
            <Card key={post.id} className="gap-3">
              <CardHeader className="gap-1">
                {post.publishedAt && (
                  <Badge variant="outline" className="w-fit">
                    {formatDate(post.publishedAt)}
                  </Badge>
                )}
                <CardTitle className="text-lg">{post.title}</CardTitle>
              </CardHeader>
              <CardContent>
                {post.excerpt && <CardDescription>{post.excerpt}</CardDescription>}
              </CardContent>
              <CardFooter>
                <Button asChild variant="link" size="sm" className="px-0">
                  <Link href={localizePath(`/blog/${post.slug}`, locale)}>{t.states.blogPage.readMore}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </Section>
  )
}
