import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { rubricCreateSchema, rubricListQuerySchema } from "@/lib/validations/rubric";
import { createRubric, listRubrics } from "@/lib/db/queries/rubric";
import { auditRubricCreated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * GET /api/admin/rubrics — listado paginado con counts de criterios/niveles
 * (guard `rubrics.manage`, ND-9: SUPER_ADMIN | ADMIN).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset, status } = rubricListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      status: searchParams.get("status") ?? undefined,
    });

    const { rubrics, total } = await listRubrics({ limit, offset, status });
    return NextResponse.json({ rubrics, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Query inválida", details: error.errors }, { status: 400 });
    }
    console.error("[admin/rubrics] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/rubrics — crea rúbrica en draft (201) en UNA tx:
 * 4 niveles fijos + criterios + 4 descriptors por criterio.
 * 400 Zod (0 criterios o descriptors ≠ 4). Audit post-commit `rubric_created`.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "rubrics.manage");
    if (guardError) return guardError;

    const body = await request.json().catch(() => null);
    const parsed = rubricCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const rubric = await createRubric({
      ownerId: session!.user.id,
      title: parsed.data.title,
      criteria: parsed.data.criteria,
    });

    await auditRubricCreated(rubric, {
      userId: session!.user.id,
      ...extractRequestContext(request),
    });

    return NextResponse.json({ rubric }, { status: 201 });
  } catch (error) {
    console.error("[admin/rubrics] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
