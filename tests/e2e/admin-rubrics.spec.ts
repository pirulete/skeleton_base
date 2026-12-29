/**
 * E2E — Flujo completo rúbricas → evaluaciones (AC4, R3.3).
 * (a) Sin sesión → /admin/rubrics redirige a /login.
 * (b) ADMIN → crear rúbrica completa (2 criterios × 4 descriptors) → activar →
 *     crear evaluación → puntuar los 2 criterios → guardar → publicar v1 →
 *     serie con tendencia → descargar el PDF y verificar `%PDF`.
 * Skips ambientales documentados: servidor no disponible en BASE_URL ·
 * sin DATABASE_URL · migración 0012 sin apply (preflight information_schema).
 * @group e2e
 */
import * as fs from "fs";
import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

const ADMIN_EMAIL = `e2e-rubrics-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();
const RUBRIC_TITLE = `E2E Rubric ${SUFFIX}`;
const CRITERIA = ["Participación", "Técnica"];
const LEVELS = ["Excelente", "Bueno", "Aceptable", "En desarrollo"];

/**
 * Robustez ante `seed:terms` vigente: el layout privado redirige server-side
 * a /terminos-y-condiciones. Mismo patrón que admin-users.spec.
 */
async function acceptTermsIfRedirected(page: Page, target: string) {
  if (!page.url().includes("/terminos-y-condiciones")) return;
  const modal = page.getByRole("dialog", { name: "Acepta los Términos y Condiciones" });
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "Aceptar y continuar" }).click();
  try {
    await expect(modal).toBeHidden({ timeout: 3_000 });
  } catch {
    await page.reload();
    await expect(modal).toHaveCount(0, { timeout: 10_000 });
  }
  await page.goto(target);
}

/** Tablas de la migración 0012 (sin apply → la página 500 → skip). */
async function rubricTablesReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT table_name FROM information_schema.columns
       WHERE (table_name = 'rubrics' AND column_name = 'title')
          OR (table_name = 'evaluations' AND column_name = 'subject_id')`
    );
    return rows.length === 2;
  } catch {
    return false;
  }
}

async function fillRubricForm(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("#rubric-title").fill(RUBRIC_TITLE);

  // Criterio 1 (4 descriptors, escala fija)
  await dialog.locator("#criterion-0").fill(CRITERIA[0]);
  for (let slot = 0; slot < LEVELS.length; slot++) {
    await dialog.locator(`#descriptor-0-${slot}`).fill(`${CRITERIA[0]} · ${LEVELS[slot]}`);
  }

  // Criterio 2
  await dialog.getByRole("button", { name: "Agregar criterio" }).click();
  await dialog.locator("#criterion-1").fill(CRITERIA[1]);
  for (let slot = 0; slot < LEVELS.length; slot++) {
    await dialog.locator(`#descriptor-1-${slot}`).fill(`${CRITERIA[1]} · ${LEVELS[slot]}`);
  }

  await dialog.getByRole("button", { name: "Crear rúbrica" }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });
}

