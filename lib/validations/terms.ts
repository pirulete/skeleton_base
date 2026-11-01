import { z } from "zod";
import { isUuid } from "./user";

/**
 * Schemas de T&C (Fase N, §1.1/§1.2 — contratos exactos del technical-design).
 * Port de StreetMove sin UUID_V3: uuid vía `isUuid` de lib/validations/user.ts.
 * El editor es `<Textarea>` markdown/plain (D10, sin tiptap/dependencias).
 */
export const createTermSchema = z.object({
  title: z.string().min(1, "El título es requerido").max(255),
  content: z.string().min(1, "El contenido es requerido"),
  summary: z.string().max(2000).optional(),
  isBlocking: z.union([z.literal(0), z.literal(1)]).default(1),
});

export const updateTermSchema = z
  .object({
    title: z.string().min(1).max(255).optional(),
    content: z.string().min(1).optional(),
    summary: z.string().max(2000).nullable().optional(),
    isBlocking: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "Debe incluir al menos un campo",
  });

export const acceptTermSchema = z.object({
  termsVersionId: z.string().refine(isUuid, "termsVersionId debe ser un uuid"),
});

export const termsAcceptancesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateTermInput = z.infer<typeof createTermSchema>;
export type UpdateTermInput = z.infer<typeof updateTermSchema>;
export type AcceptTermInput = z.infer<typeof acceptTermSchema>;
