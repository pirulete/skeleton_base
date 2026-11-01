/**
 * Builder puro del sitemap (AC1/AC2) — sin imports de DB ni caché para que
 * el unit test lo consuma con datos mock. `app/sitemap.ts` y `app/robots.ts`
 * son los thin wrappers de Next MetadataRoute.
 */
import type { MetadataRoute } from "next";
import { isReservedSlug } from "./reserved-slugs";
import { localizePath } from "@/lib/i18n/paths";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";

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
 *
 * i18n (Fase K, §7): `opts.alternates` duplica cada entrada con su variante
 * `/en/*` y ambas declaran `alternates.languages` (x-default → es). Ausente o
 * false → salida idéntica a la pre-i18n (retrocompat).
 */
export function buildSitemap(
  baseUrl: string,
  data: SitemapData,
  opts?: { alternates?: boolean },
): MetadataRoute.Sitemap {
  const dual = opts?.alternates === true;
  const urls = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  const add = (path: string, lastModified?: Date) => {
    const paths = dual ? [path, localizePath(path, "en")] : [path];
    let languages: Record<string, string> | undefined;
    if (dual) {
      const es = new URL(localizePath(path, DEFAULT_LOCALE), baseUrl).toString();
      const en = new URL(localizePath(path, "en"), baseUrl).toString();
      languages = { es, en, "x-default": es };
    }
    for (const entryPath of paths) {
      const url = new URL(entryPath, baseUrl).toString();
      if (urls.has(url)) continue;
      urls.add(url);
      const entry: MetadataRoute.Sitemap[number] = lastModified
        ? { url, lastModified }
        : { url };
      if (languages) entry.alternates = { languages };
      entries.push(entry);
    }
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
      disallow: ["/admin", "/api", "/dashboard", "/settings", "/api-docs"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
