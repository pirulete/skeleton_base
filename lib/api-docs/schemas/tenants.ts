/**
 * Schemas OpenAPI de Tenants (public.tenants + contratos de selección/CRUD).
 */
export const tenantsSchemas = {
  Tenant: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      slug: { type: 'string', pattern: '^[a-z0-9_]{2,100}$', description: 'Identificador del tenant (inmutable)' },
      name: { type: 'string', maxLength: 255, nullable: true },
      status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] },
      settings: { type: 'object', nullable: true, description: 'JSON libre (default {})' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  TenantListResponse: {
    type: 'object',
    properties: {
      tenants: { type: 'array', items: { $ref: '#/components/schemas/Tenant' } },
      total: { type: 'integer', description: 'Total de filas en public.tenants' },
    },
  },
  TenantCreateInput: {
    type: 'object',
    required: ['slug'],
    additionalProperties: false,
    description: 'Slug con `^[a-z0-9_]{2,100}$`; `app_template` reservado (400). NO crea el schema Postgres.',
    properties: {
      slug: { type: 'string', pattern: '^[a-z0-9_]{2,100}$' },
      name: { type: 'string', minLength: 1, maxLength: 255 },
    },
  },
  TenantUpdateInput: {
    type: 'object',
    minProperties: 1,
    description: 'Al menos un campo (name o status) — writes vacíos rechazados (400)',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 255, nullable: true },
      status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] },
    },
  },
  TenantResolveInput: {
    type: 'object',
    required: ['slug'],
    additionalProperties: false,
    description: 'Slug del tenant a seleccionar (cookie firmada emitida solo si existe y está ACTIVE)',
    properties: {
      slug: { type: 'string', pattern: '^[a-z0-9_]{2,100}$' },
    },
  },
  TenantResolveResponse: {
    type: 'object',
    properties: {
      tenantSlug: { type: 'string', description: 'Slug seleccionado; la cookie httpOnly `tenant_slug` viaja en Set-Cookie' },
    },
  },
};
