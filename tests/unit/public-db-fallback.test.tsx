/**
 * Unit — Fallback de DB en páginas públicas (fix Fase 1.3).
 *
 * Una caída de Neon no debe 500ar el sitio público: home → hero estático,
 * listados → empty state, detalle → 404 (mismo camino que "slug inexistente").
 * Se mockea el caché para que RECHACE (simula PG caído) y se verifica que el
 * componente resolve con su fallback en vez de propagar la excepción.
 * @jest-environment node
 */
import { renderToStaticMarkup } from "react-dom/server";

jest.mock("@/lib/i18n/server", () => ({
  getLocale: jest.fn().mockResolvedValue("es"),
}));

const dbDown = () => Promise.reject(new Error("ECONNREFUSED 127.0.0.1:5432"));

jest.mock("@/lib/marketing/cache", () => ({
  getCachedPage: jest.fn(dbDown),
  getCachedNavigation: jest.fn(dbDown),
  getCachedPosts: jest.fn(dbDown),
  getCachedProducts: jest.fn(dbDown),
}));

import HomePage from "@/app/(public)/page";
import DynamicPage from "@/app/(public)/[slug]/page";
import BlogPage from "@/app/(public)/blog/page";
import ShopPage from "@/app/(public)/shop/page";

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

describe("público con DB caída — nunca 500", () => {
  it("home → resuelve con el hero estático (no propaga la excepción)", async () => {
    const element = await HomePage();
    const html = renderToStaticMarkup(element as React.ReactElement);
    expect(html.length).toBeGreaterThan(0);
    // El fallback del home trae los CTAs de login/register.
    expect(html).toContain("/login");
    expect(html).toContain("/register");
  });

  it("detalle de página → 404 (notFound, no 500 por DB caída)", async () => {
    // Next 16: notFound() lanza el error HTTP fallback con este digest exacto.
    await expect(DynamicPage(params("una-pagina"))).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("blog listado → resuelve con empty state", async () => {
    const element = await BlogPage();
    const html = renderToStaticMarkup(element as React.ReactElement);
    expect(html.length).toBeGreaterThan(0);
  });

  it("shop listado → resuelve con empty state", async () => {
    const element = await ShopPage();
    const html = renderToStaticMarkup(element as React.ReactElement);
    expect(html.length).toBeGreaterThan(0);
  });
});
