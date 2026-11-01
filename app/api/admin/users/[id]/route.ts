import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { isUuid } from "@/lib/validations/user";
import { getUserByIdSafe } from "@/lib/db/queries/users";

export const runtime = "nodejs";

/**
 * GET /api/admin/users/[id] — lectura single (guard `users.manage`, Fase M §2.3).
 * Un uuid inválido devuelve 404 (el lookup no filtra formato — no se expone
 * que el id sea malformado vs inexistente; sin isUuid, PG lanzaría 500).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const { id } = await params;
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }
    const user = await getUserByIdSafe(id);
    if (!user) {
      return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    }
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    console.error("[admin/users/:id] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
