import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { requireStepUp } from "@/lib/auth/step-up";
import { userStatusSchema, isUuid } from "@/lib/validations/user";
import { getUserByIdSafe, updateUserStatus, countSuperAdmins } from "@/lib/db/queries/users";
import { auditUserUpdated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/users/[id]/status — lock/unlock (guard `users.manage`, Fase M §2.5/D8).
 * Input `["ACTIVE","LOCKED"]` (sin TEMPORARY: el admin no re-verifica emails).
 * Validación ANTES del update: 404 → 409 SELF_LOCK → 409 LAST_SUPER_ADMIN.
 * Lock surte efecto en el siguiente request del lockeado (D9: el `jwt`
 * callback relee status desde DB → los guards rechazan LOCKED).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    // Fase N (§1.4): step-up fresco obligatorio — ANTES del parse (ídem role).
    const stepUpError = requireStepUp(session);
    if (stepUpError) return stepUpError;

    const parsedBody = userStatusSchema.safeParse(await request.json().catch(() => null));
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsedBody.error.issues },
        { status: 400 }
      );
    }
    const { status } = parsedBody.data;

    const { id } = await params;
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }
    const target = await getUserByIdSafe(id);
    if (!target) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    if (status === "LOCKED" && session!.user.id === target.id) {
      return NextResponse.json({ error: "SELF_LOCK" }, { status: 409 });
    }

    if (
      status === "LOCKED" &&
      target.role === "SUPER_ADMIN" &&
      (await countSuperAdmins()) <= 1
    ) {
      return NextResponse.json({ error: "LAST_SUPER_ADMIN" }, { status: 409 });
    }

    const updated = await updateUserStatus(target.id, status);
    if (!updated) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    await auditUserUpdated(
      target.id,
      session!.user.id,
      "status",
      target.status,
      updated.status,
      extractRequestContext(request)
    );

    return NextResponse.json({ user: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/users/:id/status] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
