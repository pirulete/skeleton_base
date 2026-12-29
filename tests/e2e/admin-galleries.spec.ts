/**
 * E2E — Galerías admin (/admin/galleries).
 * (a) Sin sesión → /admin/galleries redirige a /login.
 * (b) Con sesión ADMIN → crear galería → agregar imagen por URL → verla en el
 *     listado (fila + contador 1/1) → eliminar galería.
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo) y DATABASE_URL / migración 0007 (la página ejecuta listGalleries SQL real).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

const ADMIN_EMAIL = `e2e-galleries-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();
const GALLERY_KEY = `e2e-gal-${SUFFIX}`;
const GALLERY_NAME = `Galería E2E ${SUFFIX}`;
// URL externa SIN `/galleries/` → DELETE no intenta blobDelete (D10) y el host
// se valida solo server-side → el flujo no requiere BLOB_READ_WRITE_TOKEN.
const IMAGE_URL = `https://test-bucket.public.blob.vercel-storage.com/e2e/${SUFFIX}.png`;
const IMAGE_ALT = "Foto E2E de la galería";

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

test.describe("Galerías — E2E /admin/galleries", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/galleries");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("ADMIN → crear, agregar imagen, ver en listado y eliminar", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: listGalleries en la página)");
    // "Añadir imagen" está deshabilitado sin storage (degradado documentado)
    // → el flujo completo exige el token.
    test.skip(!process.env.BLOB_READ_WRITE_TOKEN, "Requiere BLOB_READ_WRITE_TOKEN (upload habilitado)");
    test.skip(!(await galleriesTableReady()), "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      // signIn usa page.request (mismo cookie jar que el browser context)
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/galleries");
      await expect(page.getByRole("heading", { name: "Galerías" })).toBeVisible({ timeout: 10_000 });

      // (1) Crear galería → navega a ?g={id} con panel de detalle
      await page.getByRole("button", { name: "Nueva galería" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByLabel("Key (slug)").fill(GALLERY_KEY);
      await page.getByLabel("Nombre").fill(GALLERY_NAME);
      await page.getByRole("button", { name: "Crear galería" }).click();
      await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
      await expect(page).toHaveURL(/\/admin\/galleries\?g=/, { timeout: 10_000 });
      await expect(page.getByRole("heading", { name: GALLERY_NAME })).toBeVisible({ timeout: 10_000 });

      // Fila visible en el listado
      const row = page.getByRole("row").filter({ hasText: GALLERY_NAME });
      await expect(row).toBeVisible({ timeout: 10_000 });

      // (2) Agregar imagen por URL (sin token: host *.vercel-storage.com validado server-side)
      await page.getByRole("button", { name: "Añadir imagen" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: "Usar URL" }).click();
      await page.getByLabel("URL de blob").fill(IMAGE_URL);
      await page.getByLabel("Texto alternativo (opcional)").fill(IMAGE_ALT);
      await page.getByRole("button", { name: "Añadir", exact: true }).click();
      await expect(page.getByText("Imagen añadida")).toBeVisible({ timeout: 15_000 });

      // (3) Imagen visible en el panel (alt persistido)
      await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
      const altInput = page.getByLabel("Texto alternativo", { exact: true });
      await expect(altInput).toBeVisible({ timeout: 10_000 });
      await expect(altInput).toHaveValue(IMAGE_ALT);

      // (4) Listado refrescado: fila con contador 1/1
      await page.reload();
      await expect(row).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("1/1", { exact: true })).toBeVisible({ timeout: 10_000 });

      // (5) Eliminar galería (confirm en alertdialog)
      await row.getByRole("button", { name: `Eliminar ${GALLERY_NAME}` }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Eliminar", exact: true }).click();
      await expect(page.getByText("Galería eliminada")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole("row").filter({ hasText: GALLERY_NAME })).toHaveCount(0, {
        timeout: 10_000,
      });
    } finally {
      // Hermético: borra la galería si el test falló a mitad de flujo (cascade images).
      await getPool()
        .query(`DELETE FROM galleries WHERE key = $1`, [GALLERY_KEY])
        .catch(() => undefined);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
