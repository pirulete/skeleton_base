/**
 * Domain settings: `contact_email`, `gtm_id`, `maintenance_mode`.
 *
 * Orden de resolución (D2): setting (DB, override en runtime) → env → literal.
 * Los resolvers son puros y NUNCA lanzan; `getPublicDomainSettings` envuelve
 * la lectura de settings en try/catch → DB caída = defaults (AC3).
 */
import { getCachedSettings } from "./cache";

/** Último piso de `contact_email` (no hay env de contacto). */
export const DEFAULT_CONTACT_EMAIL = "contact@example.com";

/** string no vacío tras trim → él; si no → null (unset). */
function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** setting no vacío → él; si no → fallback literal. */
export function resolveContactEmail(setting: unknown, fallback: string = DEFAULT_CONTACT_EMAIL): string {
  return nonEmptyString(setting) ?? fallback;
}

/** setting → env `NEXT_PUBLIC_GTM_ID` → null (null = no inyectar script). */
export function resolveGtmId(
  setting: unknown,
  env: string | undefined = process.env.NEXT_PUBLIC_GTM_ID
): string | null {
  return nonEmptyString(setting) ?? nonEmptyString(env);
}

/** `=== true` → true; cualquier otra cosa → false (sin env). */
export function resolveMaintenanceMode(setting: unknown): boolean {
  return setting === true;
}

export type PublicDomainSettings = {
  gtmId: string | null;
  contactEmail: string;
  maintenanceMode: boolean;
};

/** Lee las 3 keys desde la caché de settings; nunca throw (AC3). */
export async function getPublicDomainSettings(): Promise<PublicDomainSettings> {
  let settings: Record<string, unknown> = {};
  try {
    settings = await getCachedSettings();
  } catch {
    settings = {};
  }
  return {
    gtmId: resolveGtmId(settings.gtm_id),
    contactEmail: resolveContactEmail(settings.contact_email),
    maintenanceMode: resolveMaintenanceMode(settings.maintenance_mode),
  };
}
