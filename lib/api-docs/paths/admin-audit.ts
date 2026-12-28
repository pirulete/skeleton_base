/**
 * Paths OpenAPI del visor de auditoría (guardAdmin audit.view, solo
 * SUPER_ADMIN — Fase M §2.6). SOLO GET: no existe ninguna mutación.
 */
export const adminAuditTags = {
  name: 'Admin Audit',
  description:
    'Visor de auditoría del back-office (guardAdmin audit.view — solo SUPER_ADMIN): lectura paginada de audit_logs con filtros. Cero mutaciones por diseño.',
};

export const adminAuditPaths = {
  '/api/admin/audit': {
    get: {
      tags: ['Admin Audit'],
      summary: 'Listar eventos de auditoría (paginado, filtros)',
      description:
        'Listado de audit_logs ordenado por createdAt desc. Filtros: actorId→userId, action→actionType, from/to→createdAt (gte/lte), category (taxonomía de lib/audit/audit-categories.ts: actions específicas OR genéricos CREATE/UPDATE/DELETE por entity_name; `other` = negación) y targetUserId (entity_id o metadata->>\'targetUserId\'). Fechas/uuid inválidos → 400 Zod.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'actorId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Filtra por audit_logs.user_id' },
        { name: 'action', in: 'query', required: false, schema: { type: 'string', minLength: 1, maxLength: 50 }, description: 'Match exacto sobre action_type' },
        { name: 'category', in: 'query', required: false, schema: { type: 'string', enum: ['auth', 'security', 'users', 'content', 'notifications', 'terms', 'other'] }, description: 'Categoría (Fase 4): OR de actions específicas + rama genérica por entity_name; other = negación de todas' },
        { name: 'targetUserId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Usuario afectado (Fase 4): entity_id = uuid O metadata->>\'targetUserId\' = uuid' },
        { name: 'from', in: 'query', required: false, schema: { type: 'string', format: 'date-time' }, description: 'createdAt ≥ (gte)' },
        { name: 'to', in: 'query', required: false, schema: { type: 'string', format: 'date-time' }, description: 'createdAt ≤ (lte)' },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AuditListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod: uuid o fecha malformada)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability audit.view (ADMIN/EDITOR/USER)' },
      },
    },
  },
};
