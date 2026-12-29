import { publicMarketingPaths } from './paths/public-marketing'
import { adminMarketingPaths, adminMarketingTags } from './paths/admin-marketing'
import { marketingSchemas } from './schemas/marketing'
import {
  adminNotificationsTags,
  notificationsPaths,
  notificationsTags,
} from './paths/notifications'
import { notificationsSchemas } from './schemas/notifications'
import { adminMediaPaths, adminMediaTags } from './paths/admin-media'
import { mediaSchemas } from './schemas/media'
import { adminContactsPaths, adminContactsTags } from './paths/admin-contacts'
import { contactsSchemas } from './schemas/contacts'
import { adminGalleriesPaths, adminGalleriesTags } from './paths/admin-galleries'
import { publicGalleriesPaths, publicGalleriesTags } from './paths/public-galleries'
import { gallerySchemas } from './schemas/galleries'
import { adminTranslationsPaths, adminTranslationsTags } from './paths/admin-translations'
import { adminUsersPaths, adminUsersTags } from './paths/admin-users'
import { adminSessionsPaths, adminSessionsTags } from './paths/admin-sessions'
import { adminAuditPaths, adminAuditTags } from './paths/admin-audit'
import { userChangePasswordPaths, userChangePasswordTags } from './paths/user-change-password'
import { usersSchemas } from './schemas/users'
import { sessionsSchemas } from './schemas/sessions'
import { auditSchemas } from './schemas/audit'
import { adminTermsTags, adminTermsPaths } from './paths/admin-terms'
import { userTermsTags, userTermsPaths } from './paths/user-terms'
import { publicTermsPaths } from './paths/public-terms'
import { authStepUpPaths } from './paths/auth-step-up'
import { termsSchemas } from './schemas/terms'
import { adminRubricsTags, adminRubricsPaths } from './paths/admin-rubrics'
import { adminEvaluationsTags, adminEvaluationsPaths } from './paths/admin-evaluations'
import { userEvaluationsTags, userEvaluationsPaths } from './paths/user-evaluations'
import { rubricSchemas } from './schemas/rubrics'
import {
  adminTenantsTags,
  adminTenantsPaths,
  userTenantTags,
  userTenantPaths,
} from './paths/tenants'
import { tenantsSchemas } from './schemas/tenants'

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Project API',
    description: 'API del sistema. Incluye autenticación, perfiles y administración.\n\nLa documentación refleja los endpoints disponibles en producción. Los schemas son representativos de la estructura de datos.',
    version: '0.1.0',
  },
  servers: [
    { url: 'http://localhost:3000', description: 'Desarrollo' },
  ],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: 'Auth', description: 'Registro, inicio de sesión, verificación de email y recuperación de contraseña' },
    { name: 'User', description: 'Endpoints del usuario autenticado: perfil' },
    { name: 'Public', description: 'Endpoints públicos sin autenticación' },
    { name: 'Admin', description: 'Panel administrativo: gestión de usuarios' },
    { name: 'Marketing Public', description: 'Endpoints públicos del Marketing CMS (lectura cacheada + contact con rate limit)' },
    { name: 'Health', description: 'Health check del sistema' },
  ],
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check',
        description: 'Verifica que el servidor y la base de datos están operativos.',
        responses: {
          '200': {
            description: 'Servidor operativo',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } } },
          },
          '500': { description: 'Error interno del servidor', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Registrar nuevo usuario',
        description: 'Crea un nuevo usuario en estado TEMPORARY. Requiere verificación de email posterior.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterInput' } } },
        },
        responses: {
          '201': { description: 'Usuario registrado exitosamente', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          '400': { description: 'Datos inválidos o email ya registrado', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/signin': {
      post: {
        tags: ['Auth'],
        summary: 'Iniciar sesión',
        description: 'Autentica al usuario con email y contraseña. Retorna un JWT en cookie HTTP-only.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SignInInput' } } },
        },
        responses: {
          '200': { description: 'Inicio de sesión exitoso', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          '401': { description: 'Credenciales inválidas' },
          '429': { description: 'Demasiados intentos (rate limit)' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Cerrar sesión',
        description: 'Invalida la sesión activa. Solo borra la sesión actual (no todas las sesiones del usuario).',
        responses: {
          '200': { description: 'Sesión cerrada exitosamente' },
        },
      },
    },
    '/api/auth/verify-email': {
      post: {
        tags: ['Auth'],
        summary: 'Verificar email',
        description: 'Verifica el email usando un código OTP. Cambia el estado de TEMPORARY a ACTIVE.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/VerifyEmailInput' } } },
        },
        responses: {
          '200': { description: 'Email verificado exitosamente', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          '400': { description: 'Código inválido o expirado' },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/resend-code': {
      post: {
        tags: ['Auth'],
        summary: 'Reenviar código de verificación',
        description:
          'Reenvía un nuevo código de verificación. D5 (anti-enumeración): responde SIEMPRE el mismo 200 genérico con o sin email registrado; reutiliza el código del día si existe.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/EmailOnlyInput' } } },
        },
        responses: {
          '200': { description: 'Respuesta genérica idéntica (registrado o no)' },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Solicitar código de restablecimiento',
        description:
          'Envía un código de verificación de 6 dígitos al email (si existe). NO cambia la contraseña: email-only y `.strict()` rechaza campos extra. La mutación vive en /api/auth/reset-password (fix anti-account-takeover Fase 0.1). Respuesta siempre genérica (anti-enumeración).',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ForgotPasswordInput' } } },
        },
        responses: {
          '200': { description: 'Respuesta genérica idéntica (registrado o no)' },
          '400': { description: 'Datos inválidos (p. ej. se envió una contraseña)' },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/verify-reset-code': {
      post: {
        tags: ['Auth'],
        summary: 'Verificar código de reset',
        description:
          'Pre-check de UX: valida el código de restablecimiento sin consumirlo (el consumo único lo hace /api/auth/reset-password al aplicar la contraseña).',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/VerifyEmailInput' } } },
        },
        responses: {
          '200': { description: 'Código válido' },
          '400': { description: 'Código inválido o expirado' },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Restablecer contraseña con código',
        description:
          'ÚNICO endpoint que aplica la contraseña. Valida el código OTP (email+code) antes de hashear, lo consume (uso único), revierte el usuario a TEMPORARY, borra sesiones activas, audita el evento y envía código de verificación de email.',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ResetPasswordInput' } } },
        },
        responses: {
          '200': { description: 'Contraseña restablecida (status TEMPORARY)' },
          '400': { description: 'Código inválido o expirado / datos inválidos' },
          '429': { description: 'Demasiadas solicitudes (rate limit)' },
        },
      },
    },
    '/api/auth/refresh-session': {
      post: {
        tags: ['Auth'],
        summary: 'Refrescar sesión',
        description: 'Extiende la sesión activa (sliding session) y devuelve datos frescos del usuario.',
        responses: {
          '200': { description: 'Sesión refrescada', content: { 'application/json': { schema: { $ref: '#/components/schemas/AuthResponse' } } } },
          '401': { description: 'No hay sesión activa' },
        },
      },
    },
    '/api/user/profile': {
      get: {
        tags: ['User'],
        summary: 'Obtener perfil propio',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Perfil del usuario', content: { 'application/json': { schema: { $ref: '#/components/schemas/UserProfile' } } } },
          '401': { description: 'No autenticado' },
        },
      },
      put: {
        tags: ['User'],
        summary: 'Actualizar perfil propio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateProfileInput' } } },
        },
        responses: {
          '200': { description: 'Perfil actualizado' },
          '401': { description: 'No autenticado' },
        },
      },
    },
    '/api/user/avatar': {
      post: {
        tags: ['User'],
        summary: 'Subir o reemplazar la foto de perfil',
        description:
          'multipart/form-data con `file` (JPG/PNG/WebP, comprimido a ≤150×150 en el cliente, máx 100KB). Sube a Vercel Blob, persiste avatarUrl, elimina el avatar anterior y audita AVATAR_UPLOADED. Rollback del blob si falla el UPDATE.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } },
        },
        responses: {
          '200': { description: 'Foto guardada', content: { 'application/json': { schema: { type: 'object', required: ['avatarUrl'], properties: { avatarUrl: { type: 'string', format: 'uri' } } } } } },
          '400': { description: 'Formato o tamaño no soportado' },
          '401': { description: 'No autenticado' },
          '503': { description: 'Storage no configurado (BLOB_READ_WRITE_TOKEN)' },
        },
      },
      delete: {
        tags: ['User'],
        summary: 'Eliminar la foto de perfil',
        description: 'Idempotente: sin avatar previo responde 200 igual. Audita AVATAR_DELETED.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'Foto eliminada' },
          '401': { description: 'No autenticado' },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT de Auth.js (cookie HTTP-only). Se envía automáticamente en requests autenticados.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string', description: 'Mensaje de error descriptivo' },
          code: { type: 'string', description: 'Código de error opcional' },
        },
        required: ['error'],
      },
      HealthResponse: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
          timestamp: { type: 'string', format: 'date-time' },
          uptime: { type: 'number' },
          sha: {
            type: 'string',
            nullable: true,
            description: 'SHA del commit desplegado — VERCEL_GIT_COMMIT_SHA; null en dev local',
          },
        },
      },
      RegisterInput: {
        type: 'object',
        required: ['firstName', 'lastName', 'email', 'password', 'confirmPassword'],
        properties: {
          firstName: { type: 'string', minLength: 1, maxLength: 100, description: 'Nombre del usuario' },
          lastName: { type: 'string', minLength: 1, maxLength: 100, description: 'Apellido del usuario' },
          email: { type: 'string', format: 'email', description: 'Email (se normaliza a minúsculas)' },
          password: { type: 'string', minLength: 8, description: 'Contraseña (mínimo 8 caracteres)' },
          confirmPassword: { type: 'string', description: 'Confirmación de contraseña' },
        },
      },
      SignInInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string' },
        },
      },
      ForgotPasswordInput: {
        type: 'object',
        // email-only + strict: nunca acepta contraseñas (anti-account-takeover)
        required: ['email'],
        additionalProperties: false,
        properties: {
          email: { type: 'string', format: 'email' },
        },
      },
      ResetPasswordInput: {
        type: 'object',
        required: ['email', 'code', 'newPassword', 'confirmPassword'],
        properties: {
          email: { type: 'string', format: 'email' },
          code: { type: 'string', description: 'Código de verificación de 6 dígitos (consumo único)' },
          newPassword: { type: 'string', minLength: 8 },
          confirmPassword: { type: 'string' },
        },
      },
      VerifyEmailInput: {
        type: 'object',
        required: ['email', 'code'],
        properties: {
          email: { type: 'string', format: 'email' },
          code: { type: 'string', description: 'Código de verificación de 6 dígitos' },
        },
      },
      EmailOnlyInput: {
        type: 'object',
        required: ['email'],
        properties: {
          email: { type: 'string', format: 'email' },
        },
      },
      UpdateProfileInput: {
        type: 'object',
        properties: {
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          phone: { type: 'string' },
        },
      },
      AuthResponse: {
        type: 'object',
        properties: {
          user: { $ref: '#/components/schemas/UserProfile' },
          status: { type: 'string', enum: ['TEMPORARY', 'ACTIVE', 'LOCKED'], description: 'Estado del usuario post-login' },
        },
      },
      UserProfile: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          firstName: { type: 'string' },
          lastName: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['USER', 'ADMIN'] },
          status: { type: 'string', enum: ['TEMPORARY', 'ACTIVE', 'LOCKED'] },
          phone: { type: 'string', nullable: true },
          avatarUrl: { type: 'string', format: 'uri', nullable: true, description: 'Foto de perfil en Vercel Blob (null si no tiene)' },
        },
      },
    },
  },
} as const

