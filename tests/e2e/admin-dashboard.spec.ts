/**
 * E2E — Dashboard del back-office (/admin, Fase O E7).
 * (a) Sin sesión → redirect a /login.
 * (b) SUPER_ADMIN: cards "Usuarios"/"Sesiones activas"/"Términos" visibles
 *     + click en "Gestionar usuarios" navega a /admin/users.
 * (c) USER → redirect a /dashboard (sin admin.access).
 * Skips ambientales: servidor no disponible en BASE_URL, DATABASE_URL.
 * @group e2e
 */
import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

/** Robustez ante seed:terms vigente (mismo patrón que admin-users.spec). */
async function acceptTermsIfRedirected(page: Page, target: string) {
  if (!page.url().includes("/terminos-y-condiciones")) return;
  const modal = page.getByRole("dialog", { name: "Acepta los Términos y Condiciones" });
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "Aceptar y continuar" }).click();
  await expect(modal).toBeHidden({ timeout: 10_000 });
  await page.goto(target);
}

const ADMIN_EMAIL = `e2e-dashboard-admin-${Date.now()}@test.local`;
const USER_EMAIL = `e2e-dashboard-user-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Admin dashboard — E2E /admin", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("Con sesión SUPER_ADMIN → cards visibles + click navega a /admin/users", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + métricas)");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin");
      await acceptTermsIfRedirected(page, "/admin");
      await expect(page.getByRole("heading", { name: "Administración" })).toBeVisible({
        timeout: 10_000,
      });

      // Cards de métricas — scope al <main> del dashboard: el header (nav) y el
      // link "Gestionar usuarios →" también contienen esos literals (strict mode).
      const main = page.getByRole("main");
      await expect(main.getByText("Usuarios", { exact: true })).toBeVisible({
        timeout: 10_000,
      });
      await expect(main.getByText("Sesiones activas")).toBeVisible();
      await expect(main.getByText("Términos", { exact: true })).toBeVisible();

      // Click navega a /admin/users (flujo real navegable).
      await page.getByRole("link", { name: "Gestionar usuarios" }).click();
      await page.waitForURL(/\/admin\/users/, { timeout: 10_000 });
      await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("mobile 390px: el nav del back-office no desborda el viewport (Fase 2.8)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión SUPER_ADMIN)");

    const MOBILE_ADMIN = `e2e-admin-mobile-${Date.now()}@test.local`;
    await page.setViewportSize({ width: 390, height: 844 });
    await createUser({ role: "SUPER_ADMIN", email: MOBILE_ADMIN, password: PASSWORD });
    try {
      await signIn(page.request, MOBILE_ADMIN, PASSWORD);
      await page.goto("/admin");
      await acceptTermsIfRedirected(page, "/admin");

      // Sin scroll horizontal: el documento no excede el viewport.
      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(widths.scrollWidth).toBeLessThanOrEqual(widths.innerWidth);

      // Los links del nav quedan visibles (envueltos en varias filas).
      const nav = page.getByRole("navigation", { name: "Back-office" });
      await expect(nav.getByRole("link").first()).toBeVisible();
      // Scope al nav: el dashboard también tiene un link "Abrir visor de auditoría →".
      await expect(nav.getByRole("link", { name: "Auditoría", exact: true })).toBeVisible();
    } finally {
      await deleteUserByEmail(MOBILE_ADMIN).catch(() => undefined);
    }
  });

  test("Con sesión USER → redirect a /dashboard (sin admin.access)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL para crear sesión USER (SQL real)");

    await createUser({ role: "USER", email: USER_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, USER_EMAIL, PASSWORD);
      await page.goto("/admin");
      await acceptTermsIfRedirected(page, "/admin");
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(USER_EMAIL).catch(() => undefined);
    }
  });
});
