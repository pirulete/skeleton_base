/**
 * Unit — motor puro de score (Fase R, technical-design §4.1 / AC1).
 * 100% statements de `lib/rubric/score.ts`.
 * @jest-environment node
 */
import {
  computeMaxScore,
  computeTotalScore,
  validatePublish,
  type ScoreRow,
} from "@/lib/rubric/score";

describe("computeMaxScore", () => {
  it("criterios × nivel máximo (4)", () => {
    expect(computeMaxScore(0)).toBe(0);
    expect(computeMaxScore(1)).toBe(4);
    expect(computeMaxScore(10)).toBe(40);
  });
});

describe("computeTotalScore", () => {
  it("suma los scores seleccionados", () => {
    expect(computeTotalScore([])).toBe(0);
    expect(computeTotalScore([{ score: 4 }, { score: 3 }, { score: 1 }])).toBe(8);
  });

  it("acepta el shape ScoreRow", () => {
    const rows: ScoreRow[] = [
      { criteriaId: "c1", score: 2 },
      { criteriaId: "c2", score: 2 },
    ];
    expect(computeTotalScore(rows)).toBe(4);
  });
});

describe("validatePublish (cobertura de criterios)", () => {
  it("rúbrica sin criterios nunca es publicable", () => {
    expect(validatePublish([], 0)).toBe(false);
    expect(validatePublish([{ criteriaId: "c1" }], 0)).toBe(false);
  });

  it("cobertura incompleta → false", () => {
    expect(validatePublish([{ criteriaId: "c1" }], 2)).toBe(false);
    expect(validatePublish([], 3)).toBe(false);
  });

  it("todos los criterios con score → true (dedupe por Set)", () => {
    expect(
      validatePublish(
        [
          { criteriaId: "c1" },
          { criteriaId: "c2" },
          { criteriaId: "c1" }, // duplicado no cuenta dos veces
        ],
        2
      )
    ).toBe(true);
  });

  it("criterios de más no compensan los faltantes", () => {
    expect(validatePublish([{ criteriaId: "c1" }, { criteriaId: "c1" }], 2)).toBe(false);
  });
});
