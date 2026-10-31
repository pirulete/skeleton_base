/**
 * Tests de la capa de caché del Marketing CMS (Fase K — fusión i18n §4.4).
 * Mockea next/cache (unstable_cache ejecuta la fn directamente) y las queries
 * de marketing/traducciones para no tocar la DB en unit tests.
 *
 * Cubre: keys/tags por locale, tags duales (base + locale), guard `es`
 * (AC4: cero queries a content_translations), localización EN aplicada y
 * protecciones con diff cero (`getCachedPublishedPages`, `getCachedSettings`).
 */
import {
  CACHE_TAGS,
  MARKETING_CACHE_TTL,
  localeTag,
  pageTag,
  getCachedPage,
  getCachedPosts,
  getCachedProducts,
  getCachedSettings,
  getCachedNavigation,
  getCachedPublishedPages,
  invalidateForEntity,
  revalidateMarketing,
} from "@/lib/marketing/cache";

jest.mock("next/cache", () => ({
  unstable_cache: jest.fn((fn: () => unknown) => fn),
  revalidateTag: jest.fn(),
}));

jest.mock("@/lib/db/queries/marketing", () => ({
  getPageBySlug: jest.fn().mockResolvedValue(null),
  getPublishedPosts: jest.fn().mockResolvedValue([]),
  getPublishedProducts: jest.fn().mockResolvedValue([]),
  getSettingsMap: jest.fn().mockResolvedValue({}),
  listPublishedPages: jest.fn().mockResolvedValue([]),
}));

jest.mock("@/lib/db/queries/translations", () => ({
  getTranslationsFor: jest.fn().mockResolvedValue([]),
}));

import { unstable_cache, revalidateTag } from "next/cache";
import { getSettingsMap, getPageBySlug, getPublishedPosts } from "@/lib/db/queries/marketing";
import { getTranslationsFor } from "@/lib/db/queries/translations";

const unstableCacheMock = unstable_cache as jest.Mock;
const revalidateTagMock = revalidateTag as jest.Mock;
const getTranslationsForMock = getTranslationsFor as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  getTranslationsForMock.mockResolvedValue([]);
  (getPageBySlug as jest.Mock).mockResolvedValue(null);
  (getPublishedPosts as jest.Mock).mockResolvedValue([]);
  (getSettingsMap as jest.Mock).mockResolvedValue({});
});

