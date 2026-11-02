import { db } from "@/lib/db";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  evaluations,
  evaluationScores,
  rubricCriteria,
  rubricLevels,
  rubrics,
  users,
} from "@/lib/db/schema";
import type { Evaluation, EvaluationStatus, RubricStatus } from "@/lib/db/schema";
import { computeMaxScore } from "@/lib/rubric/score";

// ---------------------------------------------------------------------------
// Queries del módulo evaluaciones (Fase R — technical-design §5.1/§4.5)
// Scope = capability rubrics.manage (ND-3): sin joins de ownership. La
// auditoría NUNCA participa en las tx (ND-7): emisión post-commit del handler.
// ---------------------------------------------------------------------------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Score enriquecido del contrato GET /evaluations/[id] (§7.1). */
export type EnrichedEvaluationScore = {
  criteriaId: string;
  criterionName: string;
  levelId: string;
  levelName: string;
  score: number;
  comment: string | null;
};

export type EvaluationListItem = {
  id: string;
  subjectId: string;
  subjectName: string | null;
  rubricId: string;
  rubricTitle: string | null;
  status: EvaluationStatus;
  version: number | null;
  totalScore: number | null;
  maxScore: number | null;
  updatedAt: Date;
};

export type SeriesItem = {
  id: string;
  version: number | null;
  status: EvaluationStatus;
  totalScore: number | null;
  maxScore: number | null;
  publishedAt: Date | null;
  scores: EnrichedEvaluationScore[];
};

export type CoverageSummary = {
  total: number;
  covered: number;
  percentage: number;
  coveredRubricIds: string[];
  pendingRubricIds: string[];
  alreadyEvaluated?: boolean;
};

/**
 * Item del listado del sujeto (§7.1 `GET /api/user/evaluations`).
 * obs-1 (design-review): el contrato exige `rubricTitle` → join a `rubrics`;
 * `rubricId` acompaña para agrupar en la vista `/evaluaciones` (groupByRubric).
 */
export type SubjectEvaluationListItem = SeriesItem & {
  rubricId: string;
  rubricTitle: string | null;
};

export type PublishResult =
  | { ok: true; evaluation: Evaluation; warnings: string[] }
  | { ok: false; reason: "not_found" | "not_draft" | "incomplete" | "version_conflict"; missingCriteria?: number };

/** Nombre visible del sujeto: nombre completo o fallback al email (NULL-safe). */
const subjectNameSql = sql<string>`coalesce(nullif(concat_ws(' ', ${users.firstName}, ${users.lastName}), ''), ${users.email})`;

/** Patrón isUniqueViolation de las rutas galleries/media (23505 → 409). */
function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/** Scores enriquecidos de un lote de evaluaciones (agrupados por evaluationId). */
async function fetchEnrichedScores(
  evaluationIds: string[]
): Promise<Map<string, EnrichedEvaluationScore[]>> {
  const map = new Map<string, EnrichedEvaluationScore[]>();
  if (evaluationIds.length === 0) return map;

  const rows = await db
    .select({
      evaluationId: evaluationScores.evaluationId,
      criteriaId: evaluationScores.criteriaId,
      criterionName: rubricCriteria.name,
      levelId: evaluationScores.levelId,
      levelName: rubricLevels.name,
      score: evaluationScores.score,
      comment: evaluationScores.comment,
    })
    .from(evaluationScores)
    .innerJoin(rubricCriteria, eq(evaluationScores.criteriaId, rubricCriteria.id))
    .innerJoin(rubricLevels, eq(evaluationScores.levelId, rubricLevels.id))
    .where(inArray(evaluationScores.evaluationId, evaluationIds))
    .orderBy(asc(rubricCriteria.sortOrder));

  for (const row of rows) {
    const { evaluationId, ...score } = row;
    const list = map.get(evaluationId) ?? [];
    list.push(score);
    map.set(evaluationId, list);
  }
  return map;
}

