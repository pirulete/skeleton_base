import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import { acceptTermSchema } from "@/lib/validations/terms";
import {
  acceptTermsVersion,
  getCurrentTermsVersion,
  hasUserAcceptedCurrentTerms,
} from "@/lib/db/queries/terms";
import { auditTermsAccepted, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/user/terms/accept — acepta la versión vigente (Fase N, §1.2).
 * Guard: 401 sin sesión → 403 status ≠ ACTIVE (TEMPORARY no acepta; claim
 * solo es true para ACTIVE) → 400 Zod → 400 VERSION_NOT_CURRENT (D8: el check
 * `termsVersionId === current.id` vive en la route) → idempotente (ya aceptada
 * ⇒ la fila existente, sin doble insert ni audit duplicado) → 200.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardUser(session);
    if (guardError) return guardError;

    if (session!.user.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Debe verificar su email para aceptar los Términos" },
        { status: 403 }
      );
    }

    const parsed = acceptTermSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const current = await getCurrentTermsVersion();
    if (!current || current.id !== parsed.data.termsVersionId) {
      return NextResponse.json(
        { error: "La versión ya no es la vigente", code: "VERSION_NOT_CURRENT" },
        { status: 400 }
      );
    }

    const alreadyAccepted = await hasUserAcceptedCurrentTerms(session!.user.id);
    const { ipAddress, userAgent } = extractRequestContext(request);
    const acceptance = await acceptTermsVersion(
      session!.user.id,
      current.id,
      ipAddress,
      userAgent
    );

    if (!alreadyAccepted) {
      await auditTermsAccepted(session!.user.id, current.id, { ipAddress, userAgent });
    }

    return NextResponse.json({ acceptance }, { status: 200 });
  } catch (error) {
    console.error("[user/terms/accept] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
