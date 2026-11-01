/**
 * Paths OpenAPI de los endpoints admin de Usuarios (guardAdmin users.manage,
 * solo SUPER_ADMIN — Fase M §2.1-2.5). 5 operaciones: GET list, POST create,
 * GET [id], PATCH [id]/role, PATCH [id]/status. Sin DELETE (D4).
 */
export const adminUsersTags = {
  name: 'Admin Users',
  description:
    'Gestión de usuarios del back-office (guardAdmin users.manage — solo SUPER_ADMIN): creación con contraseña temporal, cambio de rol y lock/unlock. Auditoría obligatoria en toda mutación.',
};

export const adminUsersPaths = {
  '/api/admin/users': {
    get: {
      tags: ['Admin Users'],
      summary: 'Listar usuarios (paginado, filtros)',
      description:
        'Listado de users ordenado por createdAt desc. Select explícito de columnas seguras: passwordHash NUNCA sale.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'search', in: 'query', required: false, schema: { type: 'string', maxLength: 200 }, description: 'ILIKE sobre email/firstName/lastName ( escapado)' },
        { name: 'role', in: 'query', required: false, schema: { type: 'string', enum: ['USER', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'] } },
        { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['TEMPORARY', 'ACTIVE', 'LOCKED'] } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UserListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage (ADMIN/EDITOR/USER)' },
      },
    },
    post: {
      tags: ['Admin Users'],
      summary: 'Crear usuario (con contraseña temporal)',
      description:
        'Crea el usuario TEMPORARY + emailVerifiedAt seteado (el claim mustChange se deriva en el primer login). El password temporal (16 chars, triplet A-Z/a-z/dígito garantizado) lo genera el servidor y se emite SOLO en este 201. Auditoría CREATE.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminCreateUserInput' } } },
      },
      responses: {
        '201': {
          description: 'Usuario creado (temporaryPassword solo aquí)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/AdminCreateUserResponse' } } },
        },
        '400': { description: 'Datos inválidos', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
        '409': { description: 'EMAIL_TAKEN (email preexistente, case-insensitive)', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string', enum: ['EMAIL_TAKEN'] } } } } } },
      },
    },
  },
  '/api/admin/users/{id}': {
    get: {
      tags: ['Admin Users'],
      summary: 'Leer usuario por id',
      description: 'Lectura single de UserSafe. Un uuid inválido responde 404 (el lookup no filtra formato).',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'Usuario',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UserResponse' } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
        '404': { description: 'Usuario no encontrado (o id malformado)' },
      },
    },
  },
  '/api/admin/users/{id}/role': {
    patch: {
      tags: ['Admin Users'],
      summary: 'Cambiar rol de usuario',
      description:
        'Orden estricto: 404 → canAssignRole (defensivo) → 409 SELF_DEMOTE (actor degradándose a sí mismo) → 409 LAST_SUPER_ADMIN (degradar al único SUPER_ADMIN). El cambio surte efecto en el siguiente request del usuario (el jwt callback refresca role desde DB). Auditoría UPDATE field=role.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/UserRoleInput' } } },
      },
      responses: {
        '200': {
          description: 'Rol actualizado',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UserResponse' } } },
        },
        '400': { description: 'Datos inválidos' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage o rol no asignable' },
        '404': { description: 'Usuario no encontrado (o fila eliminada entre check y update)' },
        '409': { description: 'SELF_DEMOTE | LAST_SUPER_ADMIN', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string', enum: ['SELF_DEMOTE', 'LAST_SUPER_ADMIN'] } } } } } },
      },
    },
  },
  '/api/admin/users/{id}/status': {
    patch: {
      tags: ['Admin Users'],
      summary: 'Lock/unlock de usuario',
      description:
        'Input ["ACTIVE","LOCKED"] (sin TEMPORARY). 409 SELF_LOCK (bloquearse a sí mismo) y 409 LAST_SUPER_ADMIN (bloquear al único SUPER_ADMIN). El lock surte efecto en el siguiente request del lockeado (D9: el jwt callback relee status desde DB). Auditoría UPDATE field=status.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/UserStatusInput' } } },
      },
      responses: {
        '200': {
          description: 'Estado actualizado',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UserResponse' } } },
        },
        '400': { description: 'Datos inválidos (incluye status=TEMPORARY)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability users.manage' },
        '404': { description: 'Usuario no encontrado' },
        '409': { description: 'SELF_LOCK | LAST_SUPER_ADMIN', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string', enum: ['SELF_LOCK', 'LAST_SUPER_ADMIN'] } } } } } },
      },
    },
  },
};
