/**
 * Anti-regresión — setup de Mutation Testing (Stryker) del harness.
 * Cubre el port A+B: el gate existe y es opt-in, los configs y deps están,
 * el scope es lógica pura de alto riesgo (lib/, sin archivos de app/) y el
 * manifest lo propaga a los clonados (harness-manifest → copy).
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";

import { COMMAND_GATES, FLAG_TO_GATE } from "@/lib/modules/harness/gates";

const ROOT = process.cwd();
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

describe("gate mutation (opt-in + auto-trigger)", () => {
  const gate = COMMAND_GATES.find((g) => g.id === "mutation");

  it("está definido como warning no bloqueante con timeout de 1h", () => {
    expect(gate).toBeDefined();
    expect(gate!.severity).toBe("warning");
    expect(gate!.timeout).toBe(3_600_000);
    // Stryker v10: config como argumento POSICIONAL — `--config` no existe
    // (bug heredado de StreetMove: el run fallaba con "unknown option" y el
    // pipe sin pipefail lo ocultaba como falso pass).
    expect(gate!.cmd).toContain("stryker run stryker.conf.mjs");
    expect(gate!.cmd).not.toContain("--config");
    expect(gate!.cmd).toContain("set -o pipefail");
  });

  it("tiene flag CLI --mutation (FLAG_TO_GATE)", () => {
    expect(FLAG_TO_GATE["--mutation"]).toBe("mutation");
  });
});

describe("configs de Stryker", () => {
  const conf = read("stryker.conf.mjs");

  it("stryker.conf.mjs existe y apunta a jest.stryker.config.js", () => {
    expect(conf).toContain('configFile: "jest.stryker.config.js"');
    expect(conf).toContain('packageManager: "pnpm"');
  });

  it("scope = archivos de lib/ (lógica pura), mínimo 3 y todos existen", () => {
    const block = conf.match(/mutate:\s*\[([\s\S]*?)\]/);
    expect(block).toBeTruthy();
    const files = [...block![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) {
      expect(f.startsWith("lib/")).toBe(true);
      expect(fs.existsSync(path.join(ROOT, f))).toBe(true);
    }
    // sanity: nada de UI/rutas de app en el scope de mutación
    expect(files.some((f) => f.startsWith("app/") || f.startsWith("components/"))).toBe(false);
  });

  it("declara thresholds high/low", () => {
    expect(conf).toMatch(/high:\s*\d+/);
    expect(conf).toMatch(/low:\s*\d+/);
  });

  it("jest.stryker.config.js hereda de jest.config.js (transform/resolver ESM)", () => {
    const jsc = read("jest.stryker.config.js");
    expect(jsc).toContain('require("./jest.config.js")');
    expect(jsc).toContain("collectCoverage: false");
  });
});

describe("deps, script y propagación", () => {
  const pkg = JSON.parse(read("package.json"));

  it("devDeps de stryker + script test:mutation", () => {
    expect(pkg.devDependencies["@stryker-mutator/core"]).toBeTruthy();
    expect(pkg.devDependencies["@stryker-mutator/jest-runner"]).toBeTruthy();
    expect(pkg.scripts["test:mutation"]).toBe("npx stryker run stryker.conf.mjs");
  });

  it(".stryker-tmp ignorado en .gitignore", () => {
    expect(read(".gitignore")).toContain(".stryker-tmp/");
  });

  it("los gates no escanean restos de Stryker (eslint/env-vars/file-size)", () => {
    // Un sandbox huérfano rompía lint (2 tsconfig roots), env_vars
    // (__STRYKER_ACTIVE_MUTANT__) y file-size (su schema.ts de 716 líneas).
    // checkFileSizes vive en checks/local.js desde la extracción de Fase 3.
    expect(read("eslint.config.mjs")).toContain(".stryker-tmp/**");
    expect(read("scripts/check-env-vars.js")).toContain('".stryker-tmp"');
    expect(read("lib/modules/harness/checks/local.js")).toContain('entry.name === ".stryker-tmp"');
  });

  it("configs en harness-manifest.json copy (propagan a clonados)", () => {
    const manifest = JSON.parse(read("harness-manifest.json"));
    expect(manifest.copy).toContain("stryker.conf.mjs");
    expect(manifest.copy).toContain("jest.stryker.config.js");
  });
});
