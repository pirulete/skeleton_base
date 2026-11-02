/**
 * Audit helpers del módulo rúbricas/evaluaciones — extraídos de `helpers.ts`
 * (Fase R, ND-7; split por seam de dominio, patrón `events-notifications.ts`).
 * Los 6 nombres se re-exportan desde `helpers.ts` (barrel) → cero churn en los
 * importadores. La auditoría NUNCA participa en la tx: emisión post-commit
 * del route handler (regla Fase J).
 */
import { createAuditLog } from '@/lib/db/session-audit-queries'
import type { AuditContext } from './helpers'
import type { Evaluation, Rubric } from '@/lib/db/schema'

// ─── Rubrics ──────────────────────────────────────────────────────────────────

/** Rúbrica creada (entity `rubric`). metadata: { action: 'rubric_created' } */
export async function auditRubricCreated(rubric: Rubric, context: AuditContext) {
  return await createAuditLog('RUBRIC_CREATED', 'rubric', rubric.id, {
    userId: context.userId,
    newValues: { title: rubric.title, status: rubric.status },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { action: 'rubric_created', ...context.metadata },
  })
}

/** Rúbrica actualizada (title/status/matriz). metadata.action = 'rubric_updated' */
export async function auditRubricUpdated(
  rubric: Rubric,
  changes: { title?: string; status?: string; criteriaCount?: number },
  context: AuditContext,
) {
  return await createAuditLog('RUBRIC_UPDATED', 'rubric', rubric.id, {
    userId: context.userId,
    newValues: changes,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { action: 'rubric_updated', ...context.metadata },
  })
}

/** Rúbrica archivada (soft, status → archived). metadata.action = 'rubric_archived' */
export async function auditRubricArchived(rubric: Rubric, context: AuditContext) {
  return await createAuditLog('RUBRIC_ARCHIVED', 'rubric', rubric.id, {
    userId: context.userId,
    oldValues: { title: rubric.title, status: rubric.status },
    newValues: { status: 'archived' },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { action: 'rubric_archived', ...context.metadata },
  })
}

// ─── Evaluations ──────────────────────────────────────────────────────────────

/** Evaluación creada en draft (entity `evaluation`). metadata.action = 'evaluation_created' */
export async function auditEvaluationCreated(
  evaluation: Evaluation,
  context: AuditContext,
) {
  return await createAuditLog('EVALUATION_CREATED', 'evaluation', evaluation.id, {
    userId: context.userId,
    newValues: {
      subjectId: evaluation.subjectId,
      rubricId: evaluation.rubricId,
      status: evaluation.status,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { action: 'evaluation_created', ...context.metadata },
  })
}

/** Scores/comentario de un draft guardados. metadata.action = 'evaluation_updated' */
export async function auditEvaluationUpdated(
  evaluation: Evaluation,
  context: AuditContext & { scoresCount?: number },
) {
  return await createAuditLog('EVALUATION_UPDATED', 'evaluation', evaluation.id, {
    userId: context.userId,
    newValues: {
      totalScore: evaluation.totalScore,
      globalComment: evaluation.globalComment,
      scoresCount: context.scoresCount ?? null,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { action: 'evaluation_updated', scoresCount: context.scoresCount ?? null, ...context.metadata },
  })
}

/** Publicación versionada. metadata: { action: 'evaluation_published', version } */
export async function auditEvaluationPublished(
  evaluation: Evaluation,
  context: AuditContext & { warnings?: string[] },
) {
  return await createAuditLog('EVALUATION_PUBLISHED', 'evaluation', evaluation.id, {
    userId: context.userId,
    newValues: {
      version: evaluation.version,
      totalScore: evaluation.totalScore,
      maxScore: evaluation.maxScore,
    },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: {
      action: 'evaluation_published',
      version: evaluation.version,
      warnings: context.warnings ?? [],
      ...context.metadata,
    },
  })
}
