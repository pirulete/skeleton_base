/**
 * Happy-path de Galerías público (SQL real contra NeonDB).
 * Cubre: 200 con Cache-Control + shape (solo imágenes activas), 200 `images: []`
 * para galería sin imágenes activas y 404 con key desconocida.
 * Fixtures creadas por SQL directo con key única por run (sin colisión con la
 * caché unstable_cache de keys previas); sin seed (D7).
 * Skips ambientales documentados (convención Fase B):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0007 sin apply (tabla galleries ausente en information_schema).
 * @group api
 */
import { test, expect, request as pwRequest, type APIRequestContext } from "@playwright/test";
import { BASE_URL, getPool, serverUp } from "../admin/marketing/helpers";

const SUFFIX = Date.now();
// 1 activa + 1 inactiva → el endpoint debe devolver solo la activa.
const FULL_KEY = `pub-gal-${SUFFIX}`;
// Galería sin imágenes activas → estado válido 200 `images: []`.
const EMPTY_KEY = `pub-gal-empty-${SUFFIX}`;
const FOREIGN_URL = `https://test-bucket.public.blob.vercel-storage.com/pub/${SUFFIX}.png`;

test.describe("Public galleries — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let api: APIRequestContext | null = null;

  test.beforeAll(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    // Verificación de columna post-migración (regla AGENTS.md): el migrador
    // puede reportar éxito sin ejecutar el SQL → skip explícito si falta.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'galleries' AND column_name = 'key'`
    );
    tableReady = rows.length > 0;
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const { rows: created } = await pool.query(
      `INSERT INTO galleries (key, name, description) VALUES ($1, $2, $3) RETURNING id`,
      [FULL_KEY, `Galería pública ${SUFFIX}`, "Descripción pública E2E"]
    );
    const galleryId = created[0].id as string;
    await pool.query(
      `INSERT INTO gallery_images (gallery_id, url, alt, sort_order, is_active)
       VALUES ($1, $2, 'Activa E2E', 0, true), ($1, $3, 'Inactiva E2E', 1, false)`,
      [galleryId, FOREIGN_URL, `${FOREIGN_URL}#inactiva`]
    );
    await pool.query(`INSERT INTO galleries (key, name, description) VALUES ($1, $2, NULL)`, [
      EMPTY_KEY,
      `Galería vacía ${SUFFIX}`,
    ]);

    api = await pwRequest.newContext({ baseURL: BASE_URL });
  });

  test.afterAll(async () => {
    // `api` queda undefined si beforeAll skipeó (servidor/migración ausente) →
    // evita el TypeError que Playwright atribuía como flaky al último test.
    await api?.dispose();
    if (tableReady) {
      await getPool()
        .query(`DELETE FROM galleries WHERE key LIKE $1`, [`pub-gal-%`])
        .catch(() => undefined);
    }
  });

  test("GET /api/public/galleries/{key} → 200 con Cache-Control y solo imágenes activas", async () => {
    const res = await api!.get(`/api/public/galleries/${FULL_KEY}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("s-maxage=300");

    const body = await res.json();
    expect(body.gallery.key).toBe(FULL_KEY);
    expect(body.gallery.name).toBe(`Galería pública ${SUFFIX}`);
    expect(body.gallery.description).toBe("Descripción pública E2E");
    expect(body.gallery.images).toHaveLength(1);
    expect(body.gallery.images[0]).toEqual({ url: FOREIGN_URL, alt: "Activa E2E" });
  });

  test("GET /api/public/galleries/{key} → 200 images: [] sin imágenes activas", async () => {
    const res = await api!.get(`/api/public/galleries/${EMPTY_KEY}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.gallery.images).toEqual([]);
  });

  test("GET /api/public/galleries/{key} → 404 con key desconocida", async () => {
    const res = await api!.get(`/api/public/galleries/no-existe-${SUFFIX}`);
    expect(res.status()).toBe(404);
    const body = await res.json();
    expect(body).toHaveProperty("error");
  });
});
