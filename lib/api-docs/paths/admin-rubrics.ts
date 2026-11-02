/**
 * Paths OpenAPI de los endpoints admin de Rúbricas (guardAdmin rubrics.manage
 * + auditoría). Referencias a schemas en lib/api-docs/schemas/rubrics.ts.
 */
export const adminRubricsTags = {
  name: 'Admin Rubrics',
  description:
    'Rúbricas del módulo de evaluaciones en el back-office: CRUD con matriz criterios × 4 niveles fijos — guardAdmin rubrics.manage + auditoría',
};

const uuidParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }];

export const adminRubricsPaths = {
  '/api/admin/rubrics': {
    get: {
      tags: ['Admin Rubrics'],
      summary: 'Listar rúbricas (paginado, con conteos)',
      description: 'Listado con criteriaCount/levelCount correlacionados (limit/offset/status).',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['draft', 'active', 'archived'] } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RubricListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage (USER/EDITOR)' },
      },
    },
    post: {
      tags: ['Admin Rubrics'],
      summary: 'Crear rúbrica (draft)',
      description:
        'Crea en UNA tx: rúbrica draft + 4 niveles fijos (Excelente 4 … En desarrollo 1) + criterios + 4 descriptors por criterio.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/RubricInput' } } },
      },
      responses: {
        '201': {
          description: 'Rúbrica creada',
          content: { 'application/json': { schema: { type: 'object', properties: { rubric: { $ref: '#/components/schemas/Rubric' } } } } },
        },
        '400': { description: 'Datos inválidos: 0 criterios o descriptors ≠ 4' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
      },
    },
  },
  '/api/admin/rubrics/{id}': {
    get: {
      tags: ['Admin Rubrics'],
      summary: 'Detalle de rúbrica (levels/criteria/descriptors)',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': {
          description: 'Rúbrica + niveles + criterios + descriptors (por sortOrder)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RubricDetailResponse' } } },
        },
        '400': { description: 'id malformado (params schema)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'No existe' },
      },
    },
    patch: {
      tags: ['Admin Rubrics'],
      summary: 'Actualizar título/status/matriz de criterios',
      description:
        '409 RUBRIC_LOCKED si se envía `criteria` y la rúbrica ya tiene ≥1 evaluación (matriz inmutable — ND-4). status→archived audita RUBRIC_ARCHIVED.',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/RubricUpdateInput' } } },
      },
      responses: {
        '200': {
          description: 'Rúbrica actualizada',
          content: { 'application/json': { schema: { type: 'object', properties: { rubric: { $ref: '#/components/schemas/Rubric' } } } } },
        },
        '400': { description: 'id malformado, sin campos o Zod inválido' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'No existe' },
        '409': { description: 'RUBRIC_LOCKED: la matriz tiene evaluaciones asociadas' },
      },
    },
  },
};
