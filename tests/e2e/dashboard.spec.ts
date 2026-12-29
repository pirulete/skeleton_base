/**
 * E2E — Dashboard del área privada (/dashboard): reemplazo del placeholder.
 * (a) Sin sesión → redirect a /login.
 * (b) USER → /dashboard ya NO es el placeholder ("Área privada del usuario
 *     autenticado.") y sí muestra cards reales (cuenta, notificaciones,
 *     términos, acceso rápido + últimos eventos).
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

/** Robustez ante seed:terms vigente (mismo patrón que admin-dashboard.spec). */
async function acceptTermsIfRedirected(page: Page, target: string) {
  if (!page.url().includes("/terminos-y-condiciones")) return;
  const modal = page.getByRole("dialog", { name: "Acepta los Términos y Condiciones" });
  await expect(modal).toBeVisible({ timeout: 10_000 });
  await modal.getByRole("checkbox").check();
  await modal.getByRole("button", { name: "Aceptar y continuar" }).click();
  await expect(modal).toBeHidden({ timeout: 10_000 });
  await page.goto(target);
}

const USER_EMAIL = `e2e-dashboard-home-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Dashboard área privada — E2E /dashboard", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("USER → cards reales (el placeholder desapareció)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión + métricas)");

    await createUser({ role: "USER", email: USER_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, USER_EMAIL, PASSWORD);
      await page.goto("/dashboard");
      await acceptTermsIfRedirected(page, "/dashboard");

      // El heading sigue siendo "Dashboard"…
      await expect(
        page.getByRole("heading", { name: "Dashboard", level: 1 })
      ).toBeVisible({ timeout: 10_000 });

      // …pero el copy del placeholder ya no existe en la página.
      await expect(page.getByText("Área privada del usuario autenticado.")).toHaveCount(0);

      // Cards reales dentro del <main> (el header vive fuera).
      const main = page.getByRole("main");
      await expect(main.getByText("Estado de cuenta")).toBeVisible();
      await expect(main.getByText("Notificaciones sin leer")).toBeVisible();
      await expect(main.getByText("Términos y condiciones")).toBeVisible();
      await expect(main.getByText("Acceso rápido")).toBeVisible();
      await expect(main.getByText("Tus últimos eventos")).toBeVisible();

      // Acceso rápido navegable: Configuración → /settings.
      await main.getByRole("link", { name: "Configuración" }).click();
      await page.waitForURL(/\/settings/, { timeout: 10_000 });
      await expect(page.getByRole("heading", { name: "Configuración" })).toBeVisible();
    } finally {
      await deleteUserByEmail(USER_EMAIL).catch(() => undefined);
    }
  });
});
