import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { evaluationSeriesQuerySchema } from "@/lib/validations/rubric";
import { listEvaluationSeries } from "@/lib/db/queries/evaluations";
import { getRubricById } from "@/lib/db/queries/rubric";
import { getUserByIdSafe } from "@/lib/db/queries/users";
import { computeTrend } from "@/lib/rubric/evolution";

export const runtime = "nodejs";

/**
 * GET /api/admin/evaluations/series?subjectId=&rubricId= — serie histórica
 * completa (todos los statuses, `version ASC NULLS LAST`) + `trend` calculado
 * con `computeTrend` sobre los totales publicados ASC.
 * 400 params · 404 subject/rúbrica inexistentes.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const parsed = evaluationSeriesQuerySchema.safeParse({
      subjectId: searchParams.get("subjectId") ?? undefined,
      rubricId: searchParams.get("rubricId") ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Query inválida", details: parsed.error.issues }, { status: 400 });
    }
    const { subjectId, rubricId } = parsed.data;

    const [subject, rubric] = await Promise.all([getUserByIdSafe(subjectId), getRubricById(rubricId)]);
    if (!subject) {
      return NextResponse.json({ error: "Sujeto no encontrado" }, { status: 404 });
    }
    if (!rubric) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }

    const series = await listEvaluationSeries(subjectId, rubricId);
    // Tendencia solo sobre publicadas con total (drafts = NULLS LAST, sin peso).
    const publishedTotals = series
      .filter((item) => item.status === "published" && item.totalScore !== null)
      .map((item) => item.totalScore as number);
    const trend = computeTrend(publishedTotals);

    return NextResponse.json({ series, trend }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Query inválida", details: error.issues }, { status: 400 });
    }
    console.error("[admin/evaluations/series] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
