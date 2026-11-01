/**
 * Unit tests — lib/auth/must-change.ts (Fase M, D1).
 * Derivación pura del claim `mustChangePassword`: TEMPORARY && emailVerifiedAt != null.
 */
import { deriveMustChangePassword } from "@/lib/auth/must-change";

describe("deriveMustChangePassword (D1)", () => {
  const verifiedAt = new Date("2026-11-01T10:00:00Z");

  it("TEMPORARY + emailVerifiedAt seteado → true (usuario creado por admin)", () => {
    expect(deriveMustChangePassword("TEMPORARY", verifiedAt)).toBe(true);
  });

  it("TEMPORARY + emailVerifiedAt null/undefined → false (registro en progreso → verify-email)", () => {
    expect(deriveMustChangePassword("TEMPORARY", null)).toBe(false);
    expect(deriveMustChangePassword("TEMPORARY", undefined)).toBe(false);
    expect(deriveMustChangePassword("TEMPORARY")).toBe(false);
  });

  it("ACTIVE + verificado → false (cambio voluntario, sin funnel)", () => {
    expect(deriveMustChangePassword("ACTIVE", verifiedAt)).toBe(false);
  });

  it("LOCKED + verificado → false (LOCKED nunca pasa guards)", () => {
    expect(deriveMustChangePassword("LOCKED", verifiedAt)).toBe(false);
  });

  it("sin status o status desconocido → false", () => {
    expect(deriveMustChangePassword(undefined, verifiedAt)).toBe(false);
    expect(deriveMustChangePassword(null, verifiedAt)).toBe(false);
    expect(deriveMustChangePassword("NADIE", verifiedAt)).toBe(false);
  });

  it("acepta emailVerifiedAt como string ISO (tokens serializados)", () => {
    expect(deriveMustChangePassword("TEMPORARY", "2026-11-01T10:00:00Z")).toBe(true);
  });
});
