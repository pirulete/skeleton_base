/**
 * E2E — Reportes del back-office (/admin/reports).
 * (a) Sin sesión → redirect a /login.
 * (b) SUPER_ADMIN: heading "Reportes" + los 4 charts renderizan (cada card
 *     con un gráfico SVG o su empty state honesto) y el gráfico de usuarios
 *     siempre tiene datos (el propio createUser inserta una fila ACTIVE).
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

const ADMIN_EMAIL = `e2e-reports-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

/** testid de cada card de chart (fuente única con la page). */
const CHART_CARDS = [
  "activity",
  "categories",
  "top-actions",
  "users-status",
] as const;

test.describe("Admin reports — E2E /admin/reports", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/reports");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("SUPER_ADMIN → heading + los 4 charts renderizan", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + métricas)");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin");
      await acceptTermsIfRedirected(page, "/admin");

      // Navegación a reportes: link del nav si ya existe (lo agrega el
      // orquestador fuera de este cambio), si no, acceso directo.
      const navLink = page.getByRole("link", { name: "Reportes" });
      if ((await navLink.count()) > 0) {
        await navLink.first().click();
        await page.waitForURL(/\/admin\/reports/, { timeout: 10_000 });
      } else {
        await page.goto("/admin/reports");
      }

      await expect(
        page.getByRole("heading", { name: "Reportes", level: 1 })
      ).toBeVisible({ timeout: 10_000 });

      for (const id of CHART_CARDS) {
        const card = page.getByTestId(`report-card-${id}`);
        await expect(card).toBeVisible({ timeout: 10_000 });

        const charts = card.locator('[role="img"] svg');
        if ((await charts.count()) > 0) {
          // Con data: SVG visible + aria-label en el contenedor.
          await expect(charts.first()).toBeVisible();
          await expect(card.locator('[role="img"][aria-label]')).toBeVisible();
        } else {
          // Sin data: empty state honesto (role="status"), nunca un chart falso.
          await expect(card.getByRole("status")).toBeVisible();
        }
      }

      // El gráfico de usuarios siempre tiene data: createUser inserta una
      // fila ACTIVE en users.
      const usersCard = page.getByTestId("report-card-users-status");
      await expect(usersCard.locator('[role="img"] svg').first()).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });
});
