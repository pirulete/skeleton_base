import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { sessionIdParamsSchema } from "@/lib/validations/sessions";
import { revokeSessionById } from "@/lib/db/queries/admin-sessions";
import { auditSessionsRevoked, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/admin/sessions/[id]/revoke — revoca 1 sesión (guard `users.manage`,
 * Fase O E4/D2: acción vía POST, sin alias DELETE).
 * D3: auto-revocación PERMITIDA — revocar la propia sesión es válido (la UI
 * confirma con texto explícito). Efecto: siguiente request del dueño cae a login.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const { id } = sessionIdParamsSchema.parse(await params);

    const revoked = await revokeSessionById(id);
    if (revoked.length === 0) {
      return NextResponse.json({ error: "Sesión no encontrada" }, { status: 404 });
    }

    // targetUserId = dueño de la sesión revocada (no el actor).
    await auditSessionsRevoked(
      { targetUserId: revoked[0].userId, count: 1 },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    return NextResponse.json(
      { ok: true, revoked: 1, session: { id: revoked[0].id, userId: revoked[0].userId } },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/sessions/[id]/revoke] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
