/**
 * Schemas OpenAPI de la Media Library (uploaded_files + contratos de upload).
 */
export const mediaSchemas = {
  UploadedFile: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      filename: { type: 'string', description: 'Pathname en storage (legible, con random suffix)' },
      originalName: { type: 'string', description: 'Nombre crudo del cliente (sanitizado ≤255)' },
      mimeType: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'] },
      sizeBytes: { type: 'integer', maximum: 4194304 },
      storagePath: { type: 'string', nullable: true },
      blobUrl: { type: 'string', nullable: true },
      uploadedBy: { type: 'string', format: 'uuid', nullable: true },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  MediaListResponse: {
    type: 'object',
    properties: {
      files: { type: 'array', items: { $ref: '#/components/schemas/UploadedFile' } },
      total: { type: 'integer' },
    },
  },
  MediaUploadRequest: {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: 'Imagen jpeg/png/webp/avif/gif (sin SVG), máximo 4 MB',
      },
    },
  },
  DeleteResponse: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
    },
  },
};
