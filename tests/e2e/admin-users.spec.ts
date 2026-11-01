/**
 * E2E — Back-office de usuarios (/admin/users, Fase M).
 * (a) Sin sesión → redirect a /login.
 * (b) SUPER_ADMIN: crear usuario (dialog + temporaryPassword 1 vez) →
 *     cambiar rol → badge actualizado → bloquear → badge LOCKED.
 * (c) USER/ADMIN → redirect a /dashboard (sin users.manage; el nav condicional
 *     D11 tampoco muestra los links).
 * Skips ambientales: servidor no disponible en BASE_URL, DATABASE_URL.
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

const ADMIN_EMAIL = `e2e-users-admin-${Date.now()}@test.local`;
const TARGET_EMAIL = `e2e-users-target-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const TARGET_FIRST = "Target";
const TARGET_LAST = `E2E ${Date.now()}`;

test.describe("Admin users — E2E /admin/users", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/users");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("Con sesión SUPER_ADMIN → crear, cambiar rol y bloquear", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + API)");

    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/users");
      await expect(page.getByRole("heading", { name: "Usuarios" })).toBeVisible({ timeout: 10_000 });

      // Crear usuario vía dialog.
      await page.getByRole("button", { name: "Crear usuario" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("Email").fill(TARGET_EMAIL);
      await dialog.getByLabel("Nombre").fill(TARGET_FIRST);
      await dialog.getByLabel("Apellido").fill(TARGET_LAST);
      await dialog.getByRole("button", { name: "Crear usuario" }).click();

      // El temporaryPassword se muestra UNA vez con aviso.
      await expect(dialog.getByText("no volverá a mostrarse")).toBeVisible({ timeout: 10_000 });
      const tempInput = dialog.getByLabel("Contraseña temporal");
      await expect(tempInput).toBeVisible();
      const temporaryPassword = await tempInput.inputValue();
      expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
      await dialog.getByRole("button", { name: "Cerrar" }).click();

      // La fila aparece (SQL real refrescado por reload()).
      const row = page.getByRole("row").filter({ hasText: TARGET_EMAIL });
      await expect(row).toBeVisible({ timeout: 10_000 });

      // Cambiar rol USER→EDITOR vía Select de la fila.
      await row.getByRole("combobox").click();
      await page.getByRole("option", { name: "EDITOR" }).click();
      await expect(page.getByText("Rol actualizado")).toBeVisible({ timeout: 10_000 });
      // Badge del rol (el Select también muestra "EDITOR" → apuntar al badge).
      await expect(row.locator("span[data-slot='badge']").filter({ hasText: "EDITOR" })).toBeVisible({ timeout: 10_000 });

      // Bloquear con AlertDialog → badge LOCKED.
      await row.getByRole("button", { name: "Bloquear" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Bloquear" }).click();
      await expect(page.getByText("Usuario bloqueado")).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("LOCKED")).toBeVisible({ timeout: 10_000 });

      // Verificación SQL real del lock (la UI pudo re-renderizar con cache).
      const { rows } = await getPool().query(`SELECT status, role FROM users WHERE email = $1`, [
        TARGET_EMAIL.toLowerCase(),
      ]);
      expect(rows[0].status).toBe("LOCKED");
      expect(rows[0].role).toBe("EDITOR");
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL);
      await deleteUserByEmail(TARGET_EMAIL).catch(() => undefined);
    }
  });

  test("Con sesión ADMIN → redirect a /dashboard (sin users.manage)", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL para crear sesión ADMIN (SQL real)");

    const adminEmail = `e2e-users-adminrole-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email: adminEmail, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, adminEmail, ADMIN_PASSWORD);
      await page.goto("/admin/users");
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(adminEmail);
    }
  });
});
