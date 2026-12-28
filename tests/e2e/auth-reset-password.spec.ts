/**
 * E2E — Flujo de recuperación de contraseña (fix anti-account-takeover Fase 0.1).
 *
 * Contrato nuevo: /forgot-password SOLO pide el email (no acepta contraseñas)
 * → redirige a /reset-password?email=… → paso 1 verifica el código (pre-check
 * sin consumirlo) → paso 2 aplica la contraseña ENVIANDO EL CÓDIGO (el route
 * lo valida y consume). Verifica también el estado TEMPORARY + OTP consumido
 * en DB (SQL real).
 * Skips ambientales: servidor no disponible, DATABASE_URL.
 * @group e2e
 */
import { test, expect, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";
import {
  BASE_URL,
  HAS_DB,
  cleanupTestUser,
  cleanupVerifications,
  getPool,
  insertUser,
  insertVerificationCode,
  serverUp,
} from "../api/auth/helpers";

const EMAIL = `e2e-reset-${Date.now()}@test.local`;
const OLD_PASSWORD = "OldPass123!";
const NEW_PASSWORD = "NuevaPass456!";

// IP única de spec: forgot/reset tienen rate-limit por IP (5/ventana).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.87.3.30" } });

test.describe("Recuperación de contraseña — E2E flujo completo", () => {
  let userId: string | undefined;

  test.beforeAll(async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real)");
    userId = await insertUser({ email: EMAIL, password: OLD_PASSWORD, status: "ACTIVE" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await cleanupVerifications(EMAIL);
    await cleanupTestUser(EMAIL, userId);
  });

  test.beforeEach(async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("forgot (solo email) → reset con código → contraseña aplicada", async ({ page }: { page: Page }) => {
    // 1. Forgot: SOLO campo email (el contrato antiguo pedía la contraseña).
    await page.goto("/forgot-password");
    await expect(page.locator("#forgot-email")).toBeVisible({ timeout: 10_000 });
    // Regresión del fix: el form ya no tiene campos de contraseña.
    await expect(page.locator("#forgot-new")).toHaveCount(0);
    await expect(page.locator("#forgot-confirm")).toHaveCount(0);

    await page.locator("#forgot-email").fill(EMAIL);
    await page.getByRole("button", { name: "Enviar código" }).click();

    // 2. Redirect al reset con el email precargado.
    await page.waitForURL(/\/reset-password\?email=/, { timeout: 15_000 });
    await expect(page.locator("#reset-code")).toBeVisible({ timeout: 10_000 });

    // 3. Paso 1: verifica el código (pre-check de UX).
    const code = await insertVerificationCode(EMAIL);
    await page.locator("#reset-code").fill(code);
    await page.getByRole("button", { name: "Verificar código" }).click();

    // 4. Paso 2: define la contraseña — el body lleva el código.
    await expect(page.locator("#reset-new")).toBeVisible({ timeout: 10_000 });
    await page.locator("#reset-new").fill(NEW_PASSWORD);
    await page.locator("#reset-confirm").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Guardar contraseña" }).click();

    // 5. Éxito → /login (la cuenta queda TEMPORARY, hay que verificar email).
    await page.waitForURL(/\/login/, { timeout: 15_000 });

    // 6. SQL real: contraseña cambiada + TEMPORARY + OTP consumido.
    const { rows } = await getPool().query(
      `SELECT status, password_hash FROM users WHERE id = $1`,
      [userId]
    );
    expect(rows[0].status).toBe("TEMPORARY");
    expect(await bcrypt.compare(NEW_PASSWORD, rows[0].password_hash)).toBe(true);
    expect(await bcrypt.compare(OLD_PASSWORD, rows[0].password_hash)).toBe(false);

    const otp = await getPool().query(
      `SELECT code FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(otp.rows).toHaveLength(0);
  });
});
