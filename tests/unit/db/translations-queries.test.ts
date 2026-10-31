/**
 * Unit tests de queries de traducciones (content_translations) con db mockeado.
 * Cubre: getTranslationsFor (short-circuit sin filas), upsertTranslations
 * (ON CONFLICT target 4 + excluded.value per-row), deleteTranslation (boolean),
 * listTranslationsForEntity. localizeRows NO está aquí (vive en cache.ts, W3).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    for (const m of ["from", "where", "values", "onConflictDoUpdate"]) {
      c[m] = jest.fn(() => c);
    }
    c.returning = jest.fn(async () => []);
    return c;
  };

  return {
    db: {
      select: jest.fn(() => makeChain()),
      insert: jest.fn(() => makeChain()),
      delete: jest.fn(() => makeChain()),
    },
  };
});

import { db } from "@/lib/db";
import {
  getTranslationsFor,
  upsertTranslations,
  deleteTranslation,
  listTranslationsForEntity,
} from "@/lib/db/queries/translations";

type Chain = Record<string, jest.Mock>;

/** Select-chain donde `where` es el terminal que resuelve a `rows`. */
function selectChain(rows: unknown[]): Chain {
  const c: any = {};
  c.from = jest.fn(() => c);
  c.where = jest.fn(async () => rows);
  return c;
}

/** Insert-chain: values → onConflictDoUpdate → returning. */
function upsertChain(rows: unknown[]): Chain {
  const c: any = {};
  c.values = jest.fn(() => c);
  c.onConflictDoUpdate = jest.fn(() => c);
  c.returning = jest.fn(async () => rows);
  return c;
}

/** Delete-chain: where → returning. */
function deleteChain(rows: unknown[]): Chain {
  const c: any = {};
  c.where = jest.fn(() => c);
  c.returning = jest.fn(async () => rows);
  return c;
}

const row = { entityId: "p1", field: "title", value: "Hello" };

beforeEach(() => {
  jest.clearAllMocks();
});

describe("getTranslationsFor", () => {
  it("retorna [] sin tocar la DB cuando entityIds está vacío", async () => {
    expect(await getTranslationsFor("page", [], "en")).toEqual([]);
    expect(db.select).not.toHaveBeenCalled();
  });

  it("lee por entityType + entityIds + locale y proyecta entityId/field/value", async () => {
    const chain = selectChain([row]);
    (db.select as jest.Mock).mockReturnValue(chain);

    const result = await getTranslationsFor("page", ["p1", "p2"], "en");

    expect(result).toEqual([row]);
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(chain.from).toHaveBeenCalledTimes(1);
    expect(chain.where).toHaveBeenCalledWith(expect.anything());
  });
});

describe("upsertTranslations", () => {
  it("retorna [] sin tocar la DB cuando rows está vacío", async () => {
    expect(await upsertTranslations([])).toEqual([]);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("inserta las filas y resuelve el conflicto con excluded.value per-row (UNIQUE 4)", async () => {
    const rows = [
      { entityType: "page", entityId: "p1", field: "title", locale: "en", value: "Hello" },
      { entityType: "page", entityId: "p1", field: "seoTitle", locale: "en", value: "Hello SEO" },
    ];
    const chain = upsertChain(rows);
    (db.insert as jest.Mock).mockReturnValue(chain);

    const result = await upsertTranslations(rows as any);

    expect(result).toEqual(rows);
    expect(chain.values).toHaveBeenCalledWith(rows);

    const conflictArg = chain.onConflictDoUpdate.mock.calls[0][0];
    expect(conflictArg.target).toHaveLength(4); // entity_type, entity_id, field, locale
    expect(conflictArg.set.updatedAt).toBeInstanceOf(Date);
    // value debe ser el chunk SQL `excluded.value` (por fila), NUNCA un valor estático:
    const chunk = (conflictArg.set.value as any).queryChunks[0];
    expect(chunk.constructor.name).toBe("StringChunk");
    expect(String(chunk.value)).toBe("excluded.value");

    expect(chain.returning).toHaveBeenCalled();
  });

  it("propaga el error del driver (lo traduce el endpoint a 500)", async () => {
    const chain = upsertChain([]);
    chain.returning.mockRejectedValue(new Error("boom"));
    (db.insert as jest.Mock).mockReturnValue(chain);

    await expect(
      upsertTranslations([{ entityType: "page", entityId: "p1", field: "title", locale: "en", value: "X" }] as any)
    ).rejects.toThrow("boom");
  });
});

describe("deleteTranslation", () => {
  it("retorna true si borró 1 fila", async () => {
    const chain = deleteChain([{ id: "t1" }]);
    (db.delete as jest.Mock).mockReturnValue(chain);

    expect(await deleteTranslation("page", "p1", "title", "en")).toBe(true);
    expect(chain.where).toHaveBeenCalledWith(expect.anything());
    expect(chain.returning).toHaveBeenCalled();
  });

  it("retorna false si la fila no existía", async () => {
    (db.delete as jest.Mock).mockReturnValue(deleteChain([]));
    expect(await deleteTranslation("page", "nope", "title", "en")).toBe(false);
  });
});

describe("listTranslationsForEntity", () => {
  it("lista todas las filas de una entidad para un locale", async () => {
    const chain = selectChain([row]);
    (db.select as jest.Mock).mockReturnValue(chain);

    const result = await listTranslationsForEntity("page", "p1", "en");

    expect(result).toEqual([row]);
    expect(chain.where).toHaveBeenCalledWith(expect.anything());
  });
});
