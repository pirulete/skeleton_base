/**
 * Schemas OpenAPI de Sesiones del back-office (Fase O E4).
 * `SessionSafe` = columnas seguras SIN token (select explícito en la query);
 * `status` es derivado (expiresAt > now ⇒ active).
 */
export const sessionsSchemas = {
  SessionSafe: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      userId: { type: 'string', format: 'uuid' },
      userEmail: { type: 'string', nullable: true, description: 'Join aditivo a users (O4)' },
      deviceInfo: { type: 'string', nullable: true },
      ipAddress: { type: 'string', nullable: true },
      createdAt: { type: 'string', format: 'date-time' },
      lastActivityAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: 'string', format: 'date-time' },
      status: { type: 'string', enum: ['active', 'expired'], description: 'Derivado de expiresAt' },
    },
    description: 'Fila de sesión sin token (nunca sale de la API)',
  },
  SessionListResponse: {
    type: 'object',
    properties: {
      sessions: { type: 'array', items: { $ref: '#/components/schemas/SessionSafe' } },
      total: { type: 'integer', description: 'Total respetando los filtros' },
    },
  },
  SessionRevokeResponse: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      revoked: { type: 'integer', enum: [1] },
      session: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          userId: { type: 'string', format: 'uuid', description: 'Dueño de la sesión revocada' },
        },
      },
    },
  },
  SessionRevokeAllResponse: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      revokedCount: { type: 'integer' },
    },
  },
  SessionSettings: {
    type: 'object',
    properties: {
      accessTokenTtl: { type: 'integer', minimum: 1, maximum: 1440, description: 'Minutos (DB o fallback env)' },
    },
  },
  SessionSettingsInput: {
    type: 'object',
    required: ['accessTokenTtl'],
    properties: {
      accessTokenTtl: { type: 'integer', minimum: 1, maximum: 1440 },
    },
  },
  SessionSettingsResponse: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      settings: { $ref: '#/components/schemas/SessionSettings' },
    },
  },
};
