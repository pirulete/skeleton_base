import { handlers } from "@/auth";
import { NextRequest, NextResponse } from "next/server";
import { checkAuthRateLimit } from "@/lib/rate-limit";

// Requerido porque Auth.js usa crypto de Node.js
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  return handlers.GET(request);
}

/**
 * POST con rate-limit defense-in-depth en el callback de credenciales
 * (fix Fase 0.2).
 *
 * El preflight /api/auth/signin ya aplica rate-limit + failedAttempts→LOCKED,
 * pero el cliente (signIn de next-auth/react) y un atacante pueden pegar
 * DIRECTAMENTE a /api/auth/callback/credentials sin pasar por el preflight:
 * sin este wrapper el brute-force era ilimitado por IP.
 *
 * Solo se limita el callback de credenciales; el resto de subrutas Auth.js
 * (session, csrf, signout…) delegan sin límite para no romper flujos.
 */
export async function POST(request: NextRequest) {
  if (request.nextUrl.pathname.endsWith("/callback/credentials")) {
    const rl = checkAuthRateLimit(request, "credentials");
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Demasiados intentos de inicio de sesión. Intente nuevamente más tarde." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
      );
    }
  }

  return handlers.POST(request);
}
