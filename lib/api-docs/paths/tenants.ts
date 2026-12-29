/**
 * Paths OpenAPI de Tenants (Fase Q): CRUD admin + selección de tenant.
 * Referencias a schemas en lib/api-docs/schemas/tenants.ts (tenantsSchemas).
 */
export const adminTenantsTags = {
  name: 'Admin Tenants',
  description:
    'Registro y CRUD de tenants del plataforma (guardAdmin platform.tenants.manage — solo SUPER_ADMIN; sin RBAC por tenant, D1)',
};

export const userTenantTags = {
  name: 'User Tenant',
  description:
    'Selección del tenant de la sesión: emite/limpia la cookie firmada tenant_slug (guardUser)',
};

export const adminTenantsPaths = {
  '/api/admin/tenants': {
    get: {
      tags: ['Admin Tenants'],
      summary: 'Listar tenants (paginado)',
      description: 'Listado paginado de public.tenants ordenado por createdAt desc. Guard `platform.tenants.manage`.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/TenantListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability platform.tenants.manage (ADMIN/EDITOR/USER)' },
        '500': { description: 'Error interno (p.ej. migración 0010 sin apply)' },
      },
    },
    post: {
      tags: ['Admin Tenants'],
      summary: 'Registrar tenant',
      description:
        'Crea la fila en public.tenants (status ACTIVE). 400 si el slug es inválido o reservado (`app_template`); 409 si ya existe. NO crea el schema Postgres: eso es scripts/provision-tenant.ts (orden: provision → registro). Auditoría CREATE.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/TenantCreateInput' } } },
      },
      responses: {
        '201': {
          description: 'Tenant registrado',
          content: { 'application/json': { schema: { type: 'object', properties: { tenant: { $ref: '#/components/schemas/Tenant' } } } } },
        },
        '400': { description: 'Datos inválidos o slug reservado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability platform.tenants.manage' },
        '409': { description: 'Slug ya registrado' },
        '500': { description: 'Error interno' },
      },
    },
  },
  '/api/admin/tenants/{id}': {
    patch: {
      tags: ['Admin Tenants'],
      summary: 'Actualizar tenant (name/status)',
      description:
        'Patch con al menos un campo. status ∈ ACTIVE|SUSPENDED (suspend = registro inoperativo para nuevos selects). Auditoría UPDATE con valores viejos/nuevos.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/TenantUpdateInput' } } },
      },
      responses: {
        '200': {
          description: 'Tenant actualizado',
          content: { 'application/json': { schema: { type: 'object', properties: { tenant: { $ref: '#/components/schemas/Tenant' } } } } },
        },
        '400': { description: 'Datos inválidos (body vacío, enum inválido)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability platform.tenants.manage' },
        '404': { description: 'Tenant no encontrado (id inexistente o malformado, mismo body)' },
        '500': { description: 'Error interno' },
      },
    },
  },
};

export const userTenantPaths = {
  '/api/user/tenant/resolve': {
    post: {
      tags: ['User Tenant'],
      summary: 'Seleccionar tenant de la sesión',
      description:
        'Valida el slug contra public.tenants: solo existente + ACTIVE emite la cookie httpOnly `tenant_slug` firmada (HMAC-SHA256, 30d). Anti-oráculo: inexistente y SUSPENDED responden el MISMO 404 genérico.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/TenantResolveInput' } } },
      },
      responses: {
        '200': {
          description: 'Tenant seleccionado (Set-Cookie firmado)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/TenantResolveResponse' } } },
        },
        '400': { description: 'Datos inválidos (slug malformado)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED' },
        '404': { description: 'Tenant no disponible (inexistente o SUSPENDED — respuesta idéntica)' },
        '500': { description: 'Error interno' },
      },
    },
    delete: {
      tags: ['User Tenant'],
      summary: 'Limpiar tenant seleccionado',
      description: 'Elimina la cookie `tenant_slug` (idempotente). La resolución vuelve a la precedencia normal: header gated → subdominio → env → null (single-tenant).',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': { description: 'Cookie eliminada' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED' },
      },
    },
  },
};
