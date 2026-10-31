import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditUpdate, extractRequestContext } from "@/lib/audit/helpers";
import { getPageById, promoteDraft } from "@/lib/db/queries/marketing";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";

export const runtime = "nodejs";

/**
 * POST /api/admin/marketing/pages/[id]/draft/publish — sin body.
 * Promueve el borrador a live en UNA tx (promoteDraft: FOR UPDATE, uuids live
 * preservados, idempotente). Efectos post-commit y solo si `promoted`:
 * audit `marketing_page_draft` (UPDATE) + revalidación de la caché de la página.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "marketing.content");
    if (guardError) return guardError;

    const { id } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const { promoted, stats } = await promoteDraft(id);

    if (promoted) {
      try {
        await auditUpdate(
          "marketing_page_draft",
          id,
          { hasDraft: true } as Record<string, any>,
          { hasDraft: false, promoted, stats } as Record<string, any>,
          {
            userId: session!.user.id,
            ...extractRequestContext(request),
            metadata: { action: "draft_published", draft: false, promoted },
          }
        );
      } catch (error) {
        console.error("[admin/marketing/draft/publish] Audit falló (post-commit):", error);
      }
      try {
        revalidateMarketing(invalidateForEntity("page", page.slug));
      } catch (error) {
        console.error("[admin/marketing/draft/publish] Revalidación falló (post-commit):", error);
      }
    }

    return NextResponse.json({ ok: true, hasDraft: false, promoted, stats }, { status: 200 });
  } catch (error) {
    console.error("[admin/marketing/draft/publish] Error:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
