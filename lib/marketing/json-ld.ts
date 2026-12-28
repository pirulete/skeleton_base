/**
 * Builders JSON-LD (schema.org) para el sitio público — fix Fase 2.6.
 *
 * Puros y testeables: solo arman objetos; el render vive en
 * `components/marketing/json-ld.tsx`. Solo se emiten tipos genéricos
 * derivables de datos existentes (WebSite, Article, Product) — los tipos de
 * dominio (LocalBusiness, FAQPage…) los aporta cada clon.
 */

export type JsonLdObject = Record<string, unknown>;

const CONTEXT = "https://schema.org";

/**
 * Serializa con `<` escapado (`<`): sin esto, un contenido con
 * `</script>` rompería el tag y permitiría inyección de markup.
 */
export function escapeJsonLd(data: JsonLdObject): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Sitio: name + url canónica (se emite en el layout público). */
export function buildWebSiteJsonLd(input: {
  name: string;
  url: string;
  inLanguage?: string;
}): JsonLdObject {
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    name: input.name,
    url: input.url,
    ...(input.inLanguage ? { inLanguage: input.inLanguage } : {}),
  };
}

/** Post del blog → Article (rich result de artículos). */
export function buildArticleJsonLd(input: {
  title: string;
  description?: string | null;
  url: string;
  image?: string | null;
  datePublished?: string | null;
  siteName?: string;
}): JsonLdObject {
  return {
    "@context": CONTEXT,
    "@type": "Article",
    headline: input.title,
    ...(input.description ? { description: input.description } : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    ...(input.image ? { image: [input.image] } : {}),
    ...(input.datePublished ? { datePublished: input.datePublished } : {}),
    ...(input.siteName
      ? { publisher: { "@type": "Organization", name: input.siteName } }
      : {}),
  };
}

/**
 * Producto de la tienda → Product.
 *
 * `offers` SOLO se emite si hay `price` + `currency`: el skeleton no tiene
 * noción de moneda (formatPrice hardcodea `$`) y inventar `priceCurrency`
 * produciría datos incorrectos para cualquier clon que no use USD.
 */
export function buildProductJsonLd(input: {
  name: string;
  description?: string | null;
  url: string;
  image?: string | null;
  price?: string | number | null;
  currency?: string | null;
}): JsonLdObject {
  const hasOffer = input.price != null && input.price !== "" && Boolean(input.currency);
  return {
    "@context": CONTEXT,
    "@type": "Product",
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.image ? { image: input.image } : {}),
    url: input.url,
    ...(hasOffer
      ? {
          offers: {
            "@type": "Offer",
            price: String(input.price),
            priceCurrency: input.currency,
            availability: "https://schema.org/InStock",
          },
        }
      : {}),
  };
}
