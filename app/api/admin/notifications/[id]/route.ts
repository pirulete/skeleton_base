import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import {
  deleteNotificationAdmin,
  getNotificationById,
} from "@/lib/db/queries/notifications";
import { auditNotificationDeleted, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * DELETE /api/admin/notifications/[id] — retracto admin de una notificación
 * (fix Fase 2.7). Guard `notifications.manage` + auditoría `NOTIFICATION_DELETED`
 * con los valores viejos (la fila sale de `notifications`, la historia queda
 * en `audit_logs`). 404 si no existe (también si el id es malformado).
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "notifications.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const existing = await getNotificationById(id);
    if (!existing) {
      return NextResponse.json({ error: "Notificación no encontrada" }, { status: 404 });
    }

    const deleted = await deleteNotificationAdmin(id);
    if (!deleted) {
      return NextResponse.json({ error: "Notificación no encontrada" }, { status: 404 });
    }

    const { ipAddress, userAgent } = extractRequestContext(_request);
    await auditNotificationDeleted(
      id,
      { title: existing.title, category: existing.category, userId: existing.userId },
      session!.user.id as string,
      { ipAddress, userAgent, metadata: { deletedByRole: session!.user.role } }
    );

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[admin/notifications/[id]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
