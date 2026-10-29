import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { blobDelete, blobPut, isBlobConfigured } from "@/lib/blob/client";
import {
  MAX_MEDIA_BYTES,
  mediaListQuerySchema,
  mediaUploadSchema,
} from "@/lib/validations/media";
import { createFile, listFiles } from "@/lib/db/queries/files";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/** Slug seguro derivado del nombre original (solo para legibilidad del path). */
function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .toLowerCase() || "file"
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

    // Pathname 100% server-side: uuid + slug sanitizado (nunca el nombre crudo).
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const pathname = `media/${yyyy}/${mm}/${crypto.randomUUID()}-${slugify(filename)}`;

    const buffer = Buffer.from(await file.arrayBuffer());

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
      });

      await auditCreate(
        "uploaded_file",
        created.id,
        {
          filename: created.filename,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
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
      console.error("[admin/media] INSERT falló:", error);
      return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
    }
  } catch (error) {
    console.error("[admin/media] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
