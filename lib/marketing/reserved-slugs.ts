/**
 * Slugs reservados para rutas públicas de la aplicación.
 * En Next.js las rutas estáticas ganan a `/[slug]`, pero validamos
 * defensivamente en handlers y schemas para evitar colisiones.
 */
export const RESERVED_SLUGS = [
  "login",
  "register",
  "verify-email",
  "forgot-password",
  "reset-password",
  "change-password",
  "admin",
  "api",
  "blog",
  "shop",
  "dashboard",
  "settings",
  "home",
  "preview",
  "terminos-y-condiciones",
  "api-docs",
] as const;

const reservedSet = new Set<string>(RESERVED_SLUGS);

export function isReservedSlug(slug: string): boolean {
  return reservedSet.has(slug.trim().toLowerCase());
}
