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
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { COMMAND_GATES, FLAG_TO_GATE } from "@/lib/modules/harness/gates";

type Gate = {
  id: string;
  cmd: string;
  severity: string;
  optional?: boolean;
  timeout?: number;
};

const gates = COMMAND_GATES as Gate[];

/** package.json parseado una vez (sast + waiver). */
const PKG = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8"));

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

// ── A1 + N4: gates `secrets` / `audit_deps` honestos ──────────────────────────
// Causa raíz única: el exit real del comando se pierde en `cmd 2>&1 | tail -N`
// sin `pipefail`. `secrets` y `audit_deps` son severity error ⇒ el falso verde
// era bloqueante al revés (un leak o un HIGH pasaban desapercibidos).
describe.each(["secrets", "audit_deps"])("gate honesto: %s (A1/N4)", (gateId) => {
  const gate = getGate(gateId);

  it("cmd con pipefail (exit real preservado a través del tail)", () => {
    expect(gate.cmd).toContain("set -o pipefail");
    expect(gate.cmd).toContain("| tail");
  });

  it("severity === 'error' (bloqueante)", () => {
    expect(gate.severity).toBe("error");
  });
});

describe("sast — política de severidad y exit honesto (N4)", () => {
  const gate = getGate("sast");

  it("severity se mantiene en 'warning' (decisión §3.5, no flipar)", () => {
    expect(gate.severity).toBe("warning");
  });

  it("package.json security:sast usa pipefail", () => {
    expect(PKG.scripts["security:sast"]).toContain("set -o pipefail");
  });

  it("security:sast bloquea por severidad ERROR desde el reporte JSON", () => {
    // `semgrep --error` aborta con CUALQUIER finding (semgrep 1.x: "Exit 1 if
    // there are findings"), no solo con severidad ERROR → el bloqueo se deriva
    // del reporte para no convertir 80 warnings en rojo permanente.
    expect(PKG.scripts["security:sast"]).toContain("severity==='ERROR'");
  });
});

describe("pipefail — semántica real (anti-regresión del patrón)", () => {
  it("`false | tail -1` con pipefail devuelve 1 (sin pipefail devolvería 0)", () => {
    let code = 0;
    try {
      execFileSync("bash", ["-c", "set -o pipefail; false | tail -1"], { stdio: "ignore" });
    } catch (err) {
      code = (err as { status?: number }).status ?? 0;
    }
    expect(code).toBe(1);
  });
});

// ── A2: waiver de zod (CVE-2023-54404) — ELIMINADO con la migración a 4.6.7 ────
// Guard invertido: el waiver ya no existe en package.json (migración completada
// 2026-11-11). Si este test falla, alguien re-introdujo ignoreCves → justificar.
describe("waiver de zod (A2) — eliminado (migrado a zod 4.6.7)", () => {
  it("el waiver de zod NO está declarado (migrado a 4.6.7)", () => {
    // Guardia `?? []`: si el bloque `pnpm` desapareció del package.json,
    // expect(undefined).not.toContain() FALLA en Jest (pitfall O5).
    expect(PKG.pnpm?.auditConfig?.ignoreCves ?? []).not.toContain("CVE-2023-54404");
  });
});

// ── Flip de severidad: artifact_completeness warnings++ → failed++ ─────────────
// Precondición (2026-11-09): los 6 commands de workflow documentan la generación
// de 90-metrics.json + 91-gate-results.json + evidence-manifest.json, y el orden
// de escribirlos ANTES del --all. Sin flip, el gate detectaba el faltante pero no
// bloqueaba: un warning que nadie mira no es un gate.
describe("artifact_completeness — severidad error (flip 2026-11-09)", () => {
  const VALIDATE_SRC = fs.readFileSync(
    path.join(process.cwd(), "lib/modules/harness/validate.js"),
    "utf-8",
  );

  it("la evaluación del gate usa failed++ (no warnings++)", () => {
    const line = VALIDATE_SRC.split("\n").find((l) =>
      l.includes('id: "artifact_completeness"'),
    );
    expect(line).toBeDefined();
    expect(line).toContain("failed++");
    expect(line).toContain("failedGates.push");
    expect(line).not.toContain("warnings++");
  });

  it("precondición: todo command de workflow documenta evidence-manifest", () => {
    // Los commands `review` del manifest son los workflows del harness. Los
    // `never` (admin-release, supercommit*, …) son de otro proyecto: fuera.
    const manifest = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "harness-manifest.json"), "utf-8"),
    ) as { review: string[] };
    const workflows = manifest.review.filter((e) => e.startsWith(".opencode/commands/"));
    expect(workflows.length).toBeGreaterThanOrEqual(6);

    const missing = workflows.filter(
      (rel) =>
        !fs.readFileSync(path.join(process.cwd(), rel), "utf-8").includes(
          "evidence-manifest",
        ),
    );
    expect(missing).toEqual([]);
  });
});
