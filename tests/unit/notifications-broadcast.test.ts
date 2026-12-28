/**
 * Unit — Schema del broadcast admin (fix Fase 2.7).
 * @jest-environment node
 */
import { broadcastSchema } from "@/lib/validations/notifications";

const UUID = "3f1a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8";

describe("broadcastSchema", () => {
  it("acepta modo subscribers", () => {
    const result = broadcastSchema.safeParse({ title: "Hola", scope: "subscribers" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.category).toBe("custom");
      expect(result.data.priority).toBe("P2");
      expect(result.data.type).toBe("info");
    }
  });

  it("acepta modo targetUserIds (1..100)", () => {
    expect(
      broadcastSchema.safeParse({ title: "Hola", targetUserIds: [UUID] }).success
    ).toBe(true);
    expect(
      broadcastSchema.safeParse({ title: "Hola", targetUserIds: Array(101).fill(UUID) }).success
    ).toBe(false);
  });

  it("acepta modo targetEmails con email normalizado", () => {
    const result = broadcastSchema.safeParse({
      title: "Hola",
      targetEmails: ["Ana@Ejemplo.COM"],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.targetEmails).toEqual(["ana@ejemplo.com"]);
  });

  it("RECHAZA sin ningún modo (el refine exige destinatarios)", () => {
    const result = broadcastSchema.safeParse({ title: "Hola" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("targetUserIds"))).toBe(true);
    }
  });

  it("RECHAZA sin título o con título vacío", () => {
    expect(broadcastSchema.safeParse({ scope: "subscribers" }).success).toBe(false);
    expect(broadcastSchema.safeParse({ title: "   ", scope: "subscribers" }).success).toBe(false);
  });

  it("RECHAZA emails malformados y valores fuera de enum", () => {
    expect(
      broadcastSchema.safeParse({ title: "x", targetEmails: ["no-es-email"] }).success
    ).toBe(false);
    expect(
      broadcastSchema.safeParse({ title: "x", scope: "subscribers", priority: "P9" }).success
    ).toBe(false);
    expect(
      broadcastSchema.safeParse({ title: "x", scope: "subscribers", category: "nada" }).success
    ).toBe(false);
  });

  it("acepta campos de CTA opcionales dentro de sus límites", () => {
    const ok = broadcastSchema.safeParse({
      title: "x",
      scope: "subscribers",
      ctaUrl: "https://ejemplo.com/promo",
      ctaLabel: "Ver",
    });
    expect(ok.success).toBe(true);

    const tooLong = broadcastSchema.safeParse({
      title: "x",
      scope: "subscribers",
      ctaLabel: "a".repeat(51),
    });
    expect(tooLong.success).toBe(false);
  });
});
