/**
 * Path OpenAPI del endpoint público de Galerías (cacheado, sin auth/rate limit).
 * Referencias a schemas en lib/api-docs/schemas/galleries.ts (gallerySchemas).
 */
export const publicGalleriesTags = {
  name: 'Galleries Public',
  description: 'Galerías públicas del CMS (lectura cacheada en CDN, sin autenticación)',
};

export const publicGalleriesPaths = {
  '/api/public/galleries/{key}': {
    get: {
      tags: ['Galleries Public'],
      summary: 'Galería pública por key (cacheada)',
      description:
        'Galería con solo sus imágenes activas ordenadas. `unstable_cache` (tag `galleries:{key}` + `galleries:all`, TTL 300s) + header Cache-Control público. Galería existente sin imágenes activas → 200 con `images: []` (estado válido). Sin auth y sin rate limit (D6, patrón /api/public/posts).',
      security: [],
      parameters: [
        { name: 'key', in: 'path', required: true, schema: { type: 'string', maxLength: 100, description: 'Slug de la galería' } },
      ],
      responses: {
        '200': {
          description: 'Galería (solo isActive, ordenadas)',
          headers: {
            'Cache-Control': {
              schema: { type: 'string' },
              description: 'public, s-maxage=300, stale-while-revalidate=600',
            },
          },
          content: { 'application/json': { schema: { $ref: '#/components/schemas/PublicGalleryResponse' } } },
        },
        '404': {
          description: 'Key desconocida',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
        },
      },
    },
  },
};
