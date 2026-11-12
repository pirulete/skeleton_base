import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { blobDelete } from "@/lib/blob/client";
import {
  deleteGalleryImage,
  getGalleryById,
  getGalleryImages,
  updateGalleryImage,
} from "@/lib/db/queries/galleries";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";
import { auditDelete, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";
import { galleryImageUpdateSchema } from "@/lib/validations/galleries";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string; imageId: string }>;

/**
 * PATCH /api/admin/galleries/[id]/images/[imageId] — alt / isActive / sortOrder.
 * 404 si la imagen no pertenece a la galería (chequeo explícito §6 #7).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: RouteParams }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id, imageId } = await params;
    const gallery = await getGalleryById(id);
    if (!gallery) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = galleryImageUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const images = await getGalleryImages(gallery.id);
    const found = images.find((image) => image.id === imageId);
    if (!found) {
      return NextResponse.json({ error: "Imagen no encontrada" }, { status: 404 });
    }

    const image = await updateGalleryImage(imageId, parsed.data);
    if (!image) {
      return NextResponse.json({ error: "Imagen no encontrada" }, { status: 404 });
    }

    await auditUpdate(
      "gallery_image",
      image.id,
      { galleryId: gallery.id, alt: found.alt, isActive: found.isActive, sortOrder: found.sortOrder },
      { galleryId: gallery.id, alt: image.alt, isActive: image.isActive, sortOrder: image.sortOrder },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    revalidateMarketing(invalidateForEntity("gallery", gallery.key));

    return NextResponse.json({ image }, { status: 200 });
  } catch (error) {
    console.error("[admin/galleries/images/[imageId]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/galleries/[id]/images/[imageId].
 * D10: URL propia (`/galleries/`) → blobDelete ANTES de responder; fallo → 502
 * con la fila intacta. URLs ajenas (media library) → no se tocan.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: RouteParams }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id, imageId } = await params;
    const gallery = await getGalleryById(id);
    if (!gallery) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const images = await getGalleryImages(gallery.id);
    const found = images.find((image) => image.id === imageId);
    if (!found) {
      return NextResponse.json({ error: "Imagen no encontrada" }, { status: 404 });
    }

    if (found.url.includes("/galleries/")) {
      try {
        await blobDelete([found.url]);
      } catch (error) {
        console.error("[admin/galleries/images/[imageId]] Blob delete falló:", error);
        return NextResponse.json({ error: "Error al borrar en storage" }, { status: 502 });
      }
    }

    const deleted = await deleteGalleryImage(imageId);
    if (!deleted) {
      return NextResponse.json({ error: "Imagen no encontrada" }, { status: 404 });
    }

    await auditDelete(
      "gallery_image",
      deleted.id,
      { galleryId: gallery.id, url: deleted.url, alt: deleted.alt },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    revalidateMarketing(invalidateForEntity("gallery", gallery.key));

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    console.error("[admin/galleries/images/[imageId]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
