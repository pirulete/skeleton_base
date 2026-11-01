/**
 * Unit tests — rama de términos de lib/auth/post-login.ts (Fase N, D6).
 * Orden estricto: LOCKED → mustChange → TEMPORARY → requiresTermsAcceptance → admin → dashboard.
 * @jest-environment node
 */
import { postLoginPath } from "@/lib/auth/post-login";

describe("postLoginPath — rama requiresTermsAcceptance (Fase N)", () => {
  it("ACTIVE + terms pendientes ⇒ /terminos-y-condiciones", () => {
    expect(
      postLoginPath({ status: "ACTIVE", role: "USER", requiresTermsAcceptance: true })
    ).toBe("/terminos-y-condiciones");
  });

  it("EDITOR con terms pendientes ⇒ términos ANTES del check admin.access (sin bypass)", () => {
    expect(
      postLoginPath({ status: "ACTIVE", role: "EDITOR", requiresTermsAcceptance: true })
    ).toBe("/terminos-y-condiciones");
  });

  it("ADMIN/SUPER_ADMIN con terms pendientes ⇒ términos ANTES del check admin (sin bypass)", () => {
    expect(
      postLoginPath({ status: "ACTIVE", role: "SUPER_ADMIN", requiresTermsAcceptance: true })
    ).toBe("/terminos-y-condiciones");
    expect(
      postLoginPath({ status: "ACTIVE", role: "ADMIN", requiresTermsAcceptance: true })
    ).toBe("/terminos-y-condiciones");
  });

  it("orden completo: LOCKED → mustChange → TEMPORARY → terms → admin → dashboard", () => {
    expect(postLoginPath({ status: "LOCKED", requiresTermsAcceptance: true })).toBe("/");
    expect(
      postLoginPath({
        status: "TEMPORARY",
        mustChange: true,
        requiresTermsAcceptance: true,
        email: "a@b.c",
      })
    ).toBe("/change-password");
    expect(
      postLoginPath({ status: "TEMPORARY", email: "a@b.c", requiresTermsAcceptance: true })
    ).toBe("/verify-email?email=a%40b.c");
    expect(
      postLoginPath({ status: "ACTIVE", role: "ADMIN", requiresTermsAcceptance: true })
    ).toBe("/terminos-y-condiciones");
    expect(
      postLoginPath({ status: "ACTIVE", role: "ADMIN", requiresTermsAcceptance: false })
    ).toBe("/admin");
    expect(
      postLoginPath({ status: "ACTIVE", role: "USER", requiresTermsAcceptance: false })
    ).toBe("/dashboard");
  });

  it("claim false / ausente ⇒ ramas Fase M intactas (sin regresión)", () => {
    expect(postLoginPath({ status: "ACTIVE", role: "USER" })).toBe("/dashboard");
    expect(postLoginPath({ status: "ACTIVE", role: "EDITOR" })).toBe("/admin");
    expect(postLoginPath({ status: "TEMPORARY", mustChange: true })).toBe("/change-password");
  });
});
