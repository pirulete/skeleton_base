/**
 * E2E — Registro de tenants admin (/admin/tenants, Fase Q).
 * (a) Sin sesión → /admin/tenants redirige a /login.
 * (b) Con sesión SUPER_ADMIN → heading, crear tenant en dialog, fila con badge
 *     "Activo", suspender (AlertDialog) → badge "Suspendido", reactivar.
 * (c) Con sesión ADMIN → redirige a /dashboard (sin platform.tenants.manage).
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo), DATABASE_URL y migración 0010 (la página ejecuta SQL real).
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
  tenantsTableReady,
} from "../api/admin/marketing/helpers";

const SUPER_EMAIL = `e2e-tenants-${Date.now()}@test.local`;
const ADMIN_EMAIL = `e2e-tenants-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
/** Prefijo hermético: la fila se borra en finally. */
const SLUG = `e2eten_${Date.now().toString(36)}`;

test.describe("Tenants — E2E /admin/tenants", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/tenants");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("Con sesión SUPER_ADMIN → crear, suspender y reactivar tenant", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: listTenants en la página)");
    test.skip(
      !(await tenantsTableReady()),
      "Migración 0010 sin apply (tabla tenants ausente) — ejecutar pnpm run db:migrate"
    );

    await createUser({ role: "SUPER_ADMIN", email: SUPER_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, SUPER_EMAIL, PASSWORD);
      await page.goto("/admin/tenants");
      await expect(page.getByRole("heading", { name: "Tenants" })).toBeVisible({
        timeout: 10_000,
      });

      // Crear vía dialog
      await page.getByRole("button", { name: "Registrar tenant" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").getByLabel("Slug").fill(SLUG);
      // "Registrar" exacto: el trigger del dialog también dice "Registrar tenant".
      await page.getByRole("button", { name: "Registrar", exact: true }).click();
      await expect(page.getByText(`Tenant ${SLUG} registrado`)).toBeVisible({ timeout: 10_000 });

      const row = page.getByRole("row").filter({ hasText: SLUG });
      await expect(row).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("Activo")).toBeVisible();

      // Suspender (AlertDialog de confirmación)
      await row.getByRole("button", { name: "Suspender" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Suspender", exact: true })
        .click();
      await expect(page.getByText(`Tenant ${SLUG} suspendido`)).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("Suspendido")).toBeVisible({ timeout: 10_000 });

      // Reactivar
      await row.getByRole("button", { name: "Reactivar" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Reactivar", exact: true })
        .click();
      await expect(page.getByText(`Tenant ${SLUG} reactivado`)).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("Activo")).toBeVisible({ timeout: 10_000 });
    } finally {
      await getPool()
        .query(`DELETE FROM tenants WHERE slug = $1`, [SLUG])
        .catch(() => undefined);
      await deleteUserByEmail(SUPER_EMAIL);
    }
  });

  test("Con sesión ADMIN → redirect a dashboard (capability diferencial)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL para crear sesión ADMIN (SQL real)");

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin/tenants");
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
