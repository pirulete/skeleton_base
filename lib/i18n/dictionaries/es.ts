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
    login: {
      title: "Iniciar sesión",
      description: "Conecta este formulario con Auth.js (next-auth/react signIn).",
    },
    register: {
      title: "Registrarse",
      description: "Conecta este formulario con POST /api/auth/register.",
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
