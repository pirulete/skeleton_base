/**
 * Regresión de navegación client-side — boundary `loading.tsx` vs 404 reales.
 *
 * Conflicto detectado el 2026-12-28 (fix del preview):
 *  - `loading.tsx` en `(public)` daba el boundary contra el cual la transición
 *    RSC commitea `history.pushState` (bug upstream vercel/next.js
 *    #100436/#98684: desde páginas DINÁMICAS la URL no cambia — matriz de
 *    StreetMove en su FEATURES 2026-12-04);
 *  - PERO ese mismo boundary hacía que Next streamee el shell ANTES de resolver
 *    la página → cualquier `notFound()` bajo `(public)` se convertía en
 *    **soft-404 (HTTP 200 + noindex)** en vez de 404 real (A/B verificado con
 *    /preview/[id] y /no-existe-zzz).
 *
 * Matriz medida el 2026-12-28 (sonda de History API, con y sin el boundary):
 * con boundary 5/6 (404 roto) · sin boundary **6/6** → se retiró el boundary
 * de `(public)` (se conserva el de `(app)`, sin notFound).
 *
 * Usa solo links que existen SIEMPRE (header/forms) — sin depender del nav del
 * CMS ni de la caché de settings (5 min) para que la suite completa no sea
 * flaky. `@group e2e`
 */
import { test, expect, type Page } from "@playwright/test";
import { BASE_URL, serverUp } from "../api/admin/marketing/helpers";

/** Sonda de History API (sin envolver window.fetch — envenena la transición). */
const INIT_SCRIPT = `
  window.__hist = { push: [] };
  try {
    const _p = history.pushState.bind(history);
    history.pushState = function (...args) {
      try { window.__hist.push.push(String(args[2] ?? '')); } catch (e) {}
      return _p(...args);
    };
  } catch (e) {}
`;

async function openWithProbe(page: Page, url: string): Promise<void> {
  await page.addInitScript(INIT_SCRIPT);
  await page.goto(url);
  await page.waitForLoadState("load");
  await page.waitForTimeout(800);
}

/** Click en `selector` y devuelve los pushState registrados tras la transición. */
async function pushAfterClick(page: Page, selector: string, expectedPath: string): Promise<string[]> {
  await page.evaluate(() => {
    (window as unknown as { __hist: { push: string[] } }).__hist = { push: [] };
  });
  await page.locator(selector).first().click();
  const ok = await page
    .waitForURL((u) => u.pathname === expectedPath, { timeout: 12_000 })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(800);
  const push = await page.evaluate(
    () => (window as unknown as { __hist: { push: string[] } }).__hist.push
  );
  expect(ok, `la navegación a ${expectedPath} no completó (URL sin cambiar)`).toBe(true);
  return push;
}

test.describe("navegación client — matriz URL-commit (Fase 2.2 vs 404)", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("desde / (dinámica) → /login (header)", async ({ page }) => {
    await openWithProbe(page, "/");
    const push = await pushAfterClick(page, 'a[href="/login"]', "/login");
    expect(push.some((u) => u.includes("/login"))).toBe(true);
  });

  test("desde /login (dinámica) → /forgot-password (form)", async ({ page }) => {
    await openWithProbe(page, "/login");
    const push = await pushAfterClick(page, 'a[href="/forgot-password"]', "/forgot-password");
    expect(push.some((u) => u.includes("/forgot-password"))).toBe(true);
  });

  test("desde /register (dinámica) → /login (form)", async ({ page }) => {
    await openWithProbe(page, "/register");
    const push = await pushAfterClick(page, 'a[href="/login"]', "/login");
    expect(push.some((u) => u.includes("/login"))).toBe(true);
  });

  test("404 real en contenido inexistente (SEO/contrato): /no-existe-zzz → status 404", async ({
    page,
  }) => {
    const res = await page.goto("/no-existe-zzz");
    // Soft-404 (200 con contenido de "no encontrada") NO cumple: los crawlers
    // y el contrato de rutas dinámicas exigen 404 real.
    expect(res?.status(), "soft-404 (200) = regression del boundary loading.tsx").toBe(404);
  });

  test("slug reservado /admin → redirect a login o 403/404 (nunca 200 con contenido)", async ({
    request,
  }) => {
    const res = await request.get("/admin", { maxRedirects: 0 });
    expect([302, 303, 307, 403, 404]).toContain(res.status());
  });
});
