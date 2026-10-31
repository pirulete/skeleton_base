/**
 * Schemas OpenAPI de las galerías del CMS (galleries + gallery_images).
 */

const GalleryImageSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    galleryId: { type: 'string', format: 'uuid' },
    url: { type: 'string', maxLength: 500, description: 'https de blob storage (*.vercel-storage.com)' },
    alt: { type: 'string', maxLength: 300 },
    sortOrder: { type: 'integer', minimum: 0 },
    isActive: { type: 'boolean' },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

export const gallerySchemas = {
  GalleryAdmin: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      key: { type: 'string', maxLength: 100, description: 'Slug inmutable (a-z, 0-9, guiones) — D9' },
      name: { type: 'string', maxLength: 200 },
      description: { type: 'string', maxLength: 2000, nullable: true },
      imageCount: { type: 'integer' },
      activeImageCount: { type: 'integer' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  GalleryImage: GalleryImageSchema,
  GalleryListResponse: {
    type: 'object',
    properties: {
      galleries: { type: 'array', items: { $ref: '#/components/schemas/GalleryAdmin' } },
      total: { type: 'integer' },
    },
  },
  GalleryDetailResponse: {
    type: 'object',
    properties: {
      gallery: { $ref: '#/components/schemas/GalleryAdmin' },
      images: { type: 'array', items: { $ref: '#/components/schemas/GalleryImage' } },
    },
  },
  GalleryCreateInput: {
    type: 'object',
    required: ['key', 'name'],
    properties: {
      key: { type: 'string', minLength: 1, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
      name: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: 'string', maxLength: 2000, nullable: true },
    },
  },
  GalleryUpdateInput: {
    type: 'object',
    minProperties: 1,
    description: 'Al menos un campo; `key` inmutable (D9)',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: 'string', maxLength: 2000, nullable: true },
    },
  },
  GalleryImageUpdateInput: {
    type: 'object',
    minProperties: 1,
    description: 'Al menos un campo',
    properties: {
      alt: { type: 'string', maxLength: 300 },
      isActive: { type: 'boolean' },
      sortOrder: { type: 'integer', minimum: 0 },
    },
  },
  GalleryUploadRequest: {
    type: 'object',
    description: 'multipart/form-data: exactamente `file` (blob, ≤4 MB) XOR `url` (host *.vercel-storage.com)',
    properties: {
      file: { type: 'string', format: 'binary', description: 'jpeg/png/webp/avif/gif (sin SVG), máximo 4 MB' },
      url: { type: 'string', description: 'URL https de *.vercel-storage.com (sin token de storage)' },
      alt: { type: 'string', maxLength: 300 },
      isActive: { type: 'boolean' },
    },
  },
  PublicGalleryResponse: {
    type: 'object',
    properties: {
      gallery: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string', nullable: true },
          images: {
            type: 'array',
            description: 'Solo isActive, ordenadas por sortOrder; galería sin activas → [] (estado válido)',
            items: {
              type: 'object',
              properties: {
                url: { type: 'string' },
                alt: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
} as const;
