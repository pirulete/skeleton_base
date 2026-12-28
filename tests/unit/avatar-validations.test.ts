/**
 * Unit — Validación del upload de avatar (fix Fase 2.5).
 * @jest-environment node
 */
import { AVATAR_MIME_ALLOWLIST, MAX_AVATAR_BYTES, avatarUploadSchema } from "@/lib/validations/avatar";

function fakeFile(overrides: Partial<{ name: string; type: string; size: number }> = {}): File {
  const { type = "image/jpeg", size = 20 * 1024, name = "foto.jpg" } = overrides;
  return { name, type, size } as unknown as File;
}

describe("avatarUploadSchema", () => {
  it("acepta JPG/PNG/WebP dentro del tamaño", () => {
    for (const type of AVATAR_MIME_ALLOWLIST) {
      expect(avatarUploadSchema.safeParse({ file: fakeFile({ type }) }).success).toBe(true);
    }
  });

  it("rechaza MIME fuera del allowlist (SVG y GIF: XSS / sin recorte)", () => {
    for (const type of ["image/svg+xml", "image/gif", "text/html", "application/pdf"]) {
      const result = avatarUploadSchema.safeParse({ file: fakeFile({ type }) });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain("Formato no soportado");
      }
    }
  });

  it("rechaza >100KB (el client comprime a <30KB)", () => {
    const result = avatarUploadSchema.safeParse({
      file: fakeFile({ size: MAX_AVATAR_BYTES + 1 }),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("tamaño máximo");
    }
  });

  it("rechaza archivo vacío y archivo ausente", () => {
    expect(avatarUploadSchema.safeParse({ file: fakeFile({ size: 0 }) }).success).toBe(false);
    expect(avatarUploadSchema.safeParse({}).success).toBe(false);
    expect(avatarUploadSchema.safeParse({ file: null }).success).toBe(false);
  });

  it("acepta justo en el límite (100KB exactos)", () => {
    expect(avatarUploadSchema.safeParse({ file: fakeFile({ size: MAX_AVATAR_BYTES }) }).success).toBe(
      true
    );
  });
});
