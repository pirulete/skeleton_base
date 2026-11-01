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

  // ─── ADMIN MARKETING (CMS) — contenido: los 3 roles ─────────────
  'GET /api/admin/marketing/pages': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Lista páginas de marketing (todos los status)',
  },
  'POST /api/admin/marketing/pages': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Crea página de marketing',
    audit: 'auditCreate(marketing_page)',
  },
  'GET /api/admin/marketing/pages/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Lee página + secciones (incluye draft)',
  },
  'PATCH /api/admin/marketing/pages/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Actualiza página (slug/título/status)',
    audit: 'auditUpdate(marketing_page)',
  },
  'DELETE /api/admin/marketing/pages/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Elimina página',
    audit: 'auditDelete(marketing_page)',
  },
  'POST /api/admin/marketing/pages/[id]/sections': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Crea sección en página',
    audit: 'auditCreate(marketing_section)',
  },
  'PATCH /api/admin/marketing/pages/[id]/sections/[sectionId]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Actualiza sección (blockType/config)',
    audit: 'auditUpdate(marketing_section)',
  },
  'DELETE /api/admin/marketing/pages/[id]/sections/[sectionId]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Elimina sección',
    audit: 'auditDelete(marketing_section)',
  },
  'PUT /api/admin/marketing/pages/[id]/sections/reorder': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Reordena secciones de página',
    audit: 'auditUpdate(marketing_page, sortOrders)',
  },
  'POST /api/admin/marketing/pages/[id]/draft/publish': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Publica el borrador de la página (promoteDraft, idempotente)',
    audit: 'auditUpdate(marketing_page_draft, publish)',
  },
  'POST /api/admin/marketing/pages/[id]/draft/discard': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Descarta el borrador de la página (idempotente, sin revalidar)',
    audit: 'auditDelete(marketing_page_draft, discard)',
  },
  'GET /api/admin/marketing/blog': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Lista posts (todos los status)',
  },
  'POST /api/admin/marketing/blog': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Crea post',
    audit: 'auditCreate(marketing_post)',
  },
  'PATCH /api/admin/marketing/blog/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Actualiza post (incluye publish/unpublish)',
    audit: 'auditUpdate(marketing_post)',
  },
  'DELETE /api/admin/marketing/blog/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Elimina post',
    audit: 'auditDelete(marketing_post)',
  },
  'GET /api/admin/marketing/products': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Lista productos (todos los status)',
  },
  'POST /api/admin/marketing/products': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Crea producto',
    audit: 'auditCreate(marketing_product)',
  },
  'PATCH /api/admin/marketing/products/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Actualiza producto',
    audit: 'auditUpdate(marketing_product)',
  },
  'DELETE /api/admin/marketing/products/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Elimina producto',
    audit: 'auditDelete(marketing_product)',
  },
  'GET /api/admin/marketing/categories': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Lista categorías con productCount',
  },
  'POST /api/admin/marketing/categories': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Crea categoría',
    audit: 'auditCreate(marketing_category)',
  },
  'PATCH /api/admin/marketing/categories/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Actualiza categoría',
    audit: 'auditUpdate(marketing_category)',
  },
  'DELETE /api/admin/marketing/categories/[id]': {
    guard: 'guardAdmin',
    capability: 'marketing.content',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Elimina categoría (FK SET NULL)',
    audit: 'auditDelete(marketing_category)',
  },

  // ─── ADMIN MARKETING (CMS) — configuración: SUPER_ADMIN | ADMIN ──
  'GET /api/admin/marketing/settings': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Lee settings globales',
  },
  'PATCH /api/admin/marketing/settings': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Upsert settings (siteName/nav/footer)',
    audit: 'auditUpdate(marketing_setting) por key',
  },
  'POST /api/admin/marketing/revalidate': {
    guard: 'guardAdmin',
    capability: 'marketing.settings',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Invalidación manual de tags de caché',
    audit: 'auditAdminAction(REVALIDATE)',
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

  // ─── ADMIN GALLERIES — SUPER_ADMIN | ADMIN (Fase H) ─────────────
  'GET /api/admin/galleries': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Lista galerías (limit/offset/search)',
  },
  'POST /api/admin/galleries': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Crea galería (409 key duplicada)',
    audit: 'auditCreate(gallery)',
  },
  'GET /api/admin/galleries/[id]': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Lee galería + imágenes ordenadas',
  },
  'PATCH /api/admin/galleries/[id]': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Actualiza galería (name/description; key inmutable)',
    audit: 'auditUpdate(gallery)',
  },
  'DELETE /api/admin/galleries/[id]': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Elimina galería (cascade DB + blob cleanup best-effort)',
    audit: 'auditDelete(gallery)',
  },
  'POST /api/admin/galleries/[id]/images': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Añade imagen (multipart file XOR url; tope 20)',
    audit: 'auditCreate(gallery_image)',
  },
  'PATCH /api/admin/galleries/[id]/images/[imageId]': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Actualiza imagen (alt/isActive/sortOrder)',
    audit: 'auditUpdate(gallery_image)',
  },
  'DELETE /api/admin/galleries/[id]/images/[imageId]': {
    guard: 'guardAdmin',
    capability: 'galleries.manage',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN'],
    description: 'Elimina imagen (blobDelete de URLs own → 502, fila intacta)',
    audit: 'auditDelete(gallery_image)',
  },

  // ─── PUBLIC GALLERIES (sin auth — lectura cacheada) ─────────────
  'GET /api/public/galleries/[key]': {
    guard: 'public',
    allowedStatuses: [],
    description: 'Galería pública por key (solo isActive; 404 si key desconocida; sin rate limit — GET cacheado, D6)',
  },

  // ─── ADMIN TRANSLATIONS — guard DINÁMICO por entityType (Fase K) ─
  // La capability la fija capabilityForEntity(rawType) ANTES de parse/DB:
  // settings → marketing.settings (ADMIN+); page|section|post|product|category
  // → marketing.content (EDITOR+); entityType inválido → default
  // marketing.content y luego Zod responde 400 (§2.2).
  'GET /api/admin/translations': {
    guard: 'guardAdmin',
    capability: 'marketing.content | marketing.settings (dinámico por entityType)',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Detalle source ES + traducciones (?entityType&entityId&locale, default en; 404 entidad inexistente; no-store)',
  },
  'PUT /api/admin/translations': {
    guard: 'guardAdmin',
    capability: 'marketing.content | marketing.settings (dinámico por entityType)',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Upsert bulk 1..100 filas (400 field fuera de registry o entidad inexistente; revalida solo tags del locale)',
    audit: 'auditUpdate(content_translations) — 1 evento por bulk',
  },
  'DELETE /api/admin/translations': {
    guard: 'guardAdmin',
    capability: 'marketing.content | marketing.settings (dinámico por entityType)',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Borra una traducción (400 field no registrado; 404 fila ausente; revalida solo tags del locale)',
    audit: 'auditDelete(content_translations)',
  },
  'GET /api/admin/translations/entities': {
    guard: 'guardAdmin',
    capability: 'marketing.content | marketing.settings (dinámico por entityType)',
    allowedStatuses: ['ACTIVE'],
    roles: ['SUPER_ADMIN', 'ADMIN', 'EDITOR'],
    description: 'Picker {id,label} de entidades de un tipo (?entityType; no-store)',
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

export type RouteKey = keyof typeof routeProtection
