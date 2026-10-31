import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { entitiesQuerySchema } from "@/lib/validations/translations";
import { capabilityForEntity, isEntityType } from "@/lib/i18n/entity-fields";
import { listEntities } from "@/lib/i18n/source-resolver";

export const runtime = "nodejs";

/**
 * GET /api/admin/translations/entities — entidades de un tipo para el picker
 * del panel (`?entityType`). Guard dinámico ANTES de parse/DB (§2.2): la
 * capability la fija el entityType crudo (inválido → default marketing.content
 * → luego Zod responde 400).
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawType = searchParams.get("entityType");
    const session = await auth();
    const capability = isEntityType(rawType) ? capabilityForEntity(rawType) : "marketing.content";
    const guardError = guardAdmin(session, capability);
    if (guardError) return guardError;

    const { entityType } = entitiesQuerySchema.parse({
      entityType: rawType ?? undefined,
    });

    const entities = await listEntities(entityType);
    return NextResponse.json(
      { entities },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.errors },
        { status: 400 },
      );
    }
    console.error("[admin/translations/entities] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
