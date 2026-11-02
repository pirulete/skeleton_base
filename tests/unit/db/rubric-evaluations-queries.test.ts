/**
 * Unit tests de queries de evaluaciones (evaluations + evaluation_scores) con
 * db mockeado — Fase R1a (change 2026-11-02-rubricas-pdf).
 * Cubre: createEvaluation (draft), listEvaluations (joins + clamps),
 * getEvaluationById (scores enriquecidos / null), updateEvaluationScores
 * (tx draft-only + totalScore), publishEvaluation (§4.5: versionado COALESCE
 * MAX+1, hard-block INCOMPLETE+missingCriteria, ND-13 UPDATE condicionado a
 * draft, 23505 → version_conflict FUERA de la tx, warning ALREADY_PUBLISHED),
 * countMissingCriteria, listEvaluationSeries, getCoverage,
 * listSubjectEvaluations y getSubjectEvaluationById (anti-IDOR → null).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const query = {
    evaluations: { findFirst: jest.fn(), findMany: jest.fn() },
    rubrics: { findFirst: jest.fn(), findMany: jest.fn() },
    rubricLevels: { findMany: jest.fn() },
    rubricCriteria: { findMany: jest.fn() },
  };

  return {
    db: {
      query,
      insert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      select: jest.fn(),
      selectDistinct: jest.fn(),
      transaction: jest.fn(),
    },
  };
});

import { db } from "@/lib/db";
import {
  createEvaluation,
  listEvaluations,
  getEvaluationById,
  updateEvaluationScores,
  countMissingCriteria,
  publishEvaluation,
  listEvaluationSeries,
  getCoverage,
  listSubjectEvaluations,
  getSubjectEvaluationById,
} from "@/lib/db/queries/evaluations";

type Chain = Record<string, jest.Mock>;

/** Chain thenable: `await` resuelve a `rows` (patrón Drizzle builder). */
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

/** Chain cuyo `await` rechaza (simula error del driver dentro de la tx). */
function rejectingChain(error: unknown): Chain {
  const c: any = chain([]);
  c.then = (resolve: any, reject: any) => Promise.reject(error).then(resolve, reject);
  return c;
}

function makeTx() {
  return {
    query: { evaluations: { findFirst: jest.fn() } },
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
}

function useTx(tx: ReturnType<typeof makeTx>) {
  (db.transaction as jest.Mock).mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
}

const draftEvaluation = {
  id: "e1",
  subjectId: "s1",
  evaluatorId: "u1",
  rubricId: "r1",
  status: "draft" as const,
  version: null,
  totalScore: 0,
  maxScore: null,
  globalComment: null,
  publishedAt: null,
  createdAt: new Date("2026-11-02T10:00:00Z"),
  updatedAt: new Date("2026-11-02T10:00:00Z"),
};

const enrichedScore = {
  criteriaId: "c1",
  criterionName: "Participación",
  levelId: "lvl-0",
  levelName: "Excelente",
  score: 4,
  comment: "ok",
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("createEvaluation", () => {
  it("inserta en status draft y retorna la fila", async () => {
    const chainInsert = chain([draftEvaluation]);
    (db.insert as jest.Mock).mockReturnValueOnce(chainInsert);

    const result = await createEvaluation({ subjectId: "s1", rubricId: "r1", evaluatorId: "u1" });

    expect(result).toEqual(draftEvaluation);
    expect(chainInsert.values).toHaveBeenCalledWith({
      subjectId: "s1",
      rubricId: "r1",
      evaluatorId: "u1",
      status: "draft",
    });
  });
});

describe("listEvaluations", () => {
  it("pagina, une subjectName/rubricTitle y retorna total", async () => {
    const rows = [{
      id: "e1", subjectId: "s1", subjectName: "Ana Pérez", rubricId: "r1",
      rubricTitle: "Rúbrica", status: "published" as const, version: 2,
      totalScore: 10, maxScore: 16, updatedAt: draftEvaluation.updatedAt,
    }];
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain(rows))
      .mockReturnValueOnce(chain([{ count: 4 }]));

    const result = await listEvaluations({ limit: 20, offset: 0 });

    expect(result.total).toBe(4);
    expect(result.evaluations[0]).toMatchObject({ subjectName: "Ana Pérez", rubricTitle: "Rúbrica" });
    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(rowsChain.leftJoin).toHaveBeenCalledTimes(2); // users + rubrics
  });

  it("recorta limit/offset y aplica filtros status/subjectId/rubricId", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([{ count: 0 }]));

    await listEvaluations({ limit: 500, offset: -1, status: "draft", subjectId: "s1", rubricId: "r1" });

    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(rowsChain.limit).toHaveBeenCalledWith(100);
    expect(rowsChain.offset).toHaveBeenCalledWith(0);
    expect(rowsChain.where).toHaveBeenCalledTimes(1); // where compuesto (no llamado por join)
    const countChain = (db.select as jest.Mock).mock.results[1].value as Chain;
    expect(countChain.where).toHaveBeenCalledWith(expect.anything()); // mismo where que las filas
  });
});

