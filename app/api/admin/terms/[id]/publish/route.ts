import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { getTermsVersionById, publishTermsVersion } from "@/lib/db/queries/terms";
import { auditTermsVersionPublished, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/admin/terms/[id]/publish — publica la versión vigente (guard
 * `marketing.settings`). Idempotente: si ya es `isCurrent===1` responde 200
 * sin audit duplicado; `publishTermsVersion` hace el flip de la anterior en la
 * MISMA tx. Defensivo 404 si la query publish no devuelve fila.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.settings");
    if (guardError) return guardError;

    const { id } = await params;
    const existing = await getTermsVersionById(id);
    if (!existing) {
      return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
    }
    if (existing.isCurrent === 1) {
      // Idempotente: ya vigente, sin audit duplicado.
      return NextResponse.json({ version: existing }, { status: 200 });
    }

    const published = await publishTermsVersion(id);
    if (!published) {
      return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
    }

    const { ipAddress, userAgent } = extractRequestContext(_request);
    await auditTermsVersionPublished(
      session!.user.id,
      published.id,
      published.versionNumber,
      { ipAddress, userAgent }
    );

    return NextResponse.json({ version: published }, { status: 200 });
  } catch (error) {
    console.error("[admin/terms/[id]/publish] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
