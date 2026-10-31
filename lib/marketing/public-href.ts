/**
 * Helper puro: href público de una página del CMS.
 * - draft → /preview/{id} (ruta protegida por guard 404, Fase I)
 * - published → / (home) | /{slug}
 * `home` vive en RESERVED_SLUGS: /home daría notFound() en /[slug].
 */
export function publicHref(page: { id: string; slug: string; status: "draft" | "published" }): string {
  if (page.status === "draft") return `/preview/${page.id}`;
  return page.slug === "home" ? "/" : `/${page.slug}`;
}
