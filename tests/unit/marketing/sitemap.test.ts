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
    // El default param de getBaseUrl lee process.env — simular "ausente"
    // requiere borrar la ambient (hermético aunque corramos con NEXT_PUBLIC_BASE_URL).
    const ambient = process.env.NEXT_PUBLIC_BASE_URL;
    delete process.env.NEXT_PUBLIC_BASE_URL;
    try {
      expect(getBaseUrl()).toBe(FALLBACK_BASE_URL);
      expect(getBaseUrl("   ")).toBe(FALLBACK_BASE_URL);
    } finally {
      if (ambient !== undefined) process.env.NEXT_PUBLIC_BASE_URL = ambient;
    }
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

  it("0 entradas de DB → sigue generando estáticas", () => {
    const entries = buildSitemap(base, { pages: [], posts: [], products: [] });
    expect(entries).toHaveLength(5);
  });
});

describe("buildSitemap con alternates (Fase K, §7)", () => {
  const base = "https://acme.dev";

  it("sin opts → salida idéntica a la pre-i18n (retrocompat, sin /en)", () => {
    const entries = buildSitemap(base, {
      pages: [{ slug: "nosotros" }],
      posts: [],
      products: [],
    });
    const urls = entries.map((e) => e.url);
    expect(urls).toHaveLength(6);
    expect(urls.some((u) => u.includes("/en"))).toBe(false);
    expect(entries.every((e) => e.alternates === undefined)).toBe(true);
  });

  it("alternates: true → duplica /en/* con languages x-default → es", () => {
    const entries = buildSitemap(
      base,
      { pages: [{ slug: "nosotros", updatedAt: new Date("2026-10-01") }], posts: [], products: [] },
      { alternates: true }
    );
    const urls = entries.map((e) => e.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://acme.dev/",
        "https://acme.dev/en",
        "https://acme.dev/nosotros",
        "https://acme.dev/en/nosotros",
        "https://acme.dev/en/blog",
        "https://acme.dev/en/shop",
      ])
    );
    // 5 estáticas + 5 EN + 1 página + 1 EN de página
    expect(urls).toHaveLength(12);
    const es = entries.find((e) => e.url === "https://acme.dev/nosotros");
    const en = entries.find((e) => e.url === "https://acme.dev/en/nosotros");
    const languages = {
      es: "https://acme.dev/nosotros",
      en: "https://acme.dev/en/nosotros",
      "x-default": "https://acme.dev/nosotros",
    };
    expect(es?.alternates?.languages).toEqual(languages);
    expect(en?.alternates?.languages).toEqual(languages);
    // lastModified se propaga a la variante EN
    expect(en?.lastModified).toEqual(new Date("2026-10-01"));
  });

  it("slugs reservados siguen excluidos en ambas variantes", () => {
    const entries = buildSitemap(base, { pages: [{ slug: "admin" }], posts: [], products: [] }, { alternates: true });
    const urls = entries.map((e) => e.url);
    expect(urls).not.toContain("https://acme.dev/admin");
    expect(urls).not.toContain("https://acme.dev/en/admin");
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

  it("emite entradas duales /en/* con alternates (Fase K §7)", async () => {
    pagesMock.mockResolvedValueOnce([{ slug: "nosotros", updatedAt: new Date() }]);
    const base = getBaseUrl();
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toEqual(
      expect.arrayContaining(
        ["/", "/en", "/nosotros", "/en/nosotros"].map((p) => new URL(p, base).toString())
      )
    );
  });

  it("DB caída → degrada a estáticas duales sin lanzar (R1)", async () => {
    pagesMock.mockRejectedValueOnce(new Error("sin DATABASE_URL"));
    // 5 estáticas × 2 locales (dual)
    await expect(sitemap()).resolves.toHaveLength(10);
  });
});

describe("buildRobots (AC2)", () => {
  it("allow /, disallow admin/api/dashboard/settings/api-docs y sitemap absoluto", () => {
    const result = buildRobots("https://acme.dev");
    expect(result.rules).toMatchObject({
      allow: "/",
      disallow: ["/admin", "/api", "/dashboard", "/settings", "/api-docs"],
    });
    expect(result.sitemap).toBe("https://acme.dev/sitemap.xml");
  });

  it("app/robots usa la base URL del entorno", () => {
    const result = robots();
    expect(result.sitemap).toMatch(/\/sitemap\.xml$/);
    expect(JSON.stringify(result.rules)).toContain("/admin");
  });
});

describe("mutation edges — sitemap-builder (calibración Stryker)", () => {
  it("getBaseUrl elimina TODOS los trailing slashes (regex /\\/+/)", () => {
    expect(getBaseUrl("https://acme.dev///")).toBe("https://acme.dev");
    expect(getBaseUrl("https://acme.dev//")).toBe("https://acme.dev");
  });

  it("deduplica URLs cuando el input repite el mismo slug (Set de urls)", () => {
    // El test previo solo ejercita el skip por slug reservado (continue ANTES
    // de add); este ejercita el guard real `urls.has(url)` + `urls.add(url)`.
    const entries = buildSitemap("https://acme.dev", {
      pages: [{ slug: "nosotros" }, { slug: "nosotros" }],
      posts: [],
      products: [],
    });
    const urls = entries.map((e) => e.url);
    expect(urls.filter((u) => u === "https://acme.dev/nosotros")).toHaveLength(1);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("excluye slugs reservados también en POSTS", () => {
    const entries = buildSitemap("https://acme.dev", {
      pages: [],
      posts: [{ slug: "admin" }, { slug: "Blog" }],
      products: [],
    });
    const urls = entries.map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/blog/admin"))).toBe(false);
    expect(urls.some((u) => u.endsWith("/blog/blog"))).toBe(false);
  });

  it("buildRobots declara userAgent '*' explícito", () => {
    // rules es unión objeto|array en MetadataRoute.Robots → aserción por JSON
    // (el mutante `userAgent: ""` produce "userAgent":"" y falla aquí).
    expect(JSON.stringify(buildRobots("https://acme.dev").rules)).toContain('"userAgent":"*"');
  });
});
