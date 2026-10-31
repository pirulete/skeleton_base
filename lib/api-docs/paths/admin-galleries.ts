/**
 * Paths OpenAPI de los endpoints admin de Galerías (guardAdmin galleries.manage + auditoría).
 * Referencias a schemas en lib/api-docs/schemas/galleries.ts (gallerySchemas).
 */
export const adminGalleriesTags = {
  name: 'Admin Galleries',
  description:
    'Galerías del CMS en el back-office: CRUD de galerías e imágenes (upload a Vercel Blob o URL de blob, guarda 20, reordenamiento) — guardAdmin galleries.manage + auditoría',
};

const uuidParam = [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }];
const imageParams = [
  { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
  { name: 'imageId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
];

export const adminGalleriesPaths = {
  '/api/admin/galleries': {
    get: {
      tags: ['Admin Galleries'],
      summary: 'Listar galerías (paginado, con conteos)',
      description:
        'Listado paginado de galleries con imageCount/activeImageCount. Solo toca DB: funciona aunque el storage no esté configurado.',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'search', in: 'query', required: false, schema: { type: 'string', maxLength: 100, description: 'Filtro ILIKE sobre name/key' } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/GalleryListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage (USER/EDITOR)' },
      },
    },
    post: {
      tags: ['Admin Galleries'],
      summary: 'Crear galería',
      description:
        'Crea una galería (key slug inmutable — D9). Revalida los tags `galleries:{key}` y `galleries:all`.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/GalleryCreateInput' } } },
      },
      responses: {
        '201': {
          description: 'Galería creada',
          content: { 'application/json': { schema: { type: 'object', properties: { gallery: { $ref: '#/components/schemas/GalleryAdmin' } } } } },
        },
        '400': { description: 'Datos inválidos (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '409': { description: 'Ya existe una galería con esa key (UNIQUE)' },
      },
    },
  },
  '/api/admin/galleries/{id}': {
    get: {
      tags: ['Admin Galleries'],
      summary: 'Detalle de galería con sus imágenes',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': {
          description: 'Galería + imágenes ordenadas',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/GalleryDetailResponse' } } },
        },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'No existe' },
      },
    },
    patch: {
      tags: ['Admin Galleries'],
      summary: 'Actualizar name/description (key inmutable — D9)',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/GalleryUpdateInput' } } },
      },
      responses: {
        '200': {
          description: 'Galería actualizada',
          content: { 'application/json': { schema: { type: 'object', properties: { gallery: { $ref: '#/components/schemas/GalleryAdmin' } } } } },
        },
        '400': { description: 'Sin campos o inválidos (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'No existe' },
      },
    },
    delete: {
      tags: ['Admin Galleries'],
      summary: 'Eliminar galería (cascade de imágenes)',
      description:
        'DELETE en cascada. Blobs propios (`/galleries/`) se borran best-effort post-cascade (solo log en fallo — no 502, D10); URLs de media library intactas.',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      responses: {
        '200': { description: 'Eliminada', content: { 'application/json': { schema: { $ref: '#/components/schemas/DeleteResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'No existe' },
      },
    },
  },
  '/api/admin/galleries/{id}/images': {
    post: {
      tags: ['Admin Galleries'],
      summary: 'Añadir imagen (multipart: file XOR url)',
      description:
        'Orquestación §6: 404 galería → tope 20 → exactamente file o url. file → 503 sin BLOB_READ_WRITE_TOKEN, 400/413 MIME/size antes del blob, 502 si blob falla; INSERT con rollback blob best-effort si falla. url → solo https de *.vercel-storage.com (sin token).',
      security: [{ bearerAuth: [] }],
      parameters: uuidParam,
      requestBody: {
        required: true,
        content: { 'multipart/form-data': { schema: { $ref: '#/components/schemas/GalleryUploadRequest' } } },
      },
      responses: {
        '201': {
          description: 'Imagen creada',
          content: { 'application/json': { schema: { type: 'object', properties: { image: { $ref: '#/components/schemas/GalleryImage' } } } } },
        },
        '400': { description: 'Sin file&url o ambos · MIME fuera de allowlist · URL no-blob · tope de 20 imágenes' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'Galería no existe' },
        '409': { description: 'UNIQUE(galleryId,url): la imagen ya existe' },
        '413': { description: 'Archivo mayor a 4 MB' },
        '502': { description: 'Fallo de Blob storage (sin INSERT)' },
        '503': { description: 'Storage no configurado (file sin BLOB_READ_WRITE_TOKEN)' },
      },
    },
  },
  '/api/admin/galleries/{id}/images/{imageId}': {
    patch: {
      tags: ['Admin Galleries'],
      summary: 'Actualizar imagen (alt / isActive / sortOrder)',
      description: '404 si la imagen no pertenece a la galería.',
      security: [{ bearerAuth: [] }],
      parameters: imageParams,
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/GalleryImageUpdateInput' } } },
      },
      responses: {
        '200': {
          description: 'Imagen actualizada',
          content: { 'application/json': { schema: { type: 'object', properties: { image: { $ref: '#/components/schemas/GalleryImage' } } } } },
        },
        '400': { description: 'Sin campos o inválidos (Zod)' },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'Galería o imagen no existe' },
      },
    },
    delete: {
      tags: ['Admin Galleries'],
      summary: 'Eliminar imagen',
      description:
        'URL propia (`/galleries/`) → blobDelete primero; fallo → 502 con la fila intacta. URLs ajenas (media library) no se tocan (D10).',
      security: [{ bearerAuth: [] }],
      parameters: imageParams,
      responses: {
        '200': { description: 'Eliminada', content: { 'application/json': { schema: { $ref: '#/components/schemas/DeleteResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability galleries.manage' },
        '404': { description: 'Galería o imagen no existe' },
        '502': { description: 'Fallo de Blob storage (fila intacta)' },
      },
    },
  },
};
