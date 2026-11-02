import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { rubricIdParamsSchema } from "@/lib/validations/rubric";
import { publishEvaluation } from "@/lib/db/queries/evaluations";
import { auditEvaluationPublished, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * POST /api/admin/evaluations/[id]/publish — publicación versionada en UNA tx
 * (technical-design §4.5 + ND-13): hard-block INCOMPLETE + warnings soft-block
 * ALREADY_PUBLISHED. 200 `{evaluation, warnings}` · 400 uuid · 404 ·
 * 409 `NOT_DRAFT` (doble submit) · 409 `INCOMPLETE` + missingCriteria ·
 * 409 `VERSION_CONFLICT` (23505 del índice único parcial → retry).
 * Audit post-commit `evaluation_published` (nunca dentro de la tx, ND-7).
 */
export async function POST(request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const parsedParams = rubricIdParamsSchema.safeParse({ id });
    if (!parsedParams.success) {
      return NextResponse.json({ error: "Datos inválidos", details: parsedParams.error.errors }, { status: 400 });
    }

    const result = await publishEvaluation(session!.user.id, id);

    if (!result.ok) {
      switch (result.reason) {
        case "not_found":
          return NextResponse.json({ error: "Evaluación no encontrada" }, { status: 404 });
        case "not_draft":
          return NextResponse.json(
            { error: "La evaluación ya fue publicada", code: "NOT_DRAFT" },
            { status: 409 }
          );
        case "incomplete":
          return NextResponse.json(
            {
              error: "Faltan criterios por evaluar",
              code: "INCOMPLETE",
              missingCriteria: result.missingCriteria,
            },
            { status: 409 }
          );
        case "version_conflict":
          return NextResponse.json(
            { error: "Conflicto de versión: otra publicación se adelantó, reintenta", code: "VERSION_CONFLICT" },
            { status: 409 }
          );
      }
    }

    await auditEvaluationPublished(result.evaluation, {
      userId: session!.user.id,
      warnings: result.warnings,
      ...extractRequestContext(request),
    });

    return NextResponse.json(
      { evaluation: result.evaluation, warnings: result.warnings },
      { status: 200 }
    );
  } catch (error) {
    console.error("[admin/evaluations/[id]/publish] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
