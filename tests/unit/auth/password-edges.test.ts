/**
 * Casos de borde de lib/auth/password.ts orientados a mutation testing
 * (Stryker, calibración 2026-11-09: password.ts quedó en 68.18% con 14
 * sobrevivientes). Cada caso mata un mutante concreto:
 *  - ancla `^` de isBcryptHash (RegExpAnchor)
 *  - string exacto del console.error en comparePassword
 *  - guards del loop de generateTemporaryPassword con randomBytes mockeado
 *    (longitud, entropía, triplet, límite de 10 intentos)
 * Nota: los exports de crypto en Node 22 son non-configurable (no admite
 * jest.spyOn) → mock de módulo con factory, aislado a este archivo.
 * @jest-environment node
 */
jest.mock("crypto", () => {
  const actual = jest.requireActual<Record<string, unknown>>("crypto");
  return { ...actual, randomBytes: jest.fn() };
});

import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { isBcryptHash, comparePassword, generateTemporaryPassword } from "@/lib/auth/password";

const randomBytesMock = randomBytes as unknown as jest.Mock;

describe("isBcryptHash — ancla de regex", () => {
  it("rechaza '$2a$' presente pero NO al inicio de un string de 60 chars", () => {
    // Mutante sin ^ aceptaría este string; el original con ^ lo rechaza.
    const mid = "A" + "$2a$" + "B".repeat(55);
    expect(mid).toHaveLength(60);
    expect(isBcryptHash(mid)).toBe(false);
  });

  it("rechaza '$2b$' al final del string de 60 chars", () => {
    const tail = "C".repeat(56) + "$2b$";
    expect(tail).toHaveLength(60);
    expect(isBcryptHash(tail)).toBe(false);
  });
});

describe("comparePassword — string exacto del log de error", () => {
  it("loggea el mensaje [auth] exacto en la rama catch", async () => {
    const spy = jest.spyOn(bcrypt, "compare").mockImplementationOnce(async () => {
      throw new Error("boom");
    });
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      await comparePassword("x", "$2a$10$".padEnd(60, "a"));
      expect(spy).toHaveBeenCalled();
      // El mutante que vacía el string del log (`console.error("", error)`)
      // falla esta aserción de mensaje exacto.
      expect(errSpy).toHaveBeenCalledWith("[auth] Error comparando hash bcrypt:", expect.any(Error));
    } finally {
      spy.mockRestore();
      errSpy.mockRestore();
    }
  });
});

describe("generateTemporaryPassword — guards del loop (randomBytes mockeado)", () => {
  beforeEach(() => {
    randomBytesMock.mockReset();
  });

  /** Fuerza TODAS las generaciones a devolver el mismo candidato base64url. */
  const mockCandidate = (b64url: string): void => {
    randomBytesMock.mockReturnValue(Buffer.from(b64url, "base64url"));
  };

  it("descarta candidatos con long < 12 aunque pasen el triplet → throw tras 10 intentos", () => {
    // 4 chars con triplet completo (A,b,3): el guard de longitud debe
    // hacer continue; el mutante `if (false)` la saltaría y lo RETORNARÍA.
    mockCandidate("Ab3d");
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
    expect(randomBytesMock).toHaveBeenCalledTimes(10);
  });

  it("descarta candidatos con long < 12 aunque la entropía sea alta → throw", () => {
    // 8 chars con 8 distintos (size>=8) y triplet: solo la longitud lo salva.
    // Mutantes `if (false || size < 8)` retornarían este candidato.
    mockCandidate("Ab3dEf5g");
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
  });

  it("acepta exactamente 12 chars con size 8 y triplet (borde <= 12 / size <= 8)", () => {
    // long=12 (borde), size=8 (borde), triplet presente → el original RETORNA.
    // Mutantes `length <= 12`, `size <= 8` harían continue → throw.
    const candidate = "Ab3dEf5gAb3d";
    expect(candidate).toHaveLength(12);
    expect(new Set(candidate).size).toBe(8);
    mockCandidate(candidate);
    expect(generateTemporaryPassword()).toBe(candidate);
  });

  it("guard de entropía con ||: long >= 12 con size < 8 → continue (triplet no llega a evaluar)", () => {
    // 16 chars, size=3, triplet PRESENTE (A,a,1): el original hace continue
    // por tamaño y lanza; el mutante `&&` no continúa, aprueba el triplet y
    // RETORNARÍA este candidato → el toThrow lo mata.
    mockCandidate("Aa1Aa1Aa1Aa1Aa1");
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
  });

  it("long >= 12, size >= 8, sin dígito → solo el triplet detiene (reintenta y throw)", () => {
    // 16 distintos sin dígito: pasa ambos guards, falla el triplet en cada
    // intento. El call-count exacto mata los mutantes de límite del for
    // (`attempt <= 10` haría 11 llamadas; `attempt--` colgaría → timeout).
    mockCandidate("abcdefghijklmnop");
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
    expect(randomBytesMock).toHaveBeenCalledTimes(10);
  });

  it("triplet: candidato sin mayúscula → throw (mutante con clase de regex permisiva)", () => {
    // 16 chars, size 16, con minúscula y dígito pero SIN mayúscula: solo el
    // check /[A-Z]/ detiene; un mutante que lo vuelva opcional/permisivo
    // retornaría este candidato.
    const noUpper = "abcdefghij123456";
    expect(noUpper).toHaveLength(16);
    expect(/[a-z]/.test(noUpper) && /[0-9]/.test(noUpper)).toBe(true);
    mockCandidate(noUpper);
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
  });

  it("triplet: candidato sin minúscula → throw", () => {
    const noLower = "ABCDEFGHIJ123456";
    expect(noLower).toHaveLength(16);
    mockCandidate(noLower);
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
  });

  it("triplet: candidato sin dígito (con mayúscula y minúscula) → throw", () => {
    const noDigit = "abcdefghijklmnQR";
    expect(noDigit).toHaveLength(16);
    mockCandidate(noDigit);
    expect(() => generateTemporaryPassword()).toThrow(/No se pudo generar/);
  });
});
