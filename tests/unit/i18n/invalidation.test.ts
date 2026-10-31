/**
 * Tests de `tagsForTranslation` (i18n inválido — change 2026-10-31-i18n, Fase K, W6).
 * La invalidación desde el admin de traducciones debe ser DIRIGIDA POR LOCALE
 * (D7/AC5): solo el tag `base:locale` del locale mutado, jamás el tag base
 * (el camino ES nunca consulta content_translations → no necesita revalidar).
 */
jest.mock("@/lib/db/queries/marketing", () => ({
  getPageById: jest.fn(),
  getSectionById: jest.fn(),
}));

import { getPageById, getSectionById } from "@/lib/db/queries/marketing";
import { tagsForTranslation } from "@/lib/i18n/invalidation";

const getPageByIdMock = getPageById as jest.Mock;
const getSectionByIdMock = getSectionById as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("tagsForTranslation — tags POR LOCALE (D7)", () => {
  it("page → pages:<slug>:<locale>", async () => {
    getPageByIdMock.mockResolvedValue({ id: "p1", slug: "home" });
    await expect(tagsForTranslation("page", "p1", "en")).resolves.toEqual(["pages:home:en"]);
  });

  it("section → resuelve pageId → slug → tag de la página (solo locale)", async () => {
    getSectionByIdMock.mockResolvedValue({ id: "s1", pageId: "p1" });
    getPageByIdMock.mockResolvedValue({ id: "p1", slug: "home" });
    await expect(tagsForTranslation("section", "s1", "en")).resolves.toEqual(["pages:home:en"]);
  });

  it("settings → navigation:<locale>", async () => {
    await expect(tagsForTranslation("settings", "siteName", "en")).resolves.toEqual([
      "navigation:en",
    ]);
  });

  it("post → posts:<locale>", async () => {
    await expect(tagsForTranslation("post", "x", "en")).resolves.toEqual(["posts:en"]);
  });

  it("product y category → products:<locale>", async () => {
    await expect(tagsForTranslation("product", "x", "en")).resolves.toEqual(["products:en"]);
    await expect(tagsForTranslation("category", "x", "en")).resolves.toEqual(["products:en"]);
  });

  it("nunca incluye el tag base sin locale (el ES no se invalida)", async () => {
    getPageByIdMock.mockResolvedValue({ id: "p1", slug: "home" });
    getSectionByIdMock.mockResolvedValue({ id: "s1", pageId: "p1" });
    const pageTags = await tagsForTranslation("page", "p1", "en");
    const sectionTags = await tagsForTranslation("section", "s1", "en");
    for (const tag of [...pageTags, ...sectionTags]) {
      expect(tag).not.toBe("pages:home");
      expect(tag).toMatch(/:en$/);
    }
  });

  it("respeta el locale recibido (no hardcodea 'en')", async () => {
    await expect(tagsForTranslation("post", "x", "es")).resolves.toEqual(["posts:es"]);
  });
});

describe("tagsForTranslation — entidades no resolubles", () => {
  it("page inexistente → []", async () => {
    getPageByIdMock.mockResolvedValue(null);
    await expect(tagsForTranslation("page", "nope", "en")).resolves.toEqual([]);
  });

  it("section inexistente → []", async () => {
    getSectionByIdMock.mockResolvedValue(null);
    await expect(tagsForTranslation("section", "nope", "en")).resolves.toEqual([]);
  });

  it("section huérfana (page borrada) → []", async () => {
    getSectionByIdMock.mockResolvedValue({ id: "s1", pageId: "borrada" });
    getPageByIdMock.mockResolvedValue(null);
    await expect(tagsForTranslation("section", "s1", "en")).resolves.toEqual([]);
  });
});
