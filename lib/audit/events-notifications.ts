/**
 * Audit helpers de Push Notifications y Notifications — extraídos de
 * `helpers.ts` (Fase O D12, split por seam de dominio). Los 7 nombres se
 * re-exportan desde `helpers.ts` (barrel) → cero churn en los importadores.
 */
import { createAuditLog } from '@/lib/db/session-audit-queries'
import type { AuditContext } from './helpers'

// ─── Push Notifications ───────────────────────────────────────────────────────

/**
 * Registrar creación de suscripción push.
 * metadata: { device_type, browser, os }
 */
export async function auditPushSubscriptionCreated(
  subscriptionId: string,
  data: { endpoint: string; device_type?: string; browser?: string; os?: string },
  context: AuditContext
) {
  return await createAuditLog('PUSH_SUBSCRIPTION_CREATED', 'push_subscriptions', subscriptionId, {
    userId: context.userId,
    newValues: { endpoint: data.endpoint, device_type: data.device_type ?? null, browser: data.browser ?? null, os: data.os ?? null },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { device_type: data.device_type, browser: data.browser, os: data.os },
  })
}

/**
 * Registrar revocación de suscripción push.
 * metadata: { endpoint (truncado), revokedAll }
 */
export async function auditPushSubscriptionRevoked(
  data: { userId: string; endpoint?: string; revokedAll: boolean; count: number },
  context: AuditContext
) {
  return await createAuditLog('PUSH_SUBSCRIPTION_REVOKED', 'push_subscriptions', data.userId, {
    userId: context.userId,
    oldValues: { endpoint: data.endpoint ?? null, revokedAll: data.revokedAll },
    newValues: { revoked: data.count },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { revokedAll: data.revokedAll, count: data.count },
  })
}

/**
 * Registrar envío de push directo a un usuario individual.
 * entityId = targetUserId, newValues = {sentTo, title, body, url}, metadata = {actorRole}
 */
export async function auditPushDirectSent(
  targetUserId: string,
  data: { title: string; body: string; sentTo?: number; url?: string },
  context: AuditContext & { actorRole?: string }
) {
  return await createAuditLog('PUSH_DIRECT_SENT', 'push_subscriptions', targetUserId, {
    userId: context.userId,
    newValues: { sentTo: data.sentTo ?? null, title: data.title, body: data.body, url: data.url ?? null },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { actorRole: context.actorRole ?? null },
  })
}

/**
 * Registrar envío de broadcast push.
 * metadata: { sentTo, failed, title }
 */
export async function auditPushBroadcastSent(
  broadcastId: string,
  data: { sentTo: number; failed: number; title: string },
  context: AuditContext & { actorRole?: string }
) {
  return await createAuditLog('PUSH_BROADCAST_SENT', 'push_broadcasts', broadcastId, {
    userId: context.userId,
    newValues: { sentTo: data.sentTo, failed: data.failed, title: data.title },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: { sentTo: data.sentTo, failed: data.failed, actorRole: context.actorRole ?? null },
  })
}

// ─── Notifications — Delete & Categories ─────────────────────────────────────

/**
 * Audit: notification soft-deleted by user (NOTIFICATION_HIDDEN)
 */
export async function auditNotificationHidden(
  notificationId: string,
  userId: string,
  category: string,
  context: AuditContext
) {
  return await createAuditLog('NOTIFICATION_HIDDEN', 'notifications', notificationId, {
    userId,
    newValues: { category, hiddenBy: userId },
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}

/**
 * Audit: notification hard-deleted by admin (NOTIFICATION_DELETED)
 */
export async function auditNotificationDeleted(
  notificationId: string,
  oldValues: Record<string, any>,
  deletedBy: string,
  context: AuditContext
) {
  return await createAuditLog('NOTIFICATION_DELETED', 'notifications', notificationId, {
    userId: deletedBy,
    oldValues,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}

/**
 * Audit: broadcast hard-deleted by admin (BROADCAST_DELETED)
 */
export async function auditBroadcastDeleted(
  broadcastId: string,
  oldValues: Record<string, any>,
  deletedBy: string,
  context: AuditContext
) {
  return await createAuditLog('BROADCAST_DELETED', 'broadcasts', broadcastId, {
    userId: deletedBy,
    oldValues,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    metadata: context.metadata,
  })
}
