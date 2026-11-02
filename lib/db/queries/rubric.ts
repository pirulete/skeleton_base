import { db } from "@/lib/db";
import { asc, desc, eq, sql } from "drizzle-orm";
import {
  rubricCriteria,
  rubricDescriptors,
  rubricLevels,
  rubrics,
  evaluations,
} from "@/lib/db/schema";
import type { Rubric, RubricCriteria, RubricDescriptor, RubricLevel, RubricStatus } from "@/lib/db/schema";

// ---------------------------------------------------------------------------
// Queries del módulo rúbricas (Fase R — technical-design §5.1)
// Patrón: queries/galleries.ts (puras, sin caché, sin auditoría — audit es
// post-commit del handler, ND-7).
// ---------------------------------------------------------------------------

/**
 * Niveles fijos creados en la tx de creación (escala fija 4..1, sin enum —
 * ND-5). El índice del array coincide con `sortOrder` y con el orden de los
 * `descriptors[4]` del input (descriptor[i] → level[i]).
 */
export const DEFAULT_RUBRIC_LEVELS = [
  { name: "Excelente", score: 4, sortOrder: 0 },
  { name: "Bueno", score: 3, sortOrder: 1 },
  { name: "Aceptable", score: 2, sortOrder: 2 },
  { name: "En desarrollo", score: 1, sortOrder: 3 },
] as const;

/** Input de criterio: Zod (`rubricCreateSchema`, R1b.2) garantiza 4 descriptors. */
export type RubricCriterionInput = { name: string; descriptors: string[] };

export type RubricWithCounts = Rubric & { criteriaCount: number; levelCount: number };

export type RubricDetail = {
  rubric: Rubric;
  levels: RubricLevel[];
  criteria: RubricCriteria[];
  descriptors: RubricDescriptor[];
};

export type RubricUpdateResult =
  | { ok: true; rubric: Rubric }
  | { ok: false; reason: "not_found" | "rubric_locked" };

/**
 * Conteos correlacionados del listado admin. Misma lección de drizzle-orm
 * 0.45.2 que `galleryCountFields`: la correlación se escribe como SQL literal
 * con calificación explícita (un objeto columna `sql` re-renderizado dentro
 * del builder pierde la calificación → count siempre 0).
 * Regresión: tests/unit/db/rubric-counts-sql.test.ts
 */
export const rubricCountFields = {
  criteriaCount: sql<number>`(
    select count(*)::int from "rubric_criteria"
    where "rubric_criteria"."rubric_id" = "rubrics"."id"
  )`,
  levelCount: sql<number>`(
    select count(*)::int from "rubric_levels"
    where "rubric_levels"."rubric_id" = "rubrics"."id"
  )`,
};

/**
 * Crea rúbrica completa en UNA tx: rúbrica (draft) → 4 niveles → por cada
 * criterio su fila + 4 descriptors. El handler valida el shape (Zod) antes.
 */
export async function createRubric(input: {
  ownerId: string;
  title: string;
  criteria: RubricCriterionInput[];
}): Promise<Rubric> {
  return db.transaction(async (tx) => {
    const [rubric] = await tx
      .insert(rubrics)
      .values({ ownerId: input.ownerId, title: input.title, status: "draft" })
      .returning();

    const levelRows = await tx
      .insert(rubricLevels)
      .values(
        DEFAULT_RUBRIC_LEVELS.map((level) => ({
          rubricId: rubric.id,
          name: level.name,
          score: level.score,
          sortOrder: level.sortOrder,
        }))
      )
      .returning();
    // RETURNING respeta el orden de las filas del VALUES; el sort es defensivo
    // para que descriptors[i] caiga siempre en level[i].
    levelRows.sort((a, b) => a.sortOrder - b.sortOrder);

    for (let i = 0; i < input.criteria.length; i++) {
      const criterion = input.criteria[i];
      const [criteriaRow] = await tx
        .insert(rubricCriteria)
        .values({ rubricId: rubric.id, name: criterion.name, sortOrder: i })
        .returning();

      if (criterion.descriptors.length > 0) {
        await tx.insert(rubricDescriptors).values(
          criterion.descriptors.map((text, levelIndex) => ({
            criteriaId: criteriaRow.id,
            levelId: levelRows[levelIndex].id,
            text,
          }))
        );
      }
    }

    return rubric;
  });
}

