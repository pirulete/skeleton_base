/**
 * Unit tests de los schemas de recuperación de contraseña
 * (fix anti-account-takeover Fase 0.1).
 *
 * - forgotPasswordSchema: email-only + `.strict()` → NUNCA acepta contraseñas.
 * - resetPasswordSchema: exige code de 6 dígitos + contraseñas coincidentes.
 * @jest-environment node
 */
import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from "@/lib/auth/schemas";

describe("forgotPasswordSchema (email-only, strict)", () => {
  it("acepta solo un email válido", () => {
    const result = forgotPasswordSchema.safeParse({ email: "user@example.com" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("user@example.com");
  });

  it("RECHAZA contraseñas (el antiguo contrato de account takeover)", () => {
    const result = forgotPasswordSchema.safeParse({
      email: "user@example.com",
      newPassword: "NewPass123!",
      confirmPassword: "NewPass123!",
    });
    expect(result.success).toBe(false);
  });

  it("RECHAZA campos extra desconocidos (strict)", () => {
    const result = forgotPasswordSchema.safeParse({
      email: "user@example.com",
      status: "ACTIVE",
    });
    expect(result.success).toBe(false);
  });

  it("RECHAZA email inválido o ausente", () => {
    expect(forgotPasswordSchema.safeParse({ email: "no-email" }).success).toBe(false);
    expect(forgotPasswordSchema.safeParse({}).success).toBe(false);
  });

  it("normaliza a minúsculas (emailSchema)", () => {
    const result = forgotPasswordSchema.safeParse({ email: "  USER@Example.COM " });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("user@example.com");
  });
});

describe("resetPasswordSchema (exige código OTP)", () => {
  const valid = {
    email: "user@example.com",
    code: "123456",
    newPassword: "NewPass123!",
    confirmPassword: "NewPass123!",
  };

  it("acepta payload completo válido", () => {
    expect(resetPasswordSchema.safeParse(valid).success).toBe(true);
  });

  it("RECHAZA sin code (el contrato vulnerable anterior)", () => {
    const { code: _code, ...withoutCode } = valid;
    const result = resetPasswordSchema.safeParse(withoutCode);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("code"))).toBe(true);
    }
  });

  it("RECHAZA code que no tenga 6 dígitos", () => {
    expect(resetPasswordSchema.safeParse({ ...valid, code: "12345" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ ...valid, code: "abcdef" }).success).toBe(false);
  });

  it("RECHAZA contraseñas que no coinciden", () => {
    const result = resetPasswordSchema.safeParse({ ...valid, confirmPassword: "Other123!" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("confirmPassword"))).toBe(true);
    }
  });

  it("RECHAZA contraseña corta (<8)", () => {
    const result = resetPasswordSchema.safeParse({
      ...valid,
      newPassword: "Short1!",
      confirmPassword: "Short1!",
    });
    expect(result.success).toBe(false);
  });
});
