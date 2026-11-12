import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { sessionListQuerySchema } from "@/lib/validations/sessions";
import { listSessions } from "@/lib/db/queries/admin-sessions";

export const runtime = "nodejs";

/**
 * GET /api/admin/sessions — listado paginado (guard `users.manage`, Fase O E4).
 * Shape `{ sessions, total }`; select seguro SIN `token`. `status=active`
 * (default) filtra expiresAt > now().
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const query = sessionListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      userId: searchParams.get("userId") ?? undefined,
      status: searchParams.get("status") ?? undefined,
    });

    const { sessions, total } = await listSessions(query);
    return NextResponse.json(
      { sessions, total },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/sessions] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
