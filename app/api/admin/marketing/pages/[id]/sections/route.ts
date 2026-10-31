import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { auditCreate, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";
import {
  createSection,
  getPageById,
  hasDraft,
  reorderDraftSections,
  reorderSections,
  draftSectionIdsBelongToPage,
  sectionIdsBelongToPage,
  upsertDraftSection,
} from "@/lib/db/queries/marketing";
import { BLOCK_TYPE_REGISTRY, parseBlockConfig, type BlockType } from "@/lib/marketing/schemas/blocks";
import { auditDraftAutoCreate, resolveSectionsTarget, runDraftMutation } from "@/lib/marketing/draft-resolver";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";

export const runtime = "nodejs";

const BLOCK_TYPES = Object.keys(BLOCK_TYPE_REGISTRY) as BlockType[];

const createSectionSchema = z.object({
  blockType: z.enum(BLOCK_TYPES as [BlockType, ...BlockType[]]),
  config: z.record(z.string(), z.unknown()),
  sortOrder: z.number().int().min(0).optional(),
});

const reorderSchema = z.object({
  sectionIds: z.array(z.string().uuid()).min(1, 'Lista de secciones requerida'),
});

/**
 * POST /api/admin/marketing/pages/[id]/sections
 * Agrega una sección a la página. Config validada contra el schema del blockType.
 * Draft-aware (Fase J): en página published la escritura cae en el borrador
 * (auto-init en la 1ª mutación) — flag aditivo `draft: true` en ese caso.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const body = await request.json();
    const validated = createSectionSchema.parse(body);

    const parsed = parseBlockConfig(validated.blockType, validated.config);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const target = resolveSectionsTarget(page, await hasDraft(id));
    const { result: section, draft, autoInitSections } = await runDraftMutation(page, target, {
      live: () =>
        createSection(id, {
          blockType: validated.blockType,
          config: parsed.data,
          sortOrder: validated.sortOrder ?? 0,
        }),
      draft: (tx) =>
        upsertDraftSection(
          id,
          { blockType: validated.blockType, config: parsed.data, sortOrder: validated.sortOrder ?? 0 },
          tx
        ),
    });

    if (autoInitSections > 0) {
      await auditDraftAutoCreate(id, autoInitSections, {
        userId: session!.user.id,
        ...extractRequestContext(request),
      });
    }

    await auditCreate(
      "marketing_section",
      section.id,
      { blockType: validated.blockType, config: parsed.data } as Record<string, any>,
      {
        userId: session!.user.id,
        ...extractRequestContext(request),
        ...(draft ? { metadata: { draft: true } } : {}),
      }
    );

    if (!draft) revalidateMarketing(invalidateForEntity('page', page.slug));

    return NextResponse.json({ section, ...(draft ? { draft: true } : {}) }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.errors }, { status: 400 });
    }
    console.error("[admin/marketing/sections] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PUT /api/admin/marketing/pages/[id]/sections
 * Reordena todas las secciones de la página (batch UPDATE con paso 1024).
 * Draft-aware (Fase J): los ids se validan contra la tabla ACTIVA (draft si hay
 * borrador, si no live) y el reorder cae en el destino que corresponda.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session);
    if (guardError) return guardError;

    const { id } = await params;
    const page = await getPageById(id);
    if (!page) {
      return NextResponse.json({ error: "Página no encontrada" }, { status: 404 });
    }

    const body = await request.json();
    const validated = reorderSchema.parse(body);

    const target = resolveSectionsTarget(page, await hasDraft(id));
    const knownIds =
      target.mode === "draft"
        ? await draftSectionIdsBelongToPage(id, validated.sectionIds)
        : await sectionIdsBelongToPage(id, validated.sectionIds);
    if (knownIds.size !== validated.sectionIds.length) {
      return NextResponse.json({ error: "Algunas secciones no pertenecen a la página" }, { status: 400 });
    }

    const { result: sections, draft, autoInitSections } = await runDraftMutation(page, target, {
      live: () => reorderSections(id, validated.sectionIds),
      draft: (tx) => reorderDraftSections(id, validated.sectionIds, tx),
    });

    if (autoInitSections > 0) {
      await auditDraftAutoCreate(id, autoInitSections, {
        userId: session!.user.id,
        ...extractRequestContext(request),
      });
    }

    await auditUpdate(
      "marketing_page",
      id,
      { sortOrders: [] } as Record<string, any>,
      { sortOrders: validated.sectionIds } as Record<string, any>,
      {
        userId: session!.user.id,
        ...extractRequestContext(request),
        metadata: { action: 'reorder_sections', ...(draft ? { draft: true } : {}) },
      }
    );

    if (!draft) revalidateMarketing(invalidateForEntity('page', page.slug));

    return NextResponse.json({ sections, ...(draft ? { draft: true } : {}) }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.errors }, { status: 400 });
    }
    console.error("[admin/marketing/sections] Error en PUT:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
