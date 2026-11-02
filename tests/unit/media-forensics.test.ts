/**
 * Unit tests forenses (Fase Q — media-forense): extractMediaMetadata (exifr,
 * AC1) + classifyProvenance (lógica pura, AC3). Fixtures copiadas de baches
 * (JPEG 1x1 con EXIF GPS+DateTimeOriginal y JPEG sin EXIF).
 * @jest-environment node
 */
import fs from "node:fs";
import path from "node:path";
import { extractMediaMetadata } from "@/lib/media/metadata";
import {
  classifyProvenance,
  DEFAULT_MEDIA_MAX_AGE_DAYS,
} from "@/lib/media/forensics";
import type { MediaMetadata } from "@/lib/media/metadata";

const FIXTURE_GPS = path.join(__dirname, "../fixtures/photo-with-gps.jpg");
const FIXTURE_NO_EXIF = path.join(__dirname, "../fixtures/photo-no-exif.jpg");

describe("extractMediaMetadata (AC1)", () => {
  it("extrae lat/lng y fecha de una foto con EXIF GPS", async () => {
    const meta = await extractMediaMetadata(fs.readFileSync(FIXTURE_GPS));
    expect(meta).not.toBeNull();
    expect(meta?.lat).toBeCloseTo(-33.4523, 4);
    expect(meta?.lng).toBeCloseTo(-70.6512, 4);
    expect(meta?.hasLocation).toBe(true);
    expect(meta?.hasDate).toBe(true);
    expect(meta?.takenAt).toBe("2026-08-09T16:00:00.000Z");
  });

  it("retorna null para una foto sin EXIF (JPEG válido)", async () => {
    expect(await extractMediaMetadata(fs.readFileSync(FIXTURE_NO_EXIF))).toBeNull();
  });

  it("retorna null para un buffer corrupto (nunca lanza)", async () => {
    expect(await extractMediaMetadata(Buffer.from("esto no es una imagen"))).toBeNull();
  });

  it("retorna null para un buffer vacío (nunca lanza)", async () => {
    expect(await extractMediaMetadata(Buffer.alloc(0))).toBeNull();
  });
});

describe("classifyProvenance (AC3 — lógica pura)", () => {
  const NOW = new Date("2026-11-01T12:00:00.000Z");

  const meta = (over: Partial<MediaMetadata>): MediaMetadata => ({
    lat: null,
    lng: null,
    takenAt: null,
    hasLocation: false,
    hasDate: false,
    ...over,
  });

  it("TRUSTED: fecha reciente dentro del umbral", () => {
    expect(
      classifyProvenance({
        exif: meta({ takenAt: "2026-10-31T12:00:00.000Z", hasDate: true }),
        now: NOW,
      })
    ).toBe("TRUSTED");
  });

  it("TRUSTED: solo GPS dentro de umbrales (sin fecha)", () => {
    expect(
      classifyProvenance({
        exif: meta({ lat: -33.45, lng: -70.65, hasLocation: true }),
        now: NOW,
      })
    ).toBe("TRUSTED");
  });

  it("OLD_PHOTO: fecha más vieja que maxAgeDays default (7d)", () => {
    expect(
      classifyProvenance({
        exif: meta({ takenAt: "2026-10-20T12:00:00.000Z", hasDate: true }),
        now: NOW,
      })
    ).toBe("OLD_PHOTO");
  });

  it("OLD_PHOTO respeta maxAgeDays custom", () => {
    expect(
      classifyProvenance({
        exif: meta({ takenAt: "2026-10-20T12:00:00.000Z", hasDate: true }),
        now: NOW,
        maxAgeDays: 30,
      })
    ).toBe("TRUSTED");
  });

  it("SUSPICIOUS: fecha futura con skew >24h", () => {
    expect(
      classifyProvenance({
        exif: meta({ takenAt: "2026-11-03T12:00:00.000Z", hasDate: true }),
        now: NOW,
      })
    ).toBe("SUSPICIOUS");
  });

  it("TRUSTED: fecha futura pero dentro del skew de 24h no es SUSPICIOUS", () => {
    expect(
      classifyProvenance({
        exif: meta({ takenAt: "2026-11-02T00:00:00.000Z", hasDate: true }),
        now: NOW,
      })
    ).toBe("TRUSTED");
  });

  it("SUSPICIOUS: lat fuera de rango", () => {
    expect(
      classifyProvenance({
        exif: meta({ lat: 120, lng: -70, hasLocation: true }),
        now: NOW,
      })
    ).toBe("SUSPICIOUS");
  });

  it("SUSPICIOUS: lng fuera de rango", () => {
    expect(
      classifyProvenance({
        exif: meta({ lat: -33, lng: 200, hasLocation: true }),
        now: NOW,
      })
    ).toBe("SUSPICIOUS");
  });

  it("precedencia: SUSPICIOUS (fecha futura) gana a OLD_PHOTO (coordenadas ok + fecha vieja imposible)", () => {
    // fecha futura + coords fuera de rango → SUSPICIOUS, nunca OLD_PHOTO/TRUSTED
    expect(
      classifyProvenance({
        exif: meta({
          lat: 999,
          lng: 999,
          hasLocation: true,
          takenAt: "2027-01-01T00:00:00.000Z",
          hasDate: true,
        }),
        now: NOW,
      })
    ).toBe("SUSPICIOUS");
  });

  it("UNVERIFIED: exif null", () => {
    expect(classifyProvenance({ exif: null, now: NOW })).toBe("UNVERIFIED");
  });

  it("UNVERIFIED: exif presente pero sin fecha ni GPS", () => {
    expect(classifyProvenance({ exif: meta({}), now: NOW })).toBe("UNVERIFIED");
  });

  it("default maxAgeDays = 7 (constante exportada)", () => {
    expect(DEFAULT_MEDIA_MAX_AGE_DAYS).toBe(7);
  });
});
