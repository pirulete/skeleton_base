import { z } from "zod";

/**
 * Upload de avatar (fix Fase 2.5).
 *
 * El archivo llega YA COMPRIMIDO por el client (`lib/avatar-compression.ts`,
 * canvas → JPEG ≤150×150px ≈ <30KB): el server solo valida tipo y tamaño,
 * nunca procesa imagen (sin sharp, sin deps nativas).
 */
export const MAX_AVATAR_BYTES = 100 * 1024; // 100KB (el client comprime a <30KB)

export const AVATAR_MIME_ALLOWLIST = ["image/jpeg", "image/png", "image/webp"] as const;

export const avatarUploadSchema = z.object({
  file: z
    .custom<File>(
      (v) =>
        v instanceof File ||
        (typeof v === "object" && v !== null && "name" in v && "size" in v && "type" in v),
      "Archivo requerido"
    )
    .refine(
      (f) => (AVATAR_MIME_ALLOWLIST as readonly string[]).includes(f.type),
      "Formato no soportado. Usa JPG, PNG o WebP"
    )
    .refine((f) => f.size <= MAX_AVATAR_BYTES, "La imagen excede el tamaño máximo (100KB)")
    .refine((f) => f.size > 0, "El archivo está vacío"),
});

export type AvatarUploadInput = z.infer<typeof avatarUploadSchema>;
