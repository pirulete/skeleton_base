import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { validatePasswordChange } from "@/lib/auth/admin-guard";
import { changePasswordSchema } from "@/lib/validations/password";
import { verifyAndUpdatePassword } from "@/lib/db/queries/auth";
import { updateUserStatus } from "@/lib/db/queries/users";
import { auditChangePassword, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/user/change-password — cambio propio (Fase M §2.7/D2/D7).
 * Guard `validatePasswordChange`: 401 sin sesión, 403 LOCKED, 403 TEMPORARY
 * sin claim (su flujo es /verify-email). Exige el password actual (D7:
 * `changePasswordSchema` + `verifyAndUpdatePassword` hace bcrypt.compare).
 * Si el usuario era TEMPORARY (claim activo) → status ACTIVE post-commit:
 * es el único "reset" de la derivación mustChangePassword (D2).
 * Cualquier throw de verifyAndUpdatePassword → 400 PASSWORD_INCORRECT
 * genérico (sin filtrar el mensaje interno de bcrypt).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = validatePasswordChange(session);
    if (guardError) return guardError;

    const body = await request.json();
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const { currentPassword, newPassword } = parsed.data;

    try {
      await verifyAndUpdatePassword(session!.user.id, currentPassword, newPassword);
    } catch {
      return NextResponse.json({ error: "PASSWORD_INCORRECT" }, { status: 400 });
    }

    // D2: TEMPORARY + verificado (claim activo) → ACTIVE. El emailVerifiedAt
    // NO se toca. En el siguiente request el jwt refresh recalcula el claim.
    if (session!.user.status === "TEMPORARY") {
      await updateUserStatus(session!.user.id, "ACTIVE");
    }

    const { ipAddress, userAgent } = extractRequestContext(request);
    await auditChangePassword(session!.user.id, ipAddress, userAgent);

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[user/change-password] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
