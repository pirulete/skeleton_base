import exifr from "exifr";

/**
 * Extracción server-side de metadata EXIF (Fase Q — media-forense).
 * Port de baches `lib/photo-metadata.ts` SIN sharp (D3: el sanity-check de
 * decodificabilidad lo dan allowlist MIME + 4 MB + el propio try/catch).
 *
 * NOTA: se parsea SIN `pick` — restringir tags con `pick` descarta latitude/
 * longitude (son tags traducidos del GPS IFD, no tags crudos).
 *
 * Nunca falla el upload por EXIF: cualquier error (imagen corrupta, formato
 * sin EXIF como WebP) → `null`. El hash/dedup es server-side; el EXIF es
 * advisory. **Nunca lanza.**
 */

export interface MediaMetadata {
  lat: number | null;
  lng: number | null;
  /** DateTimeOriginal como ISO string (exifr lo convierte de hora local EXIF a UTC). */
  takenAt: string | null;
  hasLocation: boolean;
  hasDate: boolean;
}

export async function extractMediaMetadata(buffer: Buffer): Promise<MediaMetadata | null> {
  try {
    const exif = await exifr.parse(buffer, { gps: true });
    if (!exif) return null;

    const lat = typeof exif.latitude === "number" ? exif.latitude : null;
    const lng = typeof exif.longitude === "number" ? exif.longitude : null;
    const takenAt = exif.DateTimeOriginal instanceof Date ? exif.DateTimeOriginal.toISOString() : null;

    return {
      lat,
      lng,
      takenAt,
      hasLocation: lat !== null && lng !== null,
      hasDate: takenAt !== null,
    };
  } catch {
    return null;
  }
}
