/**
 * Paths OpenAPI de los endpoints del SUJETO (guardUser + ACTIVE — Fase R §7.1).
 * Referencias a schemas en lib/api-docs/schemas/rubrics.ts.
 */
export const userEvaluationsTags = {
  name: 'User Evaluations',
  description:
    'Vista de sujeto: evaluaciones publicadas propias (read-only, anti-IDOR) — guardUser + ACTIVE',
};

export const userEvaluationsPaths = {
  '/api/user/evaluations': {
    get: {
      tags: ['User Evaluations'],
      summary: 'Listar mis evaluaciones publicadas',
      description:
        'Solo publicadas propias, `publishedAt DESC` (limit/offset). El scope es el subjectId de la sesión: sin datos de terceros.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
      ],
      responses: {
        '200': {
          description: 'Lista de evaluaciones publicadas propias',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SubjectEvaluationListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED o status ≠ ACTIVE (TEMPORARY)' },
      },
    },
  },
  '/api/user/evaluations/{id}': {
    get: {
      tags: ['User Evaluations'],
      summary: 'Detalle de una de mis evaluaciones publicadas',
      description:
        'Anti-IDOR estricto: ajena, draft propia, id inexistente o malformado → 404 (sin enumeración).',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'Evaluación + scores enriquecidos',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EvaluationDetailResponse' } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED o status ≠ ACTIVE (TEMPORARY)' },
        '404': { description: 'No existe, es ajena o es draft' },
      },
    },
  },
};
