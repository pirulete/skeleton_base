import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import jestConfig from "../../jest.config.js";
import {
  checkFeaturesFiles,
  expandBraces,
  latestEntryLines,
} from "@/lib/modules/harness/checks/features";

/**
 * FL2 + FL3 (fix-harness-checkers-2026-11-10).
 *
 * FL3: `features.js` hacía `path.join(root, ref)` a secas → (a) no expandía
 * brace-glob y (b) no resolvía referencias escritas relativas al directorio
 * que las contiene → ~20 "missing" falsos en cada --all.
 *
 * FL2: `check-env-vars.js` exigía `CHANGE_ID` en `.env.example`, pero es una
 * env INTERNA del harness (la fija el orquestador al correr validate-harness),
 * no una variable de la app.
 */

describe("FL3 — expandBraces", () => {
  it("devuelve el ref intacto cuando no hay llaves (camino habitual, cero coste)", () => {
    expect(expandBraces("lib/db/schema.ts")).toEqual(["lib/db/schema.ts"]);
  });

  it("expande {a,b} en todas las variantes", () => {
    expect(expandBraces("lib/db/queries/{user-tenants,tenant-queries}.ts")).toEqual([
      "lib/db/queries/user-tenants.ts",
      "lib/db/queries/tenant-queries.ts",
    ]);
  });

  it("no-op con llaves malformadas o de una sola opción", () => {
    // Límite documentado: no se expande anidación `{a,{b,c}}` — en el repo no
    // existe y soportarla costaría un parser por 0 casos de uso (YAGNI).
    expect(expandBraces("a/{solo}.ts")).toEqual(["a/{solo}.ts"]);
    expect(expandBraces("a/llave sin cerrar {x.ts")).toEqual(["a/llave sin cerrar {x.ts"]);
  });
});

describe("FL3 — checkFeaturesFiles (black-box con fixture)", () => {
  let root: string;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "feat-check-"));
    // árbol: el ref se escribe RELATIVO a su directorio, no a la raíz
    fs.mkdirSync(path.join(root, "lib/modules/harness/checks"), { recursive: true });
    fs.mkdirSync(path.join(root, "lib/db/queries"), { recursive: true });
    fs.mkdirSync(path.join(root, "lib/foo"), { recursive: true });
    fs.writeFileSync(path.join(root, "lib/modules/harness/checks/artifacts.js"), "");
    fs.writeFileSync(path.join(root, "lib/db/queries/user-tenants.ts"), "");
    fs.writeFileSync(path.join(root, "lib/db/queries/tenant-queries.ts"), "");
    fs.writeFileSync(path.join(root, "lib/foo/bar.ts"), "");
    fs.writeFileSync(
      path.join(root, "FEATURES.md"),
      [
        "# test",
        "Ruta literal: `lib/foo/bar.ts`",
        "Brace glob: `lib/db/queries/{user-tenants,tenant-queries}.ts`",
        "Relativa a su directorio: `harness/checks/artifacts.js`",
        // éste SÍ debe seguir fallando: es un ref realmente roto
        "Ref roto: `lib/no-existe.ts`",
      ].join("\n"),
    );
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("resuelve literal + brace + relativa, y SOLO reporta el ref realmente roto", () => {
    const result = checkFeaturesFiles(root);
    expect(result.passed).toBe(false);
    expect(result.output).toContain("lib/no-existe.ts");
    // los falsos positivos ya no aparecen
    expect(result.output).not.toContain("user-tenants,tenant-queries");
    expect(result.output).not.toContain("harness/checks/artifacts.js");
    expect(result.output).not.toContain("lib/foo/bar.ts");
    // y SOLO el ref roto (el "(N missing)" va al stdout, no al output)
    expect(result.output.match(/^ {2}- /gm)).toHaveLength(1);
  });

  it("pasa limpio cuando todas las referencias existen", () => {
    const okRoot = fs.mkdtempSync(path.join(os.tmpdir(), "feat-check-ok-"));
    fs.mkdirSync(path.join(okRoot, "lib/foo"), { recursive: true });
    fs.writeFileSync(path.join(okRoot, "lib/foo/bar.ts"), "");
    fs.writeFileSync(path.join(okRoot, "FEATURES.md"), "Todo bien: `lib/foo/bar.ts`\n");
    try {
      const result = checkFeaturesFiles(okRoot);
      expect(result.passed).toBe(true);
      expect(result.output).toContain("all exist");
    } finally {
      fs.rmSync(okRoot, { recursive: true, force: true });
    }
  });
});

