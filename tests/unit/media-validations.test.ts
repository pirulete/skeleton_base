/**
 * Unit tests de validaciones de media (allowlist MIME, límites, query).
 * @jest-environment node
 */
import {
  MAX_MEDIA_BYTES,
  MEDIA_MIME_ALLOWLIST,
  mediaListQuerySchema,
  mediaUploadSchema,
} from "@/lib/validations/media";

describe("MEDIA_MIME_ALLOWLIST", () => {
  it("incluye solo formatos raster seguros", () => {
    expect([...MEDIA_MIME_ALLOWLIST]).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
      "image/gif",
    ]);
  });

  it("rechaza SVG (XSS) y cualquier MIME fuera de allowlist", () => {
    for (const bad of ["image/svg+xml", "application/pdf", "text/html", "", "image/jpg"]) {
      const result = mediaUploadSchema.safeParse({
        filename: "x.png",
        contentType: bad,
        sizeBytes: 100,
      });
      expect(result.success).toBe(false);
    }
  });
});

describe("mediaUploadSchema — sizeBytes (boundary 4 MB)", () => {
  const base = { filename: "foto.png", contentType: "image/png" };

  it("acepta el máximo exacto (4_194_304)", () => {
    const result = mediaUploadSchema.safeParse({ ...base, sizeBytes: MAX_MEDIA_BYTES });
    expect(result.success).toBe(true);
  });

  it("rechaza 4_194_305 (4 MB + 1)", () => {
    const result = mediaUploadSchema.safeParse({ ...base, sizeBytes: MAX_MEDIA_BYTES + 1 });
    expect(result.success).toBe(false);
  });

  it("rechaza sizeBytes no positivo o no entero", () => {
    expect(mediaUploadSchema.safeParse({ ...base, sizeBytes: 0 }).success).toBe(false);
    expect(mediaUploadSchema.safeParse({ ...base, sizeBytes: -1 }).success).toBe(false);
    expect(mediaUploadSchema.safeParse({ ...base, sizeBytes: 10.5 }).success).toBe(false);
  });
});

describe("mediaUploadSchema — filename", () => {
  it("rechaza vacío y >255 (path traversal / overflow)", () => {
    expect(
      mediaUploadSchema.safeParse({ filename: "", contentType: "image/png", sizeBytes: 1 }).success
    ).toBe(false);
    expect(
      mediaUploadSchema.safeParse({
        filename: "a".repeat(256),
        contentType: "image/png",
        sizeBytes: 1,
      }).success
    ).toBe(false);
  });

  it("acepta 255 y trimea espacios", () => {
    const ok = mediaUploadSchema.safeParse({
      filename: `  ${"a".repeat(255)}  `,
      contentType: "image/jpeg",
      sizeBytes: 1,
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.filename.length).toBe(255);
  });
});

describe("mediaListQuerySchema", () => {
  it("aplica defaults y coerce de strings (query params)", () => {
    const parsed = mediaListQuerySchema.parse({});
    expect(parsed).toEqual({ limit: 50, offset: 0 });

    const coerced = mediaListQuerySchema.parse({ limit: "25", offset: "10", search: " logo " });
    expect(coerced).toEqual({ limit: 25, offset: 10, search: "logo" });
  });

  it("clamp: limit 0 / 101 / offset -1 → error", () => {
    expect(mediaListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(mediaListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(mediaListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });

  it("search >100 rechazado (O8: límite 100 del design)", () => {
    expect(mediaListQuerySchema.safeParse({ search: "a".repeat(100) }).success).toBe(true);
    expect(mediaListQuerySchema.safeParse({ search: "a".repeat(101) }).success).toBe(false);
  });
});
