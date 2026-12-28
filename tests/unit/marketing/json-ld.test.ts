/**
 * Unit — JSON-LD (fix Fase 2.6): builders puros + escape anti `</script>`.
 * @jest-environment node
 */
import {
  buildArticleJsonLd,
  buildProductJsonLd,
  buildWebSiteJsonLd,
  escapeJsonLd,
} from "@/lib/marketing/json-ld";

describe("escapeJsonLd", () => {
  it("escapa `<` para que un `</script>` contenido no rompa el tag", () => {
    const out = escapeJsonLd({ name: "</script><img src=x onerror=alert(1)>" });
    // JSON.stringify solo escapa `<` (el `>` suelto es inocuo): con el `<`
    // convertido en la secuencia `</script>` deja de existir en el HTML.
    expect(out).not.toContain("</script>");
    expect(out).toContain("\\u003c/script>");
    // El JSON sigue siendo parseable.
    expect(JSON.parse(out)).toEqual({
      name: "</script><img src=x onerror=alert(1)>",
    });
  });

  it("produce JSON válido con @context", () => {
    const parsed = JSON.parse(escapeJsonLd(buildWebSiteJsonLd({ name: "Site", url: "https://x.dev" })));
    expect(parsed["@context"]).toBe("https://schema.org");
  });
});

describe("buildWebSiteJsonLd", () => {
  it("emite WebSite con name, url e inLanguage opcional", () => {
    expect(buildWebSiteJsonLd({ name: "Skeleton", url: "https://x.dev", inLanguage: "es" })).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Skeleton",
      url: "https://x.dev",
      inLanguage: "es",
    });
  });

  it("omite inLanguage si no se pasa", () => {
    expect(buildWebSiteJsonLd({ name: "S", url: "https://x.dev" })).not.toHaveProperty("inLanguage");
  });
});

describe("buildArticleJsonLd", () => {
  const base = {
    title: "Post de prueba",
    url: "https://x.dev/blog/hola",
  };

  it("emite Article con headline y mainEntityOfPage", () => {
    const out = buildArticleJsonLd(base);
    expect(out["@type"]).toBe("Article");
    expect(out.headline).toBe("Post de prueba");
    expect(out.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": "https://x.dev/blog/hola" });
  });

  it("campos opcionales solo si existen (description/image/date/publisher)", () => {
    const minimal = buildArticleJsonLd(base);
    expect(minimal).not.toHaveProperty("description");
    expect(minimal).not.toHaveProperty("image");
    expect(minimal).not.toHaveProperty("datePublished");
    expect(minimal).not.toHaveProperty("publisher");

    const full = buildArticleJsonLd({
      ...base,
      description: "Resumen",
      image: "https://x.dev/cover.jpg",
      datePublished: "2026-12-26T00:00:00.000Z",
      siteName: "Skeleton",
    });
    expect(full.description).toBe("Resumen");
    expect(full.image).toEqual(["https://x.dev/cover.jpg"]);
    expect(full.datePublished).toBe("2026-12-26T00:00:00.000Z");
    expect(full.publisher).toEqual({ "@type": "Organization", name: "Skeleton" });
  });
});

describe("buildProductJsonLd", () => {
  const base = { name: "Zapatillas", url: "https://x.dev/shop/zapas" };

  it("emite Product con name y url", () => {
    const out = buildProductJsonLd(base);
    expect(out["@type"]).toBe("Product");
    expect(out.name).toBe("Zapatillas");
    expect(out.url).toBe("https://x.dev/shop/zapas");
  });

  it("NO emite offers sin currency (el skeleton no tiene moneda configurada)", () => {
    const out = buildProductJsonLd({ ...base, price: "1999.00" });
    expect(out).not.toHaveProperty("offers");
  });

  it("emite offers completos solo con price + currency", () => {
    const out = buildProductJsonLd({ ...base, price: "1999.00", currency: "USD" });
    expect(out.offers).toEqual({
      "@type": "Offer",
      price: "1999.00",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
    });
  });

  it("price vacío no genera offers ni con currency", () => {
    const out = buildProductJsonLd({ ...base, price: "", currency: "USD" });
    expect(out).not.toHaveProperty("offers");
  });
});
