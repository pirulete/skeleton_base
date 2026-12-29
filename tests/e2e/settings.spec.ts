/**
 * E2E — Área de cuenta `/settings` (fix Fase 2.5).
 * (a) Header "Configuración" → /settings renderiza foto + cuenta (SQL real).
 * (b) Upload de avatar end-to-end (canvas → /api/user/avatar → imagen visible)
 *     — requiere BLOB_READ_WRITE_TOKEN, skipea sin storage.
 * Skips ambientales: servidor no disponible, DATABASE_URL.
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

const PASSWORD = "TestPass123!";
const HAS_DB = Boolean(process.env.DATABASE_URL);
const HAS_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

/** PNG de 1×1 válido (base64). */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

async function acceptTermsIfRedirected(page: import("@playwright/test").Page, target: string) {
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

test.describe("Settings — E2E /settings", () => {
  test.beforeEach(async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real: sesión + perfil)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("header → Configuración → /settings renderiza foto y cuenta", async ({ page }) => {
    const email = `e2e-settings-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/dashboard");
      await acceptTermsIfRedirected(page, "/dashboard");

      await page.getByRole("link", { name: "Configuración" }).click();
      await page.waitForURL(/\/settings/, { timeout: 10_000 });

      await expect(page.getByRole("heading", { name: "Configuración" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Foto de perfil" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Cuenta" })).toBeVisible();
      // Sin foto → fallback de iniciales visible.
      await expect(page.getByTestId("user-avatar-fallback")).toBeVisible();
      // El email inmutable se muestra.
      await expect(page.getByText(email)).toBeVisible();
      // Link a cambio de contraseña.
      await expect(page.getByRole("link", { name: "Cambiar contraseña" })).toBeVisible();
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("upload de avatar end-to-end (canvas → API → imagen visible)", async ({ page }) => {
    test.skip(!HAS_BLOB, "Requiere BLOB_READ_WRITE_TOKEN (upload real a Vercel Blob)");

    const email = `e2e-avatar-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/settings");
      await acceptTermsIfRedirected(page, "/settings");

      await page.getByTestId("avatar-input").setInputFiles({
        name: "foto.png",
        mimeType: "image/png",
        buffer: PNG_1PX,
      });

      // Toast de éxito + la imagen reemplaza al fallback.
      await expect(page.getByText("Foto de perfil actualizada")).toBeVisible({ timeout: 15_000 });
      const avatar = page.getByTestId("user-avatar");
      await expect(avatar).toBeVisible({ timeout: 10_000 });

      // SQL real: avatarUrl persistido.
      const { rows } = await getPool().query(
        `SELECT avatar_url FROM users WHERE email = $1`,
        [email.toLowerCase()]
      );
      expect(rows[0].avatar_url).toMatch(/^https?:\/\//);
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("tema (Fase 4): Oscuro → html.dark, Claro → sin clase", async ({ page }) => {
    const email = `e2e-theme-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/settings");
      await acceptTermsIfRedirected(page, "/settings");

      // defaultTheme="system" con colorScheme light (default de Playwright)
      await expect(page.locator("html")).not.toHaveClass(/dark/);

      await page.getByTestId("theme-dark").click();
      await expect(page.locator("html")).toHaveClass(/dark/);

      await page.getByTestId("theme-light").click();
      await expect(page.locator("html")).not.toHaveClass(/dark/);

      // Persistencia: recargar mantiene la elección (localStorage del browser).
      await page.reload();
      await expect(page.locator("html")).not.toHaveClass(/dark/);
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("editar perfil: nombre y apellidos → guardar → persiste en DB", async ({ page }) => {
    const email = `e2e-profile-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    try {
      await signIn(page.request, email, PASSWORD);
      await page.goto("/settings");
      await acceptTermsIfRedirected(page, "/settings");

      // Form de perfil (punto 2 de la hoja de ruta) — consume PUT /api/user/profile.
      await page.getByLabel("Nombre", { exact: true }).fill("Perfil");
      await page.getByLabel("Apellidos").fill("Editado");
      await page.getByRole("button", { name: "Guardar cambios" }).click();

      await expect(page.getByText("Perfil actualizado")).toBeVisible({ timeout: 10_000 });

      // SQL real: persistió.
      const { rows } = await getPool().query(
        `SELECT first_name, last_name FROM users WHERE email = $1`,
        [email.toLowerCase()]
      );
      expect(rows[0].first_name).toBe("Perfil");
      expect(rows[0].last_name).toBe("Editado");

      // La página refrescada muestra los nuevos valores (router.refresh).
      await page.reload();
      await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Perfil");
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});
