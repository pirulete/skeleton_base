import { z } from "zod";

/**
 * Schemas Zod de tenants (Fase Q — registro/CRUD + selección).
 * El regex replica `sanitizeTenantSlug` de `lib/db/tenant.ts`
 * (`^[a-z0-9_]{2,100}$`) para que el 400 anticipe el rechazo del sanitizer.
 */

const SLUG_RE = /^[a-z0-9_]{2,100}$/;

/** Slug reservado del template de provisión — ≡ `TENANT_TEMPLATE_SLUG` de scripts/provision-tenant.ts (anti-drift: tests/unit/tenant-validations.test.ts). */
export const TENANT_TEMPLATE_SLUG = "app_template";

export const TENANT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const tenantSlugSchema = z
  .string()
  .regex(SLUG_RE, "Slug inválido: solo minúsculas, números y guion bajo (2-100 caracteres)");

/** POST /api/user/tenant/resolve — `{ slug }`. */
export const tenantResolveSchema = z.object({ slug: tenantSlugSchema }).strict();

/** POST /api/admin/tenants — `app_template` reservado (el provision lo rechaza igual). */
export const tenantCreateSchema = z
  .object({
    slug: tenantSlugSchema.refine(
      (slug) => slug !== TENANT_TEMPLATE_SLUG,
      "Slug reservado (app_template)"
    ),
    name: z.string().trim().min(1).max(255).optional(),
  })
  .strict();

/** PATCH /api/admin/tenants/[id] — al menos un campo (patrón contacts D5). */
export const tenantUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(255).nullable().optional(),
    status: z.enum(TENANT_STATUSES).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.name === undefined && value.status === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Debe indicar al menos un campo (name o status)",
      });
    }
  });

/** GET /api/admin/tenants — query paginada (patrón contacts/media). */
export const tenantListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type TenantCreateInput = z.infer<typeof tenantCreateSchema>;
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
