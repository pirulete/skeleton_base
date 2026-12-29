/**
 * Fuente única de verdad de roles y capacidades.
 *
 * Ningún handler/componente debe comparar `role === '...'` directamente:
 * usar `hasCapability` / `isAdminRole` / los guards de `lib/auth/admin-guard.ts`.
 *
 * Matriz (feature-spec §3, port generificado desde latampay):
 *   admin.access         → SUPER_ADMIN | ADMIN | EDITOR   (acceso al panel /admin)
 *   marketing.content    → SUPER_ADMIN | ADMIN | EDITOR   (pages/sections/blog/products/categories)
 *   marketing.settings   → SUPER_ADMIN | ADMIN            (settings + revalidate)
 *   notifications.manage → SUPER_ADMIN | ADMIN            (settings globales de notificaciones)
 *   media.manage         → SUPER_ADMIN | ADMIN            (declarada; sin consumo todavía)
 *   contacts.view        → SUPER_ADMIN | ADMIN            (declarada; sin consumo todavía)
 *   galleries.manage     → SUPER_ADMIN | ADMIN            (Fase H: CRUD /admin/galleries)
 *   rubrics.manage       → SUPER_ADMIN | ADMIN            (Fase R: rúbricas/evaluaciones, EDITOR excluido)
 *   users.manage         → SUPER_ADMIN                    (Fase C: CRUD /admin/users)
 *   audit.view           → SUPER_ADMIN                    (Fase C: lectura de audit_logs)
 *   platform.tenants.manage → SUPER_ADMIN                 (Fase Q: CRUD /admin/tenants)
 */

export const USER_ROLES = ['USER', 'ADMIN', 'SUPER_ADMIN', 'EDITOR'] as const
export type UserRole = typeof USER_ROLES[number]

/** Roles con acceso al panel /admin (capacidad `admin.access`). */
export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'EDITOR'] as const
export type AdminRole = typeof ADMIN_ROLES[number]

export type Capability =
  | 'admin.access'
  | 'marketing.content'
  | 'marketing.settings'
  | 'notifications.manage'
  | 'media.manage'
  | 'contacts.view'
  | 'galleries.manage'
  | 'rubrics.manage'
  | 'users.manage'
  | 'audit.view'
  | 'platform.tenants.manage'

export const ROLE_CAPABILITIES: Record<Capability, readonly UserRole[]> = {
  'admin.access': ADMIN_ROLES,
  'marketing.content': ADMIN_ROLES,
  'marketing.settings': ['SUPER_ADMIN', 'ADMIN'],
  'notifications.manage': ['SUPER_ADMIN', 'ADMIN'],
  'media.manage': ['SUPER_ADMIN', 'ADMIN'],
  'contacts.view': ['SUPER_ADMIN', 'ADMIN'],
  'galleries.manage': ['SUPER_ADMIN', 'ADMIN'],
  'rubrics.manage': ['SUPER_ADMIN', 'ADMIN'],
  'users.manage': ['SUPER_ADMIN'],
  'audit.view': ['SUPER_ADMIN'],
  'platform.tenants.manage': ['SUPER_ADMIN'],
}

/** Núcleo de la matriz: ¿el rol posee la capacidad? */
export function hasCapability(role: string, capability: Capability): boolean {
  return ROLE_CAPABILITIES[capability].includes(role as UserRole)
}

/** ¿Puede entrar al panel /admin? */
export function isAdminRole(role: string): boolean {
  return hasCapability(role, 'admin.access')
}

/**
 * Solo un actor con `users.manage` (SUPER_ADMIN) puede asignar roles.
 * El rol objetivo debe existir en el enum.
 */
export function canAssignRole(actorRole: string, targetRole: string): boolean {
  if (!USER_ROLES.includes(targetRole as UserRole)) return false
  return hasCapability(actorRole, 'users.manage')
}

/**
 * Helper puro — regla 409 de auto-degradación (endpoint PATCH role, Fase C).
 * El actor no puede cambiarse a sí mismo a un rol que le quite `users.manage`.
 */
export function wouldSelfDemote(actorId: string, targetId: string, newRole: string): boolean {
  return actorId === targetId && newRole !== 'SUPER_ADMIN'
}

/**
 * Helper puro — regla 409 de "último SUPER_ADMIN" (endpoint PATCH role, Fase C).
 * `superAdminCount` proviene de `countSuperAdmins()` (lib/db/queries/users.ts):
 *   const n = await countSuperAdmins()
 *   if (wouldDemoteLastSuperAdmin(target.role, newRole, n)) → 409
 */
export function wouldDemoteLastSuperAdmin(
  targetCurrentRole: string,
  targetNewRole: string,
  superAdminCount: number,
): boolean {
  return (
    targetCurrentRole === 'SUPER_ADMIN' &&
    targetNewRole !== 'SUPER_ADMIN' &&
    superAdminCount <= 1
  )
}
