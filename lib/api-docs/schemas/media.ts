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
      // Fase Q (media-forense): aditivos y retrocompatibles (null en filas pre-existentes).
      sha256: { type: 'string', nullable: true, maxLength: 64, description: 'SHA-256 hex del binario (dedup); null en filas pre-existentes' },
      exifLat: { type: 'number', nullable: true, description: 'EXIF GPS latitud (advisory)' },
      exifLng: { type: 'number', nullable: true, description: 'EXIF GPS longitud (advisory)' },
      exifTakenAt: { type: 'string', format: 'date-time', nullable: true, description: 'EXIF DateTimeOriginal → UTC' },
      provenance: {
        type: 'string',
        enum: ['TRUSTED', 'SUSPICIOUS', 'OLD_PHOTO', 'UNVERIFIED'],
        description: 'Clasificación forense persistida (default UNVERIFIED; DUPLICATE nunca se persiste)',
      },
    },
  },
  DuplicateFileResponse: {
    type: 'object',
    properties: {
      error: { type: 'string', enum: ['DUPLICATE'] },
      existingFile: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          blobUrl: { type: 'string', nullable: true, description: 'Puede ser null en filas antiguas' },
          originalName: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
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
