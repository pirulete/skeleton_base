/**
 * Unit — sitemap/robots (AC1, AC2): builders puros con datos mock +
 * wrapper `app/sitemap.ts` con la caché mockeada (degradación y límite O2).
 */
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import {
  buildRobots,
  buildSitemap,
  getBaseUrl,
  FALLBACK_BASE_URL,
} from "@/lib/marketing/sitemap-builder";
import {
  getCachedPosts,
  getCachedProducts,
  getCachedPublishedPages,
} from "@/lib/marketing/cache";

jest.mock("@/lib/marketing/cache", () => ({
  getCachedPosts: jest.fn(),
  getCachedProducts: jest.fn(),
  getCachedPublishedPages: jest.fn(),
}));

const postsMock = getCachedPosts as jest.Mock;
const productsMock = getCachedProducts as jest.Mock;
const pagesMock = getCachedPublishedPages as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  pagesMock.mockResolvedValue([]);
  postsMock.mockResolvedValue([]);
  productsMock.mockResolvedValue([]);
});

describe("getBaseUrl", () => {
  it("usa NEXT_PUBLIC_BASE_URL sin trailing slash", () => {
    expect(getBaseUrl("https://acme.dev/")).toBe("https://acme.dev");
  });

  it("env ausente/vacía → literal fallback (nunca URL relativa)", () => {
    expect(getBaseUrl(undefined)).toBe(FALLBACK_BASE_URL);
    expect(getBaseUrl("   ")).toBe(FALLBACK_BASE_URL);
  });
});

describe("buildSitemap (AC1)", () => {
  const base = "https://acme.dev";

  it("incluye rutas estáticas + páginas + posts + products con URLs absolutas", () => {
    const entries = buildSitemap(base, {
      pages: [{ slug: "nosotros", updatedAt: new Date("2026-10-01") }],
      posts: [{ slug: "guia-seo" }],
      products: [{ slug: "plantilla-x" }],
    });
    const urls = entries.map((e) => e.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://acme.dev/",
        "https://acme.dev/blog",
        "https://acme.dev/shop",
        "https://acme.dev/login",
        "https://acme.dev/register",
        "https://acme.dev/nosotros",
        "https://acme.dev/blog/guia-seo",
        "https://acme.dev/shop/plantilla-x",
      ])
    );
    // lastModified solo en páginas CMS (únicas con fecha)
    const page = entries.find((e) => e.url === "https://acme.dev/nosotros");
    expect(page?.lastModified).toEqual(new Date("2026-10-01"));
    expect(entries.find((e) => e.url === "https://acme.dev/")?.lastModified).toBeUndefined();
  });

  it("excluye slugs reservados (defensivo D3) y no duplica URLs", () => {
    const entries = buildSitemap(base, {
      pages: [{ slug: "admin" }, { slug: "blog" }, { slug: "home" }],
      posts: [{ slug: "api" }],
      products: [{ slug: "settings" }],
    });
    const urls = entries.map((e) => e.url);
    expect(urls).not.toContain("https://acme.dev/admin");
    expect(urls).not.toContain("https://acme.dev/blog/blog");
    expect(urls).not.toContain("https://acme.dev/shop/settings");
    // estáticas presentes una sola vez
    expect(urls.filter((u) => u === "https://acme.dev/blog")).toHaveLength(1);
  });

  it("drafts no llegan: la fuente solo entrega páginas published (query filtra)", () => {
    // buildSitemap consume listPublishedPages (WHERE status='published') — el
    // builder no tiene acceso a drafts; aserto de contrato con el tipo.
    const published: { slug: string; updatedAt?: Date }[] = [
      { slug: "landing" },
      { slug: "borrador" },
    ];
    const entries = buildSitemap(base, { pages: published, posts: [], products: [] });
    expect(entries.map((e) => e.url)).toContain("https://acme.dev/borrador");
    expect(Object.keys(entries[0])).toEqual(["url"]); // sin campos de draft/status
  });

  it("0 entradas de DB → sigue generando estáticas", () => {
    const entries = buildSitemap(base, { pages: [], posts: [], products: [] });
    expect(entries).toHaveLength(5);
  });
});

describe("app/sitemap — wrapper con caché (AC1, R1)", () => {
  it("pasa limit explícito 500 a getCachedPosts (O2: default=20)", async () => {
    await sitemap();
    expect(postsMock).toHaveBeenCalledWith(500);
  });

  it("mapea las 3 fuentes a entradas", async () => {
    pagesMock.mockResolvedValueOnce([{ slug: "nosotros", updatedAt: new Date() }]);
    postsMock.mockResolvedValueOnce([{ slug: "guia-seo" }]);
    productsMock.mockResolvedValueOnce([{ slug: "plantilla-x" }]);
    const base = getBaseUrl();
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toEqual(
      expect.arrayContaining(
        ["/nosotros", "/blog/guia-seo", "/shop/plantilla-x"].map(
          (p) => new URL(p, base).toString()
        )
      )
    );
  });

  it("DB caída → degrada a estáticas sin lanzar (R1)", async () => {
    pagesMock.mockRejectedValueOnce(new Error("sin DATABASE_URL"));
    await expect(sitemap()).resolves.toHaveLength(5);
  });
});

describe("buildRobots (AC2)", () => {
  it("allow /, disallow admin/api/dashboard/settings y sitemap absoluto", () => {
    const result = buildRobots("https://acme.dev");
    expect(result.rules).toMatchObject({
      allow: "/",
      disallow: ["/admin", "/api", "/dashboard", "/settings"],
    });
    expect(result.sitemap).toBe("https://acme.dev/sitemap.xml");
  });

  it("app/robots usa la base URL del entorno", () => {
    const result = robots();
    expect(result.sitemap).toMatch(/\/sitemap\.xml$/);
    expect(JSON.stringify(result.rules)).toContain("/admin");
  });
});
