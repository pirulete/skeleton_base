/**
 * Tests del domain block profile_grid (viajan al clon con --domain-block profiles).
 * Cubre: defaults/rechazo del schema vía parseBlockConfig + safeProfiles → [] con DB caída.
 * @jest-environment node
 */
import { parseBlockConfig } from "@/lib/marketing/schemas";

jest.mock("next/cache", () => ({
  unstable_cache: jest.fn((fn: () => unknown) => fn),
}));

jest.mock("@/lib/db", () => ({
  db: {
    select: () => {
      throw new Error("DB caída");
    },
  },
}));

import { safeProfiles, DOMAIN_CACHE_TAGS } from "@/lib/marketing/domain-cache";

describe("profile_grid schema (parseBlockConfig)", () => {
  it("aplica defaults: limit 6, columns 3", () => {
    const result = parseBlockConfig("profile_grid", {});
    expect(result.ok).toBe(true);
    if (result.ok) {
      const data = result.data as { limit: number; columns: number };
      expect(data.limit).toBe(6);
      expect(data.columns).toBe(3);
    }
  });

  it("acepta config válida con title y limit", () => {
    const result = parseBlockConfig("profile_grid", { title: "Equipo", limit: 4, columns: 2 });
    expect(result.ok).toBe(true);
  });

  it("rechaza limit fuera de rango (0 y 99)", () => {
    expect(parseBlockConfig("profile_grid", { limit: 0 }).ok).toBe(false);
    expect(parseBlockConfig("profile_grid", { limit: 99 }).ok).toBe(false);
  });
});

describe("safeProfiles", () => {
  it("devuelve [] cuando la query lanza (DB caída)", async () => {
    await expect(safeProfiles({ limit: 6 })).resolves.toEqual([]);
  });

  it("expone el cache tag propio domain:profiles", () => {
    expect(DOMAIN_CACHE_TAGS.profiles).toBe("domain:profiles");
  });
});
