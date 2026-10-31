import { z } from "zod";

// Re-exports de media: allowlist/límite compartidos con la media library
// (sin duplicar la allowlist — §4).
export { MAX_MEDIA_BYTES, MEDIA_MIME_ALLOWLIST, mediaUploadSchema } from "./media";

/** Key de galería: slug estricto (a-z, 0-9, guiones simples). */
export const GALLERY_KEY_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Tope de imágenes por galería (spec: 20). */
export const GALLERY_MAX_IMAGES = 20;

/**
 * URL de imagen de galería (D4): https + host blob storage únicamente.
 * Elimina el riesgo CSP `img-src` sin tocar next.config.mjs.
 */
export const galleryImageUrlSchema = z
  .string()
  .trim()
  .max(500, "La URL es demasiado larga")
  .url("Solo se permiten URLs http(s)")
  .refine((v) => {
    try {
      const url = new URL(v);
      return url.protocol === "https:" && url.hostname.endsWith(".vercel-storage.com");
    } catch {
      return false;
    }
  }, "Solo se permiten URLs de blob storage (*.vercel-storage.com)");

export const galleryCreateSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(GALLERY_KEY_REGEX, "key debe ser un slug (a-z, 0-9, guiones)"),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
});

export type GalleryCreateInput = z.infer<typeof galleryCreateSchema>;

/** PATCH gallery: key inmutable (D9). Al menos un campo. */
export const galleryUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.name === undefined && value.description === undefined) {
      ctx.addIssue({ code: "custom", message: "Debe indicar al menos un campo (name o description)" });
    }
  });

export type GalleryUpdateInput = z.infer<typeof galleryUpdateSchema>;

export const galleryListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().trim().max(100).optional(),
});

/** PATCH imagen: al menos un campo (patrón contacts). */
export const galleryImageUpdateSchema = z
  .object({
    alt: z.string().trim().max(300).optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.alt === undefined && value.isActive === undefined && value.sortOrder === undefined) {
      ctx.addIssue({ code: "custom", message: "Debe indicar al menos un campo (alt, isActive o sortOrder)" });
    }
  });

export type GalleryImageUpdateInput = z.infer<typeof galleryImageUpdateSchema>;
