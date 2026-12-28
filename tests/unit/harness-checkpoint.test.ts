/**
 * Unit — Harness checkpoint / `--resume` (Fase 3.1).
 *
 * Cubre: computeStateHash (sensibilidad al contenido + exclusión de
 * `.validation/` y `production_artifacts/`), createSession (fail-closed sin
 * flag/sin checkpoint/hash distinto + reuso con hash igual), merge de
 * escrituras parciales y executeGateSequence (reusa passes, re-ejecuta fails,
 * persiste tras cada gate).
 *
 * El validationDir va a un tmpdir del sistema (patrón educ-ate): nada de esto
 * toca `.validation/` real del repo.
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import * as checkpointModule from "@/lib/modules/harness/checkpoint";

const {
  CACHEABLE_GATES,
  computeStateHash,
  readCheckpoint,
  createSession,
  executeGateSequence,
} = checkpointModule as unknown as {
  CACHEABLE_GATES: Set<string>;
  computeStateHash: (projectRoot: string, changedFiles: string[]) => string | null;
  readCheckpoint: (dir: string) => { stateHash: string; gates: Record<string, unknown> } | null;
  createSession: (opts: {
    validationDir: string;
    projectRoot: string;
    resume?: boolean;
    changedFiles?: string[];
    printer?: (s: string) => void;
  }) => {
    resume: boolean;
    stateHash: string | null;
    prev: (id: string) => string | null;
    canReuse: (id: string) => boolean;
    record: (id: string, result: { passed: boolean }) => void;
    entryFor: (id: string) => { status: string; completedAt?: string } | null;
  };
  executeGateSequence: (opts: {
    gateObjs: Array<{ id: string; label: string; cmd: string; severity: string }>;
    validationDir: string;
    session: ReturnType<typeof createSession>;
    runner?: (gate: unknown, dir: string) => Promise<Record<string, unknown>>;
    retryFailed?: boolean;
  }) => Promise<{
    results: Record<string, string>;
    gateResultsMeta: Record<string, unknown>;
    cachedGates: Record<string, string>;
    passed: number;
    failed: number;
    warnings: number;
    failedGates: Array<{ id: string }>;
    warningGates: Array<{ id: string }>;
  }>;
};

// tests/unit → raíz del repo (2 niveles; validate.js usa 3 desde lib/modules/harness)
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harness-checkpoint-"));
}

function gate(id: string, severity = "error") {
  return { id, label: id, cmd: `echo ${id}`, severity };
}

const silent = () => undefined;

describe("computeStateHash", () => {
  it("devuelve un hash estable para los mismos archivos cambiados", () => {
    const a = computeStateHash(PROJECT_ROOT, ["lib/utils.ts"]);
    const b = computeStateHash(PROJECT_ROOT, ["lib/utils.ts", "lib/utils.ts"]);
    expect(typeof a).toBe("string");
    expect(a).toBe(b); // dedupe + orden estable
  });

  it("cambia si cambia el CONTENIDO de un archivo (dos rutas distintas → distinto)", () => {
    // lib/utils.ts y lib/api-handler.ts existen y tienen contenido distinto:
    // el hash incluye el contenido, no solo la lista de rutas.
    const a = computeStateHash(PROJECT_ROOT, ["lib/utils.ts"]);
    const b = computeStateHash(PROJECT_ROOT, ["lib/api-handler.ts"]);
    expect(a).not.toBe(b);
  });

  it("excluye .validation/ y production_artifacts/ (cambian sin tocar código)", () => {
    const soloCodigo = computeStateHash(PROJECT_ROOT, ["lib/utils.ts"]);
    const conArtefactos = computeStateHash(PROJECT_ROOT, [
      "lib/utils.ts",
      ".validation/status.json",
      "production_artifacts/2026-01-01-x/feature-spec.md",
    ]);
    expect(soloCodigo).toBe(conArtefactos);
  });

  it("archivos inexistentes se marcan 'gone' (borrados ≠ idénticos)", () => {
    const a = computeStateHash(PROJECT_ROOT, ["lib/ya-no-existe.ts"]);
    const b = computeStateHash(PROJECT_ROOT, ["lib/utils.ts"]);
    expect(a).not.toBe(b);
  });
});

describe("createSession — fail-closed", () => {
  it("sin --resume → nunca reusa (el comportamiento previo)", () => {
    const dir = tmpDir();
    const session = createSession({
      validationDir: dir,
      projectRoot: PROJECT_ROOT,
      resume: false,
      changedFiles: ["lib/utils.ts"],
      printer: silent,
    });
    expect(session.resume).toBe(false);
    expect(session.canReuse("typecheck")).toBe(false);
    expect(session.entryFor("typecheck")).toBeNull();
    expect(session.stateHash).not.toBeNull();
  });

  it("con --resume y sin checkpoint previo → corrida completa (mensaje explícito)", () => {
    const dir = tmpDir();
    let msg = "";
    const session = createSession({
      validationDir: dir,
      projectRoot: PROJECT_ROOT,
      resume: true,
      changedFiles: ["lib/utils.ts"],
      printer: (s) => { msg += s; },
    });
    expect(session.resume).toBe(false);
    expect(session.canReuse("typecheck")).toBe(false);
    expect(msg).toContain("sin checkpoint previo");
  });

  it("con --resume y hash distinto → corrida completa (código cambió)", () => {
    const dir = tmpDir();
    const first = createSession({
      validationDir: dir,
      projectRoot: PROJECT_ROOT,
      resume: false,
      changedFiles: ["lib/utils.ts"],
      printer: silent,
    });
    first.record("typecheck", { passed: true });

    let msg = "";
    const second = createSession({
      validationDir: dir,
      projectRoot: PROJECT_ROOT,
      resume: true,
      changedFiles: ["lib/api-handler.ts"], // contenido distinto → otro hash
      printer: (s) => { msg += s; },
    });
    expect(second.resume).toBe(false);
    expect(second.canReuse("typecheck")).toBe(false);
    expect(msg).toContain("el código cambió");
  });

  it("con --resume y hash igual → reusa los gates PASS cacheables", () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];
    const first = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    first.record("typecheck", { passed: true });
    first.record("unit_tests", { passed: false });

    let msg = "";
    const second = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: true, changedFiles: changed, printer: (s) => { msg += s; },
    });
    expect(second.resume).toBe(true);
    expect(msg).toContain("checkpoint vigente de");
    expect(msg).toContain("2 gate(s) registrados");
    // PASS → reutilizable; FAIL → se re-ejecuta.
    expect(second.canReuse("typecheck")).toBe(true);
    expect(second.canReuse("unit_tests")).toBe(false);
    // prev() refleja la corrida cargada (para futuros retries).
    expect(second.prev("typecheck")).toBe("pass");
    expect(second.prev("unit_tests")).toBe("fail");
    // Gates no cacheables (baratos) jamás se reusan aunque estén en PASS.
    expect(CACHEABLE_GATES.has("env_vars")).toBe(false);
  });
});

describe("checkpoint — merge de escrituras parciales", () => {
  it("una corrida parcial no pisa los gates de la corrida previa (mismo hash)", () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];

    const run1 = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    run1.record("typecheck", { passed: true });
    run1.record("lint", { passed: true });

    // Corrida parcial posterior (p. ej. --api) con el MISMO estado de código.
    const run2 = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    run2.record("build", { passed: true });

    const cp = readCheckpoint(dir);
    expect(cp).not.toBeNull();
    expect(Object.keys(cp!.gates).sort()).toEqual(["build", "lint", "typecheck"]);
  });

  it("con hash distinto se reemplaza (el estado viejo ya no sirve)", () => {
    const dir = tmpDir();
    const run1 = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: ["lib/utils.ts"], printer: silent,
    });
    run1.record("typecheck", { passed: true });

    const run2 = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: ["lib/api-handler.ts"], printer: silent,
    });
    run2.record("lint", { passed: true });

    const cp = readCheckpoint(dir);
    expect(Object.keys(cp!.gates)).toEqual(["lint"]);
  });
});

describe("executeGateSequence", () => {
  it("reusa PASS, re-ejecuta FAIL y registra contadores por severidad", async () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];

    const seed = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    seed.record("typecheck", { passed: true });

    const session = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: true, changedFiles: changed, printer: silent,
    });

    const executed: string[] = [];
    const runner = async (g: { id: string; severity: string }) => {
      executed.push(g.id);
      return {
        passed: g.id !== "unit_tests",
        output: `out-${g.id}`,
        exitCode: g.id !== "unit_tests" ? 1 : 0,
        durationMs: 5,
        testCount: null,
        testDelta: null,
      };
    };

    const seq = await executeGateSequence({
      gateObjs: [gate("typecheck"), gate("unit_tests"), gate("lint", "warning")],
      validationDir: dir,
      session,
      runner: runner as never,
    });

    // typecheck (PASS en checkpoint) NO se ejecuta; los otros sí.
    expect(executed).toEqual(["unit_tests", "lint"]);
    expect(seq.cachedGates).toHaveProperty("typecheck");

    // Contadores: typecheck reusado (pass) + lint pass; unit_tests fail blocking.
    expect(seq.passed).toBe(2);
    expect(seq.failed).toBe(1);
    expect(seq.warnings).toBe(0);
    expect(seq.failedGates.map((g) => g.id)).toEqual(["unit_tests"]);
    expect(seq.results).toEqual({
      typecheck: "pass",
      unit_tests: "fail",
      lint: "pass",
    });

    // El checkpoint quedó actualizado con los 3 gates (atómico).
    const cp = readCheckpoint(dir);
    expect(Object.keys(cp!.gates).sort()).toEqual(["lint", "typecheck", "unit_tests"]);
    expect(cp!.gates["unit_tests"]).toMatchObject({ status: "fail" });
  });

  it("sin sesión de resume ejecuta todo (comportamiento previo)", async () => {
    const dir = tmpDir();
    const session = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: [], printer: silent,
    });
    const executed: string[] = [];
    const runner = async (g: { id: string }) => {
      executed.push(g.id);
      return { passed: true, output: "", exitCode: 0, durationMs: 1, testCount: null, testDelta: null };
    };

    const seq = await executeGateSequence({
      gateObjs: [gate("typecheck"), gate("lint")],
      validationDir: dir,
      session,
      runner: runner as never,
    });

    expect(executed).toEqual(["typecheck", "lint"]);
    expect(seq.passed).toBe(2);
    expect(seq.failed).toBe(0);
    // Aunque no se pida resume, el checkpoint queda listo para la próxima.
    expect(readCheckpoint(dir)).not.toBeNull();
  });
});

describe("executeGateSequence — --retry-failed (Fase 3.3)", () => {
  // Trae el gate REAL (cmd con la base de Playwright) — un cmd inventado
  // dispararía el guard de drift de retryCommand.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { COMMAND_GATES } = require("@/lib/modules/harness/gates") as {
    COMMAND_GATES: Array<{ id: string; label: string; cmd: string; severity: string }>;
  };
  const realGate = (id: string) => {
    const g = COMMAND_GATES.find((x) => x.id === id);
    if (!g) throw new Error(`gate ${id} no existe`);
    return g;
  };

  it("FAIL previo + sidecar fresco → el runner recibe el cmd con --last-failed", async () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];

    const seed = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    seed.record("api_tests", { passed: false });

    // Sidecar sellado con el MISMO stateHash + 1 test fallido + 0 did-not-run.
    fs.writeFileSync(
      path.join(dir, "last-run-api.json"),
      JSON.stringify({
        stateHash: seed.stateHash,
        gateId: "api_tests",
        didNotRun: 0,
        failedTests: ["tests/api/x.spec.ts:1:1 › falla"],
        status: "failed",
        at: new Date().toISOString(),
      })
    );

    const session = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: true, changedFiles: changed, printer: silent,
    });

    const seenCmds: string[] = [];
    const runner = async (g: { id: string; cmd: string }) => {
      seenCmds.push(g.cmd);
      return { passed: true, output: "", command: g.cmd, exitCode: 0, durationMs: 1, testCount: null, testDelta: null };
    };

    const seq = await executeGateSequence({
      gateObjs: [realGate("api_tests")],
      validationDir: dir,
      session,
      runner: runner as never,
      retryFailed: true,
    });

    expect(seenCmds).toHaveLength(1);
    expect(seenCmds[0]).toContain("--last-failed");
    expect(seenCmds[0]).toContain("last-run-api.json");
    // El precheck de latencia no se toca.
    expect(seenCmds[0]).toContain("db-latency.js");
    expect(seq.results.api_tests).toBe("pass");
    // La evidencia registra el cmd EJECUTADO (muestreado ≠ completo).
    expect(seq.gateResultsMeta.api_tests).toMatchObject({ command: seenCmds[0] });
  });

  it("cmd con drift → se corre el ORIGINAL (nunca creer que se muestrea)", async () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];
    const seed = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    seed.record("api_tests", { passed: false });
    fs.writeFileSync(
      path.join(dir, "last-run-api.json"),
      JSON.stringify({ stateHash: seed.stateHash, gateId: "api_tests", didNotRun: 0, failedTests: ["a"], status: "failed" })
    );
    const session = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: true, changedFiles: changed, printer: silent,
    });

    const seenCmds: string[] = [];
    const runner = async (g: { cmd: string }) => {
      seenCmds.push(g.cmd);
      return { passed: true, output: "", command: g.cmd, exitCode: 0, durationMs: 1, testCount: null, testDelta: null };
    };
    const drifted = { id: "api_tests", label: "API Tests", cmd: "echo otra-cosa", severity: "error" };

    await executeGateSequence({
      gateObjs: [drifted],
      validationDir: dir,
      session,
      runner: runner as never,
      retryFailed: true,
    });

    expect(seenCmds[0]).toBe("echo otra-cosa");
  });

  it("sin sidecar → suite completa (el runner recibe el cmd original)", async () => {
    const dir = tmpDir();
    const changed = ["lib/utils.ts"];
    const seed = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: false, changedFiles: changed, printer: silent,
    });
    seed.record("api_tests", { passed: false });
    const session = createSession({
      validationDir: dir, projectRoot: PROJECT_ROOT, resume: true, changedFiles: changed, printer: silent,
    });

    const seenCmds: string[] = [];
    const runner = async (g: { cmd: string }) => {
      seenCmds.push(g.cmd);
      return { passed: true, output: "", command: g.cmd, exitCode: 0, durationMs: 1, testCount: null, testDelta: null };
    };

    await executeGateSequence({
      gateObjs: [realGate("api_tests")],
      validationDir: dir,
      session,
      runner: runner as never,
      retryFailed: true,
    });

    expect(seenCmds[0]).not.toContain("--last-failed");
  });
});
