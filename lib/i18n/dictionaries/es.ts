/**
 * Diccionario ES (change 2026-10-31-i18n, Fase K).
 * Es la FUENTE: replica los strings actuales del chrome, forms y estados del
 * skeleton (grep de literals — NUNCA copy de cavour). Traducir = tocar en.ts
 * con paridad de claves (tests/unit/i18n/dictionaries-parity.test.ts la exige).
 *
 * Namespaces: common, header, footer, auth, home, notFound, states, meta,
 * contact (placeholders de inputs incluidos como claves propias).
 */
export const es = {
  common: {
    langLabel: "Idioma:",
    langEs: "🇪🇸 ES",
    langEn: "🇺🇸 EN",
  },
  header: {
    /** Fallback de siteName en el link raíz (header.tsx). */
    siteNameFallback: "Inicio",
    ariaInicio: "Inicio",
    entrar: "Entrar",
    registrarse: "Registrarse",
    openMenu: "Abrir menú",
    closeMenu: "Cerrar menú",
    menuTitle: "Menú",
    mobileNavLabel: "Principal móvil",
  },
  footer: {
    /** Fallback de siteName en el copyright (footer.tsx). */
    siteNameFallback: "Skeleton",
    legalLabel: "Legal",
  },
  auth: {
    back: "Volver",
    invalidData: "Datos inválidos",
    passwordsMismatch: "Las contraseñas no coinciden",
    networkError: "No se pudo conectar. Inténtalo de nuevo.",
    rateLimited: "Demasiadas solicitudes. Inténtalo de nuevo más tarde.",
    locked: "Cuenta bloqueada. Contacta al administrador.",
    generic: "Algo salió mal. Inténtalo de nuevo.",
    login: {
      title: "Iniciar sesión",
      description: "Accede a tu cuenta con tu email y contraseña.",
      emailLabel: "Email",
      passwordLabel: "Contraseña",
      submit: "Iniciar sesión",
      submitting: "Iniciando sesión…",
      invalidCredentials: "Email o contraseña inválidos",
      forgotPassword: "¿Olvidaste tu contraseña?",
      noAccount: "¿No tienes una cuenta?",
      register: "Regístrate",
    },
    register: {
      title: "Registrarse",
      description: "Crea una cuenta. Recibirás un código de verificación en tu email.",
      emailLabel: "Email",
      firstName: "Nombre",
      lastName: "Apellido",
      password: "Contraseña",
      confirmPassword: "Confirmar contraseña",
      submit: "Crear cuenta",
      submitting: "Creando cuenta…",
      haveAccount: "¿Ya tienes una cuenta?",
      login: "Inicia sesión",
      successToast: "Cuenta creada. Revisa tu email para verificarla.",
    },
    verify: {
      title: "Verifica tu email",
      description: "Introduce el código de 6 dígitos que enviamos a tu email.",
      emailLabel: "Email",
      codeLabel: "Código de verificación",
      verify: "Verificar",
      verifying: "Verificando…",
      resend: "Reenviar código",
      cooldown: "Reenviar en {seconds}s",
      sentToast: "Código reenviado a tu email",
      invalidEmail: "Email inválido",
      successToast: "Email verificado. Ya puedes iniciar sesión.",
      login: "Iniciar sesión",
      newCodeCta: "Enviar código",
      newCodeHint: "Tu cuenta fue creada. Envía el código de verificación a tu email.",
    },
    forgot: {
      title: "Recuperar contraseña",
      description: "Define tu nueva contraseña. Si el email existe, recibirás un código de verificación.",
      helper: "Este proceso cambia tu contraseña y envía un código de verificación a tu email.",
      emailLabel: "Email",
      newPassword: "Nueva contraseña",
      confirmPassword: "Confirmar contraseña",
      submit: "Cambiar contraseña",
      submitting: "Procesando…",
      successToast: "Si el email existe, recibirás un código de verificación.",
      haveCode: "¿Ya tienes un código?",
      reset: "Restablecer contraseña",
    },
    changePassword: {
      title: "Cambia tu contraseña",
      description: "Define una contraseña permanente para tu cuenta.",
      currentPassword: "Contraseña actual",
      currentHelper: "Si un administrador creó tu cuenta, usa la contraseña temporal que te proporcionó.",
      newPassword: "Nueva contraseña",
      confirmPassword: "Confirmar contraseña",
      submit: "Guardar contraseña",
      submitting: "Guardando…",
      successToast: "Contraseña actualizada",
      incorrectCurrent: "La contraseña actual no es correcta",
    },
    reset: {
      title: "Restablecer contraseña",
      step1: {
        description: "Introduce el código de verificación que recibiste por email.",
        emailLabel: "Email",
        codeLabel: "Código de verificación",
        submit: "Verificar código",
        submitting: "Verificando…",
      },
      step2: {
        description: "Define tu nueva contraseña.",
        newPassword: "Nueva contraseña",
        confirmPassword: "Confirmar contraseña",
        submit: "Guardar contraseña",
        submitting: "Guardando…",
      },
      resend: "Reenviar código",
      cooldown: "Reenviar en {seconds}s",
      sentToast: "Código reenviado a tu email",
      successToast: "Contraseña restablecida. Inicia sesión.",
      backToLogin: "Volver al login",
    },
    signOut: {
      label: "Cerrar sesión",
      pending: "Cerrando sesión…",
    },
  },
  home: {
    fallbackTitle: "Página Pública",
    fallbackDescription:
      "Esta es la parte pública del proyecto. Áreas autenticadas viven en /dashboard y el back-office en /admin.",
    login: "Iniciar sesión",
    register: "Registrarse",
  },
  notFound: {
    title: "Página no encontrada",
    description: "La página que buscas no existe o fue movida.",
    back: "Volver al inicio",
  },
  states: {
    loading: "Cargando contenido",
    // Los estados vacíos de los blocks (hero/cta/pricing/…) viven como
    // literals en cada block: esos archivos están fuera de alcance (spec §5
    // — solo block-states.tsx y contact-form.tsx) → sin claves hasta wiring.
    blogPage: {
      title: "Blog",
      subtitle: "Últimas publicaciones.",
      emptyTitle: "Sin posts",
      emptyHint: "Publica tu primer artículo desde el admin.",
      readMore: "Leer más →",
    },
    shopPage: {
      title: "Tienda",
      subtitle: "Nuestros productos y extensiones.",
      emptyTitle: "Sin productos",
      emptyHint: "Agrega productos en el admin.",
      detail: "Ver detalle",
      noImage: "[ sin imagen ]",
    },
  },
  meta: {
    blog: {
      title: "Blog",
      description: "Últimas publicaciones",
    },
    shop: {
      title: "Tienda",
      description: "Catálogo de productos",
    },
  },
  contact: {
    title: "Contacto",
    success: "¡Mensaje enviado! Te contactaremos en menos de 24h.",
    invalid: "Revisa los campos e inténtalo de nuevo",
    error: "No pudimos enviar el mensaje. Intenta más tarde.",
    name: "Nombre",
    namePlaceholder: "Tu nombre",
    email: "Email",
    emailPlaceholder: "tu@email.com",
    message: "Mensaje",
    messagePlaceholder: "Cuéntanos tu proyecto",
    submit: "Enviar mensaje",
    submitting: "Enviando…",
    sendAnother: "Enviar otro",
  },
};
