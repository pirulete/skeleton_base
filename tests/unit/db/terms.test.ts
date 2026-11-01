/**
 * Unit tests de queries de Terms & Conditions con db mockeado.
 * Cubre: requiresTermsAcceptance (true/false/graceful), acceptTermsVersion,
 * createTermsVersion, publishTermsVersion, getTermsVersionsWithCounts,
 * getTermsVersionById, updateTermsVersion, getAcceptancesByVersion.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    c.from = jest.fn(() => c);
    c.innerJoin = jest.fn(() => c);
    c.leftJoin = jest.fn(() => c);
    c.where = jest.fn(() => c);
    c.orderBy = jest.fn(() => c);
    c.groupBy = jest.fn(() => c);
    c.limit = jest.fn(() => c);
    c.offset = jest.fn(() => c);
    c.values = jest.fn(() => c);
    c.set = jest.fn(() => c);
    c.returning = jest.fn(async () => []);
    return c;
  };

  const selectChain = makeChain();
  const insertChain = makeChain();
  const updateChain = makeChain();

  return {
    db: {
      query: {
        termsVersions: { findFirst: jest.fn(), findMany: jest.fn() },
        userTermsAcceptance: { findFirst: jest.fn() },
      },
      select: jest.fn(() => selectChain),
      insert: jest.fn(() => insertChain),
      update: jest.fn(() => updateChain),
      transaction: jest.fn(async (cb: any) => cb({
        update: jest.fn(() => updateChain),
      })),
    },
  };
});

import { db } from "@/lib/db";
import {
  requiresTermsAcceptance,
  hasUserAcceptedCurrentTerms,
  acceptTermsVersion,
  createTermsVersion,
  publishTermsVersion,
  getTermsVersionsWithCounts,
  getTermsVersionById,
  updateTermsVersion,
  getAcceptancesByVersion,
} from "@/lib/db/queries/terms";

type Chain = Record<string, jest.Mock>;

const selectChain = (db.select as jest.Mock)() as Chain;
const insertChain = (db.insert as jest.Mock)() as Chain;
const updateChain = (db.update as jest.Mock)() as Chain;

function resetChain(c: Chain) {
  for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "groupBy", "limit", "offset", "values", "set"]) {
    (c[m] as jest.Mock).mockImplementation(() => c);
  }
  c.returning.mockImplementation(async () => []);
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChain(selectChain);
  resetChain(insertChain);
  resetChain(updateChain);
  (db.select as jest.Mock).mockImplementation(() => selectChain);
  (db.insert as jest.Mock).mockImplementation(() => insertChain);
  (db.update as jest.Mock).mockImplementation(() => updateChain);
});

describe("requiresTermsAcceptance", () => {
  it("retorna false si no hay versión current", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await requiresTermsAcceptance("u1")).toBe(false);
  });

  it("retorna true si el usuario ACTIVE no ha aceptado la versión current", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue({ id: "v1", isCurrent: 1 });
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await requiresTermsAcceptance("u1")).toBe(true);
  });

  it("retorna false si el usuario ya aceptó la versión current", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue({ id: "v1", isCurrent: 1 });
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue({ id: "a1" });
    expect(await requiresTermsAcceptance("u1")).toBe(false);
  });

  it("graceful degradation: retorna false si la query falla (tabla no migrada)", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockRejectedValue(new Error("relation does not exist"));
    expect(await requiresTermsAcceptance("u1")).toBe(false);
  });
});

describe("hasUserAcceptedCurrentTerms", () => {
  it("retorna true si no hay versión current (nada que aceptar)", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await hasUserAcceptedCurrentTerms("u1")).toBe(true);
  });

  it("retorna true si el usuario aceptó la versión current", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue({ id: "v1", isCurrent: 1 });
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue({ id: "a1" });
    expect(await hasUserAcceptedCurrentTerms("u1")).toBe(true);
  });

  it("retorna false si hay versión current pero el usuario no aceptó", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue({ id: "v1", isCurrent: 1 });
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await hasUserAcceptedCurrentTerms("u1")).toBe(false);
  });
});

describe("acceptTermsVersion", () => {
  it("retorna la aceptación existente sin insertar duplicado", async () => {
    const existing = { id: "a1", userId: "u1", termsVersionId: "v1" };
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue(existing);
    const result = await acceptTermsVersion("u1", "v1");
    expect(result).toEqual(existing);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("inserta una nueva aceptación si no existe", async () => {
    (db.query.userTermsAcceptance.findFirst as jest.Mock).mockResolvedValue(undefined);
    const row = { id: "a1", userId: "u1", termsVersionId: "v1" };
    insertChain.returning.mockResolvedValue([row]);
    const result = await acceptTermsVersion("u1", "v1", "1.2.3.4", "UA");
    expect(result).toEqual(row);
    expect(db.insert).toHaveBeenCalled();
  });
});

describe("createTermsVersion", () => {
  it("asigna versionNumber = max + 1", async () => {
    selectChain.from.mockResolvedValue([{ max: 3 }]);
    const row = { id: "v1", versionNumber: 4 };
    insertChain.returning.mockResolvedValue([row]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });
    const result = await createTermsVersion({ title: "T", content: "C", createdBy: "u1" });
    expect(result).toEqual(row);
    expect(values[0].versionNumber).toBe(4);
  });
});

describe("publishTermsVersion", () => {
  it("desmarca current previo y publica la versión", async () => {
    const published = { id: "v2", isCurrent: 1, publishedAt: new Date() };
    updateChain.returning.mockResolvedValue([published]);
    const result = await publishTermsVersion("v2");
    expect(result).toEqual(published);
    expect(db.transaction).toHaveBeenCalled();
  });
});

describe("getTermsVersionsWithCounts", () => {
  it("adjunta acceptanceCount por versión", async () => {
    (db.query.termsVersions.findMany as jest.Mock).mockResolvedValue([
      { id: "v1", versionNumber: 2, creator: { firstName: "A", lastName: "B" } },
      { id: "v2", versionNumber: 1, creator: null },
    ]);
    selectChain.groupBy.mockResolvedValue([
      { termsVersionId: "v1", count: 5 },
    ]);
    const result = await getTermsVersionsWithCounts();
    expect(result[0].acceptanceCount).toBe(5);
    expect(result[1].acceptanceCount).toBe(0);
  });
});

describe("getTermsVersionById", () => {
  it("retorna la versión por id", async () => {
    const version = { id: "v1", versionNumber: 1, title: "T" };
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue(version);
    expect(await getTermsVersionById("v1")).toEqual(version);
    const args = (db.query.termsVersions.findFirst as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeDefined();
  });

  it("retorna undefined si no existe", async () => {
    (db.query.termsVersions.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await getTermsVersionById("nope")).toBeUndefined();
  });
});

describe("updateTermsVersion", () => {
  it("aplica el patch con updatedAt y retorna la fila", async () => {
    const updated = { id: "v1", title: "Editado", content: "Nuevo" };
    updateChain.returning.mockResolvedValue([updated]);
    const sets: any[] = [];
    (updateChain.set as jest.Mock).mockImplementation((v: any) => {
      sets.push(v);
      return updateChain;
    });

    const result = await updateTermsVersion("v1", { title: "Editado", content: "Nuevo" });

    expect(result).toEqual(updated);
    expect(sets[0]).toMatchObject({ title: "Editado", content: "Nuevo" });
    expect(sets[0].updatedAt).toBeInstanceOf(Date);
    expect(db.update).toHaveBeenCalled();
  });

  it("ignora campos undefined (patch parcial)", async () => {
    updateChain.returning.mockResolvedValue([{ id: "v1", summary: null }]);
    const sets: any[] = [];
    (updateChain.set as jest.Mock).mockImplementation((v: any) => {
      sets.push(v);
      return updateChain;
    });

    await updateTermsVersion("v1", { summary: null });
    expect(sets[0]).toMatchObject({ summary: null });
    expect(sets[0].title).toBeUndefined();
  });

  it("retorna undefined si el id no existe", async () => {
    updateChain.returning.mockResolvedValue([]);
    expect(await updateTermsVersion("nope", { title: "X" })).toBeUndefined();
  });
});

describe("getAcceptancesByVersion", () => {
  function makeAcceptancesChains(rows: unknown[], total: number) {
    const listChain: Chain = {} as any;
    for (const m of ["from", "leftJoin", "where", "orderBy", "limit"]) {
      (listChain[m] as any) = jest.fn(() => listChain);
    }
    listChain.offset = jest.fn(async () => rows);

    const countChain: Chain = {} as any;
    countChain.from = jest.fn(() => countChain);
    countChain.where = jest.fn(async () => [{ count: total }]);

    return { listChain, countChain };
  }

  it("pagina, join a users y retorna acceptances + total", async () => {
    const rows = [
      {
        id: "a1",
        userId: "u1",
        email: "u1@example.com",
        firstName: "Ana",
        lastName: "Pérez",
        ipAddress: "1.2.3.4",
        acceptedAt: new Date(),
      },
    ];
    const { listChain, countChain } = makeAcceptancesChains(rows, 1);
    (db.select as jest.Mock)
      .mockImplementationOnce(() => listChain)
      .mockImplementationOnce(() => countChain);

    const result = await getAcceptancesByVersion("v1", 20, 0);

    expect(result.acceptances).toEqual(rows);
    expect(result.total).toBe(1);
    expect(listChain.leftJoin).toHaveBeenCalled();
    expect(listChain.limit).toHaveBeenCalledWith(20);
    expect(listChain.offset).toHaveBeenCalledWith(0);
    expect(countChain.where).toHaveBeenCalled();
  });

  it("clamp: limit a [1..100] default 20 y offset a >=0", async () => {
    const { listChain, countChain } = makeAcceptancesChains([], 0);
    (db.select as jest.Mock)
      .mockImplementationOnce(() => listChain)
      .mockImplementationOnce(() => countChain);

    const result = await getAcceptancesByVersion("v1", 999, -5);

    expect(result.acceptances).toEqual([]);
    expect(result.total).toBe(0);
    expect(listChain.limit).toHaveBeenCalledWith(100);
    expect(listChain.offset).toHaveBeenCalledWith(0);
  });

  it("aplica where por versionId en list y count", async () => {
    const { listChain, countChain } = makeAcceptancesChains([], 0);
    (db.select as jest.Mock)
      .mockImplementationOnce(() => listChain)
      .mockImplementationOnce(() => countChain);

    await getAcceptancesByVersion("v9");

    expect(listChain.where).toHaveBeenCalled();
    expect(countChain.where).toHaveBeenCalled();
    expect(listChain.limit).toHaveBeenCalledWith(20);
  });
});