/** Crea evaluación en draft. El handler valida rúbrica/subject antes (§7.1). */
export async function createEvaluation(input: {
  subjectId: string;
  rubricId: string;
  evaluatorId: string;
}): Promise<Evaluation> {
  const [row] = await db
    .insert(evaluations)
    .values({ ...input, status: "draft" })
    .returning();
  return row;
}

/** Listado admin paginado con nombre del sujeto y título de la rúbrica. */
export async function listEvaluations(
  opts: {
    limit?: number;
    offset?: number;
    status?: EvaluationStatus;
    subjectId?: string;
    rubricId?: string;
  } = {}
): Promise<{ evaluations: EvaluationListItem[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const filters = [
    opts.status ? eq(evaluations.status, opts.status) : undefined,
    opts.subjectId ? eq(evaluations.subjectId, opts.subjectId) : undefined,
    opts.rubricId ? eq(evaluations.rubricId, opts.rubricId) : undefined,
  ].filter(Boolean);
  const where = filters.length ? and(...filters) : undefined;

  const rows = await db
    .select({
      id: evaluations.id,
      subjectId: evaluations.subjectId,
      subjectName: subjectNameSql,
      rubricId: evaluations.rubricId,
      rubricTitle: rubrics.title,
      status: evaluations.status,
      version: evaluations.version,
      totalScore: evaluations.totalScore,
      maxScore: evaluations.maxScore,
      updatedAt: evaluations.updatedAt,
    })
    .from(evaluations)
    .leftJoin(users, eq(evaluations.subjectId, users.id))
    .leftJoin(rubrics, eq(evaluations.rubricId, rubrics.id))
    .where(where)
    .orderBy(desc(evaluations.updatedAt))
    .limit(limit)
    .offset(offset);

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(evaluations)
    .where(where);

  return { evaluations: rows, total: count };
}

/** Detalle con scores enriquecidos (criterionName/levelName); null → 404. */
export async function getEvaluationById(
  id: string
): Promise<{ evaluation: Evaluation; scores: EnrichedEvaluationScore[] } | null> {
  const evaluation = await db.query.evaluations.findFirst({ where: eq(evaluations.id, id) });
  if (!evaluation) return null;

  const scoresById = await fetchEnrichedScores([id]);
  return { evaluation, scores: scoresById.get(id) ?? [] };
}

/**
 * Reemplaza el set de scores de un draft en UNA tx y recalcula `totalScore`
 * desde `rubric_levels.score`. `null` = no existe o no es draft (el handler
 * distingue 404 vs 409 con el lookup previo de `getEvaluationById`).
 * La pertenencia levelId ∈ niveles de la rúbrica la valida el handler (400).
 */
export async function updateEvaluationScores(
  id: string,
  data: { scores: Array<{ criteriaId: string; levelId: string; comment?: string | null }>; globalComment?: string | null }
): Promise<Evaluation | null> {
  return db.transaction(async (tx) => {
    const evaluation = await tx.query.evaluations.findFirst({ where: eq(evaluations.id, id) });
    if (!evaluation || evaluation.status !== "draft") return null;

    const levelIds = data.scores.map((s) => s.levelId);
    const levels = levelIds.length
      ? await tx
          .select({ id: rubricLevels.id, score: rubricLevels.score })
          .from(rubricLevels)
          .where(and(eq(rubricLevels.rubricId, evaluation.rubricId), inArray(rubricLevels.id, levelIds)))
      : [];
    const scoreByLevel = new Map(levels.map((l) => [l.id, l.score]));

    await tx.delete(evaluationScores).where(eq(evaluationScores.evaluationId, id));

    if (data.scores.length > 0) {
      await tx.insert(evaluationScores).values(
        data.scores.map((s) => ({
          evaluationId: id,
          criteriaId: s.criteriaId,
          levelId: s.levelId,
          score: scoreByLevel.get(s.levelId) ?? 0,
          comment: s.comment ?? null,
        }))
      );
    }

    const totalScore = data.scores.reduce((sum, s) => sum + (scoreByLevel.get(s.levelId) ?? 0), 0);

    const [updated] = await tx
      .update(evaluations)
      .set({
        totalScore,
        globalComment: data.globalComment,
        updatedAt: new Date(),
      })
      .where(eq(evaluations.id, id))
      .returning();
    return updated;
  });
}

/**
 * Criterios sin score para una evaluación (hard-block INCOMPLETE, §4.5.3).
 * Ejecutable con el tx de publish o con el db base.
 */
export async function countMissingCriteria(
  tx: Tx,
  rubricId: string,
  evaluationId: string
): Promise<number> {
  const [{ count }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(rubricCriteria)
    .leftJoin(
      evaluationScores,
      and(
        eq(evaluationScores.criteriaId, rubricCriteria.id),
        eq(evaluationScores.evaluationId, evaluationId)
      )
    )
    .where(and(eq(rubricCriteria.rubricId, rubricId), isNull(evaluationScores.id)));
  return count;
}

/**
 * Publicación versionada (technical-design §4.5 + ND-13) en UNA tx:
 *  1. lookup (404 / scope = capability, ND-3)
 *  2. ya publicada → not_draft (409)
 *  3. criterios sin score → incomplete (409 + missingCriteria)
 *  4. version = COALESCE(MAX(version),0)+1 por (subject, rubric) publicadas
 *  5. maxScore = criterios × 4 (denormalizado → historial estable)
 *  6. UPDATE ... WHERE id AND status='draft' RETURNING → 0 filas ⇒ not_draft
 *     (doble submit) · 23505 del índice único parcial entre dos drafts
 *     distintos se captura FUERA de la tx → version_conflict (409)
 *  7. warnings: ya existía ≥1 publicada previa → ['ALREADY_PUBLISHED'] (D6)
 *
 * `evaluatorId` = quién publica (metadato "creó/published" de ND-3).
 */
export async function publishEvaluation(evaluatorId: string, id: string): Promise<PublishResult> {
  try {
    return await db.transaction(async (tx): Promise<PublishResult> => {
      const evaluation = await tx.query.evaluations.findFirst({ where: eq(evaluations.id, id) });
      if (!evaluation) return { ok: false, reason: "not_found" };
      if (evaluation.status !== "draft") return { ok: false, reason: "not_draft" };

      const missingCriteria = await countMissingCriteria(tx, evaluation.rubricId, id);
      if (missingCriteria > 0) return { ok: false, reason: "incomplete", missingCriteria };

      const [{ max }] = await tx
        .select({ max: sql<number>`coalesce(max(${evaluations.version}), 0)` })
        .from(evaluations)
        .where(
          and(
            eq(evaluations.subjectId, evaluation.subjectId),
            eq(evaluations.rubricId, evaluation.rubricId),
            eq(evaluations.status, "published")
          )
        );
      const version = (max ?? 0) + 1;

      const [{ count: criteriaCount }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(rubricCriteria)
        .where(eq(rubricCriteria.rubricId, evaluation.rubricId));
      const maxScore = computeMaxScore(criteriaCount);

      const [{ count: priorPublished }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(evaluations)
        .where(
          and(
            eq(evaluations.subjectId, evaluation.subjectId),
            eq(evaluations.rubricId, evaluation.rubricId),
            eq(evaluations.status, "published")
          )
        );
      const warnings = priorPublished > 0 ? ["ALREADY_PUBLISHED"] : [];

      const [updated] = await tx
        .update(evaluations)
        .set({
          status: "published",
          version,
          maxScore,
          evaluatorId,
          publishedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(evaluations.id, id), eq(evaluations.status, "draft")))
        .returning();
      if (!updated) return { ok: false, reason: "not_draft" };

      return { ok: true, evaluation: updated, warnings };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, reason: "version_conflict" };
    throw error;
  }
}

/**
 * Serie completa (subject × rubric) para la tendencia: todos los statuses,
 * `version ASC NULLS LAST` (drafts al final) + `publishedAt ASC`. El trend lo
 * calcula `computeTrend` (lib/rubric/evolution.ts, R1b.2) en el handler.
 */
export async function listEvaluationSeries(
  subjectId: string,
  rubricId: string
): Promise<SeriesItem[]> {
  const rows = await db
    .select({
      id: evaluations.id,
      version: evaluations.version,
      status: evaluations.status,
      totalScore: evaluations.totalScore,
      maxScore: evaluations.maxScore,
      publishedAt: evaluations.publishedAt,
    })
    .from(evaluations)
    .where(and(eq(evaluations.subjectId, subjectId), eq(evaluations.rubricId, rubricId)))
    .orderBy(sql`${evaluations.version} asc nulls last`, asc(evaluations.publishedAt));

  const scoresById = await fetchEnrichedScores(rows.map((r) => r.id));
  return rows.map((row) => ({ ...row, scores: scoresById.get(row.id) ?? [] }));
}

/**
 * Cobertura advisory del sujeto (§5.2): rúbricas `active` vs publicadas.
 * `percentage` redondeado; `pendingRubricIds` = active − covered. Con
 * `rubricId` agrega `alreadyEvaluated` (soft-block D6 del handler).
 */
export async function getCoverage(
  subjectId: string,
  rubricId?: string
): Promise<CoverageSummary> {
  const activeRows = await db
    .select({ id: rubrics.id })
    .from(rubrics)
    .where(eq(rubrics.status, "active" as RubricStatus));

  const coveredRows = await db
    .selectDistinct({ rubricId: evaluations.rubricId })
    .from(evaluations)
    .where(and(eq(evaluations.subjectId, subjectId), eq(evaluations.status, "published")));

  const activeIds = activeRows.map((r) => r.id);
  const coveredIds = new Set(coveredRows.map((r) => r.rubricId));
  const coveredActive = activeIds.filter((id) => coveredIds.has(id));
  const pendingRubricIds = activeIds.filter((id) => !coveredIds.has(id));
  const total = activeIds.length;
  const percentage = total === 0 ? 0 : Math.round((coveredActive.length / total) * 100);

  const summary: CoverageSummary = {
    total,
    covered: coveredActive.length,
    percentage,
    coveredRubricIds: [...coveredIds],
    pendingRubricIds,
  };

  if (rubricId) {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(evaluations)
      .where(
        and(
          eq(evaluations.subjectId, subjectId),
          eq(evaluations.rubricId, rubricId),
          eq(evaluations.status, "published")
        )
      );
    summary.alreadyEvaluated = count > 0;
  }

  return summary;
}

/** Evaluaciones publicadas del propio sujeto (vista /evaluaciones, D7). */
export async function listSubjectEvaluations(
  subjectId: string,
  opts: { limit?: number; offset?: number } = {}
): Promise<SubjectEvaluationListItem[]> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);

  const rows = await db
    .select({
      id: evaluations.id,
      rubricId: evaluations.rubricId,
      rubricTitle: rubrics.title,
      version: evaluations.version,
      status: evaluations.status,
      totalScore: evaluations.totalScore,
      maxScore: evaluations.maxScore,
      publishedAt: evaluations.publishedAt,
    })
    .from(evaluations)
    .leftJoin(rubrics, eq(evaluations.rubricId, rubrics.id))
    .where(and(eq(evaluations.subjectId, subjectId), eq(evaluations.status, "published")))
    .orderBy(desc(evaluations.publishedAt))
    .limit(limit)
    .offset(offset);

  const scoresById = await fetchEnrichedScores(rows.map((r) => r.id));
  return rows.map((row) => ({ ...row, scores: scoresById.get(row.id) ?? [] }));
}

/**
 * Detalle read-only para el sujeto: SOLO publicadas propias — cualquier otro
 * caso (draft propia, ajena, id inexistente) → null = 404 (anti-IDOR, §7.1).
 */
export async function getSubjectEvaluationById(
  subjectId: string,
  id: string
): Promise<{ evaluation: Evaluation; scores: EnrichedEvaluationScore[] } | null> {
  const evaluation = await db.query.evaluations.findFirst({
    where: and(
      eq(evaluations.id, id),
      eq(evaluations.subjectId, subjectId),
      eq(evaluations.status, "published")
    ),
  });
  if (!evaluation) return null;

  const scoresById = await fetchEnrichedScores([id]);
  return { evaluation, scores: scoresById.get(id) ?? [] };
}
