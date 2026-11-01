/**
 * Paths OpenAPI de los endpoints user de T&C (guardUser + ACTIVE para accept
 * — Fase N §1.2). Schemas en lib/api-docs/schemas/terms.ts.
 */
export const userTermsTags = {
  name: 'User Terms',
  description: 'Aceptación de Términos y Condiciones del usuario autenticado',
};

export const userTermsPaths = {
  '/api/user/terms/status': {
    get: {
      tags: ['User Terms'],
      summary: 'Estado propio de aceptación',
      description:
        'TEMPORARY / sin versión publicada / DB caída ⇒ requiresAcceptance:false (graceful, nunca 500).',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': {
          description: 'Estado del usuario',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UserTermsStatusResponse' } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED' },
      },
    },
  },
  '/api/user/terms/accept': {
    post: {
      tags: ['User Terms'],
      summary: 'Aceptar la versión vigente',
      description:
        'Idempotente contra la versión VIGENTE (D8): si `termsVersionId` no es la current ⇒ 400 VERSION_NOT_CURRENT. Audit TERMS_ACCEPTED solo en la primera. Solo ACTIVE (403 para TEMPORARY).',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/AcceptTermInput' } } },
      },
      responses: {
        '200': {
          description: 'Aceptación persistida (fila existente o nueva)',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { acceptance: { type: 'object' } },
              },
            },
          },
        },
        '400': { description: 'Zod inválido o VERSION_NOT_CURRENT', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'status ≠ ACTIVE' },
      },
    },
  },
};
