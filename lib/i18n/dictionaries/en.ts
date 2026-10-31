/**
 * Diccionario EN (change 2026-10-31-i18n, Fase K).
 * Traducción del diccionario ES con paridad estricta de claves y tipos
 * (tests/unit/i18n/dictionaries-parity.test.ts la exige en CI).
 */
import type { es } from "./es";

type Dictionary = typeof es;

export const en: Dictionary = {
  common: {
    langLabel: "Language:",
    langEs: "🇪🇸 ES",
    langEn: "🇺🇸 EN",
  },
  header: {
    siteNameFallback: "Home",
    ariaInicio: "Home",
    entrar: "Sign in",
    registrarse: "Sign up",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    menuTitle: "Menu",
    mobileNavLabel: "Main mobile navigation",
  },
  footer: {
    siteNameFallback: "Skeleton",
    legalLabel: "Legal",
  },
  auth: {
    back: "Back",
    login: {
      title: "Sign in",
      description: "Connect this form to Auth.js (next-auth/react signIn).",
    },
    register: {
      title: "Sign up",
      description: "Connect this form to POST /api/auth/register.",
    },
  },
  home: {
    fallbackTitle: "Public Page",
    fallbackDescription:
      "This is the public part of the project. Authenticated areas live at /dashboard and the back-office at /admin.",
    login: "Sign in",
    register: "Sign up",
  },
  notFound: {
    title: "Page not found",
    description: "The page you are looking for does not exist or was moved.",
    back: "Back to home",
  },
  states: {
    loading: "Loading content",
    blogPage: {
      title: "Blog",
      subtitle: "Latest posts.",
      emptyTitle: "No posts yet",
      emptyHint: "Publish your first article from the admin.",
      readMore: "Read more →",
    },
    shopPage: {
      title: "Shop",
      subtitle: "Our products and extensions.",
      emptyTitle: "No products yet",
      emptyHint: "Add products from the admin.",
      detail: "View details",
      noImage: "[ no image ]",
    },
  },
  meta: {
    blog: {
      title: "Blog",
      description: "Latest posts",
    },
    shop: {
      title: "Shop",
      description: "Product catalog",
    },
  },
  contact: {
    title: "Contact",
    success: "Message sent! We will contact you within 24 hours.",
    invalid: "Please review the fields and try again",
    error: "We could not send the message. Please try again later.",
    name: "Name",
    namePlaceholder: "Your name",
    email: "Email",
    emailPlaceholder: "you@email.com",
    message: "Message",
    messagePlaceholder: "Tell us about your project",
    submit: "Send message",
    submitting: "Sending…",
    sendAnother: "Send another",
  },
};
