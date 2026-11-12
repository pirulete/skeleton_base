import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { sessionUserIdParamsSchema } from "@/lib/validations/sessions";
import { revokeSessionsByUserId } from "@/lib/db/queries/admin-sessions";
import { getUserByIdSafe } from "@/lib/db/queries/users";
import { auditSessionsRevoked, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/admin/sessions/user/[userId]/revoke — revoca TODAS las sesiones
 * de un usuario (guard `users.manage`, Fase O E4). 404 si el usuario no
 * existe (lookup previo). Un solo evento audit batch (sin spam de eventos).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const { userId } = sessionUserIdParamsSchema.parse(await params);

    const target = await getUserByIdSafe(userId);
    if (!target) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }

    const revoked = await revokeSessionsByUserId(userId);

    await auditSessionsRevoked(
      { targetUserId: userId, count: revoked.length },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    return NextResponse.json(
      { ok: true, revokedCount: revoked.length },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/sessions/user/[userId]/revoke] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
