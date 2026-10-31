import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditDelete, extractRequestContext } from "@/lib/audit/helpers";
import { discardDraft, getPageById, listDraftSections } from "@/lib/db/queries/marketing";

export const runtime = "nodejs";

/**
 * POST /api/admin/marketing/pages/[id]/draft/discard — sin body.
 * Borra el borrador (discardDraft: FOR UPDATE, idempotente); el live NO se toca
 * → cero revalidación (la pública nunca cambió). Audit post-commit solo si descartó.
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

    const previousSections = await listDraftSections(id);
    const discarded = await discardDraft(id);

    if (discarded) {
      try {
        await auditDelete(
          "marketing_page_draft",
          id,
          { hasDraft: true, sectionCount: previousSections.length } as Record<string, any>,
          {
            userId: session!.user.id,
            ...extractRequestContext(request),
            metadata: { action: "draft_discarded", draft: false },
          }
        );
      } catch (error) {
        console.error("[admin/marketing/draft/discard] Audit falló (post-commit):", error);
      }
    }

    return NextResponse.json({ ok: true, hasDraft: false }, { status: 200 });
  } catch (error) {
    console.error("[admin/marketing/draft/discard] Error:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