test.describe("Rúbricas y evaluaciones — E2E flujo completo", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/rubrics");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("crear rúbrica → activar → evaluación → scores → publicar v1 → PDF", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: páginas + API)");
    test.skip(
      !(await rubricTablesReady()),
      "Migración 0012 sin apply (rubrics/evaluations ausentes) — ejecutar pnpm run db:migrate"
    );

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);

      // (1) Crear rúbrica completa
      await page.goto("/admin/rubrics");
      await acceptTermsIfRedirected(page, "/admin/rubrics");
      await expect(page.getByRole("heading", { name: "Rúbricas" })).toBeVisible({ timeout: 10_000 });
      await page.getByRole("button", { name: "Nueva rúbrica" }).click();
      await fillRubricForm(page);

      const row = page.getByRole("row").filter({ hasText: RUBRIC_TITLE });
      await expect(row).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("Borrador")).toBeVisible();

      // (2) Activar
      await row.getByRole("button", { name: `Activar ${RUBRIC_TITLE}` }).click();
      await expect(row.getByText("Activa")).toBeVisible({ timeout: 10_000 });

      // (3) Crear evaluación (sujeto = el propio ADMIN ACTIVE)
      await page.goto("/admin/evaluations");
      await acceptTermsIfRedirected(page, "/admin/evaluations");
      await expect(page.getByRole("heading", { name: "Evaluaciones" })).toBeVisible({ timeout: 10_000 });
      await page.getByRole("button", { name: "Nueva evaluación" }).click();
      const createDialog = page.getByRole("dialog");
      await expect(createDialog).toBeVisible();
      await page.getByRole("combobox", { name: "Sujeto" }).click();
      await page.getByRole("option", { name: ADMIN_EMAIL }).click();
      await page.getByRole("combobox", { name: "Rúbrica" }).click();
      await page.getByRole("option", { name: RUBRIC_TITLE }).click();
      await createDialog.getByRole("button", { name: "Crear evaluación" }).click();
      await expect(page).toHaveURL(/\/admin\/evaluations\?e=/, { timeout: 10_000 });

      // (4) Puntuar los 2 criterios (nivel Excelente = 4) en vivo
      for (const criterion of CRITERIA) {
        await page.getByRole("combobox", { name: `Nivel de ${criterion}` }).click();
        await page.getByRole("option", { name: "Excelente (4)" }).click();
      }
      await expect(page.getByText("8/8 puntos")).toBeVisible({ timeout: 10_000 });

      await page.getByRole("button", { name: "Guardar borrador" }).click();
      await expect(page.getByText("Borrador guardado")).toBeVisible({ timeout: 10_000 });

      // (5) Publicar → v1
      await page.getByRole("button", { name: "Publicar", exact: true }).click();
      await expect(page.getByText("Publicada como v1")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("Publicada v1")).toBeVisible({ timeout: 10_000 });

      // (6) Serie + tendencia
      await expect(page.getByText("Historial y tendencia")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText("v1", { exact: true })).toBeVisible();

      // (7) PDF: descarga real con body %PDF (AC4)
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 30_000 }),
        page.getByRole("link", { name: "PDF" }).click(),
      ]);
      const filePath = await download.path();
      expect(fs.readFileSync(filePath).subarray(0, 4).toString("utf8")).toBe("%PDF");
    } finally {
      // Hermético: borra evaluaciones + rúbricas del admin + usuarios.
      const pool = getPool();
      await pool
        .query(
          `DELETE FROM evaluations WHERE rubric_id IN (
             SELECT id FROM rubrics WHERE owner_id = (SELECT id FROM users WHERE email = $1)
           )`,
          [ADMIN_EMAIL]
        )
        .catch(() => undefined);
      await pool
        .query(`DELETE FROM rubrics WHERE owner_id = (SELECT id FROM users WHERE email = $1)`, [
          ADMIN_EMAIL,
        ])
        .catch(() => undefined);
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("diálogo Nueva rúbrica: X anclado, aria-label y cierre real (Fase 2.1)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión + página)");
    test.skip(
      !(await rubricTablesReady()),
      "Migración 0012 sin apply (rubrics ausente) — ejecutar pnpm run db:migrate"
    );

    const DIALOG_EMAIL = `e2e-dialog-x-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email: DIALOG_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, DIALOG_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/rubrics");
      await acceptTermsIfRedirected(page, "/admin/rubrics");
      await page.getByRole("button", { name: "Nueva rúbrica" }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible({ timeout: 10_000 });

      // X con aria-label localizado (i18n, no sr-only "Close")…
      const close = dialog.locator('[data-slot="dialog-close"]');
      await expect(close).toBeVisible();
      await expect(close).toHaveAttribute("aria-label", "Cerrar");

      // …y target de toque ≥32×32px (p-2 sobre icono de 16px). Se espera a
      // que la animación zoom-in-95 del dialog termine: midiendo a media
      // escala salía 31.05px.
      await page.waitForTimeout(500);
      const box = await close.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(32);
      expect(box!.height).toBeGreaterThanOrEqual(32);

      // Anclado: el X es hijo directo del content (fuera del scroller interno).
      const parentSlot = await close.evaluate(
        (el) => el.parentElement?.getAttribute("data-slot") ?? null
      );
      expect(parentSlot).toBe("dialog-content");

      // Cierre real en navegador.
      await close.click();
      await expect(dialog).toBeHidden({ timeout: 5_000 });
    } finally {
      await deleteUserByEmail(DIALOG_EMAIL).catch(() => undefined);
    }
  });
});
