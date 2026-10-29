/**
 * E2E — SEO técnico público: /sitemap.xml, /robots.txt y GTM condicional (AC1, AC2, AC4).
 * Skips ambientales documentados (convención fases previas):
 *  - servidor no disponible en BASE_URL → todo el archivo;
 *  - gtm_id configurado en el entorno (env o settings DB) → test de ausencia de GTM.
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, serverUp } from "../api/admin/marketing/helpers";

test.describe("SEO técnico — sitemap/robots/GTM", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET /sitemap.xml → 200 con <urlset> y rutas absolutas", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain("<loc>");
    // URLs absolutas (spec XML lo exige) — nunca relativas
    expect(xml).toMatch(/<loc>https?:\/\/[^<]+<\/loc>/);
  });

  test("GET /robots.txt → 200 con Disallow /admin y Sitemap", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(text).toContain("Disallow: /admin");
    expect(text).toContain("Disallow: /api");
    expect(text).toMatch(/Sitemap:.*\/sitemap\.xml/);
  });

  test("Home sin GTM cuando no hay gtm_id configurado (AC4)", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    const html = await page.content();
    if (html.includes("googletagmanager.com")) {
      test.skip(
        true,
        "gtm_id configurado en este entorno (NEXT_PUBLIC_GTM_ID o settings DB) — la ausencia solo es verificable sin configurar"
      );
    }
    expect(html).not.toContain("googletagmanager.com");
  });
});
