/**
 * Unit tests — lib/auth/step-up.ts (Fase N, D1/D3, AC3).
 * TTL math puro (`isStepUpFresh` con `now` inyectado), cookie firmada
 * (round-trip, firma inválida, bind de userId) y `requireStepUp` 401/403.
 * @jest-environment node
 */
import {
  STEP_UP_COOKIE,
  STEP_UP_TTL_MINUTES,
  createStepUpCookieValue,
  isStepUpFresh,
  parseStepUpCookieValue,
  readStepUpVerifiedAt,
  requireStepUp,
} from "@/lib/auth/step-up";
import type { Session } from "next-auth";

const USER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-8888-7777-6666-555555555555";

function sessionWith(stepUpVerifiedAt: number | null | undefined): Session | null {
  return {
    user: {
      id: USER,
      email: "a@b.cl",
      firstName: "Ana",
      lastName: "P",
      status: "ACTIVE",
      role: "SUPER_ADMIN",
      stepUpVerifiedAt,
    },
    expires: new Date(Date.now() + 60_000).toISOString(),
  } as Session;
}

const ORIGINAL_SECRET = process.env.NEXTAUTH_SECRET;
const ORIGINAL_TTL = process.env.STEP_UP_TTL_MINUTES;

beforeEach(() => {
  process.env.NEXTAUTH_SECRET = "test-secret-step-up";
  delete process.env.STEP_UP_TTL_MINUTES; // default 5
});

afterAll(() => {
  process.env.NEXTAUTH_SECRET = ORIGINAL_SECRET;
  if (ORIGINAL_TTL === undefined) delete process.env.STEP_UP_TTL_MINUTES;
  else process.env.STEP_UP_TTL_MINUTES = ORIGINAL_TTL;
});

describe("STEP_UP_TTL_MINUTES (env D1)", () => {
  it("default 5 sin env", () => {
    expect(STEP_UP_TTL_MINUTES()).toBe(5);
  });

  it("lee la env con clamp ≥1", () => {
    process.env.STEP_UP_TTL_MINUTES = "10";
    expect(STEP_UP_TTL_MINUTES()).toBe(10);
    process.env.STEP_UP_TTL_MINUTES = "0";
    expect(STEP_UP_TTL_MINUTES()).toBe(1);
    process.env.STEP_UP_TTL_MINUTES = "abc";
    expect(STEP_UP_TTL_MINUTES()).toBe(5);
    delete process.env.STEP_UP_TTL_MINUTES;
  });
});

describe("isStepUpFresh (AC3 — TTL math)", () => {
  const now = 1_780_000_000_000;

  it("fresco dentro del TTL (default 5 min)", () => {
    expect(isStepUpFresh(now - 4 * 60_000, now)).toBe(true);
    expect(isStepUpFresh(now, now)).toBe(true);
  });

  it("vencido exactamente en el borde del TTL + 1ms", () => {
    expect(isStepUpFresh(now - 5 * 60_000, now)).toBe(true);
    expect(isStepUpFresh(now - 5 * 60_000 - 1, now)).toBe(false);
  });

  it("respeta STEP_UP_TTL_MINUTES del env", () => {
    process.env.STEP_UP_TTL_MINUTES = "1";
    expect(isStepUpFresh(now - 90_000, now)).toBe(false);
    expect(isStepUpFresh(now - 30_000, now)).toBe(true);
    delete process.env.STEP_UP_TTL_MINUTES;
  });

  it("fail-closed: null/undefined/0/NaN/negativo ⇒ false", () => {
    expect(isStepUpFresh(null, now)).toBe(false);
    expect(isStepUpFresh(undefined, now)).toBe(false);
    expect(isStepUpFresh(0, now)).toBe(false);
    expect(isStepUpFresh(-1000, now)).toBe(false);
    expect(isStepUpFresh(NaN, now)).toBe(false);
    expect(isStepUpFresh("123" as unknown as number, now)).toBe(false);
  });
});

describe("cookie firmada (D3 — HMAC + bind userId)", () => {
  it("round-trip válido devuelve el timestamp", () => {
    const ts = 1_780_000_000_000;
    const value = createStepUpCookieValue(USER, ts);
    expect(parseStepUpCookieValue(value, USER)).toBe(ts);
  });

  it("firma manipulada ⇒ null", () => {
    const value = createStepUpCookieValue(USER, 1_780_000_000_000);
    const [payload, sig] = [value.slice(0, value.lastIndexOf(".")), value.slice(value.lastIndexOf(".") + 1)];
    const forgedSig = sig.replace(/^./, sig[0] === "a" ? "b" : "a");
    expect(parseStepUpCookieValue(`${payload}.${forgedSig}`, USER)).toBe(null);
    // Payload alterado con la firma original ⇒ null
    expect(parseStepUpCookieValue(`${USER}:1.${sig}`, USER)).toBe(null);
  });

  it("bind de userId: cookie emitida para otra cuenta ⇒ null", () => {
    const value = createStepUpCookieValue(OTHER, 1_780_000_000_000);
    expect(parseStepUpCookieValue(value, USER)).toBe(null);
  });

  it("valores basura / vacíos / sin firma ⇒ null", () => {
    expect(parseStepUpCookieValue(undefined, USER)).toBe(null);
    expect(parseStepUpCookieValue("", USER)).toBe(null);
    expect(parseStepUpCookieValue("12345", USER)).toBe(null);
    expect(parseStepUpCookieValue("not-a-signed-cookie", USER)).toBe(null);
    expect(parseStepUpCookieValue(`${USER}:nope.abc`, USER)).toBe(null);
  });

  it("sin NEXTAUTH_SECRET no valida firmas ajenas (secret distinto ⇒ null)", () => {
    const value = createStepUpCookieValue(USER, 1_780_000_000_000);
    process.env.NEXTAUTH_SECRET = "otro-secret";
    expect(parseStepUpCookieValue(value, USER)).toBe(null);
  });

  it("nombre de cookie estable", () => {
    expect(STEP_UP_COOKIE).toBe("step_up_verified");
  });
});

describe("readStepUpVerifiedAt — sin request scope ⇒ null (fail-closed)", () => {
  it("fuera del scope de Next (Jest) no lanza y devuelve null", async () => {
    await expect(readStepUpVerifiedAt(USER)).resolves.toBeNull();
  });
});

describe("requireStepUp (401/403)", () => {
  it("sin sesión ⇒ 401", () => {
    const res = requireStepUp(null);
    expect(res?.status).toBe(401);
  });

  it("claim ausente o vencido ⇒ 403 STEP_UP_REQUIRED", async () => {
    const missing = requireStepUp(sessionWith(null));
    expect(missing?.status).toBe(403);
    expect((await missing!.json()).code).toBe("STEP_UP_REQUIRED");

    const stale = requireStepUp(sessionWith(Date.now() - 6 * 60_000));
    expect(stale?.status).toBe(403);
    expect((await stale!.json()).code).toBe("STEP_UP_REQUIRED");
  });

  it("claim fresco ⇒ null (pasa)", () => {
    expect(requireStepUp(sessionWith(Date.now() - 1_000))).toBeNull();
  });
});
