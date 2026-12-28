import { escapeJsonLd, type JsonLdObject } from "@/lib/marketing/json-ld"

/**
 * Inyector de JSON-LD en páginas server (fix Fase 2.6).
 * El `<script>` va en el body del RSC; `escapeJsonLd` impide que un `</script>`
 * contenido en los datos rompa el tag.
 */
export function JsonLd({ data }: { data: JsonLdObject }) {
  return (
    <script
      type="application/ld+json"
      data-testid="json-ld"
      dangerouslySetInnerHTML={{ __html: escapeJsonLd(data) }}
    />
  )
}
