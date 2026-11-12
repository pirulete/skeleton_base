import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { evaluationSaveSchema, rubricIdParamsSchema } from "@/lib/validations/rubric";
import { getEvaluationById, updateEvaluationScores } from "@/lib/db/queries/evaluations";
import { getRubricById } from "@/lib/db/queries/rubric";
import { auditEvaluationUpdated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * GET /api/admin/evaluations/[id] — detalle con scores enriquecidos
 * (criterionName/levelName). 400 uuid malformado · 404 inexistente.
 */
export async function GET(_request: NextRequest, { params }: { params: RouteParams }) {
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

    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    console.error("[admin/evaluations/[id]] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/evaluations/[id] — guarda el set de scores de un draft y
 * recalcula `totalScore` desde `rubric_levels.score`.
 * 400 Zod · 400 `criteriaId`/`levelId` ajenos a la rúbrica (obs-3: un
 * criteriaId de otra rúbrica pasaría la FK y entraría en el total) · 404 ·
 * 409 `NOT_DRAFT`. Audit post-commit `evaluation_updated`.
 */
export async function PATCH(request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const parsedParams = rubricIdParamsSchema.safeParse({ id });
    if (!parsedParams.success) {
      return NextResponse.json({ error: "Datos inválidos", details: parsedParams.error.issues }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const parsed = evaluationSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const detail = await getEvaluationById(id);
    if (!detail) {
      return NextResponse.json({ error: "Evaluación no encontrada" }, { status: 404 });
    }
    if (detail.evaluation.status !== "draft") {
      return NextResponse.json(
        { error: "Solo se pueden editar evaluaciones en borrador", code: "NOT_DRAFT" },
        { status: 409 }
      );
    }

    // obs-3: criteriaId y levelId deben pertenecer a la rúbrica de ESTA
    // evaluación (ambos FK no-action: sin filtro sería score inflado o 23503).
    const rubricDetail = await getRubricById(detail.evaluation.rubricId);
    if (!rubricDetail) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }
    const criteriaIds = new Set(rubricDetail.criteria.map((c) => c.id));
    const levelIds = new Set(rubricDetail.levels.map((l) => l.id));
    const invalid: string[] = [];
    for (const entry of parsed.data.scores) {
      if (!criteriaIds.has(entry.criteriaId)) invalid.push(`criteriaId no pertenece a la rúbrica: ${entry.criteriaId}`);
      if (!levelIds.has(entry.levelId)) invalid.push(`levelId no pertenece a la rúbrica: ${entry.levelId}`);
    }
    if (invalid.length > 0) {
      return NextResponse.json({ error: "Datos inválidos", details: invalid }, { status: 400 });
    }

    const updated = await updateEvaluationScores(id, parsed.data);
    if (!updated) {
      return NextResponse.json(
        { error: "Solo se pueden editar evaluaciones en borrador", code: "NOT_DRAFT" },
        { status: 409 }
      );
    }

    await auditEvaluationUpdated(updated, {
      userId: session!.user.id,
      scoresCount: parsed.data.scores.length,
      ...extractRequestContext(request),
    });

    return NextResponse.json({ evaluation: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.issues }, { status: 400 });
    }
    console.error("[admin/evaluations/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
