/**
 * Paths OpenAPI de los endpoints admin de T&C (guardAdmin marketing.settings +
 * audit en mutaciones — Fase N §1.1). Schemas en lib/api-docs/schemas/terms.ts.
 */
export const adminTermsTags = {
  name: 'Admin Terms',
  description:
    'Versionado de T&C del back-office: borradores, publicación de la versión vigente y aceptaciones (guardAdmin marketing.settings — EDITOR excluido, solo ADMIN/SUPER_ADMIN)',
};

export const adminTermsPaths = {
  '/api/admin/terms': {
    get: {
      tags: ['Admin Terms'],
      summary: 'Listar versiones de T&C',
      description:
        'Lista todas las versiones (versionNumber desc) con acceptanceCount y creator (join users).',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': {
          description: 'Lista de versiones',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  versions: { type: 'array', items: { $ref: '#/components/schemas/TermVersionWithCounts' } },
                },
              },
            },
          },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability marketing.settings (USER/EDITOR)' },
        '500': { description: 'Error interno' },
      },
    },
    post: {
      tags: ['Admin Terms'],
      summary: 'Crear versión (borrador)',
      description:
        'Crea una versión en DRAFT (isCurrent=0; versionNumber auto = max+1). Audit CREATE (entity `terms_versions`).',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateTermInput' } } },
      },
      responses: {
        '201': {
          description: 'Versión creada (borrador)',
          content: { 'application/json': { schema: { type: 'object', properties: { version: { $ref: '#/components/schemas/TermVersion' } } } } },
        },
        '400': { description: 'Datos inválidos (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability marketing.settings' },
      },
    },
  },
  '/api/admin/terms/{id}': {
    patch: {
      tags: ['Admin Terms'],
      summary: 'Editar versión (solo borradores)',
      description:
        'Patch parcial con ≥1 campo. 404 inexistente; 409 ALREADY_PUBLISHED si isCurrent=1 (la versión vigente es inmutable). Audit UPDATE.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateTermInput' } } },
      },
      responses: {
        '200': {
          description: 'Versión actualizada',
          content: { 'application/json': { schema: { type: 'object', properties: { version: { $ref: '#/components/schemas/TermVersion' } } } } },
        },
        '400': { description: 'Sin campos o datos inválidos' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability marketing.settings' },
        '404': { description: 'Versión no encontrada' },
        '409': { description: 'ALREADY_PUBLISHED (ya vigente)' },
      },
    },
  },
  '/api/admin/terms/{id}/publish': {
    post: {
      tags: ['Admin Terms'],
      summary: 'Publicar versión',
      description:
        'La versión pasa a vigente (isCurrent=1, publishedAt=now); la anterior baja a 0 en la MISMA tx. Idempotente: si ya es vigente responde 200 sin audit duplicado. Audit TERMS_VERSION_PUBLISHED.',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'Versión publicada (o ya vigente)',
          content: { 'application/json': { schema: { type: 'object', properties: { version: { $ref: '#/components/schemas/TermVersion' } } } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability marketing.settings' },
        '404': { description: 'Versión no encontrada' },
      },
    },
  },
  '/api/admin/terms/{id}/acceptances': {
    get: {
      tags: ['Admin Terms'],
      summary: 'Aceptantes de una versión (paginado)',
      description:
        'Aceptaciones con join a users (email/nombre) + ip + fecha, orderBy acceptedAt desc.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
      ],
      responses: {
        '200': {
          description: 'Aceptaciones paginadas',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/TermsAcceptancesResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability marketing.settings' },
      },
    },
  },
};
