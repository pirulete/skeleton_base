import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditListQuerySchema } from "@/lib/validations/audit";
import { listAuditLogs } from "@/lib/db/queries/audit";

export const runtime = "nodejs";

/**
 * GET /api/admin/audit — visor de auditoría (guard `audit.view`, Fase M §2.6).
 * SOLO lectura: no existe ningún POST/PATCH/DELETE en este directorio.
 * Filtros mapeados a columnas: actorId→userId, action→actionType,
 * from/to→createdAt (gte/lte). Fechas ISO inválidas → 400 Zod, no crash.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "audit.view");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const query = auditListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      actorId: searchParams.get("actorId") ?? undefined,
      action: searchParams.get("action") ?? undefined,
      category: searchParams.get("category") ?? undefined,
      targetUserId: searchParams.get("targetUserId") ?? undefined,
      from: searchParams.get("from") ?? undefined,
      to: searchParams.get("to") ?? undefined,
    });

    const { logs, total } = await listAuditLogs(query);
    return NextResponse.json({ logs, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/audit] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
