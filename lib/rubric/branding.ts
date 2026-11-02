/**
 * Branding del export PDF (Fase R2 — technical-design §6.1, D4 + ND-2).
 *
 * Orden de resolución: setting (marketing_settings, override en runtime) →
 * literal default. Los resolvers son puros y NUNCA lanzan; la lectura de la
 * caché va envuelta en try/catch → DB caída = defaults (patrón
 * `lib/marketing/domain-settings.ts`). `.env.example` intacto (ND-10).
 */
import { getCachedSettings } from "@/lib/marketing/cache";

/** Último piso del color de marca (D4). */
export const DEFAULT_BRAND_COLOR = "#3b82f6";

/** Literal de org cuando no hay `siteName` configurado. */
export const DEFAULT_BRAND_NAME = "Evaluaciones";

/** Hex `#rgb` / `#rrggbb` (case-insensitive) → válido; cualquier otra cosa → default. */
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** setting hex válido → él; si no → `DEFAULT_BRAND_COLOR` (nunca lanza). */
export function resolveBrandColor(setting: unknown): string {
  if (typeof setting !== "string") return DEFAULT_BRAND_COLOR;
  const trimmed = setting.trim();
  return HEX_COLOR.test(trimmed) ? trimmed : DEFAULT_BRAND_COLOR;
}

/** string no vacío tras trim → él; "" / no-string → null (sin logo). */
export function resolveBrandLogoUrl(setting: unknown): string | null {
  if (typeof setting !== "string") return null;
  const trimmed = setting.trim();
  return trimmed === "" ? null : trimmed;
}

/** string no vacío tras trim → él; si no → `DEFAULT_BRAND_NAME`. */
export function resolveBrandName(setting: unknown): string {
  if (typeof setting !== "string") return DEFAULT_BRAND_NAME;
  const trimmed = setting.trim();
  return trimmed === "" ? DEFAULT_BRAND_NAME : trimmed;
}

export type BrandSettings = {
  color: string;
  logoUrl: string | null;
  name: string;
};

/** Lee las 3 keys desde la caché de settings; nunca throw (DB caída = defaults). */
export async function getBrandSettings(): Promise<BrandSettings> {
  let settings: Record<string, unknown>;
  try {
    settings = await getCachedSettings();
  } catch {
    settings = {};
  }
  return {
    color: resolveBrandColor(settings.brand_color),
    logoUrl: resolveBrandLogoUrl(settings.brand_logo_url),
    name: resolveBrandName(settings.siteName),
  };
}
