/**
 * E2E — Block `gallery` en página pública (Fase H, cierra gap B1).
 * (a) Página publicada con sección block `gallery` → el carrusel renderiza:
 *     role="region" con aria-roledescription="carrusel", 2 dots con el activo
 *     en aria-current="true" y la primera imagen visible.
 * (b) Galería existente sin imágenes activas → el block es tolerante (null)
 *     y la página pública sigue respondiendo 200 sin carrusel (no rompe).
 * Fixtures creadas por SQL directo con slug/key única por run (sin colisión
 * con la caché unstable_cache de runs previos); cleanup hermético en finally.
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo), DATABASE_URL ausente y migración 0007 sin apply (SQL real).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, getPool, serverUp } from "../api/admin/marketing/helpers";

const SUFFIX = Date.now();
const PAGE_SLUG = `e2e-gallery-page-${SUFFIX}`;
const GALLERY_KEY = `e2e-pubgal-${SUFFIX}`;
const GALLERY_NAME = `Galería pública E2E ${SUFFIX}`;
const EMPTY_PAGE_SLUG = `e2e-gallery-empty-${SUFFIX}`;
const EMPTY_GALLERY_KEY = `e2e-pubgal-empty-${SUFFIX}`;
const FIRST_ALT = "Primera foto E2E";
const SECOND_ALT = "Segunda foto E2E";

// PNGs 1×1 en data URI (host vacío → <img> plano en GallerySlideView): cargan
// sin red, el onError del carrusel nunca sustituye la imagen por el placeholder
// y "primera imagen visible" es determinista en cualquier entorno.
const SVG_RED =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='2'%3E%3Crect width='2' height='2' fill='red'/%3E%3C/svg%3E";
const SVG_BLUE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='3' height='3'%3E%3Crect width='3' height='3' fill='blue'/%3E%3C/svg%3E";

/** Tabla creada por migración 0007 (sin apply → la página 500 → skip). */
async function galleriesTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'galleries' AND column_name = 'key'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** Crea una página publicada con una sección block `gallery` apuntando a `galleryKey`. */
async function createPublishedGalleryPage(slug: string, galleryKey: string): Promise<void> {
  const pool = getPool();
  const { rows } = await pool.query(
    `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'published') RETURNING id`,
    [slug, `E2E gallery ${SUFFIX}`]
  );
  await pool.query(
    `INSERT INTO marketing_sections (page_id, block_type, config, sort_order)
     VALUES ($1, 'gallery', $2, 0)`,
    [rows[0].id, JSON.stringify({ galleryKey })]
  );
}

test.describe("Block gallery — página pública (E2E)", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Página publicada con block gallery → carrusel visible (región, dots aria-current, primera imagen)", async ({
    page,
  }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: fixtures gallery + page)");
    test.skip(!(await galleriesTableReady()), "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const pool = getPool();
    try {
      // Fixture: galería con 2 imágenes activas (2 slides → dots + crossfade)
      const { rows } = await pool.query(
        `INSERT INTO galleries (key, name) VALUES ($1, $2) RETURNING id`,
        [GALLERY_KEY, GALLERY_NAME]
      );
      await pool.query(
        `INSERT INTO gallery_images (gallery_id, url, alt, sort_order, is_active)
         VALUES ($1, $2, $3, 0, true), ($1, $4, $5, 1, true)`,
        [rows[0].id, SVG_RED, FIRST_ALT, SVG_BLUE, SECOND_ALT]
      );
      await createPublishedGalleryPage(PAGE_SLUG, GALLERY_KEY);

      const res = await page.goto(`/${PAGE_SLUG}`);
      expect(res?.status()).toBe(200);

      // Carrusel: role="region" con aria-roledescription y aria-label = name
      const region = page.getByRole("region", { name: GALLERY_NAME });
      await expect(region).toBeVisible({ timeout: 10_000 });
      await expect(region).toHaveAttribute("aria-roledescription", "carrusel");

      // Dots: 2 slides → 2 dots, el activo con aria-current="true"
      await expect(region.locator('button[aria-label^="Ir a imagen"]')).toHaveCount(2);
      const activeDot = region.locator('[aria-current="true"]');
      await expect(activeDot).toHaveCount(1);
      await expect(activeDot).toHaveAttribute("aria-label", "Ir a imagen 1 de 2");

      // Primera imagen visible (slide activo con alt; data URI → sin red)
      await expect(region.getByRole("img", { name: FIRST_ALT })).toBeVisible();
    } finally {
      await pool
        .query(`DELETE FROM marketing_pages WHERE slug = $1`, [PAGE_SLUG])
        .catch(() => undefined);
      await pool
        .query(`DELETE FROM galleries WHERE key = $1`, [GALLERY_KEY])
        .catch(() => undefined);
    }
  });

  test("Galería sin imágenes activas → block tolerante: la página pública no rompe", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: fixtures gallery + page)");
    test.skip(!(await galleriesTableReady()), "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const pool = getPool();
    try {
      // Galería con 1 imagen INACTIVA → activeOnly filtra todo → block → null
      const { rows } = await pool.query(
        `INSERT INTO galleries (key, name) VALUES ($1, $2) RETURNING id`,
        [EMPTY_GALLERY_KEY, `Galería vacía E2E ${SUFFIX}`]
      );
      await pool.query(
        `INSERT INTO gallery_images (gallery_id, url, alt, sort_order, is_active)
         VALUES ($1, $2, 'Inactiva E2E', 0, false)`,
        [rows[0].id, SVG_RED]
      );
      await createPublishedGalleryPage(EMPTY_PAGE_SLUG, EMPTY_GALLERY_KEY);

      const res = await page.goto(`/${EMPTY_PAGE_SLUG}`);
      expect(res?.status()).toBe(200);
      // Tolerancia pública: sin carrusel ni error — el block simplemente no renderiza.
      await expect(page.locator('[aria-roledescription="carrusel"]')).toHaveCount(0);
    } finally {
      await pool
        .query(`DELETE FROM marketing_pages WHERE slug = $1`, [EMPTY_PAGE_SLUG])
        .catch(() => undefined);
      await pool
        .query(`DELETE FROM galleries WHERE key = $1`, [EMPTY_GALLERY_KEY])
        .catch(() => undefined);
    }
  });
});
