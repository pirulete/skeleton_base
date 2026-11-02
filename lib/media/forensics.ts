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

export const MEDIA_PROVENANCE_VALUES = ["TRUSTED", "SUSPICIOUS", "OLD_PHOTO", "UNVERIFIED"] as const;
export type MediaProvenance = (typeof MEDIA_PROVENANCE_VALUES)[number];

export const DEFAULT_MEDIA_MAX_AGE_DAYS = 7;
/** Skew de fecha futura admitido: >24h en el futuro = manipulado (SUSPICIOUS). */
export const FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

export interface ClassifyInput {
  /** `null` = sin metadata EXIF utilizable → UNVERIFIED. */
  exif: MediaMetadata | null;
  /** inyectable para tests deterministas (default: Date.now()). */
  now?: Date;
  maxAgeDays?: number;
}

export function classifyProvenance(input: ClassifyInput): MediaProvenance {
  const { exif, now = new Date(), maxAgeDays = DEFAULT_MEDIA_MAX_AGE_DAYS } = input;
  if (!exif) return "UNVERIFIED";

  const nowMs = now.getTime();

  // 1. SUSPICIOUS: fecha futura con skew >24h O coordenadas fuera de rango.
  if (exif.takenAt) {
    const takenMs = new Date(exif.takenAt).getTime();
    if (Number.isFinite(takenMs) && takenMs > nowMs + FUTURE_SKEW_MS) return "SUSPICIOUS";
  }
  if (
    exif.lat !== null &&
    (exif.lat < -90 || exif.lat > 90 || !Number.isFinite(exif.lat))
  ) {
    return "SUSPICIOUS";
  }
  if (
    exif.lng !== null &&
    (exif.lng < -180 || exif.lng > 180 || !Number.isFinite(exif.lng))
  ) {
    return "SUSPICIOUS";
  }

  // 2. OLD_PHOTO: fecha válida más vieja que maxAgeDays.
  if (exif.takenAt) {
    const takenMs = new Date(exif.takenAt).getTime();
    if (
      Number.isFinite(takenMs) &&
      nowMs - takenMs > maxAgeDays * 86_400_000
    ) {
      return "OLD_PHOTO";
    }
  }

  // 3. TRUSTED: hay fecha y/o GPS dentro de umbrales.
  if (exif.hasDate || exif.hasLocation) return "TRUSTED";

  // 4. UNVERIFIED: sin fecha ni GPS utilizable.
  return "UNVERIFIED";
}
