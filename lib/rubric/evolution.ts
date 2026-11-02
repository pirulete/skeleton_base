/**
 * Funciones puras de evolución del sujeto (Fase R, §4.3).
 * NOTA: Este archivo es "puro" — NO importa db/pg ni módulos server-side.
 *       La query de DB (listEvaluationSeries) vive en lib/db/queries/evaluations.ts.
 */

export type Trend = "up" | "down" | "stable";

/**
 * Tendencia entre el último score y el anterior. Con <2 puntos no hay
 * comparación → 'stable'. Igualdad exacta → 'stable'.
 */
export function computeTrend(scores: number[]): Trend {
  if (scores.length < 2) return "stable";
  const last = scores[scores.length - 1];
  const prev = scores[scores.length - 2];
  if (last > prev) return "up";
  if (last < prev) return "down";
  return "stable";
}

/**
 * Agrupa evaluaciones por rúbrica preservando el orden de entrada
 * (listSubjectEvaluations ya viene ordenada por publishedAt DESC; el
 * consumidor reordena según necesite — vista /evaluaciones agrupa con esto).
 * Items sin rubricId se omiten. Genérica sobre el item para aceptar el
 * shape completo de los listados.
 */
export function groupByRubric<T extends { rubricId: string }>(
  evaluations: T[]
): Record<string, T[]> {
  const groups: Record<string, T[]> = {};
  for (const e of evaluations) {
    if (!e.rubricId) continue;
    (groups[e.rubricId] ??= []).push(e);
  }
  return groups;
}
