/**
 * Schemas OpenAPI del módulo rúbricas/evaluaciones (Fase R, ND-12: 13 ops R1
 * + 1 op PDF en R2.2). Referencias desde paths/admin-rubrics.ts,
 * paths/admin-evaluations.ts y paths/user-evaluations.ts.
 */

const EvaluationScoreSchema = {
  type: 'object',
  properties: {
    criteriaId: { type: 'string', format: 'uuid' },
    criterionName: { type: 'string' },
    levelId: { type: 'string', format: 'uuid' },
    levelName: { type: 'string', description: 'Excelente 4 / Bueno 3 / Aceptable 2 / En desarrollo 1' },
    score: { type: 'integer', minimum: 1, maximum: 4 },
    comment: { type: 'string', nullable: true },
  },
} as const;

const EvaluationSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    subjectId: { type: 'string', format: 'uuid' },
    evaluatorId: { type: 'string', format: 'uuid' },
    rubricId: { type: 'string', format: 'uuid' },
    status: { type: 'string', enum: ['draft', 'published'] },
    version: { type: 'integer', nullable: true, description: 'Solo en published (NULL en draft — D6)' },
    totalScore: { type: 'integer', nullable: true },
    maxScore: { type: 'integer', nullable: true, description: 'Denormalizado al publicar: criterios × 4' },
    globalComment: { type: 'string', nullable: true },
    publishedAt: { type: 'string', format: 'date-time', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

export const rubricSchemas = {
  RubricCriteriaInput: {
    type: 'object',
    required: ['name', 'descriptors'],
    description: 'Exactamente 4 descriptors por criterio (escala fija 4..1 — ND-5)',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 200 },
      descriptors: {
        type: 'array',
        minItems: 4,
        maxItems: 4,
        items: { type: 'string', minLength: 1, maxLength: 1000 },
      },
    },
  },
  RubricInput: {
    type: 'object',
    required: ['title', 'criteria'],
    description: '1..50 criterios; exactamente 4 descriptors por criterio (escala fija 4..1)',
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 200 },
      criteria: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: { $ref: '#/components/schemas/RubricCriteriaInput' },
      },
    },
  },
  RubricUpdateInput: {
    type: 'object',
    minProperties: 1,
    description: 'Al menos un campo. `criteria` es inmutable si la rúbrica ya tiene evaluaciones (409 RUBRIC_LOCKED — ND-4)',
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 200 },
      status: { type: 'string', enum: ['draft', 'active', 'archived'] },
      criteria: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: { $ref: '#/components/schemas/RubricCriteriaInput' },
      },
    },
  },
  Rubric: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      ownerId: { type: 'string', format: 'uuid' },
      title: { type: 'string', maxLength: 200 },
      status: { type: 'string', enum: ['draft', 'active', 'archived'] },
      criteriaCount: { type: 'integer', description: 'Solo en el listado (join correlacionado)' },
      levelCount: { type: 'integer', description: 'Solo en el listado (4 fijos)' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  RubricListResponse: {
    type: 'object',
    properties: {
      rubrics: { type: 'array', items: { $ref: '#/components/schemas/Rubric' } },
      total: { type: 'integer' },
    },
  },
  RubricDetailResponse: {
    type: 'object',
    properties: {
      rubric: { $ref: '#/components/schemas/Rubric' },
      levels: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            score: { type: 'integer', enum: [4, 3, 2, 1] },
            sortOrder: { type: 'integer' },
          },
        },
      },
      criteria: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            sortOrder: { type: 'integer' },
          },
        },
      },
      descriptors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            criteriaId: { type: 'string', format: 'uuid' },
            levelId: { type: 'string', format: 'uuid' },
            text: { type: 'string' },
          },
        },
      },
    },
  },
  EvaluationInput: {
    type: 'object',
    required: ['subjectId', 'rubricId'],
    description: 'Crea un draft. El subject debe estar ACTIVE; la rúbrica activa (no draft/archived)',
    properties: {
      subjectId: { type: 'string', format: 'uuid' },
      rubricId: { type: 'string', format: 'uuid' },
    },
  },
  EvaluationSaveInput: {
    type: 'object',
    required: ['scores'],
    description:
      'Set de scores de un draft (1..100). criteriaId/levelId deben pertenecer a la rúbrica de la evaluación (400 si no)',
    properties: {
      scores: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          required: ['criteriaId', 'levelId'],
          properties: {
            criteriaId: { type: 'string', format: 'uuid' },
            levelId: { type: 'string', format: 'uuid' },
            comment: { type: 'string', maxLength: 2000, nullable: true },
          },
        },
      },
      globalComment: { type: 'string', maxLength: 5000, nullable: true },
    },
  },
  Evaluation: EvaluationSchema,
  EvaluationScore: EvaluationScoreSchema,
  EvaluationDetailResponse: {
    type: 'object',
    properties: {
      evaluation: { $ref: '#/components/schemas/Evaluation' },
      scores: { type: 'array', items: { $ref: '#/components/schemas/EvaluationScore' } },
    },
  },
  EvaluationListResponse: {
    type: 'object',
    properties: {
      evaluations: {
        type: 'array',
        items: {
          allOf: [
            { $ref: '#/components/schemas/Evaluation' },
            {
              type: 'object',
              properties: {
                subjectName: { type: 'string', nullable: true },
                rubricTitle: { type: 'string', nullable: true },
              },
            },
          ],
        },
      },
      total: { type: 'integer' },
    },
  },
  PublishResult: {
    type: 'object',
    description: 'Respuesta del publish versionado (§4.5 + ND-13)',
    properties: {
      evaluation: { $ref: '#/components/schemas/Evaluation' },
      warnings: {
        type: 'array',
        items: { type: 'string', enum: ['ALREADY_PUBLISHED'] },
        description: 'Soft-block D6: ya existía ≥1 publicada previa para (subject, rubric)',
      },
    },
  },
  SeriesItem: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      version: { type: 'integer', nullable: true },
      status: { type: 'string', enum: ['draft', 'published'] },
      totalScore: { type: 'integer', nullable: true },
      maxScore: { type: 'integer', nullable: true },
      publishedAt: { type: 'string', format: 'date-time', nullable: true },
      scores: { type: 'array', items: { $ref: '#/components/schemas/EvaluationScore' } },
    },
  },
  EvaluationSeriesResponse: {
    type: 'object',
    properties: {
      series: { type: 'array', items: { $ref: '#/components/schemas/SeriesItem' } },
      trend: { type: 'string', enum: ['up', 'down', 'stable'], description: 'computeTrend sobre totales publicados ASC' },
    },
  },
  CoverageSummary: {
    type: 'object',
    properties: {
      total: { type: 'integer', description: 'Rúbricas activas en el sistema' },
      covered: { type: 'integer', description: 'Activas con ≥1 publicada del sujeto' },
      percentage: { type: 'integer', minimum: 0, maximum: 100 },
      coveredRubricIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
      pendingRubricIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
      alreadyEvaluated: { type: 'boolean', description: 'Solo con rubricId (soft-block D6)' },
    },
  },
  SubjectEvaluation: {
    type: 'object',
    description: 'Item del listado del sujeto (contrato §7.1 GET /api/user/evaluations)',
    properties: {
      id: { type: 'string', format: 'uuid' },
      rubricTitle: { type: 'string', nullable: true },
      version: { type: 'integer', nullable: true },
      totalScore: { type: 'integer', nullable: true },
      maxScore: { type: 'integer', nullable: true },
      publishedAt: { type: 'string', format: 'date-time', nullable: true },
    },
  },
  SubjectEvaluationListResponse: {
    type: 'object',
    properties: {
      evaluations: { type: 'array', items: { $ref: '#/components/schemas/SubjectEvaluation' } },
    },
  },
} as const;
