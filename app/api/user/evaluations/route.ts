import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import { subjectEvaluationListQuerySchema } from "@/lib/validations/rubric";
import { listSubjectEvaluations } from "@/lib/db/queries/evaluations";

export const runtime = "nodejs";

/**
 * GET /api/user/evaluations — evaluaciones PUBLICADAS propias del sujeto
 * (guardUser + ACTIVE, Fase R §7.1). Shape exacto del contrato:
 * `{evaluations: [{id, rubricTitle, version, totalScore, maxScore, publishedAt}]}`
 * ordenado por `publishedAt DESC`. Sin datos de terceros (anti-IDOR: el scope
 * es el `subjectId` de la sesión).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardUser(session);
    if (guardError) return guardError;
    if (session!.user.status !== "ACTIVE") {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const { limit, offset } = subjectEvaluationListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
    });

    const rows = await listSubjectEvaluations(session!.user.id, { limit, offset });
    const evaluations = rows.map(
      ({ id, rubricTitle, version, totalScore, maxScore, publishedAt }) => ({
        id,
        rubricTitle,
        version,
        totalScore,
        maxScore,
        publishedAt,
      })
    );

    return NextResponse.json({ evaluations }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Query inválida", details: error.issues }, { status: 400 });
    }
    console.error("[user/evaluations] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
