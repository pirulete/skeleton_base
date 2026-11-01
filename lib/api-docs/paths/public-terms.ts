/**
 * Paths OpenAPI públicos de T&C (sin auth — Fase N §1.3, D11).
 * Schemas en lib/api-docs/schemas/terms.ts.
 */
export const publicTermsPaths = {
  '/api/public/terms/current': {
    get: {
      tags: ['Public'],
      summary: 'Versión vigente de T&C',
      description:
        'Sin auth. Cache-Control: public, s-maxage=300. Degradación total: sin versión o DB caída ⇒ 200 `{ version: null }` (nunca 500).',
      responses: {
        '200': {
          description: 'Versión vigente o null',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PublicTermsCurrentResponse' } } },
        },
      },
    },
  },
};
