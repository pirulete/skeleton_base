/**
 * Unit tests de queries de rúbricas (rubrics/rubric_levels/rubric_criteria/
 * rubric_descriptors) con db mockeado — Fase R1a (change 2026-11-02-rubricas-pdf).
 * Cubre: createRubric (tx 4 niveles + criterios + descriptors en orden de
 * nivel), listRubrics (clamps + conteos correlacionados + filtro status),
 * getRubricById (detalle completo / null), updateRubric (ND-4 RUBRIC_LOCKED +
 * not_found + reescritura de matriz) y getCriteriaCount.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const query = {
    rubrics: { findFirst: jest.fn(), findMany: jest.fn() },
    rubricLevels: { findMany: jest.fn() },
    rubricCriteria: { findMany: jest.fn() },
    rubricDescriptors: { findMany: jest.fn() },
    evaluations: { findFirst: jest.fn(), findMany: jest.fn() },
  };

  return {
    db: {
      query,
      insert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      select: jest.fn(),
      transaction: jest.fn(),
    },
  };
});

import { db } from "@/lib/db";
import {
  DEFAULT_RUBRIC_LEVELS,
  createRubric,
  listRubrics,
  getRubricById,
  updateRubric,
  getCriteriaCount,
  rubricCountFields,
} from "@/lib/db/queries/rubric";

type Chain = Record<string, jest.Mock>;

/**
 * Chain thenable: todos los métodos del builder devuelven el mismo chain y
 * `await` resuelve a `rows` (los builders de Drizzle son thenables — así se
 * cubren tanto `await insert().values()` como `await ...where()`).
 */
function chain(rows: unknown[] = []): Chain {
  const c: any = {};
  for (const m of [
    "from", "leftJoin", "innerJoin", "where", "orderBy",
    "limit", "offset", "values", "set", "returning",
  ]) {
    c[m] = jest.fn(() => c);
  }
  c.then = (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject);
  return c;
}

