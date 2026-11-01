import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { updateTermSchema } from "@/lib/validations/terms";
import { getTermsVersionById, updateTermsVersion } from "@/lib/db/queries/terms";
import { auditUpdate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/terms/[id] — edita SOLO drafts (guard `marketing.settings`).
 * Orden: 404 inexistente → 409 ALREADY_PUBLISHED (el guard draft-only vive en
 * la route, D del design: `isCurrent===1` ⇒ la versión vigente es inmutable)
 * → update parcial → audit UPDATE.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.settings");
    if (guardError) return guardError;

    const parsed = updateTermSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const { id } = await params;
    const existing = await getTermsVersionById(id);
    if (!existing) {
      return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
    }
    if (existing.isCurrent === 1) {
      return NextResponse.json(
        { error: "La versión ya está publicada y no puede editarse", code: "ALREADY_PUBLISHED" },
        { status: 409 }
      );
    }

    const version = await updateTermsVersion(id, parsed.data);
    if (!version) {
      return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
    }

    const { ipAddress, userAgent } = extractRequestContext(request);
    await auditUpdate(
      "terms_versions",
      version.id,
      { title: existing.title, isBlocking: existing.isBlocking },
      { title: version.title, isBlocking: version.isBlocking },
      { userId: session!.user.id, ipAddress, userAgent }
    );

    return NextResponse.json({ version }, { status: 200 });
  } catch (error) {
    console.error("[admin/terms/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
