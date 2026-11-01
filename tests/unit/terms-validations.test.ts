/**
 * Unit — schemas de T&C (Fase N, §1.1/§1.2): defaults, clamps, ≥1 campo en
 * update y uuid de aceptación (vía isUuid).
 */
import {
  acceptTermSchema,
  createTermSchema,
  termsAcceptancesQuerySchema,
  updateTermSchema,
} from "@/lib/validations/terms";

const VALID_UUID = "3f1a2b3c-4d5e-4f60-8172-93a4b5c6d7e8";

describe("createTermSchema", () => {
  it("mínimo válido ⇒ isBlocking default 1", () => {
    const parsed = createTermSchema.parse({ title: "Términos", content: "Texto legal" });
    expect(parsed.isBlocking).toBe(1);
    expect(parsed.summary).toBeUndefined();
  });

  it("isBlocking 0/1 explícito se respeta", () => {
    expect(
      createTermSchema.parse({ title: "T", content: "c", isBlocking: 0 }).isBlocking
    ).toBe(0);
    expect(
      createTermSchema.parse({ title: "T", content: "c", isBlocking: 1 }).isBlocking
    ).toBe(1);
  });

  it("title vacío / content vacío / title >255 ⇒ fail", () => {
    expect(createTermSchema.safeParse({ title: "", content: "c" }).success).toBe(false);
    expect(createTermSchema.safeParse({ title: "T", content: "" }).success).toBe(false);
    expect(
      createTermSchema.safeParse({ title: "x".repeat(256), content: "c" }).success
    ).toBe(false);
  });

  it("summary >2000 ⇒ fail", () => {
    expect(
      createTermSchema.safeParse({
        title: "T",
        content: "c",
        summary: "x".repeat(2001),
      }).success
    ).toBe(false);
  });
});

describe("updateTermSchema", () => {
  it("sin campos ⇒ fail (≥1 campo, superRefine)", () => {
    expect(updateTermSchema.safeParse({}).success).toBe(false);
  });

  it("un solo campo ⇒ ok", () => {
    expect(updateTermSchema.safeParse({ title: "Nuevo título" }).success).toBe(true);
    expect(updateTermSchema.safeParse({ isBlocking: 0 }).success).toBe(true);
    expect(updateTermSchema.safeParse({ summary: null }).success).toBe(true);
  });
});

describe("acceptTermSchema", () => {
  it("uuid válido ⇒ ok; malformado ⇒ fail", () => {
    expect(acceptTermSchema.safeParse({ termsVersionId: VALID_UUID }).success).toBe(true);
    expect(acceptTermSchema.safeParse({ termsVersionId: "no-uuid" }).success).toBe(false);
    expect(acceptTermSchema.safeParse({}).success).toBe(false);
  });
});

describe("termsAcceptancesQuerySchema", () => {
  it("defaults limit 20 / offset 0", () => {
    const parsed = termsAcceptancesQuerySchema.parse({});
    expect(parsed).toEqual({ limit: 20, offset: 0 });
  });

  it("clamps: limit 0 / >100 y offset negativo ⇒ fail (coerce)", () => {
    expect(termsAcceptancesQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(termsAcceptancesQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(termsAcceptancesQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
    // coerce acepta strings numéricos (query params).
    expect(termsAcceptancesQuerySchema.parse({ limit: "50" }).limit).toBe(50);
  });
});
