import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { rubricIdParamsSchema } from "@/lib/validations/rubric";
import { getEvaluationById } from "@/lib/db/queries/evaluations";
import { getRubricById } from "@/lib/db/queries/rubric";
import { getUserByIdSafe } from "@/lib/db/queries/users";
import { getBrandSettings } from "@/lib/rubric/branding";
import { generateEvaluationPdf, type PdfScoreRow } from "@/lib/rubric/pdf";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * GET /api/admin/evaluations/[id]/pdf — export PDF de una evaluación
 * PUBLICADA (technical-design §7.2, AC7). 400 draft · 404 inexistente ·
 * 200 `application/pdf` + `Cache-Control: no-store`. Branding de
 * marketing_settings (§6.1, nunca lanza → default). Lectura: sin auditoría.
 */
export async function GET(request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const parsedParams = rubricIdParamsSchema.safeParse({ id });
    if (!parsedParams.success) {
      return NextResponse.json({ error: "Datos inválidos", details: parsedParams.error.issues }, { status: 400 });
    }

    const detail = await getEvaluationById(id);
    if (!detail) {
      return NextResponse.json({ error: "Evaluación no encontrada" }, { status: 404 });
    }
    if (detail.evaluation.status !== "published") {
      return NextResponse.json(
        { error: "Solo se puede exportar una evaluación publicada", code: "NOT_PUBLISHED" },
        { status: 400 }
      );
    }

    const rubricDetail = await getRubricById(detail.evaluation.rubricId);
    if (!rubricDetail) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }

    const [subject, evaluator, brand] = await Promise.all([
      getUserByIdSafe(detail.evaluation.subjectId),
      getUserByIdSafe(detail.evaluation.evaluatorId),
      getBrandSettings(),
    ]);

    const scores: PdfScoreRow[] = detail.scores.map((s) => ({
      criteriaName: s.criterionName,
      score: s.score,
      maxScore: 4,
      comment: s.comment,
    }));

    const buffer = await generateEvaluationPdf({
      evaluation: detail.evaluation,
      rubric: { id: rubricDetail.rubric.id, title: rubricDetail.rubric.title },
      scores,
      brand: { color: brand.color, logoUrl: brand.logoUrl, name: brand.name },
      subject: subject
        ? { firstName: subject.firstName, lastName: subject.lastName, email: subject.email }
        : undefined,
      evaluator: evaluator
        ? { firstName: evaluator.firstName, lastName: evaluator.lastName, email: evaluator.email }
        : undefined,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="evaluacion-${id}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[admin/evaluations/[id]/pdf] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
