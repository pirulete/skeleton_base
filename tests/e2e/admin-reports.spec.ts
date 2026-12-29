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

  test("filtros: preset cambia la URL con el rango (Fase 4)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión)");
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin/reports");
      await acceptTermsIfRedirected(page, "/admin/reports");

      await expect(page.getByRole("heading", { name: "Reportes", level: 1 })).toBeVisible({
        timeout: 10_000,
      });

      // Preset como link GET (sin JS): la URL queda con from/to.
      await page.getByRole("link", { name: "Últimos 30 días" }).click();
      await page.waitForURL(/\/admin\/reports\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/, {
        timeout: 10_000,
      });
      // Y el form de rango refleja los valores (server-rendered).
      await expect(page.locator("#report-from")).not.toHaveValue("");

      // Limpiar → vuelve a la URL sin query.
      await page.getByRole("link", { name: "Limpiar" }).click();
      await page.waitForURL((u) => u.pathname === "/admin/reports" && !u.search, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("filtros: fecha malformada → aviso honesto + la página sigue renderizando (Fase 4)", async ({
    page,
  }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión)");
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin/reports?from=no-fecha&to=2026-13-99");
      await acceptTermsIfRedirected(page, "/admin/reports?from=no-fecha");

      await expect(page.getByRole("heading", { name: "Reportes", level: 1 })).toBeVisible({
        timeout: 10_000,
      });
      // Nunca un 500: aviso visible + default de30 días aplicado.
      // (getByText: getByRole("alert") chocaría con el route-announcer de Next.)
      await expect(page.getByText(/Rango de fechas inválido/)).toBeVisible();
      await expect(page.getByText(/ventana de 30 días/)).toBeVisible();
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("drill-down: detalle por URL abre el diálogo y cerrar limpia la query (Fase 4)", async ({
    page,
  }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión)");
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      // detail=status:ACTIVE — createUser garantiza filas (el propio test crea una ACTIVE).
      await page.goto("/admin/reports?detail=status:ACTIVE");
      await acceptTermsIfRedirected(page, "/admin/reports?detail=status:ACTIVE");

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog.getByText("Usuarios: ACTIVE")).toBeVisible();
      await expect(dialog.locator("tbody tr").first()).toBeVisible();

      // Cerrar → se limpia SOLO el detail (el resto de la query se conservaría).
      await dialog.locator('[data-slot="dialog-close"]').click();
      await expect(dialog).toBeHidden({ timeout: 5_000 });
      await page.waitForURL((u) => !u.searchParams.has("detail"), { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("drill-down: kind inválido → sin diálogo y sin 500 (Fase 4)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión)");
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      const res = await page.goto("/admin/reports?detail=hack%3Aanything");
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: "Reportes", level: 1 })).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("drill-down: clic en una barra navega al detalle (Fase 4)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: sesión)");
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, PASSWORD);
      await page.goto("/admin/reports");
      await acceptTermsIfRedirected(page, "/admin/reports");
      await expect(page.getByRole("heading", { name: "Reportes", level: 1 })).toBeVisible({
        timeout: 10_000,
      });

      // La card de usuarios siempre tiene data (createUser inserta una ACTIVE).
      const usersCard = page.getByTestId("report-card-users-status");
      await expect(usersCard.locator("svg").first()).toBeVisible({ timeout: 10_000 });

      // Clic en la barra → el chart navega a ?detail=status:<valor>.
      await usersCard.locator(".recharts-rectangle").first().click({ timeout: 10_000 });
      // El ":" del valor viaja codificado como %3A en la querystring.
      await page.waitForURL(/\/admin\/reports\?detail=status(%3A|:)/, { timeout: 10_000 });

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog.getByText(/Usuarios: /)).toBeVisible();
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });
});
