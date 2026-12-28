/**
 * E2E — Cambio de password (Fase M, flujo forzado D1/D2/D3).
 * Usuario TEMPORARY + emailVerifiedAt (claim mustChange activo) → login vía
 * UI → funnel a /change-password → cambia la contraseña → ACTIVE → /dashboard.
 * Skips ambientales: servidor no disponible en BASE_URL, DATABASE_URL.
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import {
  BASE_URL,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../api/admin/marketing/helpers";

const TEMP_EMAIL = `e2e-cp-temp-${Date.now()}@test.local`;
const TEMP_PASSWORD = "TempPass123!";
const NEW_PASSWORD = "Definitiva456!";

// Fix Fase 0.2: los 2 logins reales vía UI comparten el bucket `credentials`
// (10/h por IP) — IP única de spec para no agotarlo entre corridas.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.88.2.20" } });

/** Inserta TEMPORARY + emailVerifiedAt (claim derivado activo, D1). */
async function insertTemporaryVerified(email: string, password: string): Promise<void> {
  const hash = await bcrypt.hash(password, 10);
  await getPool().query(
    `INSERT INTO users (id, email, first_name, last_name, password_hash, status, email_verified_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Cambio', 'Forzado', $2, 'TEMPORARY', now(), now(), now())`,
    [email.toLowerCase(), hash]
  );
}

test.describe("Change password — E2E flujo forzado", () => {
  test.beforeEach(async () => {
    // Mismo caso que auth-login: el layout público necesita DB (marketing_settings)
    // y con el webServer F1 el serverUp ya no es suficiente como guard.
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (layout público + auth)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión en /change-password → redirect a login", async ({ page }) => {
    await page.goto("/change-password");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("TEMPORARY+verificado → login → /change-password → change → /dashboard (ACTIVE)", async ({
    page,
  }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: usuario TEMPORARY)");

    await insertTemporaryVerified(TEMP_EMAIL, TEMP_PASSWORD);
    try {
      // Login vía UI real: el funnel debe mandar a /change-password (claim).
      await page.goto("/login");
      await page.locator("input[type='email']").fill(TEMP_EMAIL);
      await page.locator("input[type='password']").fill(TEMP_PASSWORD);
      await page.getByRole("button", { name: /iniciar sesión/i }).click();
      await page.waitForURL(/\/change-password/, { timeout: 15_000 });

      // Form de 3 campos + helper text del password temporal.
      await expect(page.getByText(/contraseña temporal/i)).toBeVisible({ timeout: 10_000 });
      await page.getByLabel("Contraseña actual").fill(TEMP_PASSWORD);
      await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
      await page.getByLabel("Confirmar contraseña").fill(NEW_PASSWORD);
      await page.getByRole("button", { name: /guardar contraseña/i }).click();

      // Éxito → postLoginPath con sesión fresca: ACTIVE sin admin → /dashboard.
      await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

      // SQL real: status ACTIVE + hash nuevo (D2).
      const { rows } = await getPool().query(
        `SELECT status, password_hash FROM users WHERE email = $1`,
        [TEMP_EMAIL.toLowerCase()]
      );
      expect(rows[0].status).toBe("ACTIVE");
      expect(await bcrypt.compare(NEW_PASSWORD, rows[0].password_hash)).toBe(true);
    } finally {
      await deleteUserByEmail(TEMP_EMAIL).catch(() => undefined);
    }
  });

  test("400 password actual incorrecta → error inline, sigue en /change-password", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: usuario TEMPORARY)");

    const email = `e2e-cp-wrong-${Date.now()}@test.local`;
    await insertTemporaryVerified(email, TEMP_PASSWORD);
    try {
      await page.goto("/login");
      await page.locator("input[type='email']").fill(email);
      await page.locator("input[type='password']").fill(TEMP_PASSWORD);
      await page.getByRole("button", { name: /iniciar sesión/i }).click();
      await page.waitForURL(/\/change-password/, { timeout: 15_000 });

      await page.getByLabel("Contraseña actual").fill("WrongPass999!");
      await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
      await page.getByLabel("Confirmar contraseña").fill(NEW_PASSWORD);
      await page.getByRole("button", { name: /guardar contraseña/i }).click();

      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10_000 });
      expect(page.url()).toContain("/change-password");
    } finally {
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});
