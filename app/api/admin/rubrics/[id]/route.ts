import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { rubricIdParamsSchema, rubricUpdateSchema } from "@/lib/validations/rubric";
import { getRubricById, updateRubric } from "@/lib/db/queries/rubric";
import {
  auditRubricArchived,
  auditRubricUpdated,
  extractRequestContext,
} from "@/lib/audit/helpers";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * GET /api/admin/rubrics/[id] — detalle completo (levels/criteria/descriptors
 * por sortOrder). 400 uuid malformado · 404 inexistente.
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

    const detail = await getRubricById(id);
    if (!detail) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }

    return NextResponse.json(detail, { status: 200 });
  } catch (error) {
    console.error("[admin/rubrics/[id]] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/rubrics/[id] — título/status y, opcionalmente, la matriz
 * de criterios. 404 · 409 `RUBRIC_LOCKED` (matriz con evaluaciones, ND-4).
 * Audit post-commit: `rubric_archived` si status→archived, si no `rubric_updated`.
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
    const parsed = rubricUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await getRubricById(id);
    if (!existing) {
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }

    const result = await updateRubric(id, parsed.data);
    if (!result.ok) {
      if (result.reason === "rubric_locked") {
        return NextResponse.json(
          { error: "La rúbrica tiene evaluaciones asociadas: su matriz es inmutable", code: "RUBRIC_LOCKED" },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: "Rúbrica no encontrada" }, { status: 404 });
    }

    const context = { userId: session!.user.id, ...extractRequestContext(request) };
    if (parsed.data.status === "archived" && existing.rubric.status !== "archived") {
      await auditRubricArchived(result.rubric, context);
    } else {
      await auditRubricUpdated(
        result.rubric,
        {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
          ...(parsed.data.criteria !== undefined ? { criteriaCount: parsed.data.criteria.length } : {}),
        },
        context
      );
    }

    return NextResponse.json({ rubric: result.rubric }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.issues }, { status: 400 });
    }
    console.error("[admin/rubrics/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