describe("getEvaluationById", () => {
  it("null si no existe (sin query de scores)", async () => {
    (db.query.evaluations.findFirst as jest.Mock).mockResolvedValue(undefined);

    expect(await getEvaluationById("nope")).toBeNull();
    expect(db.select).not.toHaveBeenCalled();
  });

  it("retorna evaluación + scores enriquecidos agrupados", async () => {
    (db.query.evaluations.findFirst as jest.Mock).mockResolvedValue(draftEvaluation);
    (db.select as jest.Mock).mockReturnValueOnce(
      chain([
        { evaluationId: "e1", ...enrichedScore },
        { evaluationId: "e1", criteriaId: "c2", criterionName: "Técnica", levelId: "lvl-1", levelName: "Bueno", score: 3, comment: null },
      ])
    );

    const detail = await getEvaluationById("e1");

    expect(detail?.evaluation).toEqual(draftEvaluation);
    expect(detail?.scores).toHaveLength(2);
    expect(detail?.scores[0]).toMatchObject({ criterionName: "Participación", score: 4 });
    const sel = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(sel.innerJoin).toHaveBeenCalledTimes(2); // rubric_criteria + rubric_levels
  });
});

describe("updateEvaluationScores", () => {
  it("null si no existe o no es draft (handler → 404/409), sin tocar scores", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue({ ...draftEvaluation, status: "published" });
    useTx(tx);

    expect(await updateEvaluationScores("e1", { scores: [] })).toBeNull();
    expect(tx.delete).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("tx draft-only: borra el set, inserta con score resuelto desde rubric_levels y recalcula totalScore", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue(draftEvaluation);
    tx.select.mockReturnValueOnce(chain([
      { id: "lvl-0", score: 4 },
      { id: "lvl-1", score: 3 },
    ]));
    tx.delete.mockReturnValueOnce(chain([]));
    const insertChain = chain([]);
    tx.insert.mockReturnValueOnce(insertChain);
    const updateChain = chain([{ ...draftEvaluation, totalScore: 7 }]);
    tx.update.mockReturnValueOnce(updateChain);
    useTx(tx);

    const result = await updateEvaluationScores("e1", {
      scores: [
        { criteriaId: "c1", levelId: "lvl-0", comment: "bien" },
        { criteriaId: "c2", levelId: "lvl-1" },
      ],
      globalComment: "Global",
    });

    expect(result).toMatchObject({ totalScore: 7 });
    expect(tx.delete).toHaveBeenCalledTimes(1);
    const inserted = insertChain.values.mock.calls[0][0] as Array<{ score: number; comment: string | null }>;
    expect(inserted.map((s) => s.score)).toEqual([4, 3]);
    expect(inserted[0].comment).toBe("bien");
    expect(inserted[1].comment).toBeNull();
    const setArg = updateChain.set.mock.calls[0][0];
    expect(setArg.totalScore).toBe(7);
    expect(setArg.globalComment).toBe("Global");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
  });

  it("scores vacíos: borra el set y totalScore 0 (sin insert)", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue(draftEvaluation);
    tx.delete.mockReturnValueOnce(chain([]));
    tx.update.mockReturnValueOnce(chain([{ ...draftEvaluation, totalScore: 0 }]));
    useTx(tx);

    const result = await updateEvaluationScores("e1", { scores: [] });

    expect(result).toMatchObject({ totalScore: 0 });
    expect(tx.select).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });
});

describe("countMissingCriteria", () => {
  it("cuenta criterios de la rúbrica sin score para la evaluación", async () => {
    const tx = makeTx();
    tx.select.mockReturnValueOnce(chain([{ count: 3 }]));

    expect(await countMissingCriteria(tx as any, "r1", "e1")).toBe(3);
    const sel = tx.select.mock.results[0].value as Chain;
    expect(sel.leftJoin).toHaveBeenCalledTimes(1);
    expect(sel.where).toHaveBeenCalled();
  });
});

