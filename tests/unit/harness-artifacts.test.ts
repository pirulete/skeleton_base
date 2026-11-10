/**
 * N1 + A3 — selector de change dir y gate de artifacts honesto.
 *
 * Regresiones que este test bloquea:
 *   - `checkArtifacts` retornaba `passed:true` en sus 4 ramas (gate no-op).
 *   - El selector elegía por `.sort().reverse()` sobre TODOS los dirs ⇒ `sync`
 *     ganaba lexicográficamente y se inspeccionaba `production_artifacts/sync`.
 *   - No existía forma de fijar el change dir (`CHANGE_ID`).
 *   - `evidence.latestArtifactEntry` (A3) duplicaba el selector viejo.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { checkArtifacts } from "@/lib/modules/harness/checks/artifacts";
import { selectArtifactEntry } from "@/lib/modules/harness/evidence";

const EXPECTED = ["90-metrics.json", "91-gate-results.json", "evidence-manifest.json"];
const ORIGINAL_CHANGE_ID = process.env.CHANGE_ID;

let root: string;
let artifactsDir: string;
let stdoutSpy: jest.SpyInstance;

function makeChangeDir(name: string, files: string[] = []): string {
  const dir = path.join(artifactsDir, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, f), "{}");
  return dir;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-artifacts-"));
  artifactsDir = path.join(root, "production_artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });
  delete process.env.CHANGE_ID;
  stdoutSpy = jest.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
  stdoutSpy.mockRestore();
  fs.rmSync(root, { recursive: true, force: true });
  if (ORIGINAL_CHANGE_ID === undefined) delete process.env.CHANGE_ID;
  else process.env.CHANGE_ID = ORIGINAL_CHANGE_ID;
});

describe("checkArtifacts — faltantes", () => {
  it("change dir fechado sin 90/91/evidence-manifest ⇒ passed:false", () => {
    makeChangeDir("sync");
    makeChangeDir("2026-01-01-a");

    const result = checkArtifacts(root);

    expect(result.passed).toBe(false);
    expect(result.output).toContain("2026-01-01-a");
    for (const f of EXPECTED) expect(result.output).toContain(f);
  });

  it("ignora `sync` aunque esté completo y el dir fechado esté vacío", () => {
    makeChangeDir("sync", EXPECTED);
    makeChangeDir("2026-01-01-a");

    const result = checkArtifacts(root);

    expect(result.passed).toBe(false);
    expect(result.output).toContain("2026-01-01-a");
    expect(result.output).not.toContain('"sync"');
  });

  it("dir fechado completo ⇒ passed:true", () => {
    makeChangeDir("2026-01-01-a", EXPECTED);

    const result = checkArtifacts(root);

    expect(result.passed).toBe(true);
    expect(result.output).toContain("2026-01-01-a");
  });
});

describe("checkArtifacts — CHANGE_ID manda sobre 'último fechado'", () => {
  it("CHANGE_ID existente ⇒ inspecciona ese dir (no el más reciente)", () => {
    makeChangeDir("2026-01-01-a", EXPECTED);
    makeChangeDir("2026-02-02-b"); // más reciente e incompleto
    process.env.CHANGE_ID = "2026-01-01-a";

    const result = checkArtifacts(root);

    expect(result.passed).toBe(true);
    expect(result.output).toContain("2026-01-01-a");
  });

  it("CHANGE_ID existente e incompleto ⇒ passed:false", () => {
    makeChangeDir("2026-01-01-a", EXPECTED);
    makeChangeDir("2026-02-02-b");
    process.env.CHANGE_ID = "2026-02-02-b";

    expect(checkArtifacts(root).passed).toBe(false);
  });

  it("CHANGE_ID inexistente ⇒ passed:false", () => {
    makeChangeDir("2026-01-01-a", EXPECTED);
    process.env.CHANGE_ID = "2026-03-03-no-existe";

    const result = checkArtifacts(root);

    expect(result.passed).toBe(false);
    expect(result.output).toContain("2026-03-03-no-existe");
  });

  it("CHANGE_ID inexistente sin ningún dir fechado ⇒ passed:false (no skip)", () => {
    makeChangeDir("sync");
    process.env.CHANGE_ID = "2026-03-03-no-existe";

    expect(checkArtifacts(root).passed).toBe(false);
  });
});

describe("checkArtifacts — skip preservado", () => {
  it("sin change dirs fechados ⇒ skip passed:true", () => {
    makeChangeDir("sync", EXPECTED);

    const result = checkArtifacts(root);

    expect(result.passed).toBe(true);
    expect(result.output).toMatch(/no dated change dirs/i);
  });

  it("sin production_artifacts/ ⇒ skip passed:true", () => {
    fs.rmSync(artifactsDir, { recursive: true, force: true });

    expect(checkArtifacts(root).passed).toBe(true);
  });
});

describe("A3 — selector único (evidence.js), unit-level", () => {
  it("elige el dir fechado más reciente e ignora `sync`", () => {
    makeChangeDir("sync");
    makeChangeDir("2026-01-01-a");
    makeChangeDir("2026-02-02-b");

    expect(selectArtifactEntry(artifactsDir)).toEqual({
      entry: "2026-02-02-b",
      requested: null,
      missingRequested: false,
    });
  });

  it("changeId explícito: existe ⇒ entry; no existe ⇒ null + missingRequested", () => {
    makeChangeDir("2026-01-01-a");
    makeChangeDir("2026-02-02-b");

    expect(selectArtifactEntry(artifactsDir, "2026-01-01-a")).toMatchObject({
      entry: "2026-01-01-a",
      missingRequested: false,
    });
    expect(selectArtifactEntry(artifactsDir, "2026-03-03-no-existe")).toMatchObject({
      entry: null,
      missingRequested: true,
    });
  });

  it("sin dirs fechados ⇒ entry null y no es 'missing' (skip, no fallo)", () => {
    makeChangeDir("sync");

    expect(selectArtifactEntry(artifactsDir)).toEqual({
      entry: null,
      requested: null,
      missingRequested: false,
    });
  });
});
