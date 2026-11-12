import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { requireStepUp } from "@/lib/auth/step-up";
import { canAssignRole, wouldSelfDemote, wouldDemoteLastSuperAdmin } from "@/lib/auth/role-utils";
import { userRoleSchema, isUuid } from "@/lib/validations/user";
import { getUserByIdSafe, updateUserRole, countSuperAdmins } from "@/lib/db/queries/users";
import { auditUserUpdated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/users/[id]/role — cambio de rol (guard `users.manage`, Fase M §2.4).
 * Orden estricto de validación (siempre ANTES del update):
 * 404 → canAssignRole (defensivo) → 409 SELF_DEMOTE → 409 LAST_SUPER_ADMIN.
 * O2: `updateUserRole` devuelve null (TOCTOU) → 404 defensivo.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    // Fase N (§1.4): step-up fresco obligatorio — ANTES del parse. El cliente
    // mapea 403 STEP_UP_REQUIRED ⇒ modal de re-auth ⇒ reintento del mismo PATCH.
    const stepUpError = requireStepUp(session);
    if (stepUpError) return stepUpError;

    const parsedBody = userRoleSchema.safeParse(await request.json().catch(() => null));
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsedBody.error.issues },
        { status: 400 }
      );
    }
    const { role } = parsedBody.data;

    const { id } = await params;
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }
    const target = await getUserByIdSafe(id);
    if (!target) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    if (!canAssignRole(session!.user.role, role)) {
      // Defensivo: el guard ya exige users.manage (SUPER_ADMIN).
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    if (wouldSelfDemote(session!.user.id, target.id, role)) {
      return NextResponse.json({ error: "SELF_DEMOTE" }, { status: 409 });
    }

    if (wouldDemoteLastSuperAdmin(target.role, role, await countSuperAdmins())) {
      return NextResponse.json({ error: "LAST_SUPER_ADMIN" }, { status: 409 });
    }

    const updated = await updateUserRole(target.id, role);
    if (!updated) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    await auditUserUpdated(
      target.id,
      session!.user.id,
      "role",
      target.role,
      updated.role,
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
    console.error("[admin/users/:id/role] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
