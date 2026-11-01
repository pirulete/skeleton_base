/**
 * Unit tests — generateTemporaryPassword (Fase M, §4 / D3).
 */
import { generateTemporaryPassword } from "@/lib/auth/password";
import { passwordSchema } from "@/lib/auth/schemas";

describe("generateTemporaryPassword", () => {
  it("genera 16 chars (base64url de 12 bytes)", () => {
    expect(generateTemporaryPassword()).toHaveLength(16);
  });

  it("usa solo charset base64url (A-Z a-z dígitos - _)", () => {
    for (let i = 0; i < 25; i++) {
      expect(generateTemporaryPassword()).toMatch(/^[A-Za-z0-9_-]{16}$/);
    }
  });

  it("es único entre generaciones (entropía real, no secuencial)", () => {
    const generated = new Set(Array.from({ length: 100 }, () => generateTemporaryPassword()));
    expect(generated.size).toBe(100);
  });

  it("no contiene caracteres ambiguos de alto riesgo (sin espacios ni +/=)", () => {
    for (let i = 0; i < 25; i++) {
      expect(generateTemporaryPassword()).not.toMatch(/[+\s=]/);
    }
  });

  it("SIEMPRE cumple passwordSchema (triplet mayúscula/minúscula/dígito — O1)", () => {
    // 300 generaciones: la probabilidad de un fallo sin el fix O1 era ~6.3%
    // por generación para el dígito → con 300 muestras el test era prácticamente
    // seguro de fallar (1 - (1-0.063)^300 ≈ 100%).
    for (let i = 0; i < 300; i++) {
      const password = generateTemporaryPassword();
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
      expect(passwordSchema.safeParse(password).success).toBe(true);
    }
  });
});
