/**
 * Protected Routes Configuration
 *
 * Define qué guard usa cada endpoint y qué estados de usuario admite.
 * REFERENCIA para implementación de route handlers — no es un middleware automático.
 *
 * Estados de usuario: TEMPORARY, ACTIVE, LOCKED
 * Principio: NUNCA permitir LOCKED. TEMPORARY solo si explícitamente declarado.
 *
 * Guards disponibles:
 *   - guardUser(session)    → 401 si no autenticado
 *   - guardAdmin(session)   → 401/403 si no ADMIN+ACTIVE
 */

export const routeProtection = {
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

  // ─── ADMIN ──────────────────────────────────────────────────────
  'GET /api/admin/users': {
    guard: 'guardAdmin',
    allowedStatuses: ['ACTIVE'],
    roles: ['ADMIN'],
    description: 'Lista usuarios',
  },
  'POST /api/admin/users': {
    guard: 'guardAdmin',
    allowedStatuses: ['ACTIVE'],
    roles: ['ADMIN'],
    description: 'Crea usuario',
    audit: 'auditCreate(user)',
  },
} as const

export type RouteKey = keyof typeof routeProtection
