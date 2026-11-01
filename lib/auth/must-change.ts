/**
 * Derivación del claim `mustChangePassword` (Fase M, D1).
 *
 * Claim DERIVADO del JWT, sin columna ni migración (paridad cavour):
 *   mustChangePassword = status === 'TEMPORARY' && emailVerifiedAt != null
 *
 * Se recalcula en cada request porque el callback `jwt` de `auth.ts` ya relee
 * la DB (`getUserById`) en la rama refresh → las sesiones vivas se corrigen
 * solas. Helper puro extraído para testear sin DB (tests/unit/auth-claim.test.ts).
 */
export function deriveMustChangePassword(
  status?: string | null,
  emailVerifiedAt?: Date | string | null
): boolean {
  return status === "TEMPORARY" && emailVerifiedAt != null;
}