/** tx de db.transaction con los mocks por recurso. */
function makeTx() {
  return {
    query: {
      rubrics: { findFirst: jest.fn() },
      rubricLevels: { findMany: jest.fn() },
      rubricCriteria: { findMany: jest.fn() },
    },
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
}

function useTx(tx: ReturnType<typeof makeTx>) {
  (db.transaction as jest.Mock).mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
}

const baseRubric = {
  id: "r1",
  ownerId: "u1",
  title: "Rúbrica de prueba",
  status: "draft" as const,
  createdAt: new Date("2026-11-02T10:00:00Z"),
  updatedAt: new Date("2026-11-02T10:00:00Z"),
};

const criteriaInput = [
  { name: "Participación", descriptors: ["d1", "d2", "d3", "d4"] },
  { name: "Técnica", descriptors: ["d5", "d6", "d7", "d8"] },
];

beforeEach(() => {
  jest.clearAllMocks();
});

describe("createRubric", () => {
  it("ejecuta la tx: rúbrica + 4 niveles + 1 fila de criterio y 4 descriptors por criterio", async () => {
    const tx = makeTx();
    const levels = [3, 0, 2, 1].map((sortOrder) => ({
      id: `lvl-${sortOrder}`,
      rubricId: "r1",
      name: DEFAULT_RUBRIC_LEVELS[sortOrder].name,
      score: DEFAULT_RUBRIC_LEVELS[sortOrder].score,
      sortOrder,
    }));
    const criteriaRows = [
      { id: "c1", rubricId: "r1", name: "Participación", sortOrder: 0 },
      { id: "c2", rubricId: "r1", name: "Técnica", sortOrder: 1 },
    ];
    const rubricChain = chain([baseRubric]);
    const levelsChain = chain(levels);
    const criteria1Chain = chain([criteriaRows[0]]);
    const desc1Chain = chain([]);
    const criteria2Chain = chain([criteriaRows[1]]);
    const desc2Chain = chain([]);
    tx.insert
      .mockReturnValueOnce(rubricChain)
      .mockReturnValueOnce(levelsChain)
      .mockReturnValueOnce(criteria1Chain)
      .mockReturnValueOnce(desc1Chain)
      .mockReturnValueOnce(criteria2Chain)
      .mockReturnValueOnce(desc2Chain);
    useTx(tx);

    const result = await createRubric({ ownerId: "u1", title: baseRubric.title, criteria: criteriaInput });

    expect(result).toEqual(baseRubric);
    expect(tx.insert).toHaveBeenCalledTimes(6); // 1 rubric + 1 levels + 2 criterios + 2 descriptors

    const levelValues = levelsChain.values.mock.calls[0][0] as Array<{ sortOrder: number }>;
    expect(levelValues).toHaveLength(4);
    expect(levelValues.map((l) => l.sortOrder)).toEqual([0, 1, 2, 3]);

    // descriptors[i] cae en level con sortOrder i (el sort defensivo ordena
    // el RETURNING desordenado del mock).
    const desc1 = desc1Chain.values.mock.calls[0][0] as Array<{ criteriaId: string; levelId: string; text: string }>;
    expect(desc1).toHaveLength(4);
    expect(desc1[0]).toEqual({ criteriaId: "c1", levelId: "lvl-0", text: "d1" });
    expect(desc1[3]).toEqual({ criteriaId: "c1", levelId: "lvl-3", text: "d4" });

    const desc2 = desc2Chain.values.mock.calls[0][0] as Array<{ criteriaId: string; levelId: string }>;
    expect(desc2.every((d) => d.criteriaId === "c2")).toBe(true);
  });

  it("la rúbrica nace en status draft", async () => {
    const tx = makeTx();
    const rubricChain = chain([baseRubric]);
    tx.insert.mockReturnValue(rubricChain);
    useTx(tx);

    await createRubric({ ownerId: "u1", title: "T", criteria: [] });

    expect(rubricChain.values).toHaveBeenCalledWith({ ownerId: "u1", title: "T", status: "draft" });
  });
});

describe("listRubrics", () => {
  it("pagina, retorna filas con conteos y total", async () => {
    const rows = [{ ...baseRubric, criteriaCount: 2, levelCount: 4 }];
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain(rows))
      .mockReturnValueOnce(chain([{ count: 7 }]));

    const result = await listRubrics({ limit: 50, offset: 0 });

    expect(result.total).toBe(7);
    expect(result.rubrics).toHaveLength(1);
    expect(result.rubrics[0]).toMatchObject({ criteriaCount: 2, levelCount: 4 });
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 0 }]));

    await listRubrics({ limit: 999, offset: -5 });

    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(rowsChain.limit).toHaveBeenCalledWith(100);
    expect(rowsChain.offset).toHaveBeenCalledWith(0);
  });

  it("aplica filtro de status cuando se pasa", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 0 }]));

    await listRubrics({ status: "active" });

    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(rowsChain.where).toHaveBeenCalledWith(expect.anything());
    const countChain = (db.select as jest.Mock).mock.results[1].value as Chain;
    expect(countChain.where).toHaveBeenCalledWith(expect.anything());
  });

  it("select incluye los campos de conteo correlacionados (rubricCountFields)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 0 }]));

    await listRubrics();

    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(rowsChain.from).toHaveBeenCalled();
    // La calificación del subquery se verifica contra el builder REAL en
    // tests/unit/db/rubric-counts-sql.test.ts (regresión drizzle 0.45.2).
    expect(Object.keys(rubricCountFields)).toEqual(["criteriaCount", "levelCount"]);
  });
});

describe("getRubricById", () => {
  it("retorna null si la rúbrica no existe (sin queries extra)", async () => {
    (db.query.rubrics.findFirst as jest.Mock).mockResolvedValue(undefined);

    expect(await getRubricById("nope")).toBeNull();
    expect(db.query.rubricLevels.findMany).not.toHaveBeenCalled();
    expect(db.select).not.toHaveBeenCalled();
  });

  it("retorna rúbrica + niveles + criterios + descriptors", async () => {
    (db.query.rubrics.findFirst as jest.Mock).mockResolvedValue(baseRubric);
    (db.query.rubricLevels.findMany as jest.Mock).mockResolvedValue([
      { id: "lvl-0", sortOrder: 0 },
      { id: "lvl-1", sortOrder: 1 },
    ]);
    (db.query.rubricCriteria.findMany as jest.Mock).mockResolvedValue([
      { id: "c1", sortOrder: 0 },
      { id: "c2", sortOrder: 1 },
    ]);
    (db.select as jest.Mock).mockReturnValueOnce(
      chain([{ id: "d1", criteriaId: "c1", levelId: "lvl-0", text: "t" }])
    );

    const detail = await getRubricById("r1");

    expect(detail?.rubric).toEqual(baseRubric);
    expect(detail?.levels).toHaveLength(2);
    expect(detail?.criteria).toHaveLength(2);
    expect(detail?.descriptors).toHaveLength(1);
    const sel = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(sel.innerJoin).toHaveBeenCalledTimes(1);
    expect(sel.where).toHaveBeenCalled();
  });
});

