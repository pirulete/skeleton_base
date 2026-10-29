/**
 * Builder puro del sitemap (AC1/AC2) — sin imports de DB ni caché para que
 * el unit test lo consuma con datos mock. `app/sitemap.ts` y `app/robots.ts`
 * son los thin wrappers de Next MetadataRoute.
 */
import type { MetadataRoute } from "next";
import { isReservedSlug } from "./reserved-slugs";

export const FALLBACK_BASE_URL = "http://localhost:3000";

/** `NEXT_PUBLIC_BASE_URL` sin trailing slash; literal de fallback si falta (AC1). */
export function getBaseUrl(env: string | undefined = process.env.NEXT_PUBLIC_BASE_URL): string {
  const value = env?.trim();
  return value ? value.replace(/\/+$/, "") : FALLBACK_BASE_URL;
}

const STATIC_PATHS = ["/", "/blog", "/shop", "/login", "/register"] as const;

export type SitemapData = {
  pages: { slug: string; updatedAt?: Date }[];
  posts: { slug: string }[];
  products: { slug: string }[];
};

/**
 * Rutas estáticas + `/${slug}` (páginas CMS) + `/blog/${slug}` + `/shop/${slug}`.
 * Excluye slugs reservados defensivamente (la query ya filtra drafts).
 */
export function buildSitemap(baseUrl: string, data: SitemapData): MetadataRoute.Sitemap {
  const urls = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  const add = (path: string, lastModified?: Date) => {
    const url = new URL(path, baseUrl).toString();
    if (urls.has(url)) return;
    urls.add(url);
    entries.push(lastModified ? { url, lastModified } : { url });
  };

  for (const path of STATIC_PATHS) add(path);
  for (const page of data.pages) {
    if (isReservedSlug(page.slug)) continue;
    add(`/${page.slug}`, page.updatedAt);
  }
  for (const post of data.posts) {
    if (isReservedSlug(post.slug)) continue;
    add(`/blog/${post.slug}`);
  }
  for (const product of data.products) {
    if (isReservedSlug(product.slug)) continue;
    add(`/shop/${product.slug}`);
  }

  return entries;
}

/** Directivas de rastreo (AC2): público abierto, back-office y API bloqueados. */
export function buildRobots(baseUrl: string): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api", "/dashboard", "/settings"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
