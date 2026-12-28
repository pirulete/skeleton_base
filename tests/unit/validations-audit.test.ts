/**
 * Unit tests — auditListQuerySchema (Fase M §4).
 * Cubre: defaults, clamps, uuid de actorId, longitudes de action,
 * fechas ISO inválidas → safeParse FAIL (nunca crash de new Date).
 */
import { auditListQuerySchema } from "@/lib/validations/audit";

describe("auditListQuerySchema", () => {
  it("aplica defaults limit=50 offset=0", () => {
    const parsed = auditListQuerySchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.limit).toBe(50);
      expect(parsed.data.offset).toBe(0);
    }
  });

  it("clamp: limit [1..100], offset >=0", () => {
    expect(auditListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ offset: "-1" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ limit: "100", offset: "0" }).success).toBe(true);
  });

  it("actorId debe ser uuid válido", () => {
    expect(
      auditListQuerySchema.safeParse({ actorId: "00000000-0000-0000-0000-000000000000" }).success
    ).toBe(true);
    expect(auditListQuerySchema.safeParse({ actorId: "not-a-uuid" }).success).toBe(false);
  });

  it("action: 1..50 chars", () => {
    expect(auditListQuerySchema.safeParse({ action: "LOGIN" }).success).toBe(true);
    expect(auditListQuerySchema.safeParse({ action: "" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ action: "x".repeat(51) }).success).toBe(false);
  });

  it("from/to: fechas ISO válidas → coerce a Date", () => {
    const parsed = auditListQuerySchema.safeParse({
      from: "2026-11-01T00:00:00Z",
      to: "2026-11-02T00:00:00Z",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.from).toBeInstanceOf(Date);
      expect(parsed.data.to).toBeInstanceOf(Date);
    }
  });

  it("fechas ISO inválidas → safeParse FAIL (400 Zod, no crash)", () => {
    expect(auditListQuerySchema.safeParse({ from: "no-fecha" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ to: "2026-13-99" }).success).toBe(false);
  });
});

describe("auditListQuerySchema — Fase 4 (category + targetUserId)", () => {
  it("acepta los 7 ids de categoría (incluye other)", () => {
    for (const category of [
      "auth",
      "security",
      "users",
      "content",
      "notifications",
      "terms",
      "other",
    ]) {
      expect(auditListQuerySchema.safeParse({ category }).success).toBe(true);
    }
  });

  it("RECHAZA categorías fuera de la taxonomía", () => {
    expect(auditListQuerySchema.safeParse({ category: "nada" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ category: "" }).success).toBe(false);
    expect(auditListQuerySchema.safeParse({ category: "AUTH" }).success).toBe(false);
  });

  it("targetUserId debe ser uuid válido", () => {
    expect(
      auditListQuerySchema.safeParse({
        targetUserId: "00000000-0000-0000-0000-000000000000",
      }).success
    ).toBe(true);
    expect(auditListQuerySchema.safeParse({ targetUserId: "no-uuid" }).success).toBe(false);
  });

  it("los filtros nuevos se combinan con los existentes", () => {
    const parsed = auditListQuerySchema.safeParse({
      action: "LOGIN",
      category: "auth",
      targetUserId: "00000000-0000-0000-0000-000000000000",
      limit: "10",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.category).toBe("auth");
      expect(parsed.data.targetUserId).toBe("00000000-0000-0000-0000-000000000000");
      expect(parsed.data.action).toBe("LOGIN");
      expect(parsed.data.limit).toBe(10);
    }
  });
});
