/**
 * Paths OpenAPI de cambio de password propio (guard validatePasswordChange,
 * Fase M §2.7/D2/D7). 1 operación.
 */
export const userChangePasswordTags = {
  name: 'User Change Password',
  description:
    'Cambio de contraseña propio: exige la contraseña actual (D7). Si el usuario era TEMPORARY con claim activo, el cambio setea status→ACTIVE (D2) — es el fin del flujo de cambio forzado.',
};

export const userChangePasswordPaths = {
  '/api/user/change-password': {
    post: {
      tags: ['User Change Password'],
      summary: 'Cambiar la contraseña propia',
      description:
        'Guard validatePasswordChange: 401 sin sesión, 403 LOCKED, 403 TEMPORARY sin claim (su flujo es /verify-email). Exige currentPassword (bcrypt.compare). Cualquier fallo de verificación → 400 PASSWORD_INCORRECT genérico. TEMPORARY → ACTIVE post-commit. Auditoría CHANGE_PASSWORD.',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['currentPassword', 'newPassword', 'confirmPassword'],
              properties: {
                currentPassword: { type: 'string', minLength: 1 },
                newPassword: { type: 'string', minLength: 6, description: 'Mínimo 6 + != actual (changePasswordSchema)' },
                confirmPassword: { type: 'string', minLength: 1 },
              },
            },
          },
        },
      },
      responses: {
        '200': { description: 'Contraseña actualizada', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } } } } } },
        '400': { description: 'Datos inválidos o PASSWORD_INCORRECT (actual no coincide, nueva = actual o mismatch)', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string', enum: ['Datos inválidos', 'PASSWORD_INCORRECT'] } } } } } },
        '401': { description: 'No autenticado' },
        '403': { description: 'LOCKED, o TEMPORARY sin claim (debe verificar email primero)' },
      },
    },
  },
};
