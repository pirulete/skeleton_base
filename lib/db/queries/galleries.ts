import { db } from "@/lib/db";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { galleries, galleryImages } from "@/lib/db/schema";
import type { Gallery, GalleryImage } from "@/lib/db/schema";

export type { Gallery, GalleryImage };

/** Galería con conteos de imágenes para el listado admin (§3.3). */
export type GalleryWithCounts = Gallery & {
  imageCount: number;
  activeImageCount: number;
};

/**
 * Conteos correlacionados del listado admin.
 * drizzle-orm 0.45.2 re-renderiza los objetos columna de los campos `sql`
 * SIN calificar la tabla dentro del builder (`where "gallery_id" = "id"` →
 * auto-referencia dentro del subquery → count siempre 0). La correlación se
 * escribe como SQL literal con calificación explícita (los nombres coinciden
 * con el schema Drizzle). Test de regresión: tests/unit/galleries/list-counts-sql.test.ts
 */
export const galleryCountFields = {
  imageCount: sql<number>`(
    select count(*)::int from "gallery_images"
    where "gallery_images"."gallery_id" = "galleries"."id"
  )`,
  activeImageCount: sql<number>`(
    select count(*)::int from "gallery_images"
    where "gallery_images"."gallery_id" = "galleries"."id"
      and "gallery_images"."is_active" = true
  )`,
};

/** Lista paginada de galerías (createdAt desc) con conteos de imágenes. */
export async function listGalleries(
  opts: { limit?: number; offset?: number; search?: string } = {}
): Promise<{ galleries: GalleryWithCounts[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = opts.search
    ? or(
        ilike(galleries.name, `%${opts.search}%`),
        ilike(galleries.key, `%${opts.search}%`)
      )
    : undefined;

  const rows = await db
    .select({
      id: galleries.id,
      key: galleries.key,
      name: galleries.name,
      description: galleries.description,
      createdAt: galleries.createdAt,
      updatedAt: galleries.updatedAt,
      ...galleryCountFields,
    })
    .from(galleries)
    .where(where)
    .orderBy(desc(galleries.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleries)
    .where(where);

  return { galleries: rows, total: count };
}

export async function getGalleryById(id: string): Promise<Gallery | undefined> {
  return db.query.galleries.findFirst({ where: eq(galleries.id, id) });
}

/** Galería por key (endpoint público + validación del block, §3.3). */
export async function getGalleryByKey(key: string): Promise<Gallery | undefined> {
  return db.query.galleries.findFirst({ where: eq(galleries.key, key) });
}

/** Inserta galería; violación 23505 en `key` la traduce el endpoint a 409. */
export async function createGallery(data: {
  key: string;
  name: string;
  description?: string | null;
}): Promise<Gallery> {
  const [row] = await db
    .insert(galleries)
    .values({ ...data, description: data.description ?? null })
    .returning();
  return row;
}

/** Patch de name/description (key inmutable, D9) + updatedAt. */
export async function updateGallery(
  id: string,
  data: { name?: string; description?: string | null }
): Promise<Gallery | undefined> {
  const [row] = await db
    .update(galleries)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(galleries.id, id))
    .returning();
  return row;
}

/**
 * Devuelve la galería + urls de sus imágenes ANTES del delete; el borrado de
 * imágenes es cascade de DB (D10 orquesta los blobs con esas urls).
 */
export async function deleteGallery(
  id: string
): Promise<{ gallery: Gallery; urls: string[] } | undefined> {
  const gallery = await getGalleryById(id);
  if (!gallery) return undefined;

  const imageRows = await db
    .select({ url: galleryImages.url })
    .from(galleryImages)
    .where(eq(galleryImages.galleryId, id));

  await db.delete(galleries).where(eq(galleries.id, id));

  return { gallery, urls: imageRows.map((r) => r.url) };
}

/** Imágenes ordenadas de forma determinista: sortOrder asc, createdAt asc. */
export async function getGalleryImages(
  galleryId: string,
  opts: { activeOnly?: boolean } = {}
): Promise<GalleryImage[]> {
  const where = opts.activeOnly
    ? and(eq(galleryImages.galleryId, galleryId), eq(galleryImages.isActive, true))
    : eq(galleryImages.galleryId, galleryId);

  return db.query.galleryImages.findMany({
    where,
    orderBy: [asc(galleryImages.sortOrder), asc(galleryImages.createdAt)],
  });
}

/** Total de imágenes de una galería (el endpoint aplica el tope de 20). */
export async function countGalleryImages(galleryId: string): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleryImages)
    .where(eq(galleryImages.galleryId, galleryId));
  return count;
}

/** Siguiente sortOrder = max(sortOrder)+1; galería vacía → 0. */
export async function nextSortOrder(galleryId: string): Promise<number> {
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${galleryImages.sortOrder}), -1) + 1` })
    .from(galleryImages)
    .where(eq(galleryImages.galleryId, galleryId));
  return max;
}

/** Inserta imagen; violación 23505 en (galleryId,url) la traduce el endpoint a 409. */
export async function createGalleryImage(data: {
  galleryId: string;
  url: string;
  alt?: string;
  sortOrder: number;
  isActive?: boolean;
}): Promise<GalleryImage> {
  const [row] = await db
    .insert(galleryImages)
    .values({
      ...data,
      alt: data.alt ?? "",
      isActive: data.isActive ?? true,
    })
    .returning();
  return row;
}

/** Patch parcial de imagen (alt/isActive/sortOrder); Drizzle ignora `undefined`. */
export async function updateGalleryImage(
  id: string,
  data: { alt?: string; isActive?: boolean; sortOrder?: number }
): Promise<GalleryImage | undefined> {
  const [row] = await db
    .update(galleryImages)
    .set({ ...data })
    .where(eq(galleryImages.id, id))
    .returning();
  return row;
}

/** Borra la fila (el borrado de blob propio lo orquesta el endpoint, D10). */
export async function deleteGalleryImage(id: string): Promise<GalleryImage | undefined> {
  const [row] = await db
    .delete(galleryImages)
    .where(eq(galleryImages.id, id))
    .returning();
  return row;
}
