/**
 * Unit — schemas Zod del módulo rúbricas/evaluaciones (Fase R, §7).
 * Patrón: tests/unit/galleries/validations.test.ts.
 * @jest-environment node
 */
import {
  EVALUATION_STATUSES,
  RUBRIC_MAX_CRITERIA,
  RUBRIC_STATUSES,
  evaluationCreateSchema,
  evaluationCoverageQuerySchema,
  evaluationListQuerySchema,
  evaluationSaveSchema,
  evaluationSeriesQuerySchema,
  isUuidParam,
  rubricCreateSchema,
  rubricIdParamsSchema,
  rubricListQuerySchema,
  rubricStatusSchema,
  rubricUpdateSchema,
  subjectEvaluationListQuerySchema,
} from "@/lib/validations/rubric";

const OK = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const criterion = { name: "Participación", descriptors: ["a", "b", "c", "d"] };

describe("enums del módulo", () => {
  it("RUBRIC_STATUSES = draft/active/archived (ND-15, sin máquina de estados)", () => {
    expect([...RUBRIC_STATUSES]).toEqual(["draft", "active", "archived"]);
  });

  it("EVALUATION_STATUSES = draft/published", () => {
    expect([...EVALUATION_STATUSES]).toEqual(["draft", "published"]);
  });

  it("RUBRIC_MAX_CRITERIA = 50", () => {
    expect(RUBRIC_MAX_CRITERIA).toBe(50);
  });
});

describe("rubricCreateSchema", () => {
  it("acepta 1 criterio con exactamente 4 descriptors y trimea", () => {
    const parsed = rubricCreateSchema.parse({ title: "  Módulo 1  ", criteria: [criterion] });
    expect(parsed.title).toBe("Módulo 1");
    expect(parsed.criteria[0].name).toBe("Participación");
  });

  it.each([
    { reason: "sin título", data: { title: "", criteria: [criterion] } },
    { reason: "title >200", data: { title: "x".repeat(201), criteria: [criterion] } },
    { reason: "0 criterios", data: { title: "T", criteria: [] } },
    { reason: "descriptors ≠ 4 (3)", data: { title: "T", criteria: [{ name: "n", descriptors: ["a", "b", "c"] }] } },
    { reason: "descriptors ≠ 4 (5)", data: { title: "T", criteria: [{ name: "n", descriptors: ["a", "b", "c", "d", "e"] }] } },
    { reason: "descriptor vacío", data: { title: "T", criteria: [{ name: "n", descriptors: ["a", "b", "c", ""] }] } },
    { reason: "criterio sin nombre", data: { title: "T", criteria: [{ name: "", descriptors: ["a", "b", "c", "d"] }] } },
    { reason: "51 criterios", data: { title: "T", criteria: Array.from({ length: 51 }, () => criterion) } },
  ])("rechaza %# — $reason", ({ data }) => {
    expect(rubricCreateSchema.safeParse(data).success).toBe(false);
  });

  it("acepta el tope de 50 criterios", () => {
    const data = { title: "T", criteria: Array.from({ length: 50 }, () => criterion) };
    expect(rubricCreateSchema.safeParse(data).success).toBe(true);
  });
});

describe("rubricStatusSchema", () => {
  it.each(["draft", "active", "archived"])("acepta %s", (status) => {
    expect(rubricStatusSchema.safeParse({ status }).success).toBe(true);
  });

  it("rechaza estados fuera del enum", () => {
    expect(rubricStatusSchema.safeParse({ status: "published" }).success).toBe(false);
  });
});

