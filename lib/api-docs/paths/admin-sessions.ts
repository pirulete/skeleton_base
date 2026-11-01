/**
 * Paths OpenAPI de las ops admin de Sesiones (guardAdmin users.manage, solo
 * SUPER_ADMIN — Fase O E4). 5 ops: GET list, POST [id]/revoke,
 * POST user/[userId]/revoke, GET/PUT session-settings. D3: la
 * auto-revocación está permitida por diseño.
 */
export const adminSessionsTags = {
  name: 'Admin Sessions',
  description:
    'Gestión de sesiones del back-office (guardAdmin users.manage — solo SUPER_ADMIN): listado seguro sin token, revocación por sesión/usuario y TTL global. Auditoría obligatoria en mutaciones.',
};

export const adminSessionsPaths = {
  '/api/admin/sessions': {
    get: {
      tags: ['Admin Sessions'],
      summary: 'Listar sesiones (paginado, filtros)',
      description:
        'Listado de sessions ordenado por lastActivityAt desc con join a users (userEmail). Select explícito: token NUNCA sale. status=active (default) filtra expiresAt > now.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'userId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' }, description: 'Filtra por dueño de la sesión' },
        { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['active', 'all'], default: 'active' } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage (ADMIN/EDITOR/USER o LOCKED)' },
      },
    },
  },
  '/api/admin/sessions/{id}/revoke': {
    post: {
      tags: ['Admin Sessions'],
      summary: 'Revocar 1 sesión',
      description:
        'Borra la fila de sessions (200 revoked:1). El siguiente request del dueño cae a login (el jwt callback relee DB). D3: la auto-revocación (revocar la propia sesión) está permitida. Audit SESSIONS_REVOKED.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'Sesión revocada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionRevokeResponse' } } },
        },
        '400': { description: 'id malformado (Zod param)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
        '404': { description: 'Sesión no encontrada' },
      },
    },
  },
  '/api/admin/sessions/user/{userId}/revoke': {
    post: {
      tags: ['Admin Sessions'],
      summary: 'Revocar todas las sesiones de un usuario',
      description:
        'Borra todas las filas de sessions del usuario (200 revokedCount). Lookup previo del usuario → 404 si no existe. Un solo evento audit batch (sin spam de eventos).',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'Sesiones revocadas',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionRevokeAllResponse' } } },
        },
        '400': { description: 'userId malformado (Zod param)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
        '404': { description: 'Usuario no encontrado' },
      },
    },
  },
  '/api/admin/session-settings': {
    get: {
      tags: ['Admin Sessions'],
      summary: 'Leer TTL global de sesión',
      description:
        'Devuelve { accessTokenTtl } de la fila singleton session_config; sin fila ⇒ fallback env SESSION_ACCESS_TOKEN_TTL (default 15). DB caída ⇒ fallback env (nunca 500). Sin audit.',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': {
          description: 'Configuración de sesión',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionSettings' } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
      },
    },
    put: {
      tags: ['Admin Sessions'],
      summary: 'Actualizar TTL global de sesión',
      description:
        'Upsert de session_config (1..1440 min). El cambio surte efecto en la próxima sliding-window de cada usuario. Audit SESSION_CONFIG_UPDATED con from/to.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionSettingsInput' } } },
      },
      responses: {
        '200': {
          description: 'Configuración actualizada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionSettingsResponse' } } },
        },
        '400': { description: 'Datos inválidos (TTL fuera de 1..1440)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
      },
    },
  },
};
