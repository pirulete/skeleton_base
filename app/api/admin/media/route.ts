import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { blobDelete, blobPut, isBlobConfigured, slugify } from "@/lib/blob/client";
import {
  MAX_MEDIA_BYTES,
  mediaListQuerySchema,
  mediaUploadSchema,
} from "@/lib/validations/media";
import { createFile, getFileBySha256, listFiles } from "@/lib/db/queries/files";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";
import { extractMediaMetadata } from "@/lib/media/metadata";
import { classifyProvenance } from "@/lib/media/forensics";

export const runtime = "nodejs";

/** Violación UNIQUE del driver PG (sha256 duplicado en race) → 409. */
function isUniqueViolation(error: unknown): boolean {
  // drizzle-orm 0.45 envuelve el error del driver en DrizzleQueryError:
  // `code` vive en `.cause.code` (no en el error raíz).
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

function duplicateResponse(existing: {
  id: string;
  blobUrl: string | null;
  originalName: string;
  createdAt: Date;
}) {
  return NextResponse.json(
    { error: "DUPLICATE", existingFile: existing },
    { status: 409 }
  );
}

/**
 * GET /api/admin/media — lista paginada (guard `media.manage`).
 * Solo toca DB: funciona con storage sin configurar (contrato degradado §7).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "media.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset, search } = mediaListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });

    const { files, total } = await listFiles({ limit, offset, search });
    return NextResponse.json({ files, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[admin/media] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/media — sube a Blob REST + INSERT uploaded_files.
 * Guard `media.manage`. Sin token → 503. Valida MIME/size ANTES de llamar blob
 * (400 MIME fuera de allowlist / 413 > 4 MB). Rollback del blob si el INSERT falla.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "media.manage");
    if (guardError) return guardError;

    if (!isBlobConfigured()) {
      return NextResponse.json(
        { error: "Storage no configurado (BLOB_READ_WRITE_TOKEN)" },
        { status: 503 }
      );
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Archivo requerido" }, { status: 400 });
    }

    const parsed = mediaUploadSchema.safeParse({
      filename: file.name,
      contentType: file.type,
      sizeBytes: file.size,
    });
    if (!parsed.success) {
      const tooBig = file.size > MAX_MEDIA_BYTES;
      return NextResponse.json(
        {
          error: tooBig
            ? "El archivo supera el límite de 4 MB"
            : "Tipo de archivo no permitido (jpeg/png/webp/avif/gif)",
          details: parsed.error.errors,
        },
        { status: tooBig ? 413 : 400 }
      );
    }
    const { filename, contentType, sizeBytes } = parsed.data;

    const buffer = Buffer.from(await file.arrayBuffer());

    // Fase Q (media-forense): hash → dedup PRE-check → exif → classify.
    // El dedup corre ANTES de blobPut: un duplicado nunca gasta storage.
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const existing = await getFileBySha256(sha256);
    if (existing) {
      return duplicateResponse({
        id: existing.id,
        blobUrl: existing.blobUrl,
        originalName: existing.originalName,
        createdAt: existing.createdAt,
      });
    }

    const exif = await extractMediaMetadata(buffer);
    const provenance = classifyProvenance({ exif });
    const exifLat = exif?.lat ?? null;
    const exifLng = exif?.lng ?? null;
    const exifTakenAt = exif?.takenAt ? new Date(exif.takenAt) : null;

    // Pathname 100% server-side: uuid + slug sanitizado (nunca el nombre crudo).
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const pathname = `media/${yyyy}/${mm}/${crypto.randomUUID()}-${slugify(filename)}`;

    let blob;
    try {
      blob = await blobPut(pathname, buffer, contentType);
    } catch (error) {
      // Sin INSERT: nunca dejar fila sin blob.
      console.error("[admin/media] Blob upload falló:", error);
      return NextResponse.json({ error: "Error al subir a storage" }, { status: 502 });
    }

    try {
      const created = await createFile({
        filename: blob.pathname,
        originalName: filename,
        mimeType: contentType,
        sizeBytes,
        storagePath: blob.pathname,
        blobUrl: blob.url,
        uploadedBy: session!.user.id,
        sha256,
        exifLat,
        exifLng,
        exifTakenAt,
        provenance,
      });

      await auditCreate(
        "uploaded_file",
        created.id,
        {
          filename: created.filename,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          sha256,
          provenance,
        },
        { userId: session!.user.id, ...extractRequestContext(request) }
      );

      return NextResponse.json({ file: created }, { status: 201 });
    } catch (error) {
      // Rollback best-effort: no dejar blob huérfano si la fila no se crea.
      try {
        await blobDelete([blob.url]);
      } catch {
        /* best-effort */
      }
      // Race dedup (índice parcial único): otro upload insertó el mismo sha256
      // entre el pre-check y este INSERT → 409 con la fila ganadora.
      if (isUniqueViolation(error)) {
        const winner = await getFileBySha256(sha256);
        if (!winner) {
          // Borrado concurrente: degradación prevista en el diseño (DD3).
          return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
        }
        return duplicateResponse({
          id: winner.id,
          blobUrl: winner.blobUrl,
          originalName: winner.originalName,
          createdAt: winner.createdAt,
        });
      }
      console.error("[admin/media] INSERT falló:", error);
      return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
    }
  } catch (error) {
    console.error("[admin/media] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
