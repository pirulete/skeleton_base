import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { galleryUpdateSchema } from "@/lib/validations/galleries";
import { blobDelete } from "@/lib/blob/client";
import {
  deleteGallery,
  getGalleryById,
  getGalleryImages,
  updateGallery,
} from "@/lib/db/queries/galleries";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";
import { auditDelete, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

/**
 * GET /api/admin/galleries/[id] — galería + imágenes ordenadas (guard `galleries.manage`).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: RouteParams }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const gallery = await getGalleryById(id);
    if (!gallery) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const images = await getGalleryImages(gallery.id);
    return NextResponse.json({ gallery, images }, { status: 200 });
  } catch (error) {
    console.error("[admin/galleries/[id]] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/galleries/[id] — name/description (key inmutable, D9).
 * 200 `{gallery}` · 400 Zod · 404. Auditoría `gallery` + revalidate key+all.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: RouteParams }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = galleryUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const found = await getGalleryById(id);
    if (!found) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const gallery = await updateGallery(id, parsed.data);
    if (!gallery) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    await auditUpdate(
      "gallery",
      gallery.id,
      { name: found.name, description: found.description },
      { name: gallery.name, description: gallery.description },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    revalidateMarketing(invalidateForEntity("gallery", gallery.key));

    return NextResponse.json({ gallery }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/galleries/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/galleries/[id] — cascade DB → blobs propios best-effort (D10).
 * Solo URLs con `/galleries/` (activos de la media library intactos); fallo de
 * blob NO responde 502 (el cascade ya no es retryable) → log y sigue.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: RouteParams }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const deleted = await deleteGallery(id);
    if (!deleted) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const ownUrls = deleted.urls.filter((url) => url.includes("/galleries/"));
    if (ownUrls.length > 0) {
      try {
        await blobDelete(ownUrls);
      } catch (error) {
        // D10: cascade ya aplicado — loguear y continuar (no 502).
        console.error("[admin/galleries/[id]] Blob delete (best-effort) falló:", error);
      }
    }

    await auditDelete(
      "gallery",
      deleted.gallery.id,
      { name: deleted.gallery.name, urls: deleted.urls },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    revalidateMarketing(invalidateForEntity("gallery", deleted.gallery.key));

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    console.error("[admin/galleries/[id]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
