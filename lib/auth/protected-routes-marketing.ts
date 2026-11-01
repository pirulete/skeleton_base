/**
 * Protected Routes — bloque MARKETING CMS (Fase O, split D13).
 *
 * Extraído de `protected-routes.ts` (505+ líneas → base + sibling): el
 * bloque de marketing crece cada fase, seam de dominio natural. Composición:
 * `routeProtection = { ...marketingRouteProtection, ...base }` en el archivo
 * base — `RouteKey` y la API pública quedan intactos (sin importadores de
 * código previos al split; el regex de risk-rules.js sigue matcheando ambos
 * archivos).
 *
 * Cubre: marketing content (3 roles) + marketing settings (ADMIN+) +
 * galleries (ADMIN+) + public galleries (sin auth) + translations (guard
 * dinámico por entityType). ADMIN NOTIFICATIONS se queda en la base (M1).
 */
export const marketingRouteProtection = {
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
} as const
