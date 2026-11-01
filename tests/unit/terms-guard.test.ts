/**
 * Unit tests — lib/auth/terms-guard.ts (Fase N, D7, AC1).
 * 401 sin sesión / 403 TERMS_ACCEPTANCE_REQUIRED / ok → null, redirect a
 * /terminos-y-condiciones solo con claim activo (claim false ⇒ null).
 * @jest-environment node
 */
import { redirect } from "next/navigation";
import { guardTermsAccepted, redirectIfTermsPending } from "@/lib/auth/terms-guard";
import type { Session } from "next-auth";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

const mockRedirect = redirect as unknown as jest.Mock;

function sessionWith(requiresTermsAcceptance: boolean | undefined): Session | null {
  return {
    user: {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "P",
      status: "ACTIVE",
      role: "USER",
      requiresTermsAcceptance,
    },
    expires: new Date(Date.now() + 60_000).toISOString(),
  } as Session;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("guardTermsAccepted (D7)", () => {
  it("sin sesión ⇒ 401", () => {
    expect(guardTermsAccepted(null)?.status).toBe(401);
  });

  it("claim true ⇒ 403 TERMS_ACCEPTANCE_REQUIRED", async () => {
    const res = guardTermsAccepted(sessionWith(true));
    expect(res?.status).toBe(403);
    const body = await res!.json();
    expect(body.code).toBe("TERMS_ACCEPTANCE_REQUIRED");
  });

  it("claim false ⇒ null (pasa)", () => {
    expect(guardTermsAccepted(sessionWith(false))).toBeNull();
  });

  it("claim ausente (undefined) ⇒ null (retrocompatible con sesiones viejas)", () => {
    expect(guardTermsAccepted(sessionWith(undefined))).toBeNull();
  });
});

describe("redirectIfTermsPending (D6 — redirect de layouts)", () => {
  it("claim true ⇒ redirect('/terminos-y-condiciones')", () => {
    expect(() => redirectIfTermsPending(sessionWith(true))).toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/terminos-y-condiciones");
  });

  it("claim false ⇒ null sin redirect", () => {
    expect(redirectIfTermsPending(sessionWith(false))).toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("sin sesión ⇒ null (el guard de la página ya redirige a /login)", () => {
    expect(redirectIfTermsPending(null)).toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
