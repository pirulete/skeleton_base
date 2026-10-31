/**
 * E2E — Borradores versionados del CMS (Fase J): banner "Publicar/Descartar"
 * en el editor, flujo editar→publicar→visible y editar→descartar→live intacto,
 * con AlertDialog de confirmación en el descarte.
 * Skips ambientales documentados: servidor no disponible en BASE_URL,
 * DATABASE_URL (página + sección + sesión con SQL real) y migración 0008
 * sin apply (los flujos con borrador requieren marketing_section_drafts).
 * @group e2e
 */
import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  cleanupMarketing,
  createUser,
  deleteUserByEmail,
  draftsTableReady,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

// Suffix con aleatorio: repeats/workers paralelos pueden cargar el módulo en el mismo ms → colisión de slug/email (mismo aislamiento que los slugs por test).
const SUFFIX = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ADMIN_EMAIL = `e2e-drafts-${SUFFIX}@test.local`;
const PASSWORD = "TestPass123!";
const SLUG_PUBLISH = `e2e-drafts-${SUFFIX}-publish`; // slug único por test → tag de caché pages:<slug> hermético (B1)
const SLUG_DISCARD = `e2e-drafts-${SUFFIX}-discard`;
const PAGE_TITLE = `Página drafts E2E ${SUFFIX}`;
const HERO_V1 = `Hero drafts v1 ${SUFFIX}`;
const HERO_V2 = `Hero drafts v2 ${SUFFIX}`;
const CTA_TITLE = `CTA drafts ${SUFFIX}`;

let pageId: string;

/** Página PUBLISHED con 2 secciones (via SQL directo, patrón admin-preview). */
async function createPublishedPage(slug: string) {
  const pool = getPool();
  const { rows } = await pool.query(
    `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'published') RETURNING id`,
    [slug, PAGE_TITLE]
  );
  pageId = rows[0].id as string;
  await pool.query(
    `INSERT INTO marketing_sections (page_id, block_type, config, sort_order)
     VALUES ($1, 'hero', $2, 0), ($1, 'cta_banner', $3, 1024)`,
    [pageId, JSON.stringify({ title: HERO_V1 }), JSON.stringify({ title: CTA_TITLE })]
  );
}

function iframe(page: Page) {
  return page.frameLocator('iframe[title="Vista temporal de la página"]');
}

/** Edita el título del héroe vía el SectionEditorDialog (persiste vía PATCH draft-aware). */
async function editHeroTitle(page: Page, title: string) {
  await page.getByRole("button", { name: "Editar sección" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("input").first().fill(title);
  await dialog.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Sección actualizada")).toBeVisible({ timeout: 10_000 });
}

test.describe("Borradores CMS — E2E publish/discard", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("editar → banner borrador → preview ≠ live → publicar → visible en el público", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + secciones + sesión)");
    test.skip(!(await draftsTableReady()), "Migración 0008 sin apply (tabla marketing_section_drafts ausente) — ejecutar pnpm run db:migrate");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createPublishedPage(SLUG_PUBLISH);
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto(`/admin/marketing/pages/${pageId}`);

      // (1) Editar héroe → auto-init + escritura en draft → banner "borrador sin publicar"
      await editHeroTitle(page, HERO_V2);
      await expect(page.getByText("Tienes un borrador sin publicar")).toBeVisible();

      // (2) Preview (iframe /preview/{id}) muestra el BORRADOR (v2), no el live (v1)
      await page.getByRole("tab", { name: "Preview" }).click();
      await expect(iframe(page).getByText(HERO_V2)).toBeVisible({ timeout: 10_000 });

      // (3) El público /{slug} sigue con la versión live v1 (caché sin mutar)
      const publicBefore = await page.request.get(`/${SLUG_PUBLISH}`);
      expect(publicBefore.status()).toBe(200);
      expect(await publicBefore.text()).toContain(HERO_V1);

      // (4) Publicar borrador → banner desaparece
      await page.getByRole("tab", { name: "Editar" }).click();
      await page.getByRole("button", { name: "Publicar borrador" }).click();
      await expect(page.getByText("Borrador publicado")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("Tienes un borrador sin publicar")).toHaveCount(0);

      // (5) El público /{slug} ahora refleja v2 (revalidación post-commit del promote)
      await expect
        .poll(async () => (await page.request.get(`/${SLUG_PUBLISH}`)).text(), { timeout: 15_000 })
        .toContain(HERO_V2);
    } finally {
      await cleanupMarketing(`e2e-drafts-${SUFFIX}`);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });

  test("editar → descartar con AlertDialog → live intacto (el público nunca vio el borrador)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + secciones + sesión)");
    test.skip(!(await draftsTableReady()), "Migración 0008 sin apply (tabla marketing_section_drafts ausente) — ejecutar pnpm run db:migrate");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createPublishedPage(SLUG_DISCARD);
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto(`/admin/marketing/pages/${pageId}`);

      // (1) Editar héroe → banner borrador
      await editHeroTitle(page, HERO_V2);
      await expect(page.getByText("Tienes un borrador sin publicar")).toBeVisible();

      // (2) Descartar → AlertDialog de confirmación → "Descartar borrador"
      await page.getByRole("button", { name: "Descartar", exact: true }).click();
      await expect(page.getByText("¿Descartar el borrador?")).toBeVisible();
      await page.getByRole("button", { name: "Descartar borrador" }).click();
      await expect(page.getByText("Borrador descartado")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("Tienes un borrador sin publicar")).toHaveCount(0);

      // (3) El público /{slug} sigue intacto con v1
      const publicRes = await page.request.get(`/${SLUG_DISCARD}`);
      expect(publicRes.status()).toBe(200);
      expect(await publicRes.text()).toContain(HERO_V1);

      // (4) El preview (refrescado por router.refresh) vuelve a mostrar el live v1
      await page.getByRole("tab", { name: "Preview" }).click();
      await expect(iframe(page).getByText(HERO_V1)).toBeVisible({ timeout: 10_000 });
      await expect(iframe(page).getByText(HERO_V2)).toHaveCount(0);
    } finally {
      await cleanupMarketing(`e2e-drafts-${SUFFIX}`);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
