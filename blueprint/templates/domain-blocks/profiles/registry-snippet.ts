import { z } from "zod";

// ── Domain block: Profile Grid ───────────────────────────────────────────────
// Inyectado antes de BLOCK_TYPE_REGISTRY (op registry-schema de anchors.json).
// Los datos NO viven en la config: se leen de la tabla domain_profiles
// (server component ProfileGridBlock). La config solo controla presentación.

export const profileGridSchema = z.object({
  title: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(24).default(6),
  columns: z.coerce.number().int().min(2).max(3).default(3),
});