describe("tags y TTL (locale opcional default 'es')", () => {
  it("pageTag construye pages:<slug> y pages:<slug>:<locale>", () => {
    expect(pageTag("home")).toBe("pages:home");
    expect(pageTag("home", "en")).toBe("pages:home:en");
  });

  it("localeTag agrega el sufijo de locale", () => {
    expect(localeTag(CACHE_TAGS.posts, "en")).toBe("posts:en");
    expect(localeTag(CACHE_TAGS.posts, "es")).toBe("posts:es");
  });

  it("getCachedPage sin locale → key/tag base + tag :es (D3/D5)", async () => {
    await getCachedPage("home");
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-page", "home", "es"],
      {
        tags: ["pages:home", "pages:home:es"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
  });

  it("getCachedPage('home','en') → key/tags EN", async () => {
    await getCachedPage("home", "en");
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-page", "home", "en"],
      {
        tags: ["pages:home", "pages:home:en"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
  });

  it("getCachedPosts registra tags duales posts/posts:<locale>", async () => {
    await getCachedPosts(10);
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-posts", "10", "es"],
      {
        tags: [CACHE_TAGS.posts, "posts:es"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
    await getCachedPosts(10, "en");
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-posts", "10", "en"],
      {
        tags: [CACHE_TAGS.posts, "posts:en"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
  });

  it("getCachedProducts incluye categorySlug y locale en la key", async () => {
    await getCachedProducts({ categorySlug: "ext" });
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-products", "ext", "es"],
      {
        tags: [CACHE_TAGS.products, "products:es"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
    await getCachedProducts({ categorySlug: "ext", locale: "en" });
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-products", "ext", "en"],
      {
        tags: [CACHE_TAGS.products, "products:en"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
  });

  it("getCachedNavigation registra tags duales navigation/navigation:<locale>", async () => {
    await getCachedNavigation();
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-navigation", "es"],
      {
        tags: [CACHE_TAGS.navigation, "navigation:es"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
    await getCachedNavigation("en");
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-navigation", "en"],
      {
        tags: [CACHE_TAGS.navigation, "navigation:en"],
        revalidate: MARKETING_CACHE_TTL,
      },
    );
  });
});

describe("protegidos con diff cero (§4.5.1)", () => {
  it("getCachedSettings SIN locale: key mk-settings + tag settings", async () => {
    await getCachedSettings();
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-settings"],
      { tags: [CACHE_TAGS.settings], revalidate: MARKETING_CACHE_TTL },
    );
    expect(getTranslationsForMock).not.toHaveBeenCalled();
  });

  it("getCachedPublishedPages SIN locale: key mk-pages-all + tag pages:all", async () => {
    await getCachedPublishedPages();
    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      ["mk-pages-all"],
      { tags: [CACHE_TAGS.pagesAll], revalidate: MARKETING_CACHE_TTL },
    );
    expect(getTranslationsForMock).not.toHaveBeenCalled();
  });
});

describe("guard 'es' — nunca consulta content_translations (AC4)", () => {
  it("getCachedPage('es') no llama getTranslationsFor", async () => {
    (getPageBySlug as jest.Mock).mockResolvedValue({
      page: { id: "p1", title: "Hola" },
      sections: [{ id: "s1", config: {} }],
    });
    await getCachedPage("home");
    expect(getTranslationsForMock).not.toHaveBeenCalled();
  });

  it("getCachedPosts('es') no llama getTranslationsFor", async () => {
    (getPublishedPosts as jest.Mock).mockResolvedValue([{ id: "p1" }]);
    await getCachedPosts();
    expect(getTranslationsForMock).not.toHaveBeenCalled();
  });

  it("getCachedNavigation('es') no llama getTranslationsFor", async () => {
    (getSettingsMap as jest.Mock).mockResolvedValue({ siteName: "Acme" });
    await getCachedNavigation();
    expect(getTranslationsForMock).not.toHaveBeenCalled();
  });
});

describe("localización EN aplicada", () => {
  it("getCachedPage('en') traduce page + sections", async () => {
    (getPageBySlug as jest.Mock).mockResolvedValue({
      page: { id: "p1", title: "Hola", seoTitle: "SEO" },
      sections: [{ id: "s1", config: { hero: { title: "Uno" } } }],
    });
    getTranslationsForMock.mockImplementation(
      async (entityType: string, ids: string[]) =>
        entityType === "page"
          ? [{ entityId: ids[0], field: "title", value: "Hello" }]
          : [{ entityId: ids[0], field: "config.hero.title", value: "One" }],
    );
    const data = await getCachedPage("home", "en");
    expect(data?.page.title).toBe("Hello");
    expect(data?.page.seoTitle).toBe("SEO"); // fallback es por hoja
    expect(data?.sections[0].config).toEqual({ hero: { title: "One" } });
    expect(getTranslationsForMock).toHaveBeenCalledTimes(2);
  });

  it("getCachedPosts('en') traduce por hoja", async () => {
    (getPublishedPosts as jest.Mock).mockResolvedValue([
      { id: "p1", title: "Hola" },
      { id: "p2", title: "Adiós" },
    ]);
    getTranslationsForMock.mockResolvedValue([
      { entityId: "p1", field: "title", value: "Hello" },
    ]);
    const rows = await getCachedPosts(20, "en");
    expect(rows[0].title).toBe("Hello");
    expect(rows[1].title).toBe("Adiós");
  });

  it("getCachedNavigation('en') traduce siteName (settings '$')", async () => {
    (getSettingsMap as jest.Mock).mockResolvedValue({
      siteName: "Acme",
      navLinks: [{ label: "Blog", href: "/blog" }],
    });
    getTranslationsForMock.mockResolvedValue([
      { entityId: "siteName", field: "$", value: "Acme Inc" },
    ]);
    const nav = await getCachedNavigation("en");
    expect(nav.siteName).toBe("Acme Inc");
    expect(nav.navLinks).toEqual([{ label: "Blog", href: "/blog" }]);
  });

  it("DB caída en traducciones → fallback es sin lanzar", async () => {
    (getPublishedPosts as jest.Mock).mockResolvedValue([{ id: "p1", title: "Hola" }]);
    getTranslationsForMock.mockRejectedValue(new Error("db down"));
    const rows = await getCachedPosts(20, "en");
    expect(rows[0].title).toBe("Hola");
  });
});

describe("invalidateForEntity — base + duales (superset §4.2)", () => {
  const includesAll = (actual: string[], required: string[]) =>
    required.every((tag) => actual.includes(tag));

  it("page → base intacta + pages:<slug>:es/en", () => {
    const tags = invalidateForEntity("page", "about");
    expect(tags).toEqual([
      "pages:about",
      "pages:all",
      "pages:about:es",
      "pages:about:en",
    ]);
    // superset del array previo (compat de los 9+ handlers admin)
    expect(includesAll(tags, ["pages:about", "pages:all"])).toBe(true);
  });

  it("post → posts + duales", () => {
    expect(invalidateForEntity("post")).toEqual(["posts", "posts:es", "posts:en"]);
  });

  it("product y category → products + duales", () => {
    expect(invalidateForEntity("product")).toEqual([
      "products",
      "products:es",
      "products:en",
    ]);
    expect(invalidateForEntity("category")).toEqual([
      "products",
      "products:es",
      "products:en",
    ]);
  });

  it("settings → settings + navigation + duales SOLO de navigation", () => {
    expect(invalidateForEntity("settings")).toEqual([
      "settings",
      "navigation",
      "navigation:es",
      "navigation:en",
    ]);
  });

  it("navigation → navigation + duales", () => {
    expect(invalidateForEntity("navigation")).toEqual([
      "navigation",
      "navigation:es",
      "navigation:en",
    ]);
  });

  it("gallery SIN duales (entradas locale-less, D6)", () => {
    expect(invalidateForEntity("gallery", "hero")).toEqual([
      "galleries:hero",
      "galleries:all",
    ]);
  });
});

describe("revalidateMarketing", () => {
  it("llama revalidateTag por cada tag con su perfil de caché", () => {
    revalidateMarketing(["pages:home", "posts"]);
    expect(revalidateTagMock).toHaveBeenCalledTimes(2);
    expect(revalidateTagMock).toHaveBeenCalledWith("pages:home", { expire: MARKETING_CACHE_TTL });
    expect(revalidateTagMock).toHaveBeenCalledWith("posts", { expire: MARKETING_CACHE_TTL });
  });
});

describe("getCachedNavigation", () => {
  it("devuelve defaults cuando no hay settings", async () => {
    const nav = await getCachedNavigation();
    expect(nav).toEqual({ siteName: "", logo: "", navLinks: [], footerLinks: [] });
  });

  it("mapea settings parciales", async () => {
    (getSettingsMap as jest.Mock).mockResolvedValueOnce({
      siteName: "Acme",
      navLinks: [{ label: "Blog", href: "/blog" }],
    });
    const nav = await getCachedNavigation();
    expect(nav.siteName).toBe("Acme");
    expect(nav.navLinks).toEqual([{ label: "Blog", href: "/blog" }]);
    expect(nav.footerLinks).toEqual([]);
  });
});
