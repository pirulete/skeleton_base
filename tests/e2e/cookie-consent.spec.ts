/**
 * E2E — Cookie consent (Fase N, D9): sin decisión ⇒ banner visible y CERO
 * <script> GTM en el DOM (gate server-side); aceptar ⇒ cookie + reload ⇒
 * snippet GTM presente; rechazar ⇒ cookie rejected y 0 tags persistente.
 * Skips ambientales: servidor no disponible en BASE_URL; NEXT_PUBLIC_GTM_ID
 * ausente (sin gtmId configurado no hay snippet que observar).
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, serverUp } from "../api/admin/marketing/helpers";

const GTM_SCRIPT = 'script[src*="googletagmanager.com/gtm.js"]';
const BANNER = { name: "Cookies y analítica" } as const;

test.describe("Cookie consent — gate GTM server-side", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(
      !process.env.NEXT_PUBLIC_GTM_ID,
      "Requiere NEXT_PUBLIC_GTM_ID en el entorno (skip ambiental)"
    );
  });

  test("sin decisión ⇒ banner visible y 0 <script> GTM", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("dialog", BANNER)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(GTM_SCRIPT)).toHaveCount(0);
  });

  test("Aceptar ⇒ cookie accepted + snippet GTM tras el reload", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Aceptar" }).click();
    // reload() del banner: el layout server re-lee la cookie y gatea el GTM.
    await expect(page.locator(GTM_SCRIPT)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.getByRole("dialog", BANNER)).toBeHidden();

    const cookies = await page.context().cookies();
    expect(cookies.find((c) => c.name === "cookie_consent")?.value).toBe("accepted");
  });

  test("Rechazar ⇒ cookie rejected y 0 <script> GTM persistente", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Rechazar" }).click();
    await expect(page.getByRole("dialog", BANNER)).toBeHidden({ timeout: 10_000 });
    await expect(page.locator(GTM_SCRIPT)).toHaveCount(0);

    const cookies = await page.context().cookies();
    expect(cookies.find((c) => c.name === "cookie_consent")?.value).toBe("rejected");
  });
});