describe("FL2 — CHANGE_ID es env interna del harness (no va a .env.example)", () => {
  it("check-env-vars.js corre y no exige CHANGE_ID documentada", () => {
    // El checker es ESM y sale con exit 1 si falta alguna var: se ejecuta de
    // verdad y se verifica que NUNCA mencione CHANGE_ID (sobrevive a que otra
    // variable falle por otra razón). El match de veredicto evita el pase
    // vacuo si el script no llega a ejecutarse (stdout vacío).
    let out: string;
    try {
      out = execFileSync("node", ["scripts/check-env-vars.js"], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
    } catch (err) {
      out = String((err as { stdout?: string }).stdout ?? "");
    }
    expect(out).toMatch(/✅|❌/);
    expect(out).not.toContain("CHANGE_ID");
  });
});

// ── FL5 — política de timeouts: UN solo punto de verdad en jest.config ────────
// Las suites SQL tardan hasta ~71 s en corrida completa; con el global en 20 s
// el gate `unit` fallaba en hooks (intermitente). Los jest.setTimeout por
// suite (60/60/120) pisaban el global → bloqueamos cualquier valor menor.
describe("FL5 — política de timeouts del unit (SQL real bajo presión)", () => {
  // El config es CJS plano: se importa tal cual (sin parsear texto con regex).
  const global = jestConfig.testTimeout ?? 0;

  it("jest.config declara testTimeout >= 120_000", () => {
    expect(global).toBeGreaterThanOrEqual(120_000);
  });

  it("ninguna suite declara un jest.setTimeout por DEBAJO del global (lo pisaría)", () => {
    const pisan: string[] = [];
    for (const entry of fs.readdirSync("tests/unit", { recursive: true })) {
      const rel = String(entry);
      // Cubre los sufijos de testMatch (.test.ts/.test.tsx/.spec.ts/.test.js).
      if (!/\.(test|spec)\.(ts|tsx|js)$/.test(rel)) continue;
      const src = fs.readFileSync(path.join("tests/unit", rel), "utf-8");
      // Solo líneas de CÓDIGO: un comentario que mencione el patrón (p.ej.
      // "el jest.setTimeout(60_000) anterior pisaba el global") no es una
      // declaración — matchearlo era un falso positivo al portar a skeleton.
      const code = src
        .split("\n")
        .filter((line) => {
          const t = line.trimStart();
          return !t.startsWith("//") && !t.startsWith("/*") && !t.startsWith("*");
        })
        .join("\n");
      for (const m of code.matchAll(/jest\.setTimeout\(([\d_]+)\)/g)) {
        const value = Number(m[1].replace(/_/g, ""));
        if (value < global) pisan.push(`${rel} (${value})`);
      }
    }
    expect(pisan).toEqual([]);
  });

  it("test:unit corre en SERIE (--runInBand) — sin él las suites SQL hacen deadlock (40P01) entre sí sobre la misma branch Neon", () => {
    // Modo (b) de FL5. --maxWorkers=4 NO bastó (probado): el conflicto es de
    // DB (10 suites SQL ≈ 250 s en serie por latencia de red), no de CPU.
    // Sin este flag el gate `unit` falla ~50% de las corridas y bloquea el
    // pre-flight de cualquier workflow.
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf-8"));
    expect(pkg.scripts["test:unit"]).toContain("--runInBand");
  });
});

// ── H7 — el checker solo evalúa la ENTRADA ACTIVA (fix-features-entrada-actual) ──
// Antes evaluaba TODO FEATURES.md: las entradas históricas siguen referenciando
// archivos que un cambio posterior eliminó (p.ej. `admin-nav.tsx` absorbido en la
// homologación visual) → "missing" permanente que crecía con cada eliminación.
describe("H7 — features_check evalúa solo la entrada más reciente", () => {
  const writeFeatures = (dir: string, body: string) =>
    fs.writeFileSync(path.join(dir, "FEATURES.md"), `# FEATURES\n${body}`);

  it("devuelve el bloque desde la primera entrada hasta la siguiente", () => {
    const lines = latestEntryLines(
      "# cabecera\n## Primera (activa)\nlinea A\n## Segunda (vieja)\nlinea B\n",
    );
    expect(lines.join("\n")).toBe("## Primera (activa)\nlinea A");
  });

  it("sin entradas `## ` devuelve todo el contenido (comportamiento previo)", () => {
    const lines = latestEntryLines("# solo cabecera\nsin entradas\n");
    expect(lines).toHaveLength(3);
  });

  it("NO reporta refs de entradas viejas que apuntan a archivos ya eliminados", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "h7-ok-"));
    try {
      fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
      fs.writeFileSync(path.join(dir, "lib", "ok.ts"), "");
      writeFeatures(
        dir,
        [
          "## Cambio nuevo\nref viva: `lib/ok.ts`",
          "## Cambio viejo\nref eliminada: `lib/admin-nav-ya-no-existe.tsx`",
        ].join("\n"),
      );
      const result = checkFeaturesFiles(dir);
      expect(result.passed).toBe(true);
      expect(result.output).toContain("all exist");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("SÍ reporta una ref rota dentro de la entrada ACTIVA (no pierde detección)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "h7-fail-"));
    try {
      fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
      fs.writeFileSync(path.join(dir, "lib", "ok.ts"), "");
      writeFeatures(
        dir,
        [
          "## Cambio nuevo\nref viva: `lib/ok.ts`\nref rota: `lib/no-existe.ts`",
          "## Cambio viejo\nref histórica: `lib/tampoco-existe.ts`",
        ].join("\n"),
      );
      const result = checkFeaturesFiles(dir);
      expect(result.passed).toBe(false);
      // solo la de la entrada activa; la histórica NO debe aparecer
      expect(result.output).toContain("lib/no-existe.ts");
      expect(result.output).not.toContain("lib/tampoco-existe.ts");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
