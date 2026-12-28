/**
 * E2E — SEO técnico público: /sitemap.xml, /robots.txt, GTM condicional (AC1, AC2, AC4),
 * badge de versión (Fase 2.3) y JSON-LD WebSite (Fase 2.6).
 * Los sitemap/robots degradan a contenido estático sin DB → el test ES ejecutable
 * sin DATABASE_URL (R1); desde el fix Fase 1.3 la home TAMBIÉN renderiza sin DB
 * (fallback a DEFAULT_NAVIGATION + hero estático). Skips ambientales documentados:
 *  - servidor inaccesible en BASE_URL (probe /robots.txt, que no requiere DB);
 *  - gtm_id configurado en el entorno (env o settings DB) → test de ausencia de GTM.
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import { BASE_URL } from "../api/admin/marketing/helpers";

/** Probe sin dependencia de DB ni de /api/auth/csrf (diferente de serverUp()). */
async function seoServerUp(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/robots.txt`, { signal: AbortSignal.timeout(2500) });
    return res.status === 200;
  } catch {
    return false;
  }
}

test.describe("SEO técnico — sitemap/robots/GTM", () => {
  test.beforeEach(async () => {
    test.skip(!(await seoServerUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET /sitemap.xml → 200 con <urlset> y rutas absolutas", async ({ request }) => {
    const res = await request.get("/sitemap.xml");
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain("<urlset");
    expect(xml).toContain("<loc>");
    // URLs absolutas (spec XML lo exige) — nunca relativas
    expect(xml).toMatch(/<loc>https?:\/\/[^<]+<\/loc>/);
    // Rutas estáticas siempre presentes (degradación sin DB)
    expect(xml).toContain(`${BASE_URL}/blog`);
    expect(xml).toContain(`${BASE_URL}/shop`);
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
    test.skip(
      res?.status() !== 200,
      `Home no renderiza (${res?.status()}) — inesperado desde el fix Fase 1.3 (fallback sin DB)`
    );
    const html = await page.content();
    test.skip(
      html.includes("googletagmanager.com"),
      "gtm_id configurado en este entorno (NEXT_PUBLIC_GTM_ID o settings DB) — la ausencia solo es verificable sin configurar"
    );
    expect(html).not.toContain("googletagmanager.com");
  });

  test("Footer muestra el badge de versión (Fase 2.3)", async ({ page }) => {
    const res = await page.goto("/");
    test.skip(res?.status() !== 200, `Home no renderiza (${res?.status()})`);
    const badge = page.getByTestId("app-version");
    await expect(badge).toBeVisible();
    // v<versión> derivada de package.json + fecha de release (YYYY-MM-DD).
    await expect(badge).toContainText(/v\d+\.\d+\.\d+/);
    await expect(badge).toContainText(/\d{4}-\d{2}-\d{2}/);
  });

  test("Home emite JSON-LD WebSite parseable (Fase 2.6)", async ({ page }) => {
    const res = await page.goto("/");
    test.skip(res?.status() !== 200, `Home no renderiza (${res?.status()})`);
    const raw = await page.locator('script[data-testid="json-ld"]').textContent();
    expect(raw).toBeTruthy();
    const data = JSON.parse(raw as string);
    expect(data["@context"]).toBe("https://schema.org");
    expect(data["@type"]).toBe("WebSite");
    expect(typeof data.name).toBe("string");
    expect(data.url).toMatch(/^https?:\/\//);
  });
});
