/**
 * Audit Log Helper - Simplifica el registro de acciones
 * Proporciona funciones wrapper para casos comunes
 */

import { createAuditLog } from '@/lib/db/session-audit-queries'

export interface AuditContext {
  userId?: string
  ipAddress?: string
  userAgent?: string
  metadata?: Record<string, any>
}

/**
 * Registrar creación de entidad
 */
export async function auditCreate(
  entityName: string,
  entityId: string,
  newValues: Record<string, any>,
  context: AuditContext
) {
  return await createAuditLog('CREATE', entityName, entityId, {
    userId: context.userId,
    newValues,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}

/**
 * Registrar actualización de entidad
 */
export async function auditUpdate(
  entityName: string,
  entityId: string,
  oldValues: Record<string, any>,
  newValues: Record<string, any>,
  context: AuditContext
) {
  return await createAuditLog('UPDATE', entityName, entityId, {
    userId: context.userId,
    oldValues,
    newValues,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}

/**
 * Registrar eliminación de entidad
 */
export async function auditDelete(
  entityName: string,
  entityId: string,
  oldValues: Record<string, any>,
  context: AuditContext
) {
  return await createAuditLog('DELETE', entityName, entityId, {
    userId: context.userId,
    oldValues,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}

/**
 * Registrar login exitoso
 */
export async function auditLogin(
  userId: string,
  ipAddress?: string,
  userAgent?: string
) {
  return await createAuditLog('LOGIN', 'user', userId, {
    userId,
    ipAddress,
    userAgent,
    metadata: { success: true },
  })
}

/**
 * Registrar intento de login fallido
 */
export async function auditLoginFailure(
  email: string,
  reason: string,
  ipAddress?: string,
  userAgent?: string
) {
  return await createAuditLog('LOGIN', 'user', email, {
    ipAddress,
    userAgent,
    metadata: { success: false, reason },
  })
}

/**
 * Registrar logout
 */
export async function auditLogout(
  userId: string,
  ipAddress?: string,
  userAgent?: string
) {
  return await createAuditLog('LOGOUT', 'user', userId, {
    userId,
    ipAddress,
    userAgent,
  })
}

/**
 * Registrar verificación de email
 */
export async function auditVerifyEmail(
  userId: string,
  email: string,
  ipAddress?: string
) {
  return await createAuditLog('VERIFY_EMAIL', 'user', userId, {
    userId,
    newValues: { emailVerifiedAt: new Date().toISOString() },
    ipAddress,
  })
}

/**
 * Registrar cambio de contraseña
 */
export async function auditChangePassword(
  userId: string,
  ipAddress?: string,
  userAgent?: string
) {
  return await createAuditLog('CHANGE_PASSWORD', 'user', userId, {
    userId,
    ipAddress,
    userAgent,
    metadata: { reason: 'User initiated password change' },
  })
}

// ─── Users back-office (Fase M, §3.3) ────────────────────────────────────────

/**
 * Registrar creación de usuario por admin (POST /api/admin/users).
 * `entityId` = usuario CREADO; el actor va en `context.userId` (audit_logs.user_id).
 * Consumidor: @admin-engineer — `auditUserCreated(created.id, session.user.id, {email, role}, {ipAddress, userAgent})`.
 */
export async function auditUserCreated(
  userId: string,
  actorId: string,
  newValues: Record<string, any>,
  context: Omit<AuditContext, 'userId'>
) {
  return auditCreate('user', userId, newValues, { ...context, userId: actorId })
}

/**
 * Registrar actualización de usuario por admin (PATCH role/status).
 * `entityId` = usuario afectado; el actor va en `context.userId`.
 * metadata duplica `{field, from, to}` para que el visor de auditoría lo muestre
 * sin parsear oldValues/newValues.
 * Consumidor: @admin-engineer — `auditUserUpdated(target.id, session.user.id, 'role', from, to, {ipAddress, userAgent})`.
 */
export async function auditUserUpdated(
  userId: string,
  actorId: string,
  field: string,
  from: unknown,
  to: unknown,
  context: Omit<AuditContext, 'userId'>
) {
  return auditUpdate('user', userId, { [field]: from }, { [field]: to }, {
    ...context,
    userId: actorId,
    metadata: { field, from, to, ...context.metadata },
  })
}

/**
 * Registrar reset de contraseña
 */
export async function auditResetPassword(
  userId: string,
  email: string,
  ipAddress?: string
) {
  return await createAuditLog('RESET_PASSWORD', 'user', userId, {
    ipAddress,
    metadata: { email, initiatedBy: 'user' },
  })
}

/**
 * Registrar creación de sesión
 */
export async function auditSessionCreate(
  userId: string,
  sessionId: string,
  ipAddress?: string,
  userAgent?: string
) {
  return await createAuditLog('SESSION_CREATE', 'session', sessionId, {
    userId,
    ipAddress,
    userAgent,
  })
}

/**
 * Registrar eliminación de sesión
 */
export async function auditSessionDelete(
  userId: string,
  sessionId: string,
  reason: string = 'user',
  ipAddress?: string
) {
  return await createAuditLog('SESSION_DELETE', 'session', sessionId, {
    userId,
    ipAddress,
    metadata: { reason },
  })
}

/**
 * Registrar acceso administrativo
 */
export async function auditAdminAction(
  adminUserId: string,
  action: string,
  entityName: string,
  entityId: string,
  changes?: Record<string, any>,
  ipAddress?: string
) {
  return await createAuditLog(action.toUpperCase(), entityName, entityId, {
    userId: adminUserId,
    newValues: changes,
    ipAddress,
    metadata: { adminAction: true },
  })
}

/**
 * Registrar evento de seguridad
 */
export async function auditSecurityEvent(
  userId: string | undefined,
  eventType: string,
  severity: 'low' | 'medium' | 'high' | 'critical',
  description: string,
  ipAddress?: string
) {
  return await createAuditLog('SECURITY_EVENT', 'system', eventType, {
    userId,
    ipAddress,
    metadata: {
      severity,
      description,
      timestamp: new Date().toISOString(),
    },
  })
}

/**
 * Extraer IP y User-Agent de NextRequest
 */
export function extractRequestContext(request: Request) {
  const ipAddress = request.headers.get('x-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    'unknown';

  const userAgent = request.headers.get('user-agent') || undefined;

  return { ipAddress, userAgent };
}

/**
 * Registrar upload de foto de perfil (AVATAR_UPLOADED)
 */
export async function auditAvatarUploaded(
  userId: string,
  avatarUrl: string,
  context: AuditContext
) {
  return await createAuditLog('AVATAR_UPLOADED', 'user', userId, {
    userId,
    newValues: { avatarUrl },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { profile: true, action: 'avatar_uploaded', ...context.metadata },
  });
}

/**
 * Registrar eliminación de foto de perfil (AVATAR_DELETED)
 */
export async function auditAvatarDeleted(
  userId: string,
  oldAvatarUrl: string | null,
  context: AuditContext
) {
  return await createAuditLog('AVATAR_DELETED', 'user', userId, {
    userId,
    oldValues: { avatarUrl: oldAvatarUrl },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { profile: true, action: 'avatar_deleted', ...context.metadata },
  });
}

/**
 * Registrar aceptación de T&C (TERMS_ACCEPTED)
 */
export async function auditTermsAccepted(
  userId: string,
  termsVersionId: string,
  context: AuditContext,
) {
  return await createAuditLog('TERMS_ACCEPTED', 'terms_versions', termsVersionId, {
    userId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { terms: true, action: 'terms_accepted', ...context.metadata },
  });
}

/**
 * Registrar publicación de nueva versión de T&C (TERMS_VERSION_PUBLISHED)
 */
export async function auditTermsVersionPublished(
  adminId: string,
  termsVersionId: string,
  versionNumber: number,
  context: AuditContext,
) {
  return await createAuditLog('TERMS_VERSION_PUBLISHED', 'terms_versions', termsVersionId, {
    userId: adminId,
    newValues: { versionNumber },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { terms: true, action: 'terms_version_published', ...context.metadata },
  });
}

// ─── Step-up re-auth (Fase N, §1.4) ────────────────────────────────────────────

/**
 * Registrar verificación de step-up (STEP_UP_VERIFIED) — password re-confirmado
 * antes de una acción sensible (role/status). `action` es metadata adicional (D4).
 */
export async function auditStepUpVerified(
  userId: string,
  action?: string,
  context: AuditContext = {},
) {
  return await createAuditLog('STEP_UP_VERIFIED', 'user', userId, {
    userId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { stepUp: true, action: action ?? 'step_up_verify', ...context.metadata },
  })
}

// ─── Admin de sesiones (Fase O, E4) ───────────────────────────────────────────

/**
 * Registrar revocación masiva de sesiones (SESSIONS_REVOKED) desde el
 * back-office. Un solo evento batch por operación (evita spam de eventos).
 * metadata: { targetUserId, count } — el entityId es la sesión revocada
 * (o el usuario en el revoke por usuario).
 */
export async function auditSessionsRevoked(
  data: { targetUserId: string; count: number },
  context: AuditContext
) {
  return await createAuditLog('SESSIONS_REVOKED', 'session', data.targetUserId, {
    userId: context.userId,
    newValues: { revoked: data.count },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { targetUserId: data.targetUserId, count: data.count },
  })
}

/**
 * Registrar actualización del TTL global de sesión (SESSION_CONFIG_UPDATED).
 * entityId = fila singleton `session_config`; metadata { from, to } en minutos.
 */
export async function auditSessionConfigUpdated(
  data: { from: number; to: number },
  context: AuditContext
) {
  return await createAuditLog('SESSION_CONFIG_UPDATED', 'session_config', 'singleton', {
    userId: context.userId,
    oldValues: { accessTokenTtl: data.from },
    newValues: { accessTokenTtl: data.to },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { from: data.from, to: data.to },
  })
}

// ─── Push Notifications + Notifications (Fase O D12: extraído) ──────────────
// El bloque vive en `events-notifications.ts` (seam de dominio). Los
// re-exports con nombres explícitos mantienen el barrel: los 43
// importadores de `@/lib/audit/helpers` siguen sin cambiar.
export {
  auditPushSubscriptionCreated,
  auditPushSubscriptionRevoked,
  auditPushDirectSent,
  auditPushBroadcastSent,
  auditNotificationHidden,
  auditNotificationDeleted,
  auditBroadcastDeleted,
} from './events-notifications'

// ─── Rubrics / Evaluations (Fase R, ND-7: extraído) ────────────────────────
// El bloque vive en `events-rubrics.ts` (seam de dominio). Re-exports
// explícitos (sin import de tipo que rompa el ciclo) — patrón Fase O D12.
export {
  auditRubricCreated,
  auditRubricUpdated,
  auditRubricArchived,
  auditEvaluationCreated,
  auditEvaluationUpdated,
  auditEvaluationPublished,
} from './events-rubrics'