/** Lista paginada (createdAt desc) con conteos de criterios y niveles. */
export async function listRubrics(
  opts: { limit?: number; offset?: number; status?: RubricStatus } = {}
): Promise<{ rubrics: RubricWithCounts[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = opts.status ? eq(rubrics.status, opts.status) : undefined;

  const rows = await db
    .select({
      id: rubrics.id,
      ownerId: rubrics.ownerId,
      title: rubrics.title,
      status: rubrics.status,
      createdAt: rubrics.createdAt,
      updatedAt: rubrics.updatedAt,
      ...rubricCountFields,
    })
    .from(rubrics)
    .where(where)
    .orderBy(desc(rubrics.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(rubrics)
    .where(where);

  return { rubrics: rows, total: count };
}

/**
 * Detalle completo de una rúbrica: rúbrica + niveles + criterios + descriptors
 * (levels/criteria por sortOrder). `null` si no existe (→ 404 en el handler).
 */
export async function getRubricById(id: string): Promise<RubricDetail | null> {
  const rubric = await db.query.rubrics.findFirst({ where: eq(rubrics.id, id) });
  if (!rubric) return null;

  const levels = await db.query.rubricLevels.findMany({
    where: eq(rubricLevels.rubricId, id),
    orderBy: asc(rubricLevels.sortOrder),
  });
  const criteria = await db.query.rubricCriteria.findMany({
    where: eq(rubricCriteria.rubricId, id),
    orderBy: asc(rubricCriteria.sortOrder),
  });
  const descriptors = await db
    .select({
      id: rubricDescriptors.id,
      criteriaId: rubricDescriptors.criteriaId,
      levelId: rubricDescriptors.levelId,
      text: rubricDescriptors.text,
    })
    .from(rubricDescriptors)
    .innerJoin(rubricCriteria, eq(rubricDescriptors.criteriaId, rubricCriteria.id))
    .where(eq(rubricCriteria.rubricId, id));

  return { rubric, levels, criteria, descriptors };
}

/**
 * Patch de título/status y, opcionalmente, reescritura de la matriz de
 * criterios (delete + reinsert en la MISMA tx; los descriptors caen por
 * cascade de DB).
 *
 * ND-4 — `RUBRIC_LOCKED`: si viene `criteria` y la rúbrica ya tiene ≥1
 * evaluación (cualquier status), se aborta ANTES de tocar nada. `evaluations
 * .criteriaId` tiene FK `no action` (historial protegido) → un delete
 * ciego sería 23503/500 en el origen.
 */
export async function updateRubric(
  id: string,
  data: { title?: string; status?: RubricStatus; criteria?: RubricCriterionInput[] }
): Promise<RubricUpdateResult> {
  return db.transaction(async (tx) => {
    const existing = await tx.query.rubrics.findFirst({ where: eq(rubrics.id, id) });
    if (!existing) return { ok: false, reason: "not_found" as const };

    if (data.criteria) {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(evaluations)
        .where(eq(evaluations.rubricId, id));
      if (count > 0) return { ok: false, reason: "rubric_locked" as const };
    }

    const [updated] = await tx
      .update(rubrics)
      .set({ title: data.title, status: data.status, updatedAt: new Date() })
      .where(eq(rubrics.id, id))
      .returning();

    if (data.criteria) {
      const levels = await tx.query.rubricLevels.findMany({
        where: eq(rubricLevels.rubricId, id),
        orderBy: asc(rubricLevels.sortOrder),
      });

      // cascade de DB borra los descriptors de los criterios viejos.
      await tx.delete(rubricCriteria).where(eq(rubricCriteria.rubricId, id));

      for (let i = 0; i < data.criteria.length; i++) {
        const criterion = data.criteria[i];
        const [criteriaRow] = await tx
          .insert(rubricCriteria)
          .values({ rubricId: id, name: criterion.name, sortOrder: i })
          .returning();

        if (criterion.descriptors.length > 0) {
          await tx.insert(rubricDescriptors).values(
            criterion.descriptors.map((text, levelIndex) => ({
              criteriaId: criteriaRow.id,
              levelId: levels[levelIndex].id,
              text,
            }))
          );
        }
      }
    }

    return { ok: true, rubric: updated };
  });
}

/** Criterios de una rúbrica (maxScore = criterios × 4, validatePublish). */
export async function getCriteriaCount(rubricId: string): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(rubricCriteria)
    .where(eq(rubricCriteria.rubricId, rubricId));
  return count;
}