describe("rubricUpdateSchema (≥1 campo)", () => {
  it("rechaza objeto vacío", () => {
    expect(rubricUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("acepta title, status y criteria individualmente", () => {
    expect(rubricUpdateSchema.safeParse({ title: "Nuevo" }).success).toBe(true);
    expect(rubricUpdateSchema.safeParse({ status: "archived" }).success).toBe(true);
    expect(rubricUpdateSchema.safeParse({ criteria: [criterion] }).success).toBe(true);
  });

  it("acepta la combinación title + status", () => {
    expect(rubricUpdateSchema.safeParse({ title: "X", status: "active" }).success).toBe(true);
  });

  it("valida los mismos límites que create en criteria", () => {
    expect(
      rubricUpdateSchema.safeParse({ criteria: [{ name: "n", descriptors: ["a"] }] }).success
    ).toBe(false);
  });
});

describe("rubricListQuerySchema", () => {
  it("defaults limit=50 offset=0 y status opcional", () => {
    expect(rubricListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it("coercea strings y acepta status", () => {
    expect(rubricListQuerySchema.parse({ limit: "10", offset: "20", status: "active" })).toEqual({
      limit: 10,
      offset: 20,
      status: "active",
    });
  });

  it("rechaza limit 0/101, offset negativo y status desconocido", () => {
    expect(rubricListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(rubricListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(rubricListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(rubricListQuerySchema.safeParse({ status: "deleted" }).success).toBe(false);
  });
});

describe("rubricIdParamsSchema / isUuidParam", () => {
  it("acepta uuid válido", () => {
    expect(rubricIdParamsSchema.safeParse({ id: OK[0] }).success).toBe(true);
    expect(isUuidParam(OK[0])).toBe(true);
  });

  it.each(["no-uuid", "", "00000000-0000-4000-8000", "zzzzzzzz-0000-4000-8000-000000000000"])(
    "rechaza %s",
    (id) => {
      expect(rubricIdParamsSchema.safeParse({ id }).success).toBe(false);
      expect(isUuidParam(id)).toBe(false);
    }
  );
});

describe("evaluationCreateSchema", () => {
  it("acepta subjectId + rubricId uuid", () => {
    expect(evaluationCreateSchema.safeParse({ subjectId: OK[0], rubricId: OK[1] }).success).toBe(true);
  });

  it("rechaza uuid malformado o faltante", () => {
    expect(evaluationCreateSchema.safeParse({ subjectId: "x", rubricId: OK[1] }).success).toBe(false);
    expect(evaluationCreateSchema.safeParse({ subjectId: OK[0] }).success).toBe(false);
  });
});

describe("evaluationSaveSchema (scores 1..100)", () => {
  const entry = { criteriaId: OK[0], levelId: OK[1] };

  it("acepta 1..100 entradas con comment opcional", () => {
    expect(evaluationSaveSchema.safeParse({ scores: [entry] }).success).toBe(true);
    expect(
      evaluationSaveSchema.safeParse({
        scores: [{ ...entry, comment: "ok" }],
        globalComment: "Global",
      }).success
    ).toBe(true);
    expect(
      evaluationSaveSchema.safeParse({ scores: Array.from({ length: 100 }, () => entry) }).success
    ).toBe(true);
  });

  it("rechaza 0 scores, 101 scores o ids malformados", () => {
    expect(evaluationSaveSchema.safeParse({ scores: [] }).success).toBe(false);
    expect(
      evaluationSaveSchema.safeParse({ scores: Array.from({ length: 101 }, () => entry) }).success
    ).toBe(false);
    expect(
      evaluationSaveSchema.safeParse({ scores: [{ criteriaId: "x", levelId: OK[1] }] }).success
    ).toBe(false);
    expect(evaluationSaveSchema.safeParse({}).success).toBe(false);
  });
});

describe("evaluationListQuerySchema", () => {
  it("defaults + filtros opcionales", () => {
    expect(evaluationListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    const parsed = evaluationListQuerySchema.parse({
      limit: "5",
      status: "published",
      subjectId: OK[0],
      rubricId: OK[1],
    });
    expect(parsed).toEqual({ limit: 5, offset: 0, status: "published", subjectId: OK[0], rubricId: OK[1] });
  });

  it("rechaza status/uuid inválidos", () => {
    expect(evaluationListQuerySchema.safeParse({ status: "archived" }).success).toBe(false);
    expect(evaluationListQuerySchema.safeParse({ subjectId: "nope" }).success).toBe(false);
  });
});

describe("series / coverage / subject queries", () => {
  it("series exige subjectId y rubricId", () => {
    expect(evaluationSeriesQuerySchema.safeParse({ subjectId: OK[0], rubricId: OK[1] }).success).toBe(true);
    expect(evaluationSeriesQuerySchema.safeParse({ subjectId: OK[0] }).success).toBe(false);
  });

  it("coverage exige subjectId y rubricId es opcional", () => {
    expect(evaluationCoverageQuerySchema.safeParse({ subjectId: OK[0] }).success).toBe(true);
    expect(evaluationCoverageQuerySchema.safeParse({}).success).toBe(false);
    expect(evaluationCoverageQuerySchema.safeParse({ subjectId: "x" }).success).toBe(false);
  });

  it("subject list aplica defaults limit/offset", () => {
    expect(subjectEvaluationListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(subjectEvaluationListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
  });
});
