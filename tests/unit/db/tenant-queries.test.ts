/**
 * Unit tests de lib/db/queries/tenant-queries.ts con db mockeado (Fase P —
 * change 2026-11-01-multitenancy; CRUD Fase Q). Lookup por slug, listado
 * paginado con clamp, create/update con `.returning()` y propagación de
 * errores del driver.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  // Hojas de las cadenas Drizzle: se exponen para poder presetearlas en tests.
  const insertReturning = jest.fn();
  const insertValues = jest.fn(() => ({ returning: insertReturning }));
  const insert = jest.fn(() => ({ values: insertValues }));
  const updateReturning = jest.fn();
  const updateWhere = jest.fn(() => ({ returning: updateReturning }));
  const updateSet = jest.fn(() => ({ where: updateWhere }));
  const update = jest.fn(() => ({ set: updateSet }));
  const selectFrom = jest.fn(() => [{ total: 0 }]);
  const select = jest.fn(() => ({ from: selectFrom }));
  return {
    db: {
      query: { tenants: { findFirst: jest.fn(), findMany: jest.fn() } },
      insert,
      update,
      select,
      __leaves: { insertReturning, insertValues, updateReturning, updateSet, selectFrom },
    },
  };
});

import { db } from "@/lib/db";
import {
  createTenant,
  findTenantBySlug,
  getTenantById,
  listTenants,
  updateTenant,
} from "@/lib/db/queries/tenant-queries";

type Leaves = {
  insertReturning: jest.Mock;
  insertValues: jest.Mock;
  updateReturning: jest.Mock;
  updateSet: jest.Mock;
  selectFrom: jest.Mock;
};

const findFirst = db.query.tenants.findFirst as unknown as jest.Mock;
const findMany = db.query.tenants.findMany as unknown as jest.Mock;
const insert = db.insert as unknown as jest.Mock;
const update = db.update as unknown as jest.Mock;
const leaves = (db as unknown as { __leaves: Leaves }).__leaves;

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

describe("listTenants (Fase Q)", () => {
  it("retorna tenants + total desde las dos queries", async () => {
    const rows = [{ id: "t1", slug: "acme" }];
    findMany.mockResolvedValue(rows);
    leaves.selectFrom.mockResolvedValueOnce([{ total: 7 }]);

    const result = await listTenants({ limit: 20, offset: 40 });
    expect(result).toEqual({ tenants: rows, total: 7 });
    expect(findMany.mock.calls[0][0]).toMatchObject({ limit: 20, offset: 40 });
  });

  it("acota limit a 1..100 y offset a ≥0 (como los otros listados)", async () => {
    findMany.mockResolvedValue([]);
    leaves.selectFrom.mockResolvedValue([{ total: 0 }]);

    await listTenants({ limit: 500, offset: -10 });
    expect(findMany.mock.calls[0][0]).toMatchObject({ limit: 100, offset: 0 });

    await listTenants({ limit: 0, offset: 0 });
    expect(findMany.mock.calls[1][0]).toMatchObject({ limit: 1, offset: 0 });
  });

  it("defaults limit=50 offset=0", async () => {
    findMany.mockResolvedValue([]);
    leaves.selectFrom.mockResolvedValue([{ total: 0 }]);

    await listTenants();
    expect(findMany.mock.calls[0][0]).toMatchObject({ limit: 50, offset: 0 });
  });

  it("propaga el error del driver", async () => {
    findMany.mockRejectedValue(new Error("db down"));
    await expect(listTenants()).rejects.toThrow("db down");
  });
});

describe("getTenantById (Fase Q)", () => {
  it("retorna la fila por id", async () => {
    const row = { id: "t1", slug: "acme" };
    findFirst.mockResolvedValue(row);
    expect(await getTenantById("t1")).toEqual(row);
  });

  it("retorna null si no existe", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getTenantById("nope")).toBeNull();
  });
});

describe("createTenant (Fase Q)", () => {
  it("inserta slug/name y devuelve la fila de .returning()", async () => {
    const row = { id: "t1", slug: "acme", name: "Acme", status: "ACTIVE" };
    leaves.insertReturning.mockResolvedValueOnce([row]);

    expect(await createTenant({ slug: "acme", name: "Acme" })).toEqual(row);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(leaves.insertValues).toHaveBeenCalledWith({ slug: "acme", name: "Acme" });
  });

  it("propaga la violación 23505 (la traduce el endpoint a 409)", async () => {
    const err = Object.assign(new Error("duplicate key"), { code: "23505" });
    leaves.insertReturning.mockRejectedValueOnce(err);
    await expect(createTenant({ slug: "acme" })).rejects.toMatchObject({ code: "23505" });
  });
});

describe("updateTenant (Fase Q)", () => {
  it("patch parcial con updatedAt renovado y devuelve la fila", async () => {
    const row = { id: "t1", slug: "acme", status: "SUSPENDED" };
    leaves.updateReturning.mockResolvedValueOnce([row]);

    expect(await updateTenant("t1", { status: "SUSPENDED" })).toEqual(row);
    expect(update).toHaveBeenCalledTimes(1);
    const payload = leaves.updateSet.mock.calls[0][0];
    expect(payload).toMatchObject({ status: "SUSPENDED" });
    expect(payload.updatedAt).toBeInstanceOf(Date);
  });

  it("retorna null cuando el id no existe (returning vacío)", async () => {
    leaves.updateReturning.mockResolvedValueOnce([]);
    expect(await updateTenant("nope", { name: "x" })).toBeNull();
  });
});
