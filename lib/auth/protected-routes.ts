/**
 * Protected Routes Configuration
 *
 * Define qué guard + capacidad usa cada endpoint y qué estados de usuario admite.
 * REFERENCIA para implementación de route handlers — no es un middleware automático.
 *
 * FUENTE ÚNICA DE VERDAD: `lib/auth/role-utils.ts` (matriz rol→capacidad).
 * Ningún handler debe comparar `role === '...'` directamente.
 *
 * Estados de usuario: TEMPORARY, ACTIVE, LOCKED
 * Principio: NUNCA permitir LOCKED. TEMPORARY solo si explícitamente declarado.
 *
 * Capacidades (role-utils):
 *   admin.access         → SUPER_ADMIN | ADMIN | EDITOR
 *   marketing.content    → SUPER_ADMIN | ADMIN | EDITOR
 *   marketing.settings   → SUPER_ADMIN | ADMIN
 *   notifications.manage → SUPER_ADMIN | ADMIN
 *   galleries.manage     → SUPER_ADMIN | ADMIN
 *   users.manage         → SUPER_ADMIN
 *   audit.view           → SUPER_ADMIN
 *
 * Guards disponibles (lib/auth/admin-guard.ts):
 *   - guardUser(session)                  → 401 / 403 LOCKED (TEMPORARY y ACTIVE)
 *   - guardAdmin(session, capability?)    → 401/403; 2º param opcional default 'admin.access'
 *   - validatePasswordChange(session)     → 401 / 403 LOCKED o TEMPORARY sin verificar (Fase M §2.7)
 *   - validateUser()                      → página `(app)`
 *   - validateAdmin(capability?)          → página /admin (default 'admin.access')
 *
 * Flags Fase N:
 *   - stepUp: true  → requireStepUp(session) tras guardAdmin → 403 STEP_UP_REQUIRED
 *                     si el claim `stepUpVerifiedAt` no es fresco (lib/auth/step-up.ts)
 *   - terms:  403 TERMS_ACCEPTANCE_REQUIRED vía guardTermsAccepted (lib/auth/terms-guard.ts);
 *             el consumo real de Fase N es el redirect server-side en layouts (D7)
 *
 * Split Fase O (D13): el bloque marketing CMS vive en
 * `protected-routes-marketing.ts` (seam de dominio, crece cada fase).
 * La composición abajo mantiene `routeProtection` y `RouteKey` intactos.
 */
import { marketingRouteProtection } from './protected-routes-marketing'