describe("publishEvaluation", () => {
  /** tx preparado para llegar al paso 4 (post hard-block). */
  function publishTx(opts: { max: number; criteriaCount: number; priorPublished: number }) {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue(draftEvaluation);
    tx.select
      .mockReturnValueOnce(chain([{ count: 0 }]))                     // 1. missingCriteria
      .mockReturnValueOnce(chain([{ max: opts.max }]))                // 2. COALESCE(MAX(version),0)
      .mockReturnValueOnce(chain([{ count: opts.criteriaCount }]))    // 3. criterios → maxScore
      .mockReturnValueOnce(chain([{ count: opts.priorPublished }]));  // 4. publicadas previas → warnings
    return tx;
  }

  it("not_found si la evaluación no existe (sin queries)", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue(undefined);
    useTx(tx);

    expect(await publishEvaluation("u1", "nope")).toEqual({ ok: false, reason: "not_found" });
    expect(tx.select).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("not_draft si ya está publicada (lookup previo)", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue({ ...draftEvaluation, status: "published", version: 1 });
    useTx(tx);

    expect(await publishEvaluation("u1", "e1")).toEqual({ ok: false, reason: "not_draft" });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("incomplete: criterios sin score → 409 con missingCriteria, sin publicar", async () => {
    const tx = makeTx();
    tx.query.evaluations.findFirst.mockResolvedValue(draftEvaluation);
    tx.select.mockReturnValueOnce(chain([{ count: 2 }]));
    useTx(tx);

    expect(await publishEvaluation("u1", "e1")).toEqual({
      ok: false,
      reason: "incomplete",
      missingCriteria: 2,
    });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it("1ª publicación: version 1, maxScore = criterios × 4, sin warnings", async () => {
    const tx = publishTx({ max: 0, criteriaCount: 4, priorPublished: 0 });
    const updateChain = chain([{ ...draftEvaluation, status: "published", version: 1, maxScore: 16 }]);
    tx.update.mockReturnValueOnce(updateChain);
    useTx(tx);

    const result = await publishEvaluation("u2", "e1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.evaluation.version).toBe(1);
    expect(result.evaluation.maxScore).toBe(16);
    expect(result.warnings).toEqual([]);

    const setArg = updateChain.set.mock.calls[0][0];
    expect(setArg).toMatchObject({ status: "published", version: 1, maxScore: 16, evaluatorId: "u2" });
    expect(setArg.publishedAt).toBeInstanceOf(Date);
    expect(updateChain.where).toHaveBeenCalled(); // condicionado a status='draft' (ND-13)
  });

  it("Nª publicación: version = MAX+1 y warning ALREADY_PUBLISHED (soft-block D6)", async () => {
    const tx = publishTx({ max: 2, criteriaCount: 6, priorPublished: 3 });
    const updateChain = chain([{ ...draftEvaluation, status: "published", version: 3 }]);
    tx.update.mockReturnValueOnce(updateChain);
    useTx(tx);

    const result = await publishEvaluation("u2", "e1");

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.evaluation.version).toBe(3);
    expect(result.warnings).toEqual(["ALREADY_PUBLISHED"]);
    expect(updateChain.set.mock.calls[0][0]).toMatchObject({ maxScore: 24 });
  });

  it("ND-13: UPDATE condicionado a draft con 0 filas → not_draft (doble submit)", async () => {
    const tx = publishTx({ max: 0, criteriaCount: 4, priorPublished: 0 });
    tx.update.mockReturnValueOnce(chain([])); // RETURNING vacío
    useTx(tx);

    expect(await publishEvaluation("u1", "e1")).toEqual({ ok: false, reason: "not_draft" });
  });

  it("23505 del índice único parcial (carrera entre 2 drafts) → version_conflict FUERA de la tx", async () => {
    const tx = publishTx({ max: 1, criteriaCount: 4, priorPublished: 1 });
    tx.update.mockReturnValueOnce(rejectingChain(Object.assign(new Error("duplicate key"), { code: "23505" })));
    useTx(tx);

    expect(await publishEvaluation("u1", "e1")).toEqual({ ok: false, reason: "version_conflict" });
  });

  it("errores no-unicos se propagan (no se enmascaran como conflictos)", async () => {
    const tx = publishTx({ max: 0, criteriaCount: 4, priorPublished: 0 });
    tx.update.mockReturnValueOnce(rejectingChain(new Error("connection terminated")));
    useTx(tx);

    await expect(publishEvaluation("u1", "e1")).rejects.toThrow("connection terminated");
  });
});

describe("listEvaluationSeries", () => {
  it("serie con scores enriquecidos agrupados por evaluación", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([
        { id: "e1", version: 1, status: "published", totalScore: 8, maxScore: 16, publishedAt: new Date("2026-10-01") },
        { id: "e2", version: null, status: "draft", totalScore: null, maxScore: null, publishedAt: null },
      ]))
      .mockReturnValueOnce(chain([
        { evaluationId: "e1", ...enrichedScore },
        { evaluationId: "e2", ...enrichedScore },
      ]));

    const series = await listEvaluationSeries("s1", "r1");

    expect(series).toHaveLength(2);
    expect(series[0].scores).toHaveLength(1);
    expect(series[1].scores).toHaveLength(1);
    const rowsChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    // Un solo orderBy con 2 expresiones: version ASC NULLS LAST + publishedAt ASC.
    expect(rowsChain.orderBy).toHaveBeenCalledTimes(1);
    expect(rowsChain.orderBy.mock.calls[0]).toHaveLength(2);
  });
});

describe("getCoverage", () => {
  it("cubre rúbricas active vs publicadas: total/covered/percentage/pending", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(chain([{ id: "r1" }, { id: "r2" }]));
    (db.selectDistinct as jest.Mock).mockReturnValueOnce(chain([{ rubricId: "r1" }]));

    const coverage = await getCoverage("s1");

    expect(coverage.total).toBe(2);
    expect(coverage.covered).toBe(1);
    expect(coverage.percentage).toBe(50);
    expect(coverage.coveredRubricIds).toEqual(["r1"]);
    expect(coverage.pendingRubricIds).toEqual(["r2"]);
    expect(coverage.alreadyEvaluated).toBeUndefined();
  });

  it("con rubricId agrega alreadyEvaluated (soft-block D6)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([{ id: "r1" }]))
      .mockReturnValueOnce(chain([{ count: 1 }]));
    (db.selectDistinct as jest.Mock).mockReturnValueOnce(chain([{ rubricId: "r1" }]));

    const coverage = await getCoverage("s1", "r1");

    expect(coverage.alreadyEvaluated).toBe(true);
    expect(coverage.percentage).toBe(100);
  });

  it("sin rúbricas active → percentage 0 (nunca divide entre cero)", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(chain([]));
    (db.selectDistinct as jest.Mock).mockReturnValueOnce(chain([]));

    const coverage = await getCoverage("s1");

    expect(coverage).toMatchObject({ total: 0, covered: 0, percentage: 0 });
  });
});

