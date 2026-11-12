import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { createTermSchema } from "@/lib/validations/terms";
import { createTermsVersion, getTermsVersionsWithCounts } from "@/lib/db/queries/terms";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * GET /api/admin/terms — lista de versiones con acceptanceCount y creator
 * (guard `marketing.settings`, D2). POST — crea versión en DRAFT (201;
 * `isCurrent=0`, `versionNumber` auto en la query) + audit CREATE.
 */
export async function GET() {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.settings");
    if (guardError) return guardError;

    const versions = await getTermsVersionsWithCounts();
    return NextResponse.json({ versions }, { status: 200 });
  } catch (error) {
    console.error("[admin/terms] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.settings");
    if (guardError) return guardError;

    const parsed = createTermSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const version = await createTermsVersion({
      ...parsed.data,
      createdBy: session!.user.id,
    });

    const { ipAddress, userAgent } = extractRequestContext(request);
    await auditCreate(
      "terms_versions",
      version.id,
      { versionNumber: version.versionNumber, title: version.title, isBlocking: version.isBlocking },
      { userId: session!.user.id, ipAddress, userAgent }
    );

    return NextResponse.json({ version }, { status: 201 });
  } catch (error) {
    console.error("[admin/terms] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
