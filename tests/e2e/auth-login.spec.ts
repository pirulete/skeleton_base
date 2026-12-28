/**
 * E2E — Login real vía UI (Fase L).
 * - Sin sesión → /login renderiza el form.
 * - Con sesión USER → login vía UI real (fill+submit, NO el helper signIn de
 *   API) → /dashboard → signOut button visible → click → redirect a /.
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo) y DATABASE_URL (el happy-path ejecuta SQL real para crear el user).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  serverUp,
} from "../api/admin/marketing/helpers";

const USER_EMAIL = `e2e-login-${Date.now()}@test.local`;
const USER_PASSWORD = "TestPass123!";

// Fix Fase 0.2: el login real vía UI pega al callback de credenciales, que
// tiene rate-limit por IP (10/h). IP única de spec → no comparte bucket con
// el resto de la suite (bucket `unknown`).
test.use({ extraHTTPHeaders: { "x-forwarded-for": "10.88.1.10" } });

test.describe("Auth login — E2E UI", () => {
  test.beforeEach(async () => {
    // El layout público (chrome CMS) consulta marketing_settings en SSR: sin
    // DATABASE_URL la página 500a (pg cae al default 127.0.0.1:5432). Con el
    // webServer F1 el servidor YA está arriba → el skip debe cubrir la DB.
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (layout público + auth)");
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → /login renderiza el form", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("input[type='email']")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("input[type='password']")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("button", { name: /iniciar sesión/i })).toBeVisible();
  });

  test("Happy-path: login vía UI → dashboard → signOut → /", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: createUser)");
    await createUser({ role: "USER", email: USER_EMAIL, password: USER_PASSWORD });
    try {
      await page.goto("/login");
      await page.locator("input[type='email']").fill(USER_EMAIL);
      await page.locator("input[type='password']").fill(USER_PASSWORD);
      await page.getByRole("button", { name: /iniciar sesión/i }).click();
      // Funnel: USER ACTIVE → /dashboard (postLoginPath).
      await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

      const signOut = page.getByRole("button", { name: /cerrar sesión/i });
      await expect(signOut).toBeVisible({ timeout: 10_000 });
      await signOut.click();
      await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });
    } finally {
      await deleteUserByEmail(USER_EMAIL);
    }
  });
});