describe("updateRubric", () => {
  it("not_found si la rúbrica no existe (sin tocar nada)", async () => {
    const tx = makeTx();
    tx.query.rubrics.findFirst.mockResolvedValue(undefined);
    useTx(tx);

    const result = await updateRubric("nope", { title: "X" });

    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("ND-4 RUBRIC_LOCKED: criteria + evaluaciones existentes → aborta antes de mutar", async () => {
    const tx = makeTx();
    tx.query.rubrics.findFirst.mockResolvedValue(baseRubric);
    tx.select.mockReturnValueOnce(chain([{ count: 3 }]));
    useTx(tx);

    const result = await updateRubric("r1", { criteria: criteriaInput });

    expect(result).toEqual({ ok: false, reason: "rubric_locked" });
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("sin criteria: updatea title/status en la tx y no toca la matriz", async () => {
    const tx = makeTx();
    tx.query.rubrics.findFirst.mockResolvedValue(baseRubric);
    const updateChain = chain([{ ...baseRubric, title: "Nuevo", status: "active" }]);
    tx.update.mockReturnValueOnce(updateChain);
    useTx(tx);

    const result = await updateRubric("r1", { title: "Nuevo", status: "active" });

    expect(result).toEqual({ ok: true, rubric: { ...baseRubric, title: "Nuevo", status: "active" } });
    const setArg = updateChain.set.mock.calls[0][0];
    expect(setArg.title).toBe("Nuevo");
    expect(setArg.status).toBe("active");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(tx.delete).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled(); // sin count de evaluaciones
  });

  it("con criteria sin evaluaciones: delete (cascade descriptors) + reinsert en la tx", async () => {
    const tx = makeTx();
    tx.query.rubrics.findFirst.mockResolvedValue(baseRubric);
    tx.select.mockReturnValueOnce(chain([{ count: 0 }]));
    tx.query.rubricLevels.findMany.mockResolvedValue([
      { id: "lvl-0", sortOrder: 0 },
      { id: "lvl-1", sortOrder: 1 },
      { id: "lvl-2", sortOrder: 2 },
      { id: "lvl-3", sortOrder: 3 },
    ]);
    tx.update.mockReturnValueOnce(chain([baseRubric]));
    const criteria1Chain = chain([{ id: "c1" }]);
    const desc1Chain = chain([]);
    const criteria2Chain = chain([{ id: "c2" }]);
    const desc2Chain = chain([]);
    tx.insert
      .mockReturnValueOnce(criteria1Chain)
      .mockReturnValueOnce(desc1Chain)
      .mockReturnValueOnce(criteria2Chain)
      .mockReturnValueOnce(desc2Chain);
    tx.delete.mockReturnValueOnce(chain([]));
    useTx(tx);

    const result = await updateRubric("r1", { criteria: criteriaInput });

    expect(result.ok).toBe(true);
    expect(tx.delete).toHaveBeenCalledTimes(1);
    expect(tx.insert).toHaveBeenCalledTimes(4);
    const desc = desc1Chain.values.mock.calls[0][0] as Array<{ levelId: string; text: string }>;
    expect(desc[0]).toMatchObject({ levelId: "lvl-0", text: "d1" });
    const criteriaValues = criteria2Chain.values.mock.calls[0][0];
    expect(criteriaValues).toMatchObject({ rubricId: "r1", name: "Técnica", sortOrder: 1 });
  });
});

describe("getCriteriaCount", () => {
  it("retorna count(*)::int de criterios de la rúbrica", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(chain([{ count: 5 }]));
    expect(await getCriteriaCount("r1")).toBe(5);

    const sel = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(sel.from).toHaveBeenCalled();
    expect(sel.where).toHaveBeenCalled();
  });
});
