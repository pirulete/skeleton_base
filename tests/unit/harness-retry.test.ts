/**
 * Unit — Harness retry-failed (Fase 3.3): sidecars + decisión fail-closed.
 *
 * Incluye el test de PARIDAD: la base de Playwright declarada en retry.js
 * debe estar contenida en el cmd real de gates.js (si alguien cambia el cmd,
 * el test falla en vez de descubrir el drift en runtime).
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import * as retryModule from "@/lib/modules/harness/retry";
import { COMMAND_GATES } from "@/lib/modules/harness/gates";

const {
  PLAYWRIGHT_GATES,
  PLAYWRIGHT_CMD_BASE,
  SIDECAR_FILE,
  parseDidNotRun,
  sidecarPath,
  captureLastRun,
  readSidecar,
  shouldRetryGate,
  retryCommand,
} = retryModule as unknown as {
  PLAYWRIGHT_GATES: Set<string>;
  PLAYWRIGHT_CMD_BASE: Record<string, string>;
  SIDECAR_FILE: Record<string, string>;
  parseDidNotRun: (output?: string) => number;
  sidecarPath: (dir: string, gateId: string) => string;
  captureLastRun: (p: {
    validationDir: string;
    gateId: string;
    stateHash: string | null;
    didNotRun: number;
    startedAt: number;
    testResultsDir?: string;
  }) => boolean;
  readSidecar: (dir: string, gateId: string) => {
    stateHash: string;
    failedTests: string[];
    didNotRun: number;
  } | null;
  shouldRetryGate: (p: {
    gateId: string;
    retryFailed: boolean;
    stateHash: string | null;
    prevStatus: string | null;
    sidecar: { stateHash: string; failedTests: string[]; didNotRun: number } | null;
  }) => { retry: boolean; reason: string };
  retryCommand: (cmd: string, gateId: string, dir: string) => string;
};

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "harness-retry-"));
}

const VALID_SIDECAR = {
  stateHash: "abc123",
  failedTests: ["tests/api/auth/x.spec.ts:10:1 › falla"],
  didNotRun: 0,
};

describe("parseDidNotRun", () => {
  it("extrae el conteo del bloque final del reporter", () => {
    expect(parseDidNotRun("  12 passed\n  1 failed\n  3 did not run\n")).toBe(3);
  });
  it("ausente o basura → 0", () => {
    expect(parseDidNotRun("")).toBe(0);
    expect(parseDidNotRun(undefined)).toBe(0);
    expect(parseDidNotRun("nothing here")).toBe(0);
  });
});

describe("paridad retry.js ↔ gates.js (anti-drift)", () => {
  it("cada gate de Playwright tiene su base CONTENIDA en el cmd real", () => {
    for (const gateId of PLAYWRIGHT_GATES) {
      const gate = COMMAND_GATES.find((g) => { return (g as { id: string }).id === gateId; });
      expect(gate).toBeDefined();
      const cmd = (gate as { cmd: string }).cmd;
      expect(cmd).toContain(PLAYWRIGHT_CMD_BASE[gateId]);
      // Y el sidecar está definido para ese gate.
      expect(SIDECAR_FILE[gateId]).toBeTruthy();
    }
  });

  it("la base contiene el patrón exacto de Playwright (--reporter=list)", () => {
    expect(PLAYWRIGHT_CMD_BASE.api_tests).toBe("npx playwright test tests/api/ --reporter=list");
    expect(PLAYWRIGHT_CMD_BASE.e2e_tests).toBe("npx playwright test tests/e2e/ --reporter=list");
  });
});

describe("shouldRetryGate — fail-closed (tabla de verdad)", () => {
  const base = { gateId: "api_tests", stateHash: "abc123", sidecar: VALID_SIDECAR };

  it("sin flag → no retry", () => {
    expect(shouldRetryGate({ ...base, retryFailed: false, prevStatus: "fail" }).reason).toBe("sin-flag");
  });

  it("gate no Playwright → no retry", () => {
    expect(
      shouldRetryGate({ ...base, gateId: "unit_tests", retryFailed: true, prevStatus: "fail" }).reason
    ).toBe("no-playwright");
  });

  it("prev pass / sin previo → no retry", () => {
    expect(
      shouldRetryGate({ ...base, retryFailed: true, prevStatus: "pass" }).reason
    ).toBe("prev-pass");
    expect(
      shouldRetryGate({ ...base, retryFailed: true, prevStatus: null }).reason
    ).toBe("sin-previo");
  });

  it("sin sidecar o hash distinto → no retry", () => {
    expect(
      shouldRetryGate({ ...base, retryFailed: true, prevStatus: "fail", sidecar: null }).reason
    ).toBe("sin-sidecar");
    expect(
      shouldRetryGate({
        ...base,
        retryFailed: true,
        prevStatus: "fail",
        sidecar: { ...VALID_SIDECAR, stateHash: "otro" },
      }).reason
    ).toBe("hash-vigente");
    expect(
      shouldRetryGate({ ...base, retryFailed: true, prevStatus: "fail", stateHash: null }).reason
    ).toBe("hash-vigente");
  });

  it("didNotRun > 0 → no retry (cobertura hueca)", () => {
    expect(
      shouldRetryGate({
        ...base,
        retryFailed: true,
        prevStatus: "fail",
        sidecar: { ...VALID_SIDECAR, didNotRun: 2 },
      }).reason
    ).toBe("did-not-run:2");
  });

  it("sin fallidos listados → no retry", () => {
    expect(
      shouldRetryGate({
        ...base,
        retryFailed: true,
        prevStatus: "fail",
        sidecar: { ...VALID_SIDECAR, failedTests: [] },
      }).reason
    ).toBe("sin-fallidos");
  });

  it("todas las condiciones cumplidas → retry con el conteo", () => {
    const r = shouldRetryGate({ ...base, retryFailed: true, prevStatus: "fail" });
    expect(r.retry).toBe(true);
    expect(r.reason).toContain("1 fallido");
  });
});

describe("retryCommand", () => {
  it("inserta --last-failed y el sidecar dentro del cmd (con el wrapper db-latency)", () => {
    const gate = COMMAND_GATES.find((g) => (g as { id: string }).id === "api_tests") as { cmd: string };
    const dir = tmpDir();
    const out = retryCommand(gate.cmd, "api_tests", dir);

    expect(out).toContain("--last-failed");
    expect(out).toContain("--last-failed-file");
    expect(out).toContain(SIDECAR_FILE.api_tests);
    // El precheck de latencia sigue intacto (no se transforma).
    expect(out).toContain("node scripts/db-latency.js");
    expect(out).not.toContain("--last-failed --last-failed --last-failed");
  });

  it("drift en gates.js → lanza (nunca suite completa creyendo muestrear)", () => {
    expect(() => retryCommand("otro comando distinto", "api_tests", tmpDir())).toThrow(
      /drift en gates\.js/
    );
    expect(() => retryCommand("x", "gate-desconocido", tmpDir())).toThrow(/sin base definida/);
  });
});

describe("sidecar capture/read", () => {
  it("sidecarPath lanza para gates sin sidecar", () => {
    expect(() => sidecarPath(tmpDir(), "build")).toThrow(/sin sidecar definido/);
  });

  it("captureLastRun no-op para gates no-Playwright o sin stateHash", () => {
    const dir = tmpDir();
    expect(captureLastRun({ validationDir: dir, gateId: "build", stateHash: "h", didNotRun: 0, startedAt: Date.now() })).toBe(false);
    expect(captureLastRun({ validationDir: dir, gateId: "api_tests", stateHash: null, didNotRun: 0, startedAt: Date.now() })).toBe(false);
    expect(readSidecar(dir, "api_tests")).toBeNull();
  });

  it("anti-stale: un .last-run.json viejo NO renueva el sidecar", () => {
    const dir = tmpDir();
    const results = tmpDir();
    const src = path.join(results, ".last-run.json");
    fs.writeFileSync(src, JSON.stringify({ status: "failed", failedTests: ["old"] }));
    // mtime del archivo = ahora; startedAt futuro (la corrida empezó DESPUÉS)
    const captured = captureLastRun({
      validationDir: dir,
      gateId: "api_tests",
      stateHash: "abc123",
      didNotRun: 0,
      startedAt: Date.now() + 60_000,
      testResultsDir: results,
    });
    expect(captured).toBe(false);
    expect(readSidecar(dir, "api_tests")).toBeNull();
    fs.rmSync(results, { recursive: true, force: true });
  });

  it("fuente fresca → sidecar roundtrip con failedTests y didNotRun", () => {
    const dir = tmpDir();
    const results = tmpDir();
    fs.writeFileSync(
      path.join(results, ".last-run.json"),
      JSON.stringify({ status: "failed", failedTests: ["a.spec.ts:1:1 › x", "b.spec.ts:2:2 › y"] })
    );
    const captured = captureLastRun({
      validationDir: dir,
      gateId: "e2e_tests",
      stateHash: "abc123",
      didNotRun: 1,
      startedAt: Date.now() - 10_000,
      testResultsDir: results,
    });
    expect(captured).toBe(true);

    const sidecar = readSidecar(dir, "e2e_tests");
    expect(sidecar).not.toBeNull();
    expect(sidecar!.stateHash).toBe("abc123");
    expect(sidecar!.failedTests).toHaveLength(2);
    expect(sidecar!.didNotRun).toBe(1);
    // didNotRun=1 → shouldRetryGate lo rechaza.
    expect(
      shouldRetryGate({
        gateId: "e2e_tests",
        retryFailed: true,
        stateHash: "abc123",
        prevStatus: "fail",
        sidecar: sidecar!,
      }).reason
    ).toBe("did-not-run:1");
    fs.rmSync(results, { recursive: true, force: true });
  });

  it("sidecar malformado → null (fail-closed)", () => {
    const dir = tmpDir();
    fs.writeFileSync(sidecarPath(dir, "api_tests"), "no es json {");
    expect(readSidecar(dir, "api_tests")).toBeNull();
  });
});
