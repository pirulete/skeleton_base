import { z } from "zod";
import { isUuid } from "./user";

/**
 * Schemas Zod del módulo rúbricas/evaluaciones (Fase R — technical-design §7,
 * ND-6 paginación limit/offset, patrón `lib/validations/galleries.ts`).
 * La fuente de verdad de la matriz rol→capacidad sigue siendo
 * `lib/auth/role-utils.ts`; aquí solo se valida el INPUT.
 */

/** Estados de rúbrica (ND-15: sin máquina de estados — el enum completo). */
export const RUBRIC_STATUSES = ["draft", "active", "archived"] as const;

/** Estados de evaluación (versionado: version solo en published, D6). */
export const EVALUATION_STATUSES = ["draft", "published"] as const;

/** 1..50 criterios por rúbrica (spec D5). */
export const RUBRIC_MAX_CRITERIA = 50;

/** Formato uuid para params de ruta: malformado → 400 (params schema, §7). */
// Única regex de uuid del repo = `isUuid` (lib/validations/user.ts, patrón
// terms.ts) — sin copia local que pueda desincronizarse.
export const isUuidParam = isUuid;

/** Descriptor por nivel: exactamente 4 (escala fija 4..1, ND-5). */
const descriptorsSchema = z
  .array(z.string().trim().min(1).max(1000))
  .length(4, "Cada criterio debe tener exactamente 4 descriptors");

const criterionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  descriptors: descriptorsSchema,
});

export const rubricCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  criteria: z.array(criterionSchema).min(1, "La rúbrica debe tener al menos 1 criterio").max(RUBRIC_MAX_CRITERIA),
});

export type RubricCreateInput = z.infer<typeof rubricCreateSchema>;

export const rubricStatusSchema = z.object({
  status: z.enum(RUBRIC_STATUSES),
});

/** PATCH rúbrica: partial(create) + status; al menos un campo. */
export const rubricUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    criteria: z.array(criterionSchema).min(1).max(RUBRIC_MAX_CRITERIA).optional(),
    status: rubricStatusSchema.shape.status.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.title === undefined && value.criteria === undefined && value.status === undefined) {
      ctx.addIssue({ code: "custom", message: "Debe indicar al menos un campo (title, criteria o status)" });
    }
  });

export type RubricUpdateInput = z.infer<typeof rubricUpdateSchema>;

export const rubricListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(RUBRIC_STATUSES).optional(),
});

/** Params uuid de rutas /api/admin/rubrics/[id] y /api/admin/evaluations/[id]. */
export const rubricIdParamsSchema = z.object({
  id: z.string().refine(isUuidParam, "id debe ser un uuid"),
});

export const evaluationCreateSchema = z.object({
  subjectId: z.string().uuid("subjectId debe ser un uuid"),
  rubricId: z.string().uuid("rubricId debe ser un uuid"),
});

export type EvaluationCreateInput = z.infer<typeof evaluationCreateSchema>;

const scoreEntrySchema = z.object({
  criteriaId: z.string().uuid("criteriaId debe ser un uuid"),
  levelId: z.string().uuid("levelId debe ser un uuid"),
  comment: z.string().max(2000).nullable().optional(),
});

/** PATCH scores: 1..100 entradas (§7.1) + comentario global opcional. */
export const evaluationSaveSchema = z.object({
  scores: z.array(scoreEntrySchema).min(1, "Debe indicar al menos un criterio").max(100),
  globalComment: z.string().max(5000).nullable().optional(),
});

export type EvaluationSaveInput = z.infer<typeof evaluationSaveSchema>;

export const evaluationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(EVALUATION_STATUSES).optional(),
  subjectId: z.string().uuid("subjectId debe ser un uuid").optional(),
  rubricId: z.string().uuid("rubricId debe ser un uuid").optional(),
});

/** GET /api/admin/evaluations/series — ambos filtros obligatorios (§7.1). */
export const evaluationSeriesQuerySchema = z.object({
  subjectId: z.string().uuid("subjectId debe ser un uuid"),
  rubricId: z.string().uuid("rubricId debe ser un uuid"),
});

/** GET /api/admin/evaluations/coverage — rubricId opcional (soft-block D6). */
export const evaluationCoverageQuerySchema = z.object({
  subjectId: z.string().uuid("subjectId debe ser un uuid"),
  rubricId: z.string().uuid("rubricId debe ser un uuid").optional(),
});

/** GET /api/user/evaluations — paginación del sujeto (ND-6). */
export const subjectEvaluationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
