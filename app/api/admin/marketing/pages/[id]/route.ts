import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditDelete, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";
import { db } from "@/lib/db";
import {
  clearDraft,
  countPublishedPages,
  deletePage,
  getPageById,
  getPageBySlug,
  hasDraft,
  listDraftSections,
  updatePage,
} from "@/lib/db/queries/marketing";
import { listSectionsByPage } from "@/lib/db/queries/marketing";
import { pageUpdateSchema } from "@/lib/marketing/schemas/entities";
import { isReservedSlug } from "@/lib/marketing/reserved-slugs";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";

export const runtime = "nodejs";

function homeGuardError(): NextResponse {
  return NextResponse.json(
    { error: "No se puede quitar la única página publicada 'home'" },
    { status: 400 }
  );
}

/**
 * GET /api/admin/marketing/pages/[id]
 * Devuelve la página con sus secciones ordenadas + flag `hasDraft`.
 * O3: con borrador activo, `sections` son las filas DRAFT (el estado que ve el
 * editor y el preview); sin borrador, las filas live (contrato previo intacto).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }
    const draftActive = await hasDraft(id);
    const sections = draftActive ? await listDraftSections(id) : await listSectionsByPage(id);

    return NextResponse.json({ page, sections, hasDraft: draftActive }, { status: 200 });
  } catch (error) {
    console.error("[admin/marketing/pages/[id]] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/marketing/pages/[id]
 * Actualiza campos de la página. Revalida caché de slug viejo y nuevo.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id } = await params;
    const oldPage = await getPageById(id);
    if (!oldPage) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const body = await request.json();
    const validated = pageUpdateSchema.parse(body);

    if (validated.slug) {
      if (isReservedSlug(validated.slug)) {
        return NextResponse.json({ error: "Slug reservado para rutas del sistema" }, { status: 400 });
      }
      const existing = await getPageBySlug(validated.slug);
      if (existing && existing.page.id !== id) {
        return NextResponse.json({ error: "Ya existe una página con ese slug" }, { status: 409 });
      }
      // Home guard: no renombrar 'home' si es la única página publicada
      if (oldPage.slug === 'home' && oldPage.status === 'published' && validated.slug !== 'home') {
        const published = await countPublishedPages();
        if (published <= 1) return homeGuardError();
      }
    }

    // Fase J: despublicar con borrador activo → clearDraft en la MISMA tx del
    // cambio de status (un borrador sin página publicada no tiene sentido).
    const unpublishingWithDraft =
      oldPage.status === "published" &&
      validated.status === "draft" &&
      Boolean(oldPage.draftStartedAt);

    const page = unpublishingWithDraft
      ? await db.transaction(async (tx) => {
          const updated = await updatePage(id, validated, tx);
          await clearDraft(id, tx);
          return updated;
        })
      : await updatePage(id, validated);

    await auditUpdate(
      "marketing_page",
      id,
      { slug: oldPage.slug, title: oldPage.title, status: oldPage.status } as Record<string, any>,
      validated as unknown as Record<string, any>,
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    if (unpublishingWithDraft) {
      await auditUpdate(
        "marketing_page_draft",
        id,
        { hasDraft: true } as Record<string, any>,
        { hasDraft: false } as Record<string, any>,
        {
          userId: session!.user.id,
          ...extractRequestContext(request),
          metadata: { action: "discard_on_unpublish", draft: false },
        }
      );
    }

    const tags = new Set<string>([
      ...invalidateForEntity('page', oldPage.slug),
      ...invalidateForEntity('page', page.slug),
      ...(oldPage.slug === 'home' || page.slug === 'home' ? invalidateForEntity('navigation') : []),
    ]);
    revalidateMarketing([...tags]);

    return NextResponse.json({ page }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.errors }, { status: 400 });
    }
    console.error("[admin/marketing/pages/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/marketing/pages/[id]
 * Borra la página (las secciones caen en cascada). Home guard: no borrar
 * la única página publicada 'home'.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id } = await params;
    const oldPage = await getPageById(id);
    if (!oldPage) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    if (oldPage.slug === 'home' && oldPage.status === 'published') {
      const published = await countPublishedPages();
      if (published <= 1) return homeGuardError();
    }

    await deletePage(id);

    await auditDelete(
      "marketing_page",
      id,
      { slug: oldPage.slug, title: oldPage.title, status: oldPage.status } as Record<string, any>,
      { userId: session!.user.id, ...extractRequestContext(_request) }
    );

    revalidateMarketing([
      ...invalidateForEntity('page', oldPage.slug),
      ...(oldPage.slug === 'home' ? invalidateForEntity('navigation') : []),
    ]);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[admin/marketing/pages/[id]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
