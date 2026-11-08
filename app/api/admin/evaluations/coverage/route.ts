import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { evaluationCoverageQuerySchema } from "@/lib/validations/rubric";
import { getCoverage } from "@/lib/db/queries/evaluations";
import { getRubricById } from "@/lib/db/queries/rubric";
import { getUserByIdSafe } from "@/lib/db/queries/users";

export const runtime = "nodejs";

/**
 * GET /api/admin/evaluations/coverage?subjectId=&rubricId= — cobertura
 * advisory del sujeto (§5.2): rúbricas `active` vs publicadas +
 * `alreadyEvaluated` (soft-block D6) cuando se pregunta por una rúbrica.
 * 400 params · 404 subject/rúbrica inexistentes.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const parsed = evaluationCoverageQuerySchema.safeParse({
      subjectId: searchParams.get("subjectId") ?? undefined,
      rubricId: searchParams.get("rubricId") ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Query inválida", details: parsed.error.errors }, { status: 400 });
    }
    const { subjectId, rubricId } = parsed.data;

    const subject = await getUserByIdSafe(subjectId);
    if (!subject) {
      return NextResponse.json({ error: "Sujeto no encontrado" }, { status: 404 });
    }
    if (rubricId) {
      const rubric = await getRubricById(rubricId);
      if (!rubric) {
        return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
      }
    }

    const coverage = await getCoverage(subjectId, rubricId);
    return NextResponse.json(coverage, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Query inválida", details: error.errors }, { status: 400 });
    }
    console.error("[admin/evaluations/coverage] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
