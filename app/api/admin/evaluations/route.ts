import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { evaluationCreateSchema, evaluationListQuerySchema } from "@/lib/validations/rubric";
import { createEvaluation, listEvaluations } from "@/lib/db/queries/evaluations";
import { getRubricById } from "@/lib/db/queries/rubric";
import { getUserByIdSafe } from "@/lib/db/queries/users";
import { auditEvaluationCreated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * GET /api/admin/evaluations — listado paginado con subjectName/rubricTitle
 * y filtros status/subjectId/rubricId (guard `rubrics.manage`).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset, status, subjectId, rubricId } = evaluationListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      status: searchParams.get("status") ?? undefined,
      subjectId: searchParams.get("subjectId") ?? undefined,
      rubricId: searchParams.get("rubricId") ?? undefined,
    });

    const { evaluations, total } = await listEvaluations({ limit, offset, status, subjectId, rubricId });
    return NextResponse.json({ evaluations, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Query inválida", details: error.errors }, { status: 400 });
    }
    console.error("[admin/evaluations] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/evaluations — crea draft (201). `evaluatorId` = sesión (ND-3:
 * evaluador es metadato, no ACL). Validación en orden (§7.1):
 * 404 rúbrica/sujeto inexistente · 409 RUBRIC_NOT_ACTIVE (draft) ·
 * 409 RUBRIC_ARCHIVED · 409 SUBJECT_NOT_ACTIVE (solo ACTIVE seleccionable).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const body = await request.json().catch(() => null);
    const parsed = evaluationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }
    const { subjectId, rubricId } = parsed.data;

    const rubric = await getRubricById(rubricId);
    if (!rubric) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }
    if (rubric.rubric.status === "draft") {
      return NextResponse.json(
        { error: "La rúbrica debe estar activa para evaluar", code: "RUBRIC_NOT_ACTIVE" },
        { status: 409 }
      );
    }
    if (rubric.rubric.status === "archived") {
      return NextResponse.json(
        { error: "La rúbrica está archivada", code: "RUBRIC_ARCHIVED" },
        { status: 409 }
      );
    }

    const subject = await getUserByIdSafe(subjectId);
    if (!subject) {
      return NextResponse.json({ error: "Sujeto no encontrado" }, { status: 404 });
    }
    if (subject.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Solo se pueden evaluar sujetos activos", code: "SUBJECT_NOT_ACTIVE" },
        { status: 409 }
      );
    }

    const evaluation = await createEvaluation({
      subjectId,
      rubricId,
      evaluatorId: session!.user.id,
    });

    await auditEvaluationCreated(evaluation, {
      userId: session!.user.id,
      ...extractRequestContext(request),
    });

    return NextResponse.json({ evaluation }, { status: 201 });
  } catch (error) {
    console.error("[admin/evaluations] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
