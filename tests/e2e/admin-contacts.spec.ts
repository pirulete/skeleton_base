/**
 * E2E — Bandeja de contactos admin (/admin/contacts).
 * (a) Sin sesión → /admin/contacts redirige a /login.
 * (b) Con sesión ADMIN → heading "Contacts", fila visible, abrir detalle,
 *     cambiar status a "closed" → toast + badge actualizado.
 * (c) Con sesión USER → redirige a /dashboard (sin admin.access).
 * Skips ambientales documentados: servidor no disponible en BASE_URL (todo el
 * archivo) y DATABASE_URL / migración 0006 (la página ejecuta SQL real).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  contactTableReady,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  signIn,
} from "../api/admin/marketing/helpers";

const ADMIN_EMAIL = `e2e-contacts-${Date.now()}@test.local`;
const USER_EMAIL = `e2e-contacts-user-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const CONTACT_NAME = `Contacto E2E ${Date.now()}`;
const CONTACT_EMAIL = `e2e-contact-${Date.now()}@test.local`;

test.describe("Contacts — E2E /admin/contacts", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("Sin sesión → redirect a login", async ({ page }) => {
    await page.goto("/admin/contacts");
    await page.waitForURL(/\/login/, { timeout: 10_000 });
  });

  test("Con sesión ADMIN → fila, detalle y triage a cerrado", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: listContactMessages en la página)");
    test.skip(!(await contactTableReady()), "Migración 0006 sin apply (tabla contact_messages ausente) — ejecutar pnpm run db:migrate");

    // Fila de prueba vía POST público (contexto anónimo del mismo browser context)
    const post = await page.request.post("/api/public/contact", {
      data: { name: CONTACT_NAME, email: CONTACT_EMAIL, message: "Mensaje del E2E de contactos." },
    });
    test.skip(post.status() !== 200, `POST público respondió ${post.status()} (no se pudo crear la fila de prueba)`);

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/contacts");
      await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible({ timeout: 10_000 });

      const row = page.getByRole("row").filter({ hasText: CONTACT_NAME });
      await expect(row).toBeVisible({ timeout: 10_000 });

      await row.getByRole("button", { name: "Ver" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByRole("dialog").getByText(CONTACT_NAME)).toBeVisible();

      // El nav del listado también tiene aria-label "Filtrar por estado" →
      // scope al dialog del triage (strict mode: getByLabel global matchea 2).
      await page.getByRole("dialog").getByLabel("Estado").click();
      await page.getByRole("option", { name: "Cerrado" }).click();
      await page.getByRole("button", { name: "Guardar cambios" }).click();

      await expect(page.getByText("Contacto actualizado")).toBeVisible({ timeout: 10_000 });
      await expect(row.getByText("Cerrado")).toBeVisible({ timeout: 10_000 });
    } finally {
      await getPool()
        .query(`DELETE FROM contact_messages WHERE email = $1`, [CONTACT_EMAIL])
        .catch(() => undefined);
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });

  test("Con sesión USER → redirect a dashboard", async ({ page }) => {
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL para crear sesión USER (SQL real)");

    await createUser({ role: "USER", email: USER_EMAIL, password: ADMIN_PASSWORD });
    try {
      await signIn(page.request, USER_EMAIL, ADMIN_PASSWORD);
      await page.goto("/admin/contacts");
      await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    } finally {
      await deleteUserByEmail(USER_EMAIL);
    }
  });
});
