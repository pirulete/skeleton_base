/**
 * Schemas OpenAPI de Contactos (contact_messages + contratos de triage).
 */
export const contactsSchemas = {
  ContactMessage: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string', maxLength: 100 },
      email: { type: 'string', format: 'email' },
      message: { type: 'string', maxLength: 2000 },
      status: { type: 'string', enum: ['new', 'contacted', 'closed'] },
      notes: { type: 'string', nullable: true, maxLength: 2000, description: 'Notas internas de triage (null = sin notas)' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
  },
  ContactListResponse: {
    type: 'object',
    properties: {
      contacts: { type: 'array', items: { $ref: '#/components/schemas/ContactMessage' } },
      total: { type: 'integer', description: 'Total respetando el filtro status' },
    },
  },
  ContactTriageInput: {
    type: 'object',
    minProperties: 1,
    description: 'Al menos un campo (status o notes) — writes vacíos rechazados (400)',
    properties: {
      status: { type: 'string', enum: ['new', 'contacted', 'closed'] },
      notes: { type: 'string', nullable: true, maxLength: 2000 },
    },
  },
  ContactTriageResponse: {
    type: 'object',
    properties: {
      contact: { $ref: '#/components/schemas/ContactMessage' },
    },
  },
};
