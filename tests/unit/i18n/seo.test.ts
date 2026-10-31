/**
 * Unit: SEO localizado (Fase K — AC3): canonical + hreflang + ogLocale.
 */
import { localizedAlternates, ogLocale } from "@/lib/i18n/seo";

describe("localizedAlternates", () => {
  it("home: canonical según locale, x-default → es", () => {
    expect(localizedAlternates("/", "es")).toEqual({
      canonical: "/",
      languages: { "x-default": "/", es: "/", en: "/en" },
    });
    expect(localizedAlternates("/", "en")).toEqual({
      canonical: "/en",
      languages: { "x-default": "/", es: "/", en: "/en" },
    });
  });

  it("ruta interna: prefija /en en la variante en", () => {
    expect(localizedAlternates("/nosotros", "es")).toEqual({
      canonical: "/nosotros",
      languages: { "x-default": "/nosotros", es: "/nosotros", en: "/en/nosotros" },
    });
    expect(localizedAlternates("/nosotros", "en")).toEqual({
      canonical: "/en/nosotros",
      languages: { "x-default": "/nosotros", es: "/nosotros", en: "/en/nosotros" },
    });
  });

  it("acepta rutas sin slash inicial", () => {
    expect(localizedAlternates("blog", "es").canonical).toBe("/blog");
  });
});

describe("ogLocale", () => {
  it("es_LA para es y en_US para en", () => {
    expect(ogLocale("es")).toBe("es_LA");
    expect(ogLocale("en")).toBe("en_US");
  });
});
