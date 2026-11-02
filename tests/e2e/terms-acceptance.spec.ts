/**
 * E2E — Aceptación forzada de T&C (Fase N, AC1).
 * Seed implícito: crea + publica una versión vía API admin (SQL real) →
 * login → redirect server-side a /terminos-y-condiciones → modal forzado
 * (sin X; botón deshabilitado sin checkbox) → aceptar → claim limpio →
 * /dashboard navegable. Limpieza hermética: borra aceptación + versión al
 * final (el claim de otras sesiones vuelve a false).
 * Riesgo documentado: la ventana con versión vigente (~segundos) puede afectar
 * tests concurrentes que inicien sesión en el mismo entorno QA — asumido.
 * Skips ambientales: servidor no disponible, DATABASE_URL ausente.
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

const ADMIN_EMAIL = `e2e-terms-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const TERMS_MODAL = { name: "Acepta los Términos y Condiciones" } as const;

test.describe("Términos forzados — E2E aceptación navegable", () => {
  let versionId = "";

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test.afterAll(async () => {
    if (process.env.DATABASE_URL && versionId) {
      const pool = getPool();
      await pool
        .query(`DELETE FROM user_terms_acceptance WHERE terms_version_id = $1`, [versionId])
        .catch(() => undefined);
      await pool
        .query(`DELETE FROM terms_versions WHERE id = $1`, [versionId])
        .catch(() => undefined);
    }
    if (process.env.DATABASE_URL) {
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("login → redirect a /terminos-y-condiciones → aceptar → /dashboard navegable", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: seed de versión + sesión)");

    // Seed: versión publicada vía API admin ⇒ el claim real queda activo.
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await signIn(page.request, ADMIN_EMAIL, PASSWORD);

    const created = await page.request.post("/api/admin/terms", {
      data: {
        title: `Términos E2E ${Date.now()}`,
        content: "Contenido legal E2E para la aceptación forzada.",
        isBlocking: 1,
      },
    });
    expect(created.status()).toBe(201);
    const { version } = await created.json();
    versionId = version.id as string;

    const published = await page.request.post(`/api/admin/terms/${versionId}/publish`);
    expect(published.status()).toBe(200);

    // 1. El layout del área privada redirige server-side (D6, no bypasseable).
    await page.goto("/dashboard");
    await page.waitForURL(/\/terminos-y-condiciones/, { timeout: 10_000 });

    // 2. Modal forzado: sin X y sin botón hasta marcar el checkbox.
    const modal = page.getByRole("dialog", TERMS_MODAL);
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal.getByText("He leído y acepto los Términos y Condiciones")).toBeVisible();
    const acceptButton = modal.getByRole("button", { name: "Aceptar y continuar" });
    await expect(acceptButton).toBeDisabled();

    // 3. Aceptar ⇒ POST idempotente + router.refresh(): el claim se limpia.
    await modal.getByRole("checkbox").check();
    await acceptButton.click();
    await expect(modal).toBeHidden({ timeout: 10_000 });

    // 4. Navegación al área privada sin redirect (AC1: /dashboard navegable).
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({ timeout: 10_000 });

    // 5. SQL real: exactamente 1 aceptación de ESTE usuario (otros tests pueden
    //    aceptar la misma versión vigente durante la ventana concurrente).
    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n FROM user_terms_acceptance a
       JOIN users u ON u.id = a.user_id
       WHERE a.terms_version_id = $1 AND u.email = $2`,
      [versionId, ADMIN_EMAIL]
    );
    expect(rows[0].n).toBe(1);
  });
});
