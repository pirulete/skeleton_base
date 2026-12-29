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
import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

/**
 * Robustez ante `seed:terms` vigente (Bug #2): el layout privado redirige
 * server-side a /terminos-y-condiciones si el claim está pendiente. Si el
 * redirect ocurre, acepta el modal (mismo patrón que terms-acceptance.spec)
 * para que el test corra siempre con o sin seed.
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
    // El accept puede devolver 400 VERSION_NOT_CURRENT si la versión vigente se
    // retiró (cleanup concurrente de terms-acceptance): recargar recalcula el
    // claim server-side (sin versión vigente → sin modal).
    await page.reload();
    await expect(modal).toHaveCount(0, { timeout: 10_000 });
  }
  await page.goto(target);
}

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
      await acceptTermsIfRedirected(page, "/admin/users");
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
      // El X del diálogo (aria-label "Cerrar" desde Fase 2.1) y el botón de texto
      // "Cerrar" comparten nombre accesible → se selecciona el X por su slot.
      await dialog.locator('[data-slot="dialog-close"]').click();

      // La fila aparece (SQL real refrescado por reload()).
      const row = page.getByRole("row").filter({ hasText: TARGET_EMAIL });
      await expect(row).toBeVisible({ timeout: 10_000 });

      // Cambiar rol USER→EDITOR vía Select de la fila. El primer PATCH
      // sensible de la sesión responde 403 STEP_UP_REQUIRED → modal de
      // re-auth (Fase N): verificar con el password del admin ⇒ el caller
      // reintenta el MISMO PATCH automáticamente.
      await row.getByRole("combobox").click();
      await page.getByRole("option", { name: "EDITOR" }).click();
      const stepUp = page.getByRole("dialog", { name: "Confirma tu identidad" });
      await expect(stepUp).toBeVisible({ timeout: 10_000 });
      // `getByLabel("Contraseña")` matchea input + botón "Mostrar contraseña"
      // (strict mode) → usar el textbox exacto del label (input #step-up-password).
      await stepUp.getByLabel("Contraseña", { exact: true }).fill(ADMIN_PASSWORD);
      await stepUp.getByRole("button", { name: "Verificar" }).click();
      await expect(page.getByText("Rol actualizado")).toBeVisible({ timeout: 10_000 });
      // Badge del rol (el Select también muestra "EDITOR" → apuntar al badge).
      await expect(row.locator("span[data-slot='badge']").filter({ hasText: "EDITOR" })).toBeVisible({ timeout: 10_000 });

      // Bloquear con AlertDialog → badge LOCKED. El step-up ya es fresco
      // (cookie con TTL 5 min) ⇒ sin segundo modal.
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
      await acceptTermsIfRedirected(page, "/admin/users");
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(adminEmail);
    }
  });
});
