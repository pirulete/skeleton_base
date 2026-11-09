/**
 * Anti-regresión — lib/modules/harness/gates.js (Fase L, D5/AC3).
 * `api_tests`/`e2e_tests` deben ser gates HONESTOS:
 *   - pipefail en el cmd (el exit real de Playwright no se pierde en el pipe a tail)
 *   - severity "error" (un test roto detiene el checklist; no warning)
 *   - sin `optional` (api_tests lo era)
 *   - timeout con presupuesto real (el default 120 s no cubre build + suite):
 *     API 1_200_000 · E2E 600_000 (F0.0 — el webServer arranca `next build`)
 * Un flip de regresión (volver a warning/optional/sin pipefail) rompe este test
 * en el gate `unit` de forma bloqueante.
 */
import { COMMAND_GATES, FLAG_TO_GATE } from "@/lib/modules/harness/gates";

type Gate = {
  id: string;
  cmd: string;
  severity: string;
  optional?: boolean;
  timeout?: number;
};

const gates = COMMAND_GATES as Gate[];

function getGate(id: string): Gate {
  const gate = gates.find((g) => g.id === id);
  if (!gate) throw new Error(`Gate ${id} no existe en COMMAND_GATES`);
  return gate;
}

// F0.0 (F1/F2): el webServer de playwright.config.ts arranca el server con
// `npx next build && pnpm run start` → el presupuesto incluye build + suite.
const EXPECTED_TIMEOUTS: Record<string, number> = {
  api_tests: 1_200_000,
  e2e_tests: 600_000,
};

describe.each(["api_tests", "e2e_tests"])("gate honesto: %s (D5)", (gateId) => {
  const gate = getGate(gateId);

  it("cmd con pipefail (exit code real de Playwright preservado)", () => {
    expect(gate.cmd).toContain("set -o pipefail");
  });

  it("severity === 'error' (bloqueante, no warning)", () => {
    expect(gate.severity).toBe("error");
  });

  it("sin optional", () => {
    expect(gate.optional).toBeUndefined();
  });

  it("timeout con presupuesto para build + suite real", () => {
    expect(gate.timeout).toBe(EXPECTED_TIMEOUTS[gateId]);
  });
});

describe("flags CLI de los gates honestos", () => {
  it("--api y --e2e mapean a los gates flipados", () => {
    expect(FLAG_TO_GATE["--api"]).toBe("api_tests");
    expect(FLAG_TO_GATE["--e2e"]).toBe("e2e_tests");
  });
});