// Composición por submódulos (Marketing CMS): paths + schemas se mantienen
// en lib/api-docs/{paths,schemas}/ para no acumular líneas en este archivo.
const apiSpec = {
  ...spec,
  tags: [...spec.tags, adminMarketingTags, notificationsTags, adminNotificationsTags, adminMediaTags, adminContactsTags, adminGalleriesTags, publicGalleriesTags, adminTranslationsTags, adminUsersTags, adminSessionsTags, adminAuditTags, userChangePasswordTags, adminTermsTags, userTermsTags, adminRubricsTags, adminEvaluationsTags, userEvaluationsTags, adminTenantsTags, userTenantTags],
  paths: { ...spec.paths, ...publicMarketingPaths, ...adminMarketingPaths, ...notificationsPaths, ...adminMediaPaths, ...adminContactsPaths, ...adminGalleriesPaths, ...publicGalleriesPaths, ...adminTranslationsPaths, ...adminUsersPaths, ...adminSessionsPaths, ...adminAuditPaths, ...userChangePasswordPaths, ...adminTermsPaths, ...userTermsPaths, ...publicTermsPaths, ...authStepUpPaths, ...adminRubricsPaths, ...adminEvaluationsPaths, ...userEvaluationsPaths, ...adminTenantsPaths, ...userTenantPaths },
  components: {
    ...spec.components,
    schemas: { ...spec.components.schemas, ...marketingSchemas, ...notificationsSchemas, ...mediaSchemas, ...contactsSchemas, ...gallerySchemas, ...usersSchemas, ...sessionsSchemas, ...auditSchemas, ...termsSchemas, ...rubricSchemas, ...tenantsSchemas },
  },
}

export default apiSpec
