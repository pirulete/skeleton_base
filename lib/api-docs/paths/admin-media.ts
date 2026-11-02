/**
 * Paths OpenAPI de los endpoints admin de Media (guardAdmin media.manage + auditoría).
 * Referencias a schemas en lib/api-docs/schemas/media.ts (mediaSchemas).
 */
export const adminMediaTags = {
  name: 'Media Admin',
  description:
    'Biblioteca de media del back-office: listado paginado y upload de imágenes a Vercel Blob (guardAdmin media.manage + auditoría)',
};

export const adminMediaPaths = {
  '/api/admin/media': {
    get: {
      tags: ['Media Admin'],
      summary: 'Listar archivos (paginado)',
      description:
        'Listado paginado de uploaded_files. Solo toca DB: funciona aunque el storage no esté configurado.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'search', in: 'query', required: false, schema: { type: 'string', maxLength: 100, description: 'Filtro por nombre original (ILIKE %…%)' } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/MediaListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability media.manage (USER/EDITOR)' },
      },
    },
    post: {
      tags: ['Media Admin'],
      summary: 'Subir imagen (multipart/form-data)',
      description:
        'Dedup forense (Fase Q): hash SHA-256 del binario → si el mismo contenido ya existe responde 409 ANTES de subir a storage; si no, extrae EXIF (GPS/fecha, advisory), clasifica provenance y sube a Vercel Blob (pathname server-side `media/{YYYY}/{MM}/{uuid}-{slug}`) + INSERTa la fila. Validación MIME/size ANTES de llamar blob. Sin BLOB_READ_WRITE_TOKEN → 503 (estado degradado).',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'multipart/form-data': { schema: { $ref: '#/components/schemas/MediaUploadRequest' } } },
      },
      responses: {
        '201': {
          description: 'Archivo subido (con campos forenses: sha256, exif_*, provenance)',
          content: { 'application/json': { schema: { type: 'object', properties: { file: { $ref: '#/components/schemas/UploadedFile' } } } } },
        },
        '400': { description: 'Archivo ausente o MIME fuera de allowlist (sin SVG)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability media.manage' },
        '409': {
          description: 'Duplicado: el mismo sha256 ya existe (pre-check o carrera 23505) — sin nueva fila ni blob',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/DuplicateFileResponse' } } },
        },
        '413': { description: 'Archivo mayor a 4 MB (rechazado antes del blob)' },
        '502': { description: 'Fallo de Blob storage (sin INSERT)' },
        '503': { description: 'Storage no configurado (BLOB_READ_WRITE_TOKEN)' },
      },
    },
  },
  '/api/admin/media/{id}': {
    delete: {
      tags: ['Media Admin'],
      summary: 'Eliminar archivo',
      description:
        'Borra blob → fila. Si el borrado de storage falla → 502 con la fila intacta (retryable).',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': { description: 'Eliminado', content: { 'application/json': { schema: { $ref: '#/components/schemas/DeleteResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability media.manage' },
        '404': { description: 'No existe' },
        '502': { description: 'Fallo de Blob storage (fila intacta)' },
      },
    },
  },
};
