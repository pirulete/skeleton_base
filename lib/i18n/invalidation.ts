/**
 * Invalidación de caché dirigida por traducciones (change 2026-10-31-i18n,
 * Fase K — D7/§5.1). `tagsForTranslation` devuelve los tags POR LOCALE de la
 * entidad mutada: el admin de traducciones solo cambia la lectura del locale
 * objetivo — el camino ES nunca consulta la tabla, así que no necesita
 * revalidación. Adaptado a las 6 entidades del skeleton (D9): sin entity
 * types de dominio ni `domain-cache` (no existen aquí).
 */
import { getPageById, getSectionById } from "@/lib/db/queries/marketing";
import { CACHE_TAGS, localeTag, pageTag } from "@/lib/marketing/cache";
import type { Locale } from "@/lib/i18n/config";
import type { EntityType } from "@/lib/i18n/entity-fields";

/**
 * Tags a revalidar tras mutar traducciones de una entidad para un locale.
 * page/section resuelven slug (section → pageId → slug); settings →
 * navigation; post → posts; product|category → products.
 * Entidad inexistente/no resoluble → [] (nada que invalidar).
 */
export async function tagsForTranslation(
  entityType: EntityType,
  entityId: string,
  locale: Locale,
): Promise<string[]> {
  switch (entityType) {
    case "page": {
      const page = await getPageById(entityId);
      return page ? [pageTag(page.slug, locale)] : [];
    }
    case "section": {
      const section = await getSectionById(entityId);
      if (!section) return [];
      const page = await getPageById(section.pageId);
      return page ? [pageTag(page.slug, locale)] : [];
    }
    case "settings":
      return [localeTag(CACHE_TAGS.navigation, locale)];
    case "post":
      return [localeTag(CACHE_TAGS.posts, locale)];
    case "product":
    case "category":
      return [localeTag(CACHE_TAGS.products, locale)];
  }
}
