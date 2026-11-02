import type { MediaMetadata } from "./metadata";

/**
 * Clasificación forense de uploads (Fase Q — media-forense) — lógica pura,
 * sin DB ni HTTP. Port adaptado de baches `lib/domain/photo-validation.ts`
 * (D2 del spec): sin haversine/shouldRejectPhoto/evaluatePhotoProvenance
 * (acoplados al "lugar reportado" de baches — out of scope de media library).
 *
 * Precedencia estricta:
 *   SUSPICIOUS (futuro >24h / coords fuera de rango)
 *   > OLD_PHOTO (>maxAgeDays) > TRUSTED > UNVERIFIED
 *
 * `DUPLICATE` NO es valor de classifyProvenance: es estado de respuesta del
 * endpoint (pre-check/23505), jamás se persiste.
 */

export type MediaProvenance = "TRUSTED" | "SUSPICIOUS" | "OLD_PHOTO" | "UNVERIFIED";

const DEFAULT_MEDIA_MAX_AGE_DAYS = 7;
/** Skew de fecha futura admitido: >24h en el futuro = manipulado (SUSPICIOUS). */
const FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

export interface ClassifyInput {
  /** `null` = sin metadata EXIF utilizable → UNVERIFIED. */
  exif: MediaMetadata | null;
  /** inyectable para tests deterministas (default: Date.now()). */
  now?: Date;
  maxAgeDays?: number;
}

/** Coordenada dentro de rango geográfico (NaN queda fuera). */
const inRange = (v: number, min: number, max: number) =>
  Number.isFinite(v) && v >= min && v <= max;

export function classifyProvenance(input: ClassifyInput): MediaProvenance {
  const { exif, now = new Date(), maxAgeDays = DEFAULT_MEDIA_MAX_AGE_DAYS } = input;
  if (!exif) return "UNVERIFIED";

  const nowMs = now.getTime();
  const takenMs = exif.takenAt ? Date.parse(exif.takenAt) : NaN;

  // 1. SUSPICIOUS: fecha futura con skew >24h O coordenadas fuera de rango.
  if (Number.isFinite(takenMs) && takenMs > nowMs + FUTURE_SKEW_MS) return "SUSPICIOUS";
  if (exif.lat !== null && !inRange(exif.lat, -90, 90)) return "SUSPICIOUS";
  if (exif.lng !== null && !inRange(exif.lng, -180, 180)) return "SUSPICIOUS";

  // 2. OLD_PHOTO: fecha válida más vieja que maxAgeDays.
  if (Number.isFinite(takenMs) && nowMs - takenMs > maxAgeDays * 86_400_000) {
    return "OLD_PHOTO";
  }

  // 3. TRUSTED: hay fecha y/o GPS dentro de umbrales.
  if (exif.takenAt || (exif.lat !== null && exif.lng !== null)) return "TRUSTED";

  // 4. UNVERIFIED: sin fecha ni GPS utilizable.
  return "UNVERIFIED";
}
