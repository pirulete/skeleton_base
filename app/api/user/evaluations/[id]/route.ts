import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import { isUuidParam } from "@/lib/validations/rubric";
import { getSubjectEvaluationById } from "@/lib/db/queries/evaluations";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * GET /api/user/evaluations/[id] — detalle read-only de una evaluación
 * PUBLICADA propia (guardUser + ACTIVE). Anti-IDOR estricto (§7.1): ajena,
 * draft propia, id inexistente o malformado → 404 (sin enumeración).
 */
export async function GET(_request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardUser(session);
    if (guardError) return guardError;
    if (session!.user.status !== "ACTIVE") {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { id } = await params;
    if (!isUuidParam(id)) {
      return NextResponse.json({ error: "Evaluación no encontrada" }, { status: 404 });
    }

    const detail = await getSubjectEvaluationById(session!.user.id, id);
    if (!detail) {
      return NextResponse.json({ error: "Evaluación no encontrada" }, { status: 404 });
    }

    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    console.error("[user/evaluations/[id]] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
