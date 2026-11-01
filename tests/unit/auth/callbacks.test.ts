/**
 * Unit tests de los callbacks jwt/session de auth.ts (port streetmove-sync-port).
 * Cubre: avatarUrl null-safe en login inicial y refresh, requiresTermsAcceptance
 * graceful (ACTIVE true/false, no-ACTIVE, error → false), session shape.
 * @jest-environment node
 */
jest.mock("next-auth", () => {
  const nextAuth = jest.fn(() => ({
    handlers: {},
    auth: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  }));
  return { __esModule: true, default: nextAuth };
});

jest.mock("next-auth/providers/credentials", () => ({
  __esModule: true,
  default: jest.fn(() => ({})),
}));

jest.mock("@auth/core", () => ({
  skipCSRFCheck: undefined,
}));

jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    c.set = jest.fn(() => c);
    c.where = jest.fn(() => c);
    return c;
  };
  const updateChain = makeChain();
  return {
    db: {
      query: {
        users: { findFirst: jest.fn() },
        sessions: { findFirst: jest.fn() },
      },
      update: jest.fn(() => updateChain),
    },
  };
});

jest.mock("@/lib/db/queries/terms", () => ({
  requiresTermsAcceptance: jest.fn(),
}));

jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}));

import { db } from "@/lib/db";
import { requiresTermsAcceptance } from "@/lib/db/queries/terms";
import { cookies } from "next/headers";
import { authConfig } from "@/auth";
import { createStepUpCookieValue } from "@/lib/auth/step-up";

const jwtCallback = authConfig.callbacks!.jwt! as unknown as (params: any) => Promise<any>;
const sessionCallback = authConfig.callbacks!.session! as unknown as (params: any) => Promise<any>;

const mockRequiresTerms = requiresTermsAcceptance as jest.Mock;
const mockCookies = cookies as jest.Mock;

const USER_ID = "u1";
const STEP_UP_TS = 1_780_000_000_000;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_SECRET = "test-secret-callbacks";
  mockCookies.mockResolvedValue({
    get: jest.fn(() => undefined),
  });
});

/** Mock mínimo de refresh: freshUser ACTIVE + sesión válida + terms false. */
function mockRefresh() {
  (db.query.users.findFirst as jest.Mock).mockResolvedValue({
    id: USER_ID,
    email: "a@b.cl",
    firstName: "Ana",
    lastName: "Pérez",
    status: "ACTIVE",
    role: "SUPER_ADMIN",
    avatarUrl: null,
  });
  (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
  mockRequiresTerms.mockResolvedValue(false);
}

describe("jwt callback — login inicial (user presente)", () => {
  it("propaga avatarUrl del user al token", async () => {
    const token: Record<string, unknown> = {};
    const user = {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
      avatarUrl: "https://cdn.example.com/a.jpg",
      sessionToken: "tok-1",
    };

    const result = await jwtCallback({ token, user, account: null, profile: null, isNewUser: false });

    expect(result.avatarUrl).toBe("https://cdn.example.com/a.jpg");
    expect(result.id).toBe("u1");
  });

  it("avatarUrl null-safe: user sin avatar → null", async () => {
    const token: Record<string, unknown> = {};
    const user = {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
      sessionToken: "tok-1",
    };

    const result = await jwtCallback({ token, user, account: null, profile: null, isNewUser: false });

    expect(result.avatarUrl).toBeNull();
  });
});

describe("jwt callback — refresh (token.id presente)", () => {
  it("actualiza avatarUrl desde freshUser", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
      avatarUrl: "https://cdn.example.com/new.jpg",
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
    mockRequiresTerms.mockResolvedValue(false);

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.avatarUrl).toBe("https://cdn.example.com/new.jpg");
  });

  it("ACTIVE + requiere aceptar T&C → requiresTermsAcceptance = true", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
    mockRequiresTerms.mockResolvedValue(true);

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.requiresTermsAcceptance).toBe(true);
  });

  it("ACTIVE + ya aceptó T&C → requiresTermsAcceptance = false", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
    mockRequiresTerms.mockResolvedValue(false);

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.requiresTermsAcceptance).toBe(false);
  });

  it("graceful: error en requiresTermsAcceptance (tabla no migrada) → false, no rompe login", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
    mockRequiresTerms.mockRejectedValue(new Error("relation does not exist"));

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.requiresTermsAcceptance).toBe(false);
  });

  it("usuario no ACTIVE (TEMPORARY) → requiresTermsAcceptance = false sin llamar query", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "TEMPORARY",
      role: "USER",
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.requiresTermsAcceptance).toBe(false);
    expect(mockRequiresTerms).not.toHaveBeenCalled();
  });

  it("refresca token.role desde DB si el rol cambió (Fase B: roles extendidos)", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue({
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "SUPER_ADMIN",
      avatarUrl: null,
    });
    (db.query.sessions.findFirst as jest.Mock).mockResolvedValue({ id: "s1" });
    mockRequiresTerms.mockResolvedValue(false);

    const token: Record<string, unknown> = { id: "u1", role: "USER", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    // auth.ts líneas ~196-197: freshUser.role → token.role en cada request
    expect(result.role).toBe("SUPER_ADMIN");
  });

  it("freshUser null → requiresTermsAcceptance = false", async () => {
    (db.query.users.findFirst as jest.Mock).mockResolvedValue(null);

    const token: Record<string, unknown> = { id: "u1", sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.requiresTermsAcceptance).toBe(false);
  });
});

