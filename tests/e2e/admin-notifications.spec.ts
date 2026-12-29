/**
 * E2E — Back-office de notificaciones (fix Fase 2.7).
 * (a) Nav condicional "Notificaciones" → página con form + listado.
 * (b) Flujo feliz navegable: enviar broadcast a uno mismo → aparece en la
 *     lista → eliminarlo con confirmación.
 * Skips ambientales: servidor no disponible, DATABASE_URL.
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

const PASSWORD = "TestPass123!";
const HAS_DB = Boolean(process.env.DATABASE_URL);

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

test.describe("Admin notificaciones — E2E", () => {
  test.beforeEach(async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real: sesión + envío)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("nav → /admin/notifications renderiza form y listado", async ({ page }) => {
    const email = `e2e-notif-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/admin");
      await acceptTermsIfRedirected(page, "/admin");

      // Link condicional visible para ADMIN (notifications.manage).
      await page.getByRole("link", { name: "Notificaciones" }).click();
      await page.waitForURL(/\/admin\/notifications/, { timeout: 10_000 });

      // exact: "Notificaciones recientes" (h2) también matchea por subcadena.
      await expect(page.getByRole("heading", { name: "Notificaciones", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Enviar notificación" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Notificaciones recientes" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Enviar notificación" })).toBeVisible();
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("broadcast a uno mismo → aparece en la lista → eliminar con confirmación", async ({ page }) => {
    const email = `e2e-notif-send-${Date.now()}@test.local`;
    const title = `E2E Broadcast ${Date.now()}`;
    await createUser({ role: "ADMIN", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/admin/notifications");
      await acceptTermsIfRedirected(page, "/admin/notifications");

      // Modo targets + email propio
      await page.getByRole("button", { name: "Emails o ids (inbox + push)" }).click();
      await page.getByLabel("Título").fill(title);
      await page.getByLabel("Mensaje").fill("Mensaje de prueba E2E");
      await page.getByLabel(/Destinatarios \(separados/).fill(email);
      await page.getByRole("button", { name: "Enviar notificación" }).click();

      await expect(page.getByText("1 notificación(es) creada(s)")).toBeVisible({
        timeout: 15_000,
      });

      // Aparece en el listado
      await page.getByRole("button", { name: "Actualizar" }).click();
      const item = page.locator("li").filter({ hasText: title });
      await expect(item).toBeVisible({ timeout: 10_000 });

      // Retracto con confirmación
      await item.getByRole("button", { name: "Eliminar notificación" }).click();
      // Radix AlertDialog = role "alertdialog" (no "dialog").
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Eliminar" }).click();
      await expect(page.getByText("Notificación eliminada")).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("li").filter({ hasText: title })).toHaveCount(0, {
        timeout: 10_000,
      });

      // SQL real: la fila ya no existe
      const { rows } = await getPool().query(
        `SELECT id FROM notifications WHERE title = $1`,
        [title]
      );
      expect(rows).toHaveLength(0);
    } finally {
      await getPool()
        .query(`DELETE FROM notifications WHERE title = $1`, [title])
        .catch(() => undefined);
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});
