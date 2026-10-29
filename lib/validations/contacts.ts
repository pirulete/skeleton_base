import { z } from "zod";

/** Estados de triage de un contacto (enum pg `contact_status`). */
export const CONTACT_STATUSES = ["new", "contacted", "closed"] as const;

/**
 * Triage de un contacto (PATCH admin). Al menos un campo (D5):
 * evita writes vacíos que solo renueven `updatedAt`.
 * `notes` es nullable para poder limpiar las notas.
 */
export const contactTriageSchema = z
  .object({
    status: z.enum(CONTACT_STATUSES).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status === undefined && value.notes === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Debe indicar al menos un campo (status o notes)",
      });
    }
  });

export type ContactTriageInput = z.infer<typeof contactTriageSchema>;

/** Query del listado admin (idéntico al shape de media: limit/offset + filtro). */
export const contactListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(CONTACT_STATUSES).optional(),
});
