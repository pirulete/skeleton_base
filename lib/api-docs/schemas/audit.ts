/**
 * Schemas OpenAPI del visor de auditoría (audit_logs — Fase M §2.6).
 * `AuditLogSafe` incluye el join aditivo `actorEmail` (O4, sin migración).
 */
export const auditSchemas = {
  AuditLogSafe: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      actorId: { type: 'string', format: 'uuid', nullable: true, description: 'audit_logs.user_id (null = anónimo)' },
      actorEmail: { type: 'string', format: 'email', nullable: true, description: 'Email del actor (join aditivo a users — O4)' },
      action: { type: 'string', maxLength: 50, description: 'action_type (CREATE/UPDATE/DELETE/LOGIN/...)' },
      entityName: { type: 'string', maxLength: 100 },
      entityId: { type: 'string', maxLength: 100 },
      oldValues: { type: 'object', nullable: true },
      newValues: { type: 'object', nullable: true },
      metadata: { type: 'object', nullable: true },
      ipAddress: { type: 'string', maxLength: 45, nullable: true },
      createdAt: { type: 'string', format: 'date-time' },
    },
  },
  AuditListResponse: {
    type: 'object',
    properties: {
      logs: { type: 'array', items: { $ref: '#/components/schemas/AuditLogSafe' } },
      total: { type: 'integer', description: 'Total respetando los filtros' },
    },
  },
};
