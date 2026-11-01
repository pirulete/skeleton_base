/**
 * Tests de scripts/select-validate-check.js (Bloque 2, Fase O — D6).
 * Port puro de latampay: selección del run "CI" de main vía Actions Runs API.
 */
import {
  extractRuns,
  selectValidateConclusion,
} from "../../scripts/select-validate-check";

function ciRun(overrides: Record<string, unknown> = {}) {
  return {
    name: "CI",
    head_branch: "main",
    status: "completed",
    conclusion: "success",
    ...overrides,
  };
}

describe("extractRuns", () => {
  it("acepta { workflow_runs: [...] }", () => {
    const runs = [ciRun()];
    expect(extractRuns({ workflow_runs: runs })).toEqual(runs);
  });

  it("acepta un array directo", () => {
    const runs = [ciRun()];
    expect(extractRuns(runs)).toEqual(runs);
  });

  it("acepta string JSON con workflow_runs", () => {
    const runs = [ciRun()];
    expect(extractRuns(JSON.stringify({ workflow_runs: runs }))).toEqual(runs);
  });

  it("string corrupto / null / objeto sin workflow_runs → []", () => {
    expect(extractRuns("{corrupt")).toEqual([]);
    expect(extractRuns(null)).toEqual([]);
    expect(extractRuns({ other: [] })).toEqual([]);
    expect(extractRuns(42)).toEqual([]);
  });
});

describe("selectValidateConclusion", () => {
  it("run verde (CI + main + completed) → success", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun()] })).toBe("success");
  });

  it("neutral y skipped también → success", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ conclusion: "neutral" })] })).toBe("success");
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ conclusion: "skipped" })] })).toBe("success");
  });

  it("failure → se devuelve en crudo (el workflow hace el case/exit)", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ conclusion: "failure" })] })).toBe("failure");
  });

  it("sin run CI → pending", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ name: "Other" })] })).toBe("pending");
  });

  it("run de otra rama → pending (filtro head_branch === main)", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ head_branch: "preview" })] })).toBe("pending");
  });

  it("status != completed o conclusion null → pending", () => {
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ status: "in_progress", conclusion: null })] })).toBe("pending");
    expect(selectValidateConclusion({ workflow_runs: [ciRun({ conclusion: null })] })).toBe("pending");
  });

  it("payload corrupto → pending (nunca throw)", () => {
    expect(selectValidateConclusion("not-json")).toBe("pending");
    expect(selectValidateConclusion(undefined)).toBe("pending");
  });
});
