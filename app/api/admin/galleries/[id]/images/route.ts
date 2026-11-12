import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { blobDelete, blobPut, isBlobConfigured, slugify } from "@/lib/blob/client";
import {
  GALLERY_MAX_IMAGES,
  MAX_MEDIA_BYTES,
  galleryImageUrlSchema,
  mediaUploadSchema,
} from "@/lib/validations/galleries";
import {
  countGalleryImages,
  createGalleryImage,
  getGalleryById,
  nextSortOrder,
} from "@/lib/db/queries/galleries";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

type RouteParams = Promise<{ id: string }>;

const imageCreateFormSchema = z.object({
  alt: z.string().trim().max(300).optional(),
  isActive: z.boolean().optional(),
});

function isUniqueViolation(error: unknown): boolean {
  // drizzle-orm 0.45 envuelve el error del driver en DrizzleQueryError:
  // `code` vive en `.cause.code` (no en el error raíz).
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * POST /api/admin/galleries/[id]/images — añade imagen (multipart `file` XOR `url`).
 * Flujo §6: 404 galería → tope 20 → XOR → (file: 503 sin token · 400/413 MIME/size
 * · blobPut 502) → INSERT (rollback blob best-effort si falla; 23505 → 409) →
 * auditCreate("gallery_image") + revalidate.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: RouteParams }
) {
  let blobUrl: string | null = null;
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const gallery = await getGalleryById(id);
    if (!gallery) {
      return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
    }

    const form = await request.formData();
    const file = form.get("file");
    const rawUrl = form.get("url");

    const hasFile = file instanceof File && file.size > 0;
    const hasUrl = typeof rawUrl === "string" && rawUrl.trim().length > 0;
    if (hasFile === hasUrl) {
      return NextResponse.json(
        { error: "Indica exactamente un archivo (file) o una URL de blob (url)" },
        { status: 400 }
      );
    }

    const imageCount = await countGalleryImages(gallery.id);
    if (imageCount >= GALLERY_MAX_IMAGES) {
      return NextResponse.json(
        { error: `Tope de ${GALLERY_MAX_IMAGES} imágenes por galería` },
        { status: 400 }
      );
    }

    const parsedForm = imageCreateFormSchema.safeParse({
      alt: form.get("alt") ?? undefined,
      isActive: form.get("isActive") === "true" ? true : undefined,
    });
    if (!parsedForm.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsedForm.error.issues },
        { status: 400 }
      );
    }
    const { alt = "", isActive } = parsedForm.data;

    let url: string;

    if (hasFile) {
      const fileToUpload = file as File;

      if (!isBlobConfigured()) {
        return NextResponse.json(
          { error: "Storage no configurado (BLOB_READ_WRITE_TOKEN)" },
          { status: 503 }
        );
      }

      const parsedUpload = mediaUploadSchema.safeParse({
        filename: fileToUpload.name,
        contentType: fileToUpload.type,
        sizeBytes: fileToUpload.size,
      });
      if (!parsedUpload.success) {
        const tooBig = fileToUpload.size > MAX_MEDIA_BYTES;
        return NextResponse.json(
          {
            error: tooBig
              ? "El archivo supera el límite de 4 MB"
              : "Tipo de archivo no permitido (jpeg/png/webp/avif/gif)",
            details: parsedUpload.error.issues,
          },
          { status: tooBig ? 413 : 400 }
        );
      }

      const now = new Date();
      const yyyy = now.getUTCFullYear();
      const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
      const pathname = `galleries/${yyyy}/${mm}/${crypto.randomUUID()}-${slugify(
        parsedUpload.data.filename
      )}`;
      const buffer = Buffer.from(await fileToUpload.arrayBuffer());

      let blob;
      try {
        blob = await blobPut(pathname, buffer, parsedUpload.data.contentType);
      } catch (error) {
        // Sin INSERT: nunca dejar fila sin blob.
        console.error("[admin/galleries/images] Blob upload falló:", error);
        return NextResponse.json({ error: "Error al subir a storage" }, { status: 502 });
      }
      url = blob.url;
      blobUrl = blob.url;
    } else {
      const parsedUrl = galleryImageUrlSchema.safeParse(rawUrl);
      if (!parsedUrl.success) {
        return NextResponse.json(
          { error: "URL inválida (solo https de *.vercel-storage.com)", details: parsedUrl.error.issues },
          { status: 400 }
        );
      }
      url = parsedUrl.data;
    }

    try {
      const image = await createGalleryImage({
        galleryId: gallery.id,
        url,
        alt,
        sortOrder: await nextSortOrder(gallery.id),
        isActive,
      });

      await auditCreate(
        "gallery_image",
        image.id,
        { galleryId: gallery.id, url: image.url, alt: image.alt },
        { userId: session!.user.id, ...extractRequestContext(request) }
      );

      revalidateMarketing(invalidateForEntity("gallery", gallery.key));

      return NextResponse.json({ image }, { status: 201 });
    } catch (error) {
      // Rollback best-effort del blob recién subido (no dejar huérfanos).
      if (blobUrl) {
        try {
          await blobDelete([blobUrl]);
        } catch {
          /* best-effort */
        }
      }
      if (isUniqueViolation(error)) {
        return NextResponse.json(
          { error: "La imagen ya existe en esta galería" },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("[admin/galleries/images] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
