/**
 * Paths OpenAPI de los endpoints admin de Contactos (guardAdmin contacts.view + auditoría).
 * Referencias a schemas en lib/api-docs/schemas/contacts.ts (contactsSchemas).
 * El POST público `/api/public/contact` vive en marketing paths — no se duplica aquí.
 */
export const adminContactsTags = {
  name: 'Admin Contacts',
  description:
    'Bandeja de contactos del back-office: listado paginado con filtro y triage de mensajes (guardAdmin contacts.view — EDITOR excluido, solo ADMIN/SUPER_ADMIN)',
};

export const adminContactsPaths = {
  '/api/admin/contacts': {
    get: {
      tags: ['Admin Contacts'],
      summary: 'Listar contactos (paginado)',
      description:
        'Listado paginado de contact_messages ordenado por createdAt desc, con filtro opcional por status. Guard `contacts.view` (EDITOR tiene admin.access pero NO contacts.view → 403). Sin DELETE (historial por diseño).',
      security: [{ bearerAuth: [] }],
      parameters: [
        { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
        { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
        { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['new', 'contacted', 'closed'], description: 'Filtro por estado de triage' } },
      ],
      responses: {
        '200': {
          description: 'Lista paginada',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ContactListResponse' } } },
        },
        '400': { description: 'Query inválida (Zod)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability contacts.view (USER/EDITOR)' },
        '500': { description: 'Error interno (p.ej. tabla ausente pre-migración)' },
      },
    },
  },
  '/api/admin/contacts/{id}': {
    patch: {
      tags: ['Admin Contacts'],
      summary: 'Triage de contacto (status/notes)',
      description:
        'Actualiza al menos un campo (status o notes). Auditoría UPDATE (entity `contact_message`, action `contact_status_changed`) con valores viejos/nuevos. Sin DELETE (historial por diseño).',
      security: [{ bearerAuth: [] }],
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/ContactTriageInput' } } },
      },
      responses: {
        '200': {
          description: 'Contacto actualizado',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ContactTriageResponse' } } },
        },
        '400': { description: 'Datos inválidos (body vacío, enum inválido, notes >2000)', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'Sin capability contacts.view' },
        '404': { description: 'Contacto no encontrado' },
        '500': { description: 'Error interno' },
      },
    },
  },
};
