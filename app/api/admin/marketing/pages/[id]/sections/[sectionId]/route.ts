import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditDelete, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";
import {
  deleteDraftSection,
  deleteSection,
  getDraftSectionById,
  getPageById,
  getSectionById,
  hasDraft,
  updateSection,
  upsertDraftSection,
} from "@/lib/db/queries/marketing";
import { BLOCK_TYPE_REGISTRY, parseBlockConfig, type BlockType } from "@/lib/marketing/schemas/blocks";
import { auditDraftAutoCreate, resolveSectionsTarget, runDraftMutation, type DraftTarget } from "@/lib/marketing/draft-resolver";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";

export const runtime = "nodejs";

const BLOCK_TYPES = Object.keys(BLOCK_TYPE_REGISTRY) as BlockType[];

const patchSectionSchema = z.object({
  blockType: z.enum(BLOCK_TYPES as [BlockType, ...BlockType[]]).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

type RouteParams = Promise<{ id: string; sectionId: string }>;

/**
 * Resuelve la sección ACTIVA según el destino: draft → scope de página sobre el
 * borrador (una sección nueva solo-draft no existe en live); live → getSectionById.
 */
async function resolveOldSection(pageId: string, sectionId: string, target: DraftTarget) {
  return target.mode === "draft"
    ? await getDraftSectionById(pageId, sectionId)
    : await getSectionById(sectionId);
}

/**
 * PATCH /api/admin/marketing/pages/[id]/sections/[sectionId]
 * Actualiza blockType y/o config de una sección (config validada contra el blockType resultante).
 * Draft-aware (Fase J): en página published con borrador edita la fila draft (flag `draft: true`).
 */
export async function PATCH(request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id, sectionId } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const target = resolveSectionsTarget(page, await hasDraft(id));
    const oldSection = await resolveOldSection(id, sectionId, target);
    if (!oldSection || oldSection.pageId !== id) {
      return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });
    }

    const body = await request.json();
    const validated = patchSectionSchema.parse(body);

    const nextBlockType: BlockType = validated.blockType ?? oldSection.blockType;
    const updateData: Record<string, unknown> = { blockType: nextBlockType };
    let nextConfig = oldSection.config;
    if (validated.config !== undefined) {
      const parsed = parseBlockConfig(nextBlockType, validated.config);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      nextConfig = parsed.data;
      updateData.config = parsed.data;
    }

    const { result: section, draft, autoInitSections } = await runDraftMutation(page, target, {
      live: () => updateSection(sectionId, updateData),
      // Pre-validado contra el borrador (resolveOldSection) → el upsert hace UPDATE in-place.
      draft: (tx) =>
        upsertDraftSection(
          id,
          { id: sectionId, blockType: nextBlockType, config: nextConfig, sortOrder: oldSection.sortOrder },
          tx
        ),
    });

    if (autoInitSections > 0) {
      await auditDraftAutoCreate(id, autoInitSections, {
        userId: session!.user.id,
        ...extractRequestContext(request),
      });
    }

    await auditUpdate(
      "marketing_section",
      sectionId,
      { blockType: oldSection.blockType, config: oldSection.config } as Record<string, any>,
      { blockType: section.blockType, config: section.config } as Record<string, any>,
      {
        userId: session!.user.id,
        ...extractRequestContext(request),
        ...(draft ? { metadata: { draft: true } } : {}),
      }
    );

    if (!draft) revalidateMarketing(invalidateForEntity('page', page.slug));

    return NextResponse.json({ section, ...(draft ? { draft: true } : {}) }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.errors }, { status: 400 });
    }
    console.error("[admin/marketing/sections/[sectionId]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/marketing/pages/[id]/sections/[sectionId]
 * Draft-aware (Fase J): borra la fila draft activa si la página tiene borrador; si no, la live.
 */
export async function DELETE(_request: NextRequest, { params }: { params: RouteParams }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id, sectionId } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const target = resolveSectionsTarget(page, await hasDraft(id));
    const oldSection = await resolveOldSection(id, sectionId, target);
    if (!oldSection || oldSection.pageId !== id) {
      return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });
    }

    const { draft, autoInitSections } = await runDraftMutation(page, target, {
      live: () => deleteSection(sectionId),
      draft: (tx) => deleteDraftSection(id, sectionId, tx),
    });

    if (autoInitSections > 0) {
      await auditDraftAutoCreate(id, autoInitSections, {
        userId: session!.user.id,
        ...extractRequestContext(_request),
      });
    }

    await auditDelete(
      "marketing_section",
      sectionId,
      { blockType: oldSection.blockType, config: oldSection.config } as Record<string, any>,
      {
        userId: session!.user.id,
        ...extractRequestContext(_request),
        ...(draft ? { metadata: { draft: true } } : {}),
      }
    );

    if (!draft) revalidateMarketing(invalidateForEntity('page', page.slug));

    return NextResponse.json({ success: true, ...(draft ? { draft: true } : {}) }, { status: 200 });
  } catch (error) {
    console.error("[admin/marketing/sections/[sectionId]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