describe("jwt callback — claim stepUpVerifiedAt (Fase N, D3)", () => {
  it("cookie step_up_verified válida (firmada + bind userId) ⇒ claim = timestamp", async () => {
    mockRefresh();
    mockCookies.mockResolvedValue({
      get: (name: string) =>
        name === "step_up_verified"
          ? { value: createStepUpCookieValue(USER_ID, STEP_UP_TS) }
          : undefined,
    });

    const token: Record<string, unknown> = { id: USER_ID, sessionToken: "tok-1" };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.stepUpVerifiedAt).toBe(STEP_UP_TS);
  });

  it("sin cookie ⇒ claim limpio (borra un claim viejo del token — fail-closed)", async () => {
    mockRefresh();

    const token: Record<string, unknown> = {
      id: USER_ID,
      sessionToken: "tok-1",
      stepUpVerifiedAt: STEP_UP_TS,
    };
    const result = await jwtCallback({ token, user: undefined, account: null, profile: null, isNewUser: false });

    expect(result.stepUpVerifiedAt).toBeUndefined();
  });

  it("cookie con firma inválida o de OTRO userId ⇒ claim limpio", async () => {
    mockRefresh();
    const otherUserValue = createStepUpCookieValue("otro-user", STEP_UP_TS);
    // Firma basura (longitud distinta) ⇒ null.
    mockCookies.mockResolvedValue({
      get: (name: string) =>
        name === "step_up_verified" ? { value: `${USER_ID}:${STEP_UP_TS}.deadbeef` } : undefined,
    });

    const tampered = await jwtCallback({
      token: { id: USER_ID, sessionToken: "tok-1" },
      user: undefined,
      account: null,
      profile: null,
      isNewUser: false,
    });
    expect(tampered.stepUpVerifiedAt).toBeUndefined();

    // Cookie legítima de otra cuenta (bind userId) ⇒ tampoco sirve.
    mockCookies.mockResolvedValue({
      get: (name: string) =>
        name === "step_up_verified" ? { value: otherUserValue } : undefined,
    });
    const bound = await jwtCallback({
      token: { id: USER_ID, sessionToken: "tok-1" },
      user: undefined,
      account: null,
      profile: null,
      isNewUser: false,
    });
    expect(bound.stepUpVerifiedAt).toBeUndefined();
  });

  it("sin request scope (cookies() lanza) ⇒ claim limpio, no rompe el refresh", async () => {
    mockRefresh();
    mockCookies.mockRejectedValue(new Error("cookies() was called outside a request scope"));

    const result = await jwtCallback({
      token: { id: USER_ID, sessionToken: "tok-1" },
      user: undefined,
      account: null,
      profile: null,
      isNewUser: false,
    });

    expect(result.stepUpVerifiedAt).toBeUndefined();
    expect(result.role).toBe("SUPER_ADMIN"); // refresh intacto
  });
});

describe("session callback", () => {
  it("mapea avatarUrl y requiresTermsAcceptance desde el token", async () => {
    const session = { user: {} } as any;
    const token: Record<string, unknown> = {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
      avatarUrl: "https://cdn.example.com/a.jpg",
      requiresTermsAcceptance: true,
    };

    const result = await sessionCallback({ session, token, user: undefined, newSession: false, trigger: "update" });

    expect(result.user.avatarUrl).toBe("https://cdn.example.com/a.jpg");
    expect(result.user.requiresTermsAcceptance).toBe(true);
    // auth.ts línea ~252: token.role → session.user.role (propagación al guard)
    expect(result.user.role).toBe("USER");
  });

  it("defaults retrocompatibles: sin avatar ni flag → null y false", async () => {
    const session = { user: {} } as any;
    const token: Record<string, unknown> = {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "USER",
    };

    const result = await sessionCallback({ session, token, user: undefined, newSession: false, trigger: "update" });

    expect(result.user.avatarUrl).toBeNull();
    expect(result.user.requiresTermsAcceptance).toBe(false);
    // Fase N (D3): sin claim ⇒ null (no undefined — contrato Session.user)
    expect(result.user.stepUpVerifiedAt).toBeNull();
  });

  it("expone stepUpVerifiedAt desde el token (Fase N, D3)", async () => {
    const session = { user: {} } as any;
    const token: Record<string, unknown> = {
      id: "u1",
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "Pérez",
      status: "ACTIVE",
      role: "SUPER_ADMIN",
      stepUpVerifiedAt: 1_780_000_000_000,
    };

    const result = await sessionCallback({ session, token, user: undefined, newSession: false, trigger: "update" });

    expect(result.user.stepUpVerifiedAt).toBe(1_780_000_000_000);
  });
});