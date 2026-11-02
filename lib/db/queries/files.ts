import { db } from "@/lib/db";
import { desc, eq, ilike, sql } from "drizzle-orm";
import { uploadedFiles } from "@/lib/db/schema";
import type { UploadedFile } from "@/lib/db/schema";

export type { UploadedFile };

/** Lista paginada de archivos (metadatos; nunca expone storage/token). */
export async function listFiles(
  opts: { limit?: number; offset?: number; search?: string } = {}
): Promise<{ files: UploadedFile[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = opts.search
    ? ilike(uploadedFiles.originalName, `%${opts.search}%`)
    : undefined;

  const files = await db.query.uploadedFiles.findMany({
    where,
    orderBy: [desc(uploadedFiles.createdAt)],
    limit,
    offset,
  });

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(uploadedFiles)
    .where(where);

  return { files, total: count };
}

export async function getFileById(id: string): Promise<UploadedFile | undefined> {
  return db.query.uploadedFiles.findFirst({ where: eq(uploadedFiles.id, id) });
}

/** Dedup forense (Fase Q): archivo previo con el mismo sha256 (hash crudo hex). */
export async function getFileBySha256(sha256: string): Promise<UploadedFile | undefined> {
  return db.query.uploadedFiles.findFirst({ where: eq(uploadedFiles.sha256, sha256) });
}

export async function createFile(data: {
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string | null;
  blobUrl?: string | null;
  uploadedBy?: string | null;
  // Fase Q (media-forense): aditivos y retrocompatibles con el único caller actual.
  sha256?: string | null;
  exifLat?: number | null;
  exifLng?: number | null;
  exifTakenAt?: Date | null;
  provenance?: string;
}): Promise<UploadedFile> {
  const [row] = await db
    .insert(uploadedFiles)
    .values({
      ...data,
      storagePath: data.storagePath ?? null,
      blobUrl: data.blobUrl ?? null,
      uploadedBy: data.uploadedBy ?? null,
      sha256: data.sha256 ?? null,
      exifLat: data.exifLat ?? null,
      exifLng: data.exifLng ?? null,
      exifTakenAt: data.exifTakenAt ?? null,
      provenance: data.provenance ?? "UNVERIFIED",
    })
    .returning();
  return row;
}

/** Delete físico de la fila (el borrado de blob lo orquesta el endpoint). */
export async function deleteFile(id: string): Promise<UploadedFile | undefined> {
  const [row] = await db
    .delete(uploadedFiles)
    .where(eq(uploadedFiles.id, id))
    .returning();
  return row;
}
