import { z } from "zod";

/** 4 MB — límite body serverless de Vercel ≈ 4.5 MB. */
export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;

/** MIME allowlist SIN SVG (XSS: script en imagen servida desde *.vercel-storage.com). */
export const MEDIA_MIME_ALLOWLIST = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

export type MediaMime = (typeof MEDIA_MIME_ALLOWLIST)[number];

export const mediaUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(MEDIA_MIME_ALLOWLIST),
  sizeBytes: z.number().int().positive().max(MAX_MEDIA_BYTES),
});

export type MediaUploadInput = z.infer<typeof mediaUploadSchema>;

export const mediaListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  search: z.string().trim().max(100).optional(),
});
