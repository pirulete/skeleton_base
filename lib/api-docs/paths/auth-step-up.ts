/**
 * Paths OpenAPI del step-up re-auth (Fase N §1.4). Schemas en
 * lib/api-docs/schemas/terms.ts (StepUpVerifyRequest/Response).
 */
export const authStepUpPaths = {
  '/api/auth/step-up/verify': {
    post: {
      tags: ['Auth'],
      summary: 'Verificar password (step-up re-auth)',
      description:
        'Re-autenticación antes de acciones sensibles (PATCH users role/status). Guard: 401 sin sesión, 403 LOCKED, 400 password incorrecto (genérico), 429 rate limit (5 intentos/IP). Éxito ⇒ audit STEP_UP_VERIFIED + cookie httpOnly firmada `step_up_verified` (Max-Age = STEP_UP_TTL_MINUTES) que alimenta el claim `stepUpVerifiedAt`.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/StepUpVerifyRequest' } } },
      },
      responses: {
        '200': {
          description: 'Verificado (cookie httpOnly firmada seteada)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/StepUpVerifyResponse' } } },
        },
        '400': { description: 'Body sin password o password incorrecto', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Usuario LOCKED' },
        '429': { description: 'Rate limit (Retry-After)' },
      },
    },
  },
};
