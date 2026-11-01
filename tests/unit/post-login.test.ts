/**
 * Unit tests — lib/auth/post-login.ts (Fase L, D6).
 * 5 caminos del funnel + edge TEMPORARY sin email + precedencia de mustChange.
 */
import { postLoginPath } from "@/lib/auth/post-login";

describe("postLoginPath", () => {
  it("LOCKED → / (defensivo: authorize ya lo bloquea)", () => {
    expect(postLoginPath({ status: "LOCKED", role: "USER", email: "a@b.c" })).toBe("/");
  });

  it("mustChange === true → /change-password (Fase M: claim activo, D1)", () => {
    expect(postLoginPath({ status: "ACTIVE", role: "USER", mustChange: true })).toBe(
      "/change-password"
    );
  });

  it("TEMPORARY → /verify-email con email encodeado", () => {
    expect(postLoginPath({ status: "TEMPORARY", email: "user+tag@test.com" })).toBe(
      "/verify-email?email=user%2Btag%40test.com"
    );
  });

  it("TEMPORARY sin email → query vacía", () => {
    expect(postLoginPath({ status: "TEMPORARY", email: null })).toBe("/verify-email?email=");
    expect(postLoginPath({ status: "TEMPORARY" })).toBe("/verify-email?email=");
  });

  it("ACTIVE + admin.access → /admin (EDITOR incluido, sin role === '...')", () => {
    expect(postLoginPath({ status: "ACTIVE", role: "ADMIN" })).toBe("/admin");
    expect(postLoginPath({ status: "ACTIVE", role: "SUPER_ADMIN" })).toBe("/admin");
    expect(postLoginPath({ status: "ACTIVE", role: "EDITOR" })).toBe("/admin");
  });

  it("ACTIVE USER (o rol desconocido) → /dashboard", () => {
    expect(postLoginPath({ status: "ACTIVE", role: "USER" })).toBe("/dashboard");
    expect(postLoginPath({ status: "ACTIVE", role: "NADIE" })).toBe("/dashboard");
  });

  it("mustChange precede a TEMPORARY", () => {
    expect(postLoginPath({ status: "TEMPORARY", mustChange: true })).toBe("/change-password");
  });

  it("sesión vacía (sin claims) → /dashboard", () => {
    expect(postLoginPath({})).toBe("/dashboard");
  });
});
