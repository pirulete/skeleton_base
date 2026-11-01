/**
 * Schemas OpenAPI de T&C + step-up (Fase N).
 * Representativos de los contratos §1.1–§1.4 del technical-design.
 */
export const termsSchemas = {
  TermVersion: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      versionNumber: { type: 'integer', description: 'Autoincremental único (siguiente = max+1)' },
      title: { type: 'string', maxLength: 255 },
      content: { type: 'string', description: 'Markdown/plain — se renderiza con whitespace-pre-wrap (D10)' },
      summary: { type: 'string', nullable: true, maxLength: 2000 },
      isCurrent: { type: 'integer', enum: [0, 1], description: '1 = versión vigente (única por tabla)' },
      isBlocking: { type: 'integer', enum: [0, 1], description: '1 = los usuarios ACTIVE deben aceptarla' },
      publishedAt: { type: 'string', format: 'date-time', nullable: true },
      createdBy: { type: 'string', format: 'uuid', nullable: true },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  TermVersionWithCounts: {
    allOf: [
      { $ref: '#/components/schemas/TermVersion' },
      {
        type: 'object',
        properties: {
          acceptanceCount: { type: 'integer' },
          creator: {
            type: 'object',
            nullable: true,
            properties: {
              firstName: { type: 'string', nullable: true },
              lastName: { type: 'string', nullable: true },
            },
          },
        },
      },
    ],
  },
  TermAcceptance: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      userId: { type: 'string', format: 'uuid' },
      email: { type: 'string', nullable: true },
      firstName: { type: 'string', nullable: true },
      lastName: { type: 'string', nullable: true },
      ipAddress: { type: 'string', nullable: true },
      acceptedAt: { type: 'string', format: 'date-time' },
    },
  },
  CreateTermInput: {
    type: 'object',
    required: ['title', 'content'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      content: { type: 'string', minLength: 1 },
      summary: { type: 'string', maxLength: 2000 },
      isBlocking: { type: 'integer', enum: [0, 1], default: 1 },
    },
  },
  UpdateTermInput: {
    type: 'object',
    description: 'Todos opcionales pero se exige ≥1 campo',
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      content: { type: 'string', minLength: 1 },
      summary: { type: 'string', nullable: true, maxLength: 2000 },
      isBlocking: { type: 'integer', enum: [0, 1] },
    },
  },
  AcceptTermInput: {
    type: 'object',
    required: ['termsVersionId'],
    properties: {
      termsVersionId: { type: 'string', format: 'uuid', description: 'Debe ser la versión vigente (400 VERSION_NOT_CURRENT si no)' },
    },
  },
  TermsAcceptancesResponse: {
    type: 'object',
    properties: {
      acceptances: { type: 'array', items: { $ref: '#/components/schemas/TermAcceptance' } },
      total: { type: 'integer' },
    },
  },
  UserTermsStatusResponse: {
    type: 'object',
    properties: {
      requiresAcceptance: { type: 'boolean' },
      currentVersion: {
        type: 'object',
        nullable: true,
        properties: {
          id: { type: 'string', format: 'uuid' },
          versionNumber: { type: 'integer' },
          title: { type: 'string' },
          summary: { type: 'string', nullable: true },
          isBlocking: { type: 'integer', enum: [0, 1] },
          publishedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
    },
  },
  PublicTermVersion: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      versionNumber: { type: 'integer' },
      title: { type: 'string' },
      content: { type: 'string' },
      publishedAt: { type: 'string', format: 'date-time', nullable: true },
    },
  },
  PublicTermsCurrentResponse: {
    type: 'object',
    properties: {
      version: {
        oneOf: [{ $ref: '#/components/schemas/PublicTermVersion' }, { type: 'null' }],
        description: 'null si no hay versión vigente (o DB caída) — nunca 500 (D11)',
      },
    },
  },
  StepUpVerifyRequest: {
    type: 'object',
    required: ['password'],
    properties: {
      password: { type: 'string' },
      action: { type: 'string', maxLength: 100, description: 'Metadata de audit (D4: sin step_up_actions no se valida)' },
    },
  },
  StepUpVerifyResponse: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      stepUpVerifiedAt: { type: 'number', description: 'epoch-ms de la verificación' },
      expiresAt: { type: 'string', format: 'date-time' },
    },
  },
};
