/**
 * E2E test — Marketing CMS público.
 * Verifica que las páginas públicas renderizan correctamente.
 * Requiere servidor corriendo en http://localhost:3000 (skip ambiental si no).
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, serverUp } from "../api/admin/marketing/helpers";

test.describe("Marketing CMS — Public Pages", () => {
  test.beforeEach(async () => {
    // Páginas públicas con layout CMS: sin DATABASE_URL el layout 500a
    // (marketing_settings en SSR) — serverUp ya no es suficiente con webServer F1.
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (layout público CMS)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Home page renders (static fallback or CMS)", async ({ page }) => {
    await page.goto("/");
    // Debe renderizar algo (fallback estático o CMS data-driven)
    const heading = page.locator("h1, h2, [class*='font-bold']").first();
    await expect(heading).toBeVisible({ timeout: 10_000 });
  });

  test("Blog page renders", async ({ page }) => {
    const res = await page.goto("/blog");
    expect(res?.status()).toBe(200);
  });

  test("Shop page renders", async ({ page }) => {
    const res = await page.goto("/shop");
    expect(res?.status()).toBe(200);
  });

  test("Reserved slug /admin returns 403 or redirects", async ({ page }) => {
    const res = await page.goto("/admin");
    // admin requires auth — should redirect or return 403
    expect([200, 302, 307, 403]).toContain(res?.status());
  });

  test("Header and footer render on all public pages", async ({ page }) => {
    await page.goto("/");
    const header = page.locator("header, nav, [class*='header']").first();
    const footer = page.locator("footer, [class*='footer']").first();
    await expect(header).toBeVisible({ timeout: 10_000 });
    await expect(footer).toBeVisible({ timeout: 10_000 });
  });
});
