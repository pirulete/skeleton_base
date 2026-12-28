import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { adminNotificationListQuerySchema } from "@/lib/validations/notifications";
import { listNotificationsAdmin } from "@/lib/db/queries/notifications";

export const runtime = "nodejs";

/**
 * GET /api/admin/notifications/recent — listado cross-user de notificaciones
 * (fix Fase 2.7). Guard `notifications.manage`. Solo lectura: cero mutaciones.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "notifications.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset } = adminNotificationListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
    });

    const { notifications, total } = await listNotificationsAdmin({ limit, offset });
    return NextResponse.json({ notifications, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/notifications/recent] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
