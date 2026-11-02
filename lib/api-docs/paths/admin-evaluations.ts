/**
 * Paths OpenAPI de los endpoints admin de Evaluaciones (guardAdmin
 * rubrics.manage + auditoría). 7 ops R1 + 1 op PDF (R2.2) = 8 ops (ND-12:
 * 14 ops totales del módulo al cerrar el roadmap).
 * Referencias a schemas en lib/api-docs/schemas/rubrics.ts.
 */
export const adminEvaluationsTags = {
  name: 'Admin Evaluations',
  description:
    'Evaluaciones versionadas del módulo de rúbricas en el back-office: draft → scores → publicación versionada (COALESCE(MAX,0)+1) + serie con tendencia y cobertura — guardAdmin rubrics.manage + auditoría',
};

const uuidParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }];

export const adminEvaluationsPaths = {
  '/api/admin/evaluations': {
    get: {
      tags: ['Admin Evaluations'],
      summary: 'Listar evaluaciones (paginado, con subjectName/rubricTitle)',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['draft', 'published'] } },
        { name: 'subjectId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
        { name: 'rubricId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage (USER/EDITOR)' },
      },
    },
    post: {
      tags: ['Admin Evaluations'],
      summary: 'Crear evaluación en draft',
      description:
        'Validación en orden: 404 rúbrica/sujeto inexistente · 409 RUBRIC_NOT_ACTIVE (rúbrica draft) · 409 RUBRIC_ARCHIVED · 409 SUBJECT_NOT_ACTIVE (solo ACTIVE seleccionable). evaluatorId = sesión.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationInput' } } },
      },
      responses: {
        '201': {
          description: 'Evaluación draft creada',
          content: { 'application/json': { schema: { type: 'object', properties: { evaluation: { $ref: '#/components/schemas/Evaluation' } } } } },
        },
        '400': { description: 'Datos inválidos (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'Rúbrica o sujeto no existe' },
        '409': { description: 'RUBRIC_NOT_ACTIVE | RUBRIC_ARCHIVED | SUBJECT_NOT_ACTIVE' },
      },
    },
  },
  '/api/admin/evaluations/{id}': {
    get: {
      tags: ['Admin Evaluations'],
      summary: 'Detalle de evaluación con scores enriquecidos',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': {
          description: 'Evaluación + scores (criterionName/levelName)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationDetailResponse' } } },
        },
        '400': { description: 'id malformado (params schema)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'No existe' },
      },
    },
    patch: {
      tags: ['Admin Evaluations'],
      summary: 'Guardar scores del draft (recalcula totalScore)',
      description:
        'Solo draft. 400 si `criteriaId` o `levelId` no pertenecen a la rúbrica de la evaluación (obs-3); 409 NOT_DRAFT si ya está publicada.',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationSaveInput' } } },
      },
      responses: {
        '200': {
          description: 'Scores persistidos',
          content: { 'application/json': { schema: { type: 'object', properties: { evaluation: { $ref: '#/components/schemas/Evaluation' } } } } },
        },
        '400': { description: 'Zod inválido, id malformado, criteriaId/levelId ajenos a la rúbrica' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'No existe' },
        '409': { description: 'NOT_DRAFT: la evaluación ya fue publicada' },
      },
    },
  },
  '/api/admin/evaluations/{id}/publish': {
    post: {
      tags: ['Admin Evaluations'],
      summary: 'Publicar evaluación (tx versionada)',
      description:
        'version = COALESCE(MAX(version),0)+1 por (subject,rubric) con índice único parcial. 409 INCOMPLETE si faltan criterios (hard-block, +missingCriteria); 409 NOT_DRAFT ante doble submit (ND-13); 409 VERSION_CONFLICT si dos publishes concurrentes chocan en 23505 (retry). warnings: ALREADY_PUBLISHED (soft-block D6).',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': {
          description: 'Publicada (warnings opcional)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PublishResult' } } },
        },
        '400': { description: 'id malformado (params schema)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'No existe' },
        '409': { description: 'NOT_DRAFT | INCOMPLETE (+missingCriteria) | VERSION_CONFLICT' },
      },
    },
  },
  '/api/admin/evaluations/{id}/pdf': {
    get: {
      tags: ['Admin Evaluations'],
      summary: 'Exportar evaluación publicada a PDF (application/pdf)',
      description:
        'Branding de marketing_settings (brand_color/brand_logo_url, default #3b82f6 sin logo). 400 si el status no es published; 404 id inexistente. Cache-Control: no-store.',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': {
          description: 'PDF generado (attachment)',
          content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
        },
        '400': { description: 'id malformado (params schema) o evaluación NO_PUBLISHED (draft)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'Evaluación o rúbrica no existe' },
      },
    },
  },
  '/api/admin/evaluations/series': {
    get: {
      tags: ['Admin Evaluations'],
      summary: 'Serie histórica (subject × rubric) + tendencia',
      description:
        'Todos los statuses ordenados `version ASC NULLS LAST` + scores enriquecidos; `trend` = computeTrend sobre los totales publicados ASC.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'subjectId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'rubricId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      responses: {
        '200': {
          description: 'Serie + trend',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationSeriesResponse' } } },
        },
        '400': { description: 'Params faltantes o malformados' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'Sujeto o rúbrica no existe' },
      },
    },
  },
  '/api/admin/evaluations/coverage': {
    get: {
      tags: ['Admin Evaluations'],
      summary: 'Cobertura advisory del sujeto (rúbricas active vs publicadas)',
      description:
        'Con rubricId agrega `alreadyEvaluated` (soft-block D6 para re-evaluar). percentage = covered∩active / total × 100 redondeado.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'subjectId', in: 'query', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'rubricId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
      ],
      responses: {
        '200': {
          description: 'Resumen de cobertura',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CoverageSummary' } } },
        },
        '400': { description: 'Params faltantes o malformados' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability rubrics.manage' },
        '404': { description: 'Sujeto o rúbrica no existe' },
      },
    },
  },
};
