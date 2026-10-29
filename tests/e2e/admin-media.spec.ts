/**
 * E2E — Media Library admin (/admin/media).
 * (a) Sin sesión → /admin/media redirige a /login.
 * (b) Con sesión ADMIN → heading "Media" visible + upload dialog abre.
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo) y DATABASE_URL / migración 0005 (la página ejecuta listFiles SQL real).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
  signIn,
} from "../api/admin/marketing/helpers";

const ADMIN_EMAIL = `e2e-media-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";

let serverProbe: Promise<boolean> | null = null;
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

/** Tabla creada por migración 0005 (sin apply → la página 500 → skip). */
async function mediaTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'uploaded_files' AND column_name = 'original_name'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

test.describe("Media Library — E2E /admin/media", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/media");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("Con sesión ADMIN → heading Media, grid y upload dialog", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: listFiles en la página)");
    test.skip(!(await mediaTableReady()), "Migración 0005 sin apply (tabla uploaded_files ausente) — ejecutar pnpm run db:migrate");

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      // signIn usa page.request (mismo cookie jar que el browser context)
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/media");
      await expect(page.getByRole("heading", { name: "Media" })).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole("button", { name: "Subir imagen" })).toBeVisible({ timeout: 10_000 });

      await page.getByRole("button", { name: "Subir imagen" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByLabel("Seleccionar imagen")).toBeVisible();
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
