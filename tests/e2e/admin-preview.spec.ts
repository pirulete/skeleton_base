/**
 * E2E — Preview real del CMS (Fase I): tab Preview del editor con iframe
 * same-origin a /preview/{id}, badge "Borrador", viewports, refresh ?v= y
 * regresión del público /{slug}.
 * Skips ambientales documentados: servidor no disponible en BASE_URL y
 * DATABASE_URL (la página de editor y /preview/[id] ejecutan SQL real).
 * @group e2e
 */
import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  cleanupMarketing,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

const SUFFIX = Date.now();
const ADMIN_EMAIL = `e2e-preview-${SUFFIX}@test.local`;
const PASSWORD = "TestPass123!";
const SLUG = `e2e-preview-${SUFFIX}`;
const PAGE_TITLE = `Página preview E2E ${SUFFIX}`;
const HERO_TITLE = `Hero preview E2E ${SUFFIX}`;

let pageId: string;

async function createDraftPage() {
  const pool = getPool();
  const { rows } = await pool.query(
    `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'draft') RETURNING id`,
    [SLUG, PAGE_TITLE]
  );
  pageId = rows[0].id as string;
  // 2 secciones: la 2ª permite que "Mover abajo" de la 1ª no esté disabled (reorder E2E).
  await pool.query(
    `INSERT INTO marketing_sections (page_id, block_type, config, sort_order)
     VALUES ($1, 'hero', $2, 0), ($1, 'cta_banner', $3, 1024)`,
    [pageId, JSON.stringify({ title: HERO_TITLE }), JSON.stringify({ title: `CTA ${SUFFIX}` })]
  );
}

function iframe(page: Page) {
  return page.frameLocator('iframe[title="Vista temporal de la página"]');
}

test.describe("Preview real — E2E tab Preview del editor", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("ADMIN → iframe con layout real, badge draft→published, viewports, abrir en pestaña, refresh ?v= y público intacto", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + sección + sesión)");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createDraftPage();
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto(`/admin/marketing/pages/${pageId}`);

      // (1) Tab Preview → iframe 1440 con el héroe del draft renderizado (AC4: layout real dentro del frame)
      await page.getByRole("tab", { name: "Preview" }).click();
      const frame = page.locator('iframe[title="Vista temporal de la página"]');
      await expect(frame).toBeVisible({ timeout: 10_000 });
      await expect(frame).toHaveAttribute("src", new RegExp(`^/preview/${pageId}\\?v=`));
      await expect(frame).toHaveAttribute("width", "1440");
      await expect(iframe(page).getByText(HERO_TITLE)).toBeVisible({ timeout: 10_000 });
      await expect(iframe(page).locator("header")).toBeVisible(); // header real del (public) layout

      // (2) Badge "Borrador" (draft) en la chrome del editor (fuera del iframe, D4).
      // exact:true — la copia inferior del visor también contiene "borrador" en minúscula.
      await expect(page.getByText("Borrador", { exact: true })).toBeVisible();

      // (3) Link "Abrir en pestaña" → /preview/{id} sin ?v, target _blank (AC3)
      const openTab = page.getByRole("link", { name: /Abrir en pestaña/ });
      await expect(openTab).toHaveAttribute("href", `/preview/${pageId}`);
      await expect(openTab).toHaveAttribute("target", "_blank");

      // (4) Viewport toggle: Móvil cambia el width del iframe 1440 → 390 (AC3)
      await page.getByRole("button", { name: "Móvil" }).click();
      await expect(frame).toHaveAttribute("width", "390");
      await page.getByRole("button", { name: "Escritorio" }).click();
      await expect(frame).toHaveAttribute("width", "1440");

      // (5) Reordenar → persist real → refresh ?v= del iframe y sin banner dirty (AC3/AC7)
      const srcBefore = await frame.getAttribute("src");
      await page.getByRole("tab", { name: "Editar" }).click();
      // .first(): el habilitado de la 1ª sección; el de la última está disabled
      // y hace que getByRole resuelva a 2 elementos (strict mode violation).
      await page.getByRole("button", { name: "Mover abajo" }).first().click(); // 0 → 1 (optimista + PUT)
      await expect(page.getByText("Orden guardado")).toBeVisible({ timeout: 10_000 });
      await page.getByRole("tab", { name: "Preview" }).click();
      await expect.poll(async () => frame.getAttribute("src"), { timeout: 10_000 }).not.toBe(srcBefore);
      await expect(page.getByText(/Tienes cambios sin guardar/)).toHaveCount(0);

      // (6) Publicar → badge "Borrador" desaparece (setPage localiza status, sin reload) (contract D4)
      await page.getByRole("button", { name: "Publicar" }).click();
      await expect(page.getByText("Página publicada")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("Borrador", { exact: true })).toHaveCount(0);

      // (7) Regresión: el público /{slug} sigue 200 con su hero (AC4)
      const publicRes = await page.request.get(`/${SLUG}`);
      expect(publicRes.status()).toBe(200);
      expect(await publicRes.text()).toContain(HERO_TITLE);
    } finally {
      await cleanupMarketing(`e2e-preview-${SUFFIX}`);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