describe("listSubjectEvaluations", () => {
  it("solo publicadas propias, paginado, con rubricTitle (obs-1) y scores enriquecidos", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(chain([
        {
          id: "e1", rubricId: "r1", rubricTitle: "Módulo 1",
          version: 2, status: "published", totalScore: 12, maxScore: 16,
          publishedAt: new Date("2026-11-01"),
        },
      ]))
      .mockReturnValueOnce(chain([{ evaluationId: "e1", ...enrichedScore }]));

    const rows = await listSubjectEvaluations("s1", { limit: 10, offset: 0 });

    expect(rows).toHaveLength(1);
    expect(rows[0].scores).toHaveLength(1);
    // obs-1 (contrato §7.1): el item trae rubricTitle vía join a rubrics.
    expect(rows[0].rubricId).toBe("r1");
    expect(rows[0].rubricTitle).toBe("Módulo 1");
    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(10);
    expect(listChain.leftJoin).toHaveBeenCalledTimes(1); // join rubrics (obs-1)
    expect(listChain.where).toHaveBeenCalled();
  });

  it("sin filas no consulta scores (evita inArray vacío)", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(chain([]));

    expect(await listSubjectEvaluations("s1")).toEqual([]);
    expect(db.select).toHaveBeenCalledTimes(1);
  });
});

describe("getSubjectEvaluationById", () => {
  it("null para draft propia, ajena o inexistente (anti-IDOR → 404)", async () => {
    (db.query.evaluations.findFirst as jest.Mock).mockResolvedValue(undefined);

    expect(await getSubjectEvaluationById("s1", "e-draft")).toBeNull();
    expect(db.select).not.toHaveBeenCalled();
  });

  it("detalle propio publicado con scores", async () => {
    (db.query.evaluations.findFirst as jest.Mock).mockResolvedValue({ ...draftEvaluation, status: "published", version: 1 });
    (db.select as jest.Mock).mockReturnValueOnce(chain([{ evaluationId: "e1", ...enrichedScore }]));

    const detail = await getSubjectEvaluationById("s1", "e1");

    expect(detail?.evaluation.status).toBe("published");
    expect(detail?.scores).toHaveLength(1);
    const args = (db.query.evaluations.findFirst as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeDefined(); // id + subjectId + status='published'
  });
});
