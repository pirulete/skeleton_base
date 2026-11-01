/**
 * Step-up re-auth (Fase N, D1/D3/D4) — re-autenticación por password antes de
 * acciones sensibles (`PATCH users/[id]/role|status`, §1.4).
 *
 * Mecanismo: la ruta verify setea la cookie httpOnly `step_up_verified` con un
 * valor FIRMADO (HMAC-SHA256 con NEXTAUTH_SECRET, payload `userId:epochMs`); el
 * callback `jwt` de auth.ts la lee por request y expone el claim
 * `session.user.stepUpVerifiedAt`. El guard es la única fuente de verdad de
 * frescura: decide por timestamp + TTL, no por presencia.
 *
 * Deviación D3 documentada (auth-impact.md): la cookie se firma y se ata al
 * userId porque @auth/core 0.41.3 no inyecta `request` en el callback jwt y,
 * sin firma, un atacante con la sesión robada auto-emitaría el claim (el
 * step-up sería teatro). Server-only (process.env + next/headers).
 */
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { Session } from "next-auth";

export const STEP_UP_COOKIE = "step_up_verified";

/** TTL de frescura en minutos (env `STEP_UP_TTL_MINUTES`, default 5, clamp ≥1). */
export const STEP_UP_TTL_MINUTES = (): number => {
  const n = Number(process.env.STEP_UP_TTL_MINUTES ?? 5);
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 5;
};

/**
 * ¿El claim es fresco ahora? Puro, con `now` inyectable (unit tests).
 * Valores no numéricos / ≤0 ⇒ false (fail-closed).
 */
export function isStepUpFresh(
  verifiedAt: number | null | undefined,
  now = Date.now()
): boolean {
  if (typeof verifiedAt !== "number" || !Number.isFinite(verifiedAt) || verifiedAt <= 0) {
    return false;
  }
  return now - verifiedAt <= STEP_UP_TTL_MINUTES() * 60_000;
}

function sign(payload: string): string {
  return createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "")
    .update(payload)
    .digest("hex");
}

/** `userId:epochMs.hex(HMAC)` — el userId atado impide reutilizar el cookie entre cuentas. */
export function createStepUpCookieValue(userId: string, verifiedAt: number): string {
  const payload = `${userId}:${verifiedAt}`;
  return `${payload}.${sign(payload)}`;
}

/** Parse + verificación de firma (timing-safe) + bind de userId. Cualquier fallo ⇒ null. */
export function parseStepUpCookieValue(
  value: string | null | undefined,
  userId: string
): number | null {
  if (!value) return null;
  const sep = value.lastIndexOf(".");
  if (sep < 0) return null;
  const payload = value.slice(0, sep);
  const given = Buffer.from(value.slice(sep + 1));
  const expected = Buffer.from(sign(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const bindSep = payload.indexOf(":");
  if (bindSep < 0 || payload.slice(0, bindSep) !== userId) return null;
  const ts = Number(payload.slice(bindSep + 1));
  return Number.isFinite(ts) && ts > 0 ? ts : null;
}

/**
 * Lee la cookie del request actual vía `next/headers` (el callback jwt de
 * @auth/core 0.41.3 recibe solo {token, trigger, session} — verificado en
 * `lib/actions/session.js`). Sin request scope o sin cookie ⇒ null (claim limpio).
 */
export async function readStepUpVerifiedAt(userId: string): Promise<number | null> {
  try {
    const store = await cookies();
    return parseStepUpCookieValue(store.get(STEP_UP_COOKIE)?.value, userId);
  } catch {
    return null;
  }
}

/**
 * Guard de step-up para route handlers: 401 sin sesión, 403 `STEP_UP_REQUIRED`
 * si el claim no es fresco (TTL vencido / ausente). Devuelve null si pasa.
 * Se consume INMEDIATAMENTE después de `guardAdmin` en role/status (§1.4).
 */
export function requireStepUp(session: Session | null): NextResponse | null {
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "No autenticado", code: "UNAUTHENTICATED" },
      { status: 401 }
    );
  }
  if (!isStepUpFresh(session.user.stepUpVerifiedAt)) {
    return NextResponse.json(
      { error: "Requiere re-autenticación", code: "STEP_UP_REQUIRED" },
      { status: 403 }
    );
  }
  return null;
}
