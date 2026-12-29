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

/** Columna sha256 de la migración 0011 (Fase Q — dedup forense). */
async function forensicsReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'uploaded_files' AND column_name = 'sha256'`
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
    // Sin storage el botón "Subir imagen" está deshabilitado por diseño
    // (banner "Storage no configurado") → abrir el dialog exige el token.
    test.skip(!process.env.BLOB_READ_WRITE_TOKEN, "Requiere BLOB_READ_WRITE_TOKEN (upload habilitado)");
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

  test("Fase Q: upload → badge provenance visible; duplicado → Sonner sin fila nueva", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: listFiles + dedup)");
    test.skip(!process.env.BLOB_READ_WRITE_TOKEN, "Requiere BLOB_READ_WRITE_TOKEN (upload real)");
    test.skip(!(await mediaTableReady()), "Migración 0005 sin apply (tabla uploaded_files ausente)");
    test.skip(!(await forensicsReady()), "Migración 0011 sin apply (columna sha256 ausente) — ejecutar pnpm run db:migrate");

    const originalName = `e2e-forense-${Date.now()}.png`;
    const bytes = Buffer.from(`e2e-forense-bytes-${Date.now()}`);

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/media");
      await expect(page.getByRole("heading", { name: "Media" })).toBeVisible({ timeout: 10_000 });

      // Upload real (mismo binario que re-subiremos)
      const fileInput = page.getByLabel("Seleccionar imagen");
      await page.getByRole("button", { name: "Subir imagen" }).click();
      await fileInput.setInputFiles({ name: originalName, mimeType: "image/png", buffer: bytes });
      await expect(page.getByText("Imagen subida")).toBeVisible({ timeout: 15_000 });
      // El upload-dialog se cierra solo tras el toast (setOpen(false)) — no cerrar a mano.
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10_000 });

      // AC5: badge de provenance visible en el tile (PNG sin EXIF → UNVERIFIED)
      await expect(page.getByLabel("Provenance: UNVERIFIED").first()).toBeVisible({ timeout: 10_000 });

      const counterText = await page.locator("text=/\\d+ archivos/").innerText();
      const counterBefore = parseInt(counterText, 10);

      // Re-subir el MISMO binario → Sonner "Archivo duplicado" + contador sin subir
      await page.getByRole("button", { name: "Subir imagen" }).click();
      await fileInput.setInputFiles({ name: `dup-${originalName}`, mimeType: "image/png", buffer: bytes });
      await expect(page.getByText("Archivo duplicado — ya existe en la biblioteca")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.locator("text=/\\d+ archivos/")).toHaveText(`${counterBefore} archivos`);
    } finally {
      await deleteUserByEmail(ADMIN_EMAIL);
      // Limpieza: borra la fila+blob del upload de prueba
      const pool = getPool();
      await pool
        .query(`DELETE FROM uploaded_files WHERE original_name = $1`, [originalName])
        .catch(() => undefined);
    }
  });
});
