/**
 * E2E — Panel de traducciones (/admin/translations).
 * (a) Sin sesión → /admin/translations redirige a /login.
 * (b) Con sesión ADMIN → crear página (SQL) → seleccionar la entidad en el
 *     picker → traducir `title` ES→EN → guardar (toast) → recargar y verificar
 *     persistencia → eliminar la traducción (alertdialog + toast) → fila
 *     borrada en DB.
 * Skips ambientales documentados: servidor no disponible en BASE_URL
 * (todo el archivo), DATABASE_URL y migración 0009 (el picker + el panel
 * leen content_translations con SQL real).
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

const ADMIN_EMAIL = `e2e-tr-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();
const SLUG = `e2e-tr-${SUFFIX}`;
const PAGE_TITLE = `Traducciones E2E ${SUFFIX}`;
const EN_TITLE = `E2E translations page ${SUFFIX}`;

/** Tabla creada por migración 0009 (sin apply → el panel 500 → skip). */
async function translationsTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'content_translations' AND column_name = 'value'`,
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

test.describe("Traducciones — E2E /admin/translations", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/translations");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("ADMIN → seleccionar entidad, traducir, guardar y eliminar", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: picker + panel)");
    test.skip(
      !(await translationsTableReady()),
      "Migración 0009 sin apply (tabla content_translations ausente) — ejecutar pnpm run db:migrate",
    );

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    const pool = getPool();
    let pageId: string | null = null;
    try {
      const created = await pool.query(
        `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'published') RETURNING id`,
        [SLUG, PAGE_TITLE],
      );
      pageId = created.rows[0].id as string;

      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/translations");
      await expect(page.getByRole("heading", { name: "Traducciones" })).toBeVisible({
        timeout: 10_000,
      });

      // Picker: tipo por defecto `page` → elegir la página creada
      const entitySelect = page.getByLabel("Entidad");
      await expect(entitySelect).toBeEnabled({ timeout: 10_000 });
      await entitySelect.click();
      await page.getByRole("option", { name: PAGE_TITLE }).click();
      await expect(page).toHaveURL(/\/admin\/translations\?type=page&id=/, { timeout: 10_000 });

      // Panel: source ES visible + input EN de `title`
      const enInput = page.getByLabel("Traducción EN de title");
      await expect(enInput).toBeVisible({ timeout: 10_000 });
      // Fuente ES visible en la fila `title` (scoped: el título también está en el picker)
      await expect(
        page.locator("tbody").getByText(PAGE_TITLE, { exact: true }),
      ).toBeVisible();
      await enInput.fill(EN_TITLE);

      // Guardar → toast de confirmación
      await page.getByRole("button", { name: "Guardar traducciones" }).click();
      await expect(page.getByText("traducción guardada")).toBeVisible({ timeout: 10_000 });

      // Persistencia tras recargar (GET detalle con SQL real)
      await page.reload();
      await expect(page.getByLabel("Traducción EN de title")).toHaveValue(EN_TITLE, {
        timeout: 10_000,
      });

      // Eliminar traducción (confirm en alertdialog → toast)
      await page.getByRole("button", { name: "Eliminar traducción de title" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Eliminar", exact: true }).click();
      await expect(page.getByText("Traducción eliminada")).toBeVisible({ timeout: 10_000 });

      const { rows } = await pool.query(
        `SELECT id FROM content_translations WHERE entity_type = 'page' AND entity_id = $1 AND field = 'title'`,
        [pageId],
      );
      expect(rows).toHaveLength(0);
      await expect(page.getByLabel("Traducción EN de title")).toHaveValue("", { timeout: 10_000 });
    } finally {
      // Hermético: borra traducciones y la página si el test falló a mitad.
      if (pageId) {
        await pool
          .query(`DELETE FROM content_translations WHERE entity_id = $1`, [pageId])
          .catch(() => undefined);
      }
      await pool.query(`DELETE FROM marketing_pages WHERE slug = $1`, [SLUG]).catch(() => undefined);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
