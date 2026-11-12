import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { termsAcceptancesQuerySchema } from "@/lib/validations/terms";
import { getAcceptancesByVersion } from "@/lib/db/queries/terms";

export const runtime = "nodejs";

/**
 * GET /api/admin/terms/[id]/acceptances — aceptantes paginados con join a
 * users (email/nombre/ip/fecha, patrón O4 sin migración; guard
 * `marketing.settings`).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.settings");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset } = termsAcceptancesQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
    });

    const { id } = await params;
    const { acceptances, total } = await getAcceptancesByVersion(id, limit, offset);
    return NextResponse.json({ acceptances, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/terms/[id]/acceptances] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
