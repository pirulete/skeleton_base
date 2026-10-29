/**
 * Unit — domain settings (AC3): resolvers puros + nunca lanza.
 * Mockea la caché de settings: DB caída → defaults, sin throw.
 */
import {
  DEFAULT_CONTACT_EMAIL,
  getPublicDomainSettings,
  resolveContactEmail,
  resolveGtmId,
  resolveMaintenanceMode,
} from "@/lib/marketing/domain-settings";
import { getCachedSettings } from "@/lib/marketing/cache";

jest.mock("@/lib/marketing/cache", () => ({
  getCachedSettings: jest.fn(),
}));

const getCachedSettingsMock = getCachedSettings as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("resolveContactEmail", () => {
  it("setting no vacío gana sobre el fallback", () => {
    expect(resolveContactEmail("ops@acme.dev")).toBe("ops@acme.dev");
    expect(resolveContactEmail("  ops@acme.dev  ")).toBe("ops@acme.dev");
  });

  it('"" y whitespace → fallback literal (unset)', () => {
    expect(resolveContactEmail("")).toBe(DEFAULT_CONTACT_EMAIL);
    expect(resolveContactEmail("   ")).toBe(DEFAULT_CONTACT_EMAIL);
    expect(resolveContactEmail(undefined)).toBe(DEFAULT_CONTACT_EMAIL);
    expect(resolveContactEmail(null)).toBe(DEFAULT_CONTACT_EMAIL);
    expect(resolveContactEmail({ no: "string" })).toBe(DEFAULT_CONTACT_EMAIL);
  });

  it("acepta fallback custom", () => {
    expect(resolveContactEmail("", "soporte@acme.dev")).toBe("soporte@acme.dev");
  });
});

describe("resolveGtmId", () => {
  it("setting gana sobre la env (D2)", () => {
    expect(resolveGtmId("GTM-SETTING", "GTM-ENV")).toBe("GTM-SETTING");
    expect(resolveGtmId("  GTM-SETTING ", "GTM-ENV")).toBe("GTM-SETTING");
  });

  it('setting "" → env; env vacía → null', () => {
    expect(resolveGtmId("", "GTM-ENV")).toBe("GTM-ENV");
    expect(resolveGtmId("   ", "GTM-ENV")).toBe("GTM-ENV");
    expect(resolveGtmId("", "")).toBeNull();
    expect(resolveGtmId("", "   ")).toBeNull();
    expect(resolveGtmId(undefined, undefined)).toBeNull();
  });
});

describe("resolveMaintenanceMode", () => {
  it('solo === true es true; todo lo demás false', () => {
    expect(resolveMaintenanceMode(true)).toBe(true);
    expect(resolveMaintenanceMode("true")).toBe(false);
    expect(resolveMaintenanceMode("")).toBe(false);
    expect(resolveMaintenanceMode(undefined)).toBe(false);
  });
});

describe("getPublicDomainSettings (AC3 — nunca lanza)", () => {
  it("lee las 3 keys snake_case desde settings", async () => {
    getCachedSettingsMock.mockResolvedValueOnce({
      contact_email: "ops@acme.dev",
      gtm_id: "GTM-ABC123",
      maintenance_mode: true,
    });
    await expect(getPublicDomainSettings()).resolves.toEqual({
      gtmId: "GTM-ABC123",
      contactEmail: "ops@acme.dev",
      maintenanceMode: true,
    });
  });

  it("settings vacíos → defaults (empty string = unset)", async () => {
    getCachedSettingsMock.mockResolvedValueOnce({
      contact_email: "",
      gtm_id: "",
      maintenance_mode: false,
    });
    const result = await getPublicDomainSettings();
    expect(result.contactEmail).toBe(DEFAULT_CONTACT_EMAIL);
    expect(result.gtmId).toBeNull();
    expect(result.maintenanceMode).toBe(false);
  });

  it("DB falla → defaults sin throw", async () => {
    getCachedSettingsMock.mockRejectedValueOnce(new Error("DB caída"));
    await expect(getPublicDomainSettings()).resolves.toEqual({
      gtmId: null,
      contactEmail: DEFAULT_CONTACT_EMAIL,
      maintenanceMode: false,
    });
  });
});
