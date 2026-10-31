/**
 * Unit — schemas Zod de galerías (§4 del technical-design).
 * @jest-environment node
 */
import {
  GALLERY_KEY_REGEX,
  GALLERY_MAX_IMAGES,
  MAX_MEDIA_BYTES,
  MEDIA_MIME_ALLOWLIST,
  galleryCreateSchema,
  galleryImageUpdateSchema,
  galleryImageUrlSchema,
  galleryListQuerySchema,
  galleryUpdateSchema,
} from "@/lib/validations/galleries";

describe("GALLERY_KEY_REGEX (slug)", () => {
  it.each(["mi-galeria", "fotos-2026", "a", "g1-g2-g3"])("acepta %s", (key) => {
    expect(GALLERY_KEY_REGEX.test(key)).toBe(true);
  });

  it.each(["", "-inicio", "final-", "doble--guion", "Con_Mayusculas", "con espacio", "con/paso"])(
    "rechaza %s",
    (key) => {
      expect(GALLERY_KEY_REGEX.test(key)).toBe(false);
    }
  );
});

describe("galleryCreateSchema", () => {
  it("valida config mínima y trimea", () => {
    const result = galleryCreateSchema.parse({ key: "  mis-fotos  ", name: "  Mis fotos " });
    expect(result.key).toBe("mis-fotos");
    expect(result.name).toBe("Mis fotos");
    expect(result.description).toBeUndefined();
  });

  it("acepta description null", () => {
    expect(galleryCreateSchema.safeParse({ key: "k", name: "N", description: null }).success).toBe(true);
  });

  it.each([
    { reason: "key no slug", data: { key: "NO-SLUG", name: "N" } },
    { reason: "key vacía", data: { key: "", name: "N" } },
    { reason: "name vacío", data: { key: "k", name: "" } },
    { reason: "key >100", data: { key: "k".repeat(101), name: "N" } },
    { reason: "name >200", data: { key: "k", name: "N".repeat(201) } },
    { reason: "description >2000", data: { key: "k", name: "N", description: "x".repeat(2001) } },
  ])("rechaza %# — $reason", ({ data }) => {
    expect(galleryCreateSchema.safeParse(data).success).toBe(false);
  });
});

describe("galleryUpdateSchema (≥1 campo, key inmutable)", () => {
  it("rechaza objeto vacío", () => {
    expect(galleryUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("acepta solo name", () => {
    expect(galleryUpdateSchema.safeParse({ name: "Otro" }).success).toBe(true);
  });

  it("acepta solo description (null)", () => {
    expect(galleryUpdateSchema.safeParse({ description: null }).success).toBe(true);
  });

  it("la key no es campo editable (se ignora/falla)", () => {
    expect(galleryUpdateSchema.safeParse({ key: "nueva-key" }).success).toBe(false);
  });
});

describe("galleryListQuerySchema", () => {
  it("aplica defaults limit=50 offset=0", () => {
    expect(galleryListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it("coercea strings de query", () => {
    expect(galleryListQuerySchema.parse({ limit: "10", offset: "20", search: " hola " })).toEqual({
      limit: 10,
      offset: 20,
      search: "hola",
    });
  });

  it("rechaza limit fuera de 1..100 y offset negativo", () => {
    expect(galleryListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(galleryListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(galleryListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });
});

describe("galleryImageUpdateSchema (≥1 campo)", () => {
  it("rechaza objeto vacío", () => {
    expect(galleryImageUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("acepta cada campo individual", () => {
    expect(galleryImageUpdateSchema.safeParse({ alt: "Descripción" }).success).toBe(true);
    expect(galleryImageUpdateSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(galleryImageUpdateSchema.safeParse({ sortOrder: 3 }).success).toBe(true);
  });

  it("valida límites: alt ≤300, sortOrder ≥0", () => {
    expect(galleryImageUpdateSchema.safeParse({ alt: "x".repeat(301) }).success).toBe(false);
    expect(galleryImageUpdateSchema.safeParse({ sortOrder: -1 }).success).toBe(false);
    expect(galleryImageUpdateSchema.safeParse({ sortOrder: 1.5 }).success).toBe(false);
  });
});

describe("galleryImageUrlSchema (host allowlist — D4)", () => {
  it.each([
    "https://blob.vercel-storage.com/galleries/a.png",
    "https://foo.public.blob.vercel-storage.com/galleries/a.png",
  ])("acepta %s", (url) => {
    expect(galleryImageUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    "http://blob.vercel-storage.com/a.png", // solo https
    "https://evil.com/a.png", // host ajeno
    "https://vercel-storage.com/a.png", // sin subdominio
    "https://notvercel-storage.com/a.png", // sufijo engañoso
    "javascript:alert(1)", // esquema inseguro
    "ftp://blob.vercel-storage.com/a.png",
    "no-es-url",
  ])("rechaza %s", (url) => {
    expect(galleryImageUrlSchema.safeParse(url).success).toBe(false);
  });

  it("rechaza URLs >500 chars", () => {
    const url = `https://blob.vercel-storage.com/${"a".repeat(500)}.png`;
    expect(galleryImageUrlSchema.safeParse(url).success).toBe(false);
  });
});

describe("límites compartidos con media (re-exports)", () => {
  it("GALLERY_MAX_IMAGES = 20", () => {
    expect(GALLERY_MAX_IMAGES).toBe(20);
  });

  it("MAX_MEDIA_BYTES = 4 MB y allowlist sin SVG", () => {
    expect(MAX_MEDIA_BYTES).toBe(4 * 1024 * 1024);
    expect(MEDIA_MIME_ALLOWLIST).not.toContain("image/svg+xml");
    expect(MEDIA_MIME_ALLOWLIST).toContain("image/png");
  });
});
