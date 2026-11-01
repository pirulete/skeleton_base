import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { isBcryptHash, comparePassword } from "@/lib/auth/password";
import { stepUpVerifySchema } from "@/lib/auth/schemas";
import { checkAuthRateLimit } from "@/lib/rate-limit";
import { STEP_UP_COOKIE, STEP_UP_TTL_MINUTES, createStepUpCookieValue } from "@/lib/auth/step-up";
import { auditStepUpVerified, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/auth/step-up/verify — re-autenticación por password (Fase N, §1.4).
 * Guard: 401 sin sesión → 403 LOCKED → 400 body (falta password) → 429 rate
 * limit (login-limiter, 5 intentos/IP) → load user → bcrypt compare.
 * Password incorrecto ⇒ 400 genérico "Contraseña incorrecta" (sin filtrar
 * internos de bcrypt). Éxito ⇒ audit STEP_UP_VERIFIED + 200 con la cookie
 * httpOnly `step_up_verified` (valor firmado HMAC, Max-Age = STEP_UP_TTL_MINUTES).
 * El rate limit va después de los guards y del parse: solo cuenta intentos que
 * llegan al compare (el 401/400 barato no consume presupuesto de brute-force).
 * Consumo: PATCH users/[id]/role y /status → `requireStepUp(session)` (D5:
 * NO aplica a change-password, que ya exige el password actual).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "No autenticado", code: "UNAUTHENTICATED" }, { status: 401 });
    }
    if (session.user.status === "LOCKED") {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const parsedBody = stepUpVerifySchema.safeParse(await request.json().catch(() => null));
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsedBody.error.errors },
        { status: 400 }
      );
    }

    const rl = checkAuthRateLimit(request, "step-up");
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Demasiados intentos. Intente nuevamente más tarde." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
      );
    }

    const user = await db.query.users.findFirst({ where: eq(users.id, session.user.id) });
    if (!user) {
      return NextResponse.json({ error: "No autenticado", code: "UNAUTHENTICATED" }, { status: 401 });
    }

    const passwordsMatch =
      isBcryptHash(user.passwordHash) &&
      (await comparePassword(parsedBody.data.password, user.passwordHash));
    if (!passwordsMatch) {
      return NextResponse.json({ error: "Contraseña incorrecta" }, { status: 400 });
    }

    const stepUpVerifiedAt = Date.now();
    const { ipAddress, userAgent } = extractRequestContext(request);
    await auditStepUpVerified(user.id, parsedBody.data.action, { ipAddress, userAgent });

    const ttlMinutes = STEP_UP_TTL_MINUTES();
    const response = NextResponse.json(
      {
        ok: true,
        stepUpVerifiedAt,
        expiresAt: new Date(stepUpVerifiedAt + ttlMinutes * 60_000).toISOString(),
      },
      { status: 200 }
    );
    response.cookies.set(STEP_UP_COOKIE, createStepUpCookieValue(user.id, stepUpVerifiedAt), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ttlMinutes * 60,
    });
    return response;
  } catch (error) {
    console.error("[auth/step-up/verify] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
