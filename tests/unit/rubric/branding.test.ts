/**
 * Unit — R2.2 (technical-design §6.1/§8): resolvers de branding puros
 * (100% statements) + `getBrandSettings` con caché mockeada (DB caída →
 * defaults, nunca lanza). Patrón `tests/unit/domain-settings` / ND-10.
 */
import {
  DEFAULT_BRAND_COLOR,
  DEFAULT_BRAND_NAME,
  getBrandSettings,
  resolveBrandColor,
  resolveBrandLogoUrl,
  resolveBrandName,
} from "@/lib/rubric/branding";
import { getCachedSettings } from "@/lib/marketing/cache";

jest.mock("@/lib/marketing/cache", () => ({ getCachedSettings: jest.fn() }));

const mockedGetSettings = getCachedSettings as unknown as jest.Mock;

describe("rubric/branding resolvers (puros, nunca lanzan)", () => {
  it("resolveBrandColor: hex válido → él; inválido/ausente → default", () => {
    expect(resolveBrandColor("#ff0000")).toBe("#ff0000");
    expect(resolveBrandColor("#AbC")).toBe("#AbC");
    expect(resolveBrandColor("  #00ff00  ")).toBe("#00ff00");
    expect(resolveBrandColor("red")).toBe(DEFAULT_BRAND_COLOR);
    expect(resolveBrandColor("#12345")).toBe(DEFAULT_BRAND_COLOR);
    expect(resolveBrandColor("")).toBe(DEFAULT_BRAND_COLOR);
    expect(resolveBrandColor(undefined)).toBe(DEFAULT_BRAND_COLOR);
    expect(resolveBrandColor(42)).toBe(DEFAULT_BRAND_COLOR);
    expect(DEFAULT_BRAND_COLOR).toBe("#3b82f6");
  });

  it("resolveBrandLogoUrl: string no vacío → él; vacío/no-string → null", () => {
    expect(resolveBrandLogoUrl("https://cdn.example.com/logo.png")).toBe(
      "https://cdn.example.com/logo.png"
    );
    expect(resolveBrandLogoUrl("  https://x.test/a.png ")).toBe("https://x.test/a.png");
    expect(resolveBrandLogoUrl("")).toBeNull();
    expect(resolveBrandLogoUrl("   ")).toBeNull();
    expect(resolveBrandLogoUrl(null)).toBeNull();
    expect(resolveBrandLogoUrl(undefined)).toBeNull();
  });

  it("resolveBrandName: no vacío → él; vacío/no-string → literal default", () => {
    expect(resolveBrandName("Mi Org")).toBe("Mi Org");
    expect(resolveBrandName("")).toBe(DEFAULT_BRAND_NAME);
    expect(resolveBrandName(7)).toBe(DEFAULT_BRAND_NAME);
    expect(DEFAULT_BRAND_NAME).toBe("Evaluaciones");
  });
});

describe("rubric/getBrandSettings (nunca lanza)", () => {
  afterEach(() => mockedGetSettings.mockReset());

  it("lee las 3 keys desde la caché", async () => {
    mockedGetSettings.mockResolvedValue({
      brand_color: "#000000",
      brand_logo_url: "https://cdn.example.com/logo.png",
      siteName: "Mi Sitio",
    });
    await expect(getBrandSettings()).resolves.toEqual({
      color: "#000000",
      logoUrl: "https://cdn.example.com/logo.png",
      name: "Mi Sitio",
    });
  });

  it("settings vacíos → defaults", async () => {
    mockedGetSettings.mockResolvedValue({});
    await expect(getBrandSettings()).resolves.toEqual({
      color: DEFAULT_BRAND_COLOR,
      logoUrl: null,
      name: DEFAULT_BRAND_NAME,
    });
  });

  it("caché/DB caída → defaults (try/catch)", async () => {
    mockedGetSettings.mockRejectedValue(new Error("db down"));
    await expect(getBrandSettings()).resolves.toEqual({
      color: DEFAULT_BRAND_COLOR,
      logoUrl: null,
      name: DEFAULT_BRAND_NAME,
    });
  });
});
