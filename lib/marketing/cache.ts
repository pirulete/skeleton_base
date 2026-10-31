/**
 * Capa de caché del Marketing CMS.
 *
 * Las queries Drizzle (`lib/db/queries/marketing/*`) son puras y NO cachean;
 * este módulo las envuelve con `unstable_cache` + tags + TTL fallback 300s.
 * Las mutaciones admin revalidan tags on-demand vía `invalidateForEntity`
 * + `revalidateMarketing` (o `POST /api/admin/marketing/revalidate`).
 *
 * i18n (Fase K, technical-design §4): el locale viaja como ARGUMENTO de
 * `unstable_cache` (D2: `headers()` se lee fuera → sin poisoning). Cada
 * entrada localizada se taggea con el tag base (D3: contrato literal de los
 * route handlers admin) + `base:locale` (invalidación dirigida). `es` jamás
 * consulta `content_translations` (D4) y las firmas son retrocompatibles
 * (D5: locale opcional default `'es'` → call-sites intactos).
 *
 * Advertencia: `unstable_cache`/`revalidateTag` son APIs experimentales de
 * Next.js. Si cambian de firma, el fix es local a este archivo.
 */
import { revalidateTag, unstable_cache } from "next/cache";
import {
  getPageBySlug,
  getPublishedPosts,
  getPublishedProducts,
  getSettingsMap,
  listPublishedPages,
} from "@/lib/db/queries/marketing";
import { getTranslationsFor } from "@/lib/db/queries/translations";
import { getGalleryByKey, getGalleryImages } from "@/lib/db/queries/galleries";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/lib/i18n/config";
import { SETTINGS_TRANSLATABLE_KEYS } from "@/lib/i18n/entity-fields";
import {
  withSettingsTranslations,
  withTranslations,
} from "@/lib/i18n/with-translations";
import {
  DEFAULT_NAVIGATION,
  type NavLink,
  type NavigationData,
} from "./types";

export const MARKETING_CACHE_TTL = 300;

/**
 * Tags base (contrato con los route handlers admin existentes: los usan como
 * string literal en `revalidateTag`/`revalidateMarketing` — NO cambiar forma).
 * i18n (Fase K, D3): los tags base son load-bearing; toda entrada localizada
 * los lleva ADEMÁS de su tag por locale.
 */
export const CACHE_TAGS = {
  posts: "posts",
  products: "products",
  settings: "settings",
  navigation: "navigation",
  pagesAll: "pages:all",
  galleriesAll: "galleries:all",
} as const;

/** Tag por locale (invalidación dirigida desde el admin de traducciones). */
export const localeTag = (base: string, locale: Locale) => `${base}:${locale}`;

/** `pages:<slug>` (base, compat admin) o `pages:<slug>:<locale>` (dirigido). */
export const pageTag = (slug: string, locale?: Locale) =>
  locale ? `pages:${slug}:${locale}` : `pages:${slug}`;

export const galleryTag = (key: string) => `galleries:${key}`;

type PageWithSections = NonNullable<Awaited<ReturnType<typeof getPageBySlug>>>;
type TranslationEntity = "page" | "section" | "post" | "product" | "settings";

/**
 * Guard D4 (AC4) en un solo lugar: `es` es la fuente de verdad y JAMÁS
 * consulta `content_translations` (cero overhead en el camino ES actual) y
 * DB caída → devuelve el original (fallback es, nunca 500 público).
 * `read` solo se ejecuta si el locale necesita traducción.
 */
async function localizeWith<T>(locale: Locale, original: T, read: () => Promise<T>): Promise<T> {
  if (locale === DEFAULT_LOCALE) return original;
  try {
    return await read();
  } catch {
    return original;
  }
}

/** Traduce page + sections (fields `title*` y `config.*` vía withTranslations). */
async function localizePageData(
  data: PageWithSections,
  locale: Locale,
): Promise<PageWithSections> {
  return localizeWith(locale, data, async () => {
    const [pageTranslations, sectionTranslations] = await Promise.all([
      getTranslationsFor("page", [data.page.id], locale),
      getTranslationsFor(
        "section",
        data.sections.map((section) => section.id),
        locale,
      ),
    ]);
    const [page] = withTranslations([data.page], pageTranslations);
    return {
      ...data,
      page,
      sections: withTranslations(data.sections, sectionTranslations),
    };
  });
}

/** Traduce filas columnares (posts/productos) por `id`. */
async function localizeRows<T extends { id: string }>(
  rows: T[],
  entityType: Exclude<TranslationEntity, "page" | "section" | "settings">,
  locale: Locale,
): Promise<T[]> {
  if (rows.length === 0) return rows;
  return localizeWith(locale, rows, async () => {
    const translations = await getTranslationsFor(
      entityType,
      rows.map((row) => row.id),
      locale,
    );
    return withTranslations(rows, translations);
  });
}

/** Traduce el mapa de marketing_settings (siteName/navLinks/footerLinks). */
async function localizeSettingsMap(
  settings: Record<string, unknown>,
  locale: Locale,
): Promise<Record<string, unknown>> {
  return localizeWith(locale, settings, async () => {
    const keys = SETTINGS_TRANSLATABLE_KEYS.filter((key) => key in settings);
    const translations = await getTranslationsFor("settings", keys, locale);
    return withSettingsTranslations(settings, translations);
  });
}

/** Página publicada con sus secciones ordenadas. null si no existe o es draft. */
export function getCachedPage(slug: string, locale: Locale = DEFAULT_LOCALE) {
  return unstable_cache(
    async () => {
      const data = await getPageBySlug(slug, { publishedOnly: true });
      return data ? localizePageData(data, locale) : null;
    },
    ["mk-page", slug, locale],
    {
      tags: [pageTag(slug), localeTag(pageTag(slug), locale)],
      revalidate: MARKETING_CACHE_TTL,
    }
  )();
}

