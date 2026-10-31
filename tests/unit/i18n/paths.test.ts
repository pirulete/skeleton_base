/**
 * Unit: helpers puros de rutas i18n (Fase K — AC2/AC7).
 */
import {
  detectLocale,
  localizePath,
  stripLocalePrefix,
  toggleLocaleHref,
} from "@/lib/i18n/paths";

describe("detectLocale", () => {
  it("detecta 'en' solo con el primer segmento exacto", () => {
    expect(detectLocale("/en")).toBe("en");
    expect(detectLocale("/en/nosotros")).toBe("en");
  });

  it("todo lo demás es 'es'", () => {
    expect(detectLocale("/")).toBe("es");
    expect(detectLocale("/nosotros")).toBe("es");
    expect(detectLocale("/en-mexico")).toBe("es");
    expect(detectLocale("/enfoo")).toBe("es");
    expect(detectLocale("/api/en")).toBe("es");
  });
});

describe("stripLocalePrefix", () => {
  it("quita el prefijo /en", () => {
    expect(stripLocalePrefix("/en")).toBe("/");
    expect(stripLocalePrefix("/en/")).toBe("/");
    expect(stripLocalePrefix("/en/nosotros")).toBe("/nosotros");
  });

  it("paths sin prefijo quedan intactos", () => {
    expect(stripLocalePrefix("/")).toBe("/");
    expect(stripLocalePrefix("/nosotros")).toBe("/nosotros");
    expect(stripLocalePrefix("/en-mexico")).toBe("/en-mexico");
  });
});

describe("localizePath", () => {
  it("prefija /en cuando locale es 'en'", () => {
    expect(localizePath("/", "en")).toBe("/en");
    expect(localizePath("/nosotros", "en")).toBe("/en/nosotros");
  });

  it("es devuelve el path sin prefijo (idempotente)", () => {
    expect(localizePath("/", "es")).toBe("/");
    expect(localizePath("/nosotros", "es")).toBe("/nosotros");
    expect(localizePath("/en/nosotros", "es")).toBe("/nosotros");
  });

  it("preserva el hash", () => {
    expect(localizePath("/#contacto", "en")).toBe("/en#contacto");
    expect(localizePath("/en/nosotros#equipo", "es")).toBe("/nosotros#equipo");
    expect(localizePath("/#contacto", "es")).toBe("/#contacto");
  });

  it("no toca URLs externas", () => {
    expect(localizePath("https://example.com/blog", "en")).toBe(
      "https://example.com/blog",
    );
    expect(localizePath("mailto:hola@example.com", "en")).toBe(
      "mailto:hola@example.com",
    );
    expect(localizePath("//cdn.example.com/x.js", "en")).toBe(
      "//cdn.example.com/x.js",
    );
  });
});

describe("toggleLocaleHref", () => {
  it("alterna al otro locale conservando el path", () => {
    expect(toggleLocaleHref("/nosotros", "es")).toBe("/en/nosotros");
    expect(toggleLocaleHref("/en/nosotros", "en")).toBe("/nosotros");
    expect(toggleLocaleHref("/", "es")).toBe("/en");
    expect(toggleLocaleHref("/en", "en")).toBe("/");
  });
});
