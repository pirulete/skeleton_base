/**
 * Paths OpenAPI de los endpoints admin de Traducciones (Fase K — §2.2).
 * Guard dinámico: la capability la fija `capabilityForEntity(entityType)`
 * ANTES de parse/DB (`settings` → marketing.settings, resto → marketing.content;
 * entityType inválido → default marketing.content y luego Zod responde 400).
 */
export const adminTranslationsTags = {
  name: 'Admin Translations',
  description:
    'Traducciones ES→EN del contenido del CMS (panel /admin/translations): detalle source ES + upsert bulk + delete + picker de entidades — guardAdmin dinámico por entityType + auditoría + revalidación por locale',
};

const queryEntity = [
  { name: 'entityType', in: 'query', required: true, schema: { type: 'string', enum: ['page', 'section', 'post', 'product', 'category', 'settings'] } },
  { name: 'entityId', in: 'query', required: true, schema: { type: 'string', maxLength: 200, description: 'uuid de la entidad O marketing_settings.key' } },
];

export const adminTranslationsPaths = {
  '/api/admin/translations': {
    get: {
      tags: ['Admin Translations'],
      summary: 'Detalle de traducciones de una entidad (source ES + traducciones)',
      description:
        'Fuente ES aplanada (solo lectura) + filas traducidas del locale pedido. 404 si la entidad no existe o no es traducible.',
      security: [{ bearerAuth: [] }],
      parameters: [
        ...queryEntity,
        { name: 'locale', in: 'query', required: false, schema: { type: 'string', enum: ['en'], default: 'en' } },
      ],
      responses: {
        '200': {
          description: 'Detalle (Cache-Control: no-store)',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  source: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, value: { type: 'string' } } } },
                  translations: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, value: {} } } },
                },
              },
            },
          },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin la capability del entityType (settings exige marketing.settings)' },
        '404': { description: 'Entidad inexistente o no traducible' },
      },
    },
    put: {
      tags: ['Admin Translations'],
      summary: 'Upsert bulk de traducciones (1..100 filas de una entidad)',
      description:
        'Idempotente por UNIQUE(entity_type, entity_id, field, locale). 400 si un field está fuera del registry (canTranslateField) o la entidad no existe (sin filas fantasma). 1 evento de auditoría por bulk + revalidación SOLO de los tags del locale mutado.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['entityType', 'entityId', 'locale', 'rows'],
              properties: {
                entityType: { type: 'string', enum: ['page', 'section', 'post', 'product', 'category', 'settings'] },
                entityId: { type: 'string', maxLength: 200 },
                locale: { type: 'string', enum: ['en'] },
                rows: {
                  type: 'array',
                  minItems: 1,
                  maxItems: 100,
                  items: {
                    type: 'object',
                    required: ['field', 'value'],
                    properties: { field: { type: 'string', maxLength: 300 }, value: {} },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        '200': {
          description: 'Traducciones guardadas',
          content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, saved: { type: 'integer' } } } } },
        },
        '400': { description: 'Schema inválido · field no registrado · entidad inexistente' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin la capability del entityType' },
      },
    },
    delete: {
      tags: ['Admin Translations'],
      summary: 'Eliminar una traducción (revertir al texto ES)',
      description: '400 si el field no está en el registry; 404 si la fila no existe. Audita y revalida solo el locale mutado.',
      security: [{ bearerAuth: [] }],
      parameters: [
        ...queryEntity,
        { name: 'field', in: 'query', required: true, schema: { type: 'string', maxLength: 300 } },
        { name: 'locale', in: 'query', required: true, schema: { type: 'string', enum: ['en'] } },
      ],
      responses: {
        '200': { description: 'Eliminada', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } } },
        '400': { description: 'Query inválida o field no registrado' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin la capability del entityType' },
        '404': { description: 'Traducción ausente' },
      },
    },
  },
  '/api/admin/translations/entities': {
    get: {
      tags: ['Admin Translations'],
      summary: 'Entidades de un tipo para el picker del panel',
      security: [{ bearerAuth: [] }],
      parameters: [queryEntity[0]],
      responses: {
        '200': {
          description: 'Lista {id,label} (Cache-Control: no-store)',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  entities: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' } } } },
                },
              },
            },
          },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin la capability del entityType' },
      },
    },
  },
};