/** Posts publicados, ordenados por publishedAt desc. */
export function getCachedPosts(limit = 20, locale: Locale = DEFAULT_LOCALE) {
  return unstable_cache(
    async () => localizeRows(await getPublishedPosts(limit), "post", locale),
    ["mk-posts", String(limit), locale],
    {
      tags: [CACHE_TAGS.posts, localeTag(CACHE_TAGS.posts, locale)],
      revalidate: MARKETING_CACHE_TTL,
    }
  )();
}

/** Productos publicados; opcional filtrar por slug de categoría y locale. */
export function getCachedProducts(
  opts: { categorySlug?: string; locale?: Locale } = {}
) {
  const categorySlug = opts.categorySlug?.trim().toLowerCase() || "";
  const locale = opts.locale ?? DEFAULT_LOCALE;
  return unstable_cache(
    async () =>
      localizeRows(
        await getPublishedProducts({ categorySlug: categorySlug || undefined }),
        "product",
        locale,
      ),
    ["mk-products", categorySlug || "all", locale],
    {
      tags: [CACHE_TAGS.products, localeTag(CACHE_TAGS.products, locale)],
      revalidate: MARKETING_CACHE_TTL,
    }
  )();
}

/** Slugs + updatedAt de páginas publicadas (sitemap). Revalida con `pages:all`. */
export function getCachedPublishedPages() {
  return unstable_cache(
    async () => listPublishedPages(),
    ["mk-pages-all"],
    { tags: [CACHE_TAGS.pagesAll], revalidate: MARKETING_CACHE_TTL }
  )();
}

/** Mapa key → value de marketing_settings (jsonb). */
export function getCachedSettings() {
  return unstable_cache(
    async () => getSettingsMap(),
    ["mk-settings"],
    { tags: [CACHE_TAGS.settings], revalidate: MARKETING_CACHE_TTL }
  )();
}

/** Navegación pública (siteName, logo, navLinks, footerLinks) con defaults vacíos. */
export function getCachedNavigation(
  locale: Locale = DEFAULT_LOCALE
): Promise<NavigationData> {
  return unstable_cache(
    async () => {
      const raw = await getSettingsMap();
      const settings = await localizeSettingsMap(raw, locale);
      return {
        siteName:
          typeof settings.siteName === "string" ? settings.siteName : DEFAULT_NAVIGATION.siteName,
        logo: typeof settings.logo === "string" ? settings.logo : DEFAULT_NAVIGATION.logo,
        navLinks: Array.isArray(settings.navLinks)
          ? (settings.navLinks as NavLink[])
          : DEFAULT_NAVIGATION.navLinks,
        footerLinks: Array.isArray(settings.footerLinks)
          ? (settings.footerLinks as NavLink[])
          : DEFAULT_NAVIGATION.footerLinks,
      };
    },
    ["mk-navigation", locale],
    {
      tags: [CACHE_TAGS.navigation, localeTag(CACHE_TAGS.navigation, locale)],
      revalidate: MARKETING_CACHE_TTL,
    }
  )();
}

/** Galería por key con sus imágenes activas ordenadas. null si no existe. */
export function getCachedGallery(key: string) {
  return unstable_cache(
    async () => {
      const gallery = await getGalleryByKey(key);
      if (!gallery) return null;
      return { ...gallery, images: await getGalleryImages(gallery.id, { activeOnly: true }) };
    },
    ["mk-gallery", key],
    { tags: [galleryTag(key), CACHE_TAGS.galleriesAll], revalidate: MARKETING_CACHE_TTL }
  )();
}

export type MarketingEntity =
  | "page"
  | "post"
  | "product"
  | "category"
  | "settings"
  | "navigation"
  | "gallery";

/**
 * Devuelve los tags a revalidar para una entidad mutada.
 * Usado por los route handlers admin para invalidar caché on-demand.
 *
 * Fase K (D7/§4.2): los tags BASE siguen presentes (compat literal de los
 * handlers que revalidan `posts`/`products`/…) Y se agregan los tags por
 * locale de ambos locales (la mutación admin no sabe el locale de lectura).
 * El array resultante es SIEMPRE superset del array previo.
 */
export function invalidateForEntity(entity: MarketingEntity, slug?: string): string[] {
  const dual = (base: string) => LOCALES.map((locale) => localeTag(base, locale));
  switch (entity) {
    case "page":
      return [pageTag(slug ?? ""), CACHE_TAGS.pagesAll, ...dual(pageTag(slug ?? ""))];
    case "post":
      return [CACHE_TAGS.posts, ...dual(CACHE_TAGS.posts)];
    case "product":
      return [CACHE_TAGS.products, ...dual(CACHE_TAGS.products)];
    case "category":
      return [CACHE_TAGS.products, ...dual(CACHE_TAGS.products)];
    case "settings":
      return [CACHE_TAGS.settings, CACHE_TAGS.navigation, ...dual(CACHE_TAGS.navigation)];
    case "navigation":
      return [CACHE_TAGS.navigation, ...dual(CACHE_TAGS.navigation)];
    case "gallery":
      // Entradas locale-less (D6): tags duales no existirían → sin duales.
      return [galleryTag(slug ?? ""), CACHE_TAGS.galleriesAll];
  }
}

/** Revalida una lista de tags (solo en runtime request, no en build). */
export function revalidateMarketing(tags: string[]) {
  for (const tag of tags) {
    // Next 16 cambió la firma: revalidateTag(tag, profile)
    revalidateTag(tag, { expire: MARKETING_CACHE_TTL });
  }
}

/** Headers de caché para endpoints públicos (coherente con unstable_cache TTL). */
export const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
} as const;
