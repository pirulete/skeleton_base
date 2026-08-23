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
