/**
 * Schemas OpenAPI de Usuarios del back-office (users — Fase M §2.1-2.5).
 * `UserSafe` = columnas seguras SIN passwordHash (select explícito en la query).
 */
export const usersSchemas = {
  UserSafe: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      email: { type: 'string', format: 'email' },
      firstName: { type: 'string' },
      lastName: { type: 'string' },
      role: { type: 'string', enum: ['USER', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'] },
      status: { type: 'string', enum: ['TEMPORARY', 'ACTIVE', 'LOCKED'] },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    description: 'Fila de usuario sin passwordHash (nunca sale de la API)',
  },
  UserListResponse: {
    type: 'object',
    properties: {
      users: { type: 'array', items: { $ref: '#/components/schemas/UserSafe' } },
      total: { type: 'integer', description: 'Total respetando los filtros' },
    },
  },
  AdminCreateUserInput: {
    type: 'object',
    required: ['email', 'firstName', 'lastName'],
    description: 'Sin password en el body: lo genera el servidor (Fase M D3)',
    properties: {
      email: { type: 'string', format: 'email' },
      firstName: { type: 'string', minLength: 1 },
      lastName: { type: 'string', minLength: 1 },
      role: { type: 'string', enum: ['USER', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'], default: 'USER' },
    },
  },
  AdminCreateUserResponse: {
    type: 'object',
    properties: {
      user: { $ref: '#/components/schemas/UserSafe' },
      temporaryPassword: {
        type: 'string',
        description: 'Contraseña temporal (16 chars) — se emite SOLO en este 201, nunca más',
      },
    },
  },
  UserRoleInput: {
    type: 'object',
    required: ['role'],
    properties: {
      role: { type: 'string', enum: ['USER', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'] },
    },
  },
  UserStatusInput: {
    type: 'object',
    required: ['status'],
    description: 'Sin TEMPORARY: el rol del admin no re-verifica emails (§2.5)',
    properties: {
      status: { type: 'string', enum: ['ACTIVE', 'LOCKED'] },
    },
  },
  UserResponse: {
    type: 'object',
    properties: {
      user: { $ref: '#/components/schemas/UserSafe' },
    },
  },
};
