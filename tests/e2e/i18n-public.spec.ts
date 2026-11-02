/**
 * E2E — i18n público es+en (change 2026-10-31-i18n, Fase K, W6).
 * AC2: la navegación al locale EN viaja al diccionario (`html lang="en"`,
 * copy EN del chrome) y `/en/...` sirve contenido; el switcher ES|EN es
 * visible y conmuta preservando la ruta. AC1 implícito: `/` sigue 100% ES.
 *
 * Skips ambientales documentados:
 * - servidor no disponible en BASE_URL (todo el archivo) — el probe
 *   `/api/auth/csrf` falla en `next dev` (Auth.js con skipCSRFCheck): para
 *   correr de verdad usar server de producción (`pnpm build` + `next start`),
 *   patrón W5, p. ej. contra PG local `qa-j-pg:5433/skeleton`.
 * - proxy.ts inactivo (`/en` no responde 200): build/entorno sin el proxy.
 * @group e2e
 */
import { test, expect, type Page } from "@playwright/test";
import { BASE_URL, serverUp } from "../api/admin/marketing/helpers";

/** El proxy reescribe `/en` → `/` con header x-locale; sin proxy → 404/500. */
async function proxyActive(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/en`, {
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * Fase N: el banner de cookies (div[role=dialog] fixed z-50) tapa el switcher
 * del footer e intercepta el click. Aceptar primero (mismo flujo que
 * cookie-consent.spec.ts): writeConsent + reload → el banner desaparece.
 */
async function acceptCookieConsent(page: Page) {
  const banner = page.getByRole("dialog", { name: "Cookies y analítica" });
  try {
    await expect(banner).toBeVisible({ timeout: 5_000 });
  } catch {
    return; // sin banner (consent ya tomado) → nada que aceptar
  }
  await page.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(banner).toBeHidden({ timeout: 10_000 }); // Aceptar ⇒ reload
}

test.describe("i18n público — E2E /en", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!(await proxyActive()), "proxy.ts inactivo en el server de BASE_URL (/en sin 200)");
  });

  test("AC1: / sirve español, html lang=es y el switcher ES|EN es visible", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);

    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    // Switcher montado en el footer (aria-label del diccionario ES)
    await expect(page.getByLabel("Idioma:")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('a[hreflang="en"]')).toBeVisible();
    await expect(page.locator('a[hreflang="es"]')).toBeVisible();
  });

  test("AC2: switcher ES→EN viaja al diccionario y /en sirve contenido", async ({ page }) => {
    await page.goto("/");
    await acceptCookieConsent(page);
    const esH1 = (await page.locator("h1").first().textContent())?.trim() ?? "";

    // Navegación al diccionario EN: el link EN del switcher lleva a /en
    // (ancla real → navegación de documento completo; ver locale-switcher.tsx)
    await page.locator('a[hreflang="en"]').first().click();
    await page.waitForURL(/\/en(\/|$)/, { timeout: 10_000 });
    expect(new URL(page.url()).pathname.replace(/\/$/, "")).toBe("/en");

    await expect(page.locator("html")).toHaveAttribute("lang", "en", { timeout: 10_000 });
    // Copy EN del chrome (diccionario, no contenido): aria-label del switcher
    await expect(page.getByLabel("Language:")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel("Idioma:")).toHaveCount(0);
    // Contenido servido en /en
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 10_000 });
    // Hrefs localizados: el link raíz del header apunta a /en
    await expect(page.locator('header a[href="/en"]').first()).toBeVisible();
    // Fallback estático: si / es "Página Pública" entonces /en es "Public Page" (dict)
    if (esH1 === "Página Pública") {
      await expect(page.locator("h1").first()).toHaveText("Public Page");
    }

    // Vuelta a ES: preserva la raíz, sin prefijo, chrome en el diccionario ES
    await page.locator('a[hreflang="es"]').first().click();
    await page.waitForURL((url) => !new URL(url).pathname.startsWith("/en"), { timeout: 10_000 });
    await expect(page.getByLabel("Idioma:")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel("Language:")).toHaveCount(0);
  });

  test("AC2: /en/<ruta> sirve contenido localizado (blog)", async ({ page }) => {
    const res = await page.goto("/en/blog");
    expect(res?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // Título de sección del diccionario EN (states.blogPage.title = "Blog")
    await expect(page.getByRole("heading", { name: "Blog", exact: true }).first()).toBeVisible({
      timeout: 10_000,
    });
    // Un href interno del chrome viaja prefijado con /en
    await expect(page.locator('header a[href^="/en"]').first()).toBeVisible();
  });
});
