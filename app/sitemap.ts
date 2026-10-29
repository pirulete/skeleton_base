/**
 * Sitemap híbrido (D3): rutas estáticas + contenido publicado desde la caché
 * del CMS. DB caída o sin `DATABASE_URL` en build → degrada a estáticas (R1).
 */
import type { MetadataRoute } from "next";
import {
  getCachedPosts,
  getCachedProducts,
  getCachedPublishedPages,
} from "@/lib/marketing/cache";
import { buildSitemap, getBaseUrl } from "@/lib/marketing/sitemap-builder";

// O2: posts completos — el default de getCachedPosts es limit=20 (se perderían del 21 en adelante).
const SITEMAP_POSTS_LIMIT = 500;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getBaseUrl();
  try {
    const [pages, posts, products] = await Promise.all([
      getCachedPublishedPages(),
      getCachedPosts(SITEMAP_POSTS_LIMIT),
      getCachedProducts(),
    ]);
    return buildSitemap(baseUrl, { pages, posts, products });
  } catch {
    return buildSitemap(baseUrl, { pages: [], posts: [], products: [] });
  }
}
