/**
 * Unit tests de lib/db/queries/tenant-queries.ts con db mockeado (Fase P —
 * change 2026-11-01-multitenancy). Lookup mínimo sobre public.tenants: fila
 * encontrada, null cuando no existe y propagación de errores del driver.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => ({
  db: { query: { tenants: { findFirst: jest.fn() } } },
}));

import { db } from "@/lib/db";
import { findTenantBySlug } from "@/lib/db/queries/tenant-queries";

const findFirst = db.query.tenants.findFirst as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("findTenantBySlug", () => {
  it("retorna la fila cuando el slug existe", async () => {
    const row = { id: "t1", slug: "acme", status: "ACTIVE" };
    findFirst.mockResolvedValue(row);

    expect(await findTenantBySlug("acme")).toEqual(row);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst.mock.calls[0][0]).toHaveProperty("where"); // filtro por eq(slug)
  });

  it("retorna null cuando el slug no existe (undefined del driver)", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await findTenantBySlug("nope")).toBeNull();
  });

  it("propaga el error del driver (lo maneja el caller → 404/500)", async () => {
    findFirst.mockRejectedValue(new Error("db down"));
    await expect(findTenantBySlug("acme")).rejects.toThrow("db down");
  });
});