const baseRouteProtection = {
  // ─── PRIVATE (USER) ─────────────────────────────────────────────
  'GET /api/user/profile': {
    guard: 'guardUser',
    allowedStatuses: ['TEMPORARY', 'ACTIVE'],
    description: 'Lee el perfil propio',
  },
  'PUT /api/user/profile': {
    guard: 'guardUser',
    allowedStatuses: ['ACTIVE'],
    description: 'Actualiza el perfil propio',
  },
  'POST /api/user/change-password': {
    guard: 'validatePasswordChange (guardUser + TEMPORARY requerido verificado)',
    allowedStatuses: ['TEMPORARY', 'ACTIVE'],
    description: 'Cambio de password propio; TEMPORARY → ACTIVE post-commit (Fase M §2.7)',
    audit: 'auditChangePassword(user)',
  },

  // ─── ADMIN USERS (solo SUPER_ADMIN — referencia, Fase C) ────────
  'GET /api/admin/users': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Lista usuarios',
  },
  'POST /api/admin/users': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Crea usuario (201 + temporaryPassword 1 vez; nace TEMPORARY + emailVerifiedAt)',
    audit: 'auditUserCreated(user)',
  },
  'GET /api/admin/users/[id]': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Lee usuario por id (404 si no existe; sin passwordHash)',
  },
  'PATCH /api/admin/users/[id]/role': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    stepUp: true,
    description: 'Cambia rol (409 SELF_DEMOTE / LAST_SUPER_ADMIN; 403 STEP_UP_REQUIRED sin step-up fresco)',
    audit: 'auditUserUpdated(user, field=role)',
  },
  'PATCH /api/admin/users/[id]/status': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    stepUp: true,
    description: 'Lock/unlock (409 SELF_LOCK / LAST_SUPER_ADMIN; 403 STEP_UP_REQUIRED; LOCKED surte efecto en el siguiente request)',
    audit: 'auditUserUpdated(user, field=status)',
  },

  // ─── ADMIN AUDIT — solo lectura (Fase M) ────────────────────────
  'GET /api/admin/audit': {
    guard: 'guardAdmin',
    capability: 'audit.view',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Lista audit_logs con filtros actor/action/from/to (cero mutaciones)',
  },

  // ─── ADMIN SESSIONS — gestión de sesiones (Fase O, E4) ──────────
  // D3: auto-revocación PERMITIDA — el admin puede revocar su propia
  // sesión desde el panel (confirmación con texto explícito en la UI).
  'GET /api/admin/sessions': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Lista sesiones paginadas (leftJoin users, sin token en el select; status active|all)',
  },
  'POST /api/admin/sessions/[id]/revoke': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Revoca 1 sesión (200 revoked:1 / 404 id inexistente / 400 uuid malformado). D3: sin bloqueo de auto-revocación',
    audit: 'auditSessionsRevoked(session, batch)',
  },
  'POST /api/admin/sessions/user/[userId]/revoke': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Revoca todas las sesiones de un usuario (200 revokedCount / 404 usuario inexistente). Audit batch único',
    audit: 'auditSessionsRevoked(session, batch)',
  },
  'GET /api/admin/session-settings': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Lee el TTL global de sesión (fila session_config o fallback env; nunca throw)',
  },
  'PUT /api/admin/session-settings': {
    guard: 'guardAdmin',
    capability: 'users.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN'],
    description: 'Upsert del TTL (1..1440 min; surte efecto en la próxima sliding-window)',
    audit: 'auditSessionConfigUpdated(session_config)',
  },

  // ─── ADMIN NOTIFICATIONS — configuración: SUPER_ADMIN | ADMIN ────
  'GET /api/admin/notifications/settings': {
    guard: 'guardAdmin',
    capability: 'notifications.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Lee settings globales de notificaciones',
  },
  'PUT /api/admin/notifications/settings': {
    guard: 'guardAdmin',
    capability: 'notifications.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Actualiza settings globales de notificaciones',
    audit: 'auditUpdate(notification_settings)',
  },

  // ─── AUTH STEP-UP — re-auth por password (Fase N, §1.4) ────────
  'POST /api/auth/step-up/verify': {
    guard: 'auth() (sesión) + checkAuthRateLimit(step-up)',
    allowedStatuses: ['TEMPORARY', 'ACTIVE'],
    description: 'Verifica password → 200 + cookie httpOnly firmada step_up_verified (TTL STEP_UP_TTL_MINUTES); 400 password incorrecto, 403 LOCKED, 429 rate limit',
    audit: 'auditStepUpVerified(user, action?)',
  },

  // ─── ADMIN TERMS — versionado de T&C (Fase N §1.1, D2) ─────────
  'GET /api/admin/terms': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Lista versiones de T&C con acceptanceCount y creator',
  },
  'POST /api/admin/terms': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Crea versión en draft (201; isCurrent=0, versionNumber auto)',
    audit: 'auditCreate(terms_versions)',
  },
  'PATCH /api/admin/terms/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Edita solo drafts (404 inexistente / 409 ALREADY_PUBLISHED)',
    audit: 'auditUpdate(terms_versions)',
  },
  'POST /api/admin/terms/[id]/publish': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Publica versión vigente (la anterior pasa a 0 en la misma tx)',
    audit: 'auditTermsVersionPublished',
  },
  'GET /api/admin/terms/[id]/acceptances': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Aceptantes paginados con join users (limit 1..100, offset)',
  },

  // ─── USER TERMS — aceptación (Fase N §1.2) ─────────────────────
  'GET /api/user/terms/status': {
    guard: 'guardUser',
    allowedStatuses: ['TEMPORARY', 'ACTIVE'],
    description: 'Estado propio: TEMPORARY / sin versión / DB caída ⇒ requiresAcceptance:false (graceful)',
  },
  'POST /api/user/terms/accept': {
    guard: 'guardUser',
    allowedStatuses: ['ACTIVE'],
    description: 'Acepta la versión vigente (idempotente; 400 VERSION_NOT_CURRENT; 403 status ≠ ACTIVE)',
    audit: 'auditTermsAccepted(user, termsVersionId)',
  },

  // ─── PUBLIC TERMS — sin auth (Fase N §1.3) ─────────────────────
  'GET /api/public/terms/current': {
    guard: 'public',
    allowedStatuses: [],
    description: 'Versión vigente (Cache-Control s-maxage=300; degrada a {version:null}, sin 500)',
  },
} as const

// Composición (Fase O D13): marketing CMS (sibling) + base. Sin colisiones
// de keys (los dominios son disjuntos); el orden no afecta a RouteKey.
export const routeProtection = {
  ...marketingRouteProtection,
  ...baseRouteProtection,
} as const

export type RouteKey = keyof typeof routeProtection
