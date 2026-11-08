/**
 * Unit tests — motor de sync de plantilla (lib/modules/harness/sync.js).
 * Cubre los AC del technical-design 2026-11-08-harness-sync-espejo:
 * manifest válido y disjunto · estado por fuente con migración legacy · classify ·
 * expand/plan/apply copy · review con diff git real · reporte · checkStatus.
 * @jest-environment node
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execSync } from "child_process";

import {
  loadManifest,
  srcIdFor,
  normalizeState,
  getState,
  withUpdate,
  classify,
  expandEntries,
  planCopy,
  applyCopy,
  diffSince,
  countBehind,
  shaExistsIn,
  resolveSrcSha,
  planReview,
  parseDiffMap,
  buildReport,
  checkStatus,
  isSha,
} from "@/lib/modules/harness/sync";

const ROOT = process.cwd();

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeManifest(dir: string, obj: unknown): void {
  fs.writeFileSync(path.join(dir, "harness-manifest.json"), JSON.stringify(obj));
}

describe("manifest del repo real", () => {
  const manifest = loadManifest(ROOT);

  it("carga con listas disjuntas y rutas relativas", () => {
    expect(manifest.copy.length).toBeGreaterThan(0);
    expect(manifest.review.length).toBeGreaterThan(0);
    expect(manifest.never.length).toBeGreaterThan(0);
    for (const list of [manifest.copy, manifest.review, manifest.never]) {
      for (const entry of list) {
        expect(entry.startsWith("/")).toBe(false);
        expect(typeof entry).toBe("string");
      }
    }
    const overlap = manifest.copy.filter((x: string) => manifest.review.includes(x));
    expect(overlap).toEqual([]);
  });

  it("todas las entradas copy/review existen en el repo (anti-drift)", () => {
    for (const entry of [...manifest.copy, ...manifest.review]) {
      const abs = path.join(ROOT, entry);
      expect(fs.existsSync(abs)).toBe(true);
    }
  });

  it("incluye las entradas nuevas del upgrade path", () => {
    expect(manifest.copy).toContain("scripts/sync-harness.mjs");
    expect(manifest.copy).toContain("lib/modules/harness/");
    expect(manifest.copy).toContain(".agents/templates/evidence-manifest.template.json");
    expect(manifest.review).toContain("harness-manifest.json");
    expect(manifest.review).toContain("tests/unit/agents-docs.test.ts");
    // artefactos locales de opencode: ni copy ni review (git los ignora por diseño)
    expect(manifest.never).toContain(".opencode/package.json");
    expect(manifest.never).toContain(".opencode/.gitignore");
  });

  it("todas las entradas copy/review están trackeadas en git (propagables vía commit)", () => {
    // Regla del manifest: lo que no está en el índice no puede viajar en el commit
    // del sync → el primer apply de un clon fallaría en git add (bug 2026-11-08).
    const ls = execSync("git ls-files", { cwd: ROOT, encoding: "utf-8" }).split("\n").filter(Boolean);
    const tracked = new Set(ls);
    const untrackedFiles = [...manifest.copy, ...manifest.review]
      .filter((e) => !e.endsWith("/") && !tracked.has(e));
    const emptyDirs = [...manifest.copy, ...manifest.review]
      .filter((e) => e.endsWith("/") && !ls.some((f) => f.startsWith(e)));
    expect(untrackedFiles).toEqual([]);
    expect(emptyDirs).toEqual([]);
  });
});

describe("loadManifest — validación", () => {
  it("lanza si falta el manifest", () => {
    const dir = tmpDir("sync-nomani-");
    expect(() => loadManifest(dir)).toThrow(/Manifest no encontrado/);
  });

  it("lanza si el JSON es inválido", () => {
    const dir = tmpDir("sync-badjson-");
    fs.writeFileSync(path.join(dir, "harness-manifest.json"), "{no json");
    expect(() => loadManifest(dir)).toThrow(/inválido/);
  });

  it("lanza si las listas no son disjuntas", () => {
    const dir = tmpDir("sync-overlap-");
    writeManifest(dir, { copy: ["a.ts"], review: ["a.ts"], never: [] });
    expect(() => loadManifest(dir)).toThrow(/disjuntas/);
  });

  it("lanza si una entrada es absoluta", () => {
    const dir = tmpDir("sync-abs-");
    writeManifest(dir, { copy: ["/etc/passwd"], review: [], never: [] });
    expect(() => loadManifest(dir)).toThrow(/relativas/);
  });
});

describe("estado por fuente (v2 + migración legacy)", () => {
  it("migra el formato viejo {last_src_sha} bajo legacySrcId", () => {
    const legacy = { last_src_sha: "abc1234", synced_at: "2026-11-01T00:00:00.000Z" };
    const state = normalizeState(legacy, "StreetMoveWebsite");
    expect(state.version).toBe(2);
    expect(getState(state, "StreetMoveWebsite").last_src_sha).toBe("abc1234");
    expect(getState(state, "skeleton_base").last_src_sha).toBeNull();
  });

  it("el formato v2 pasa intacto", () => {
    const v2 = { version: 2, sources: { skel: { last_src_sha: "f00", synced_at: null } } };
    const state = normalizeState(v2, "StreetMoveWebsite");
    expect(getState(state, "skel").last_src_sha).toBe("f00");
  });

  it("estado vacío/inválido → v2 vacío", () => {
    expect(normalizeState(null, "x").sources).toEqual({});
    expect(normalizeState({ garbage: true }, "x").sources).toEqual({});
  });

  it("withUpdate aísla la fuente editada (las otras no se pisan)", () => {
    const state = normalizeState(
      { version: 2, sources: { a: { last_src_sha: "aaa", synced_at: "1" }, b: { last_src_sha: "bbb", synced_at: "2" } } },
      "legacy"
    );
    const next = withUpdate(state, "b", { last_src_sha: "ccc", synced_at: "3" });
    expect(getState(next, "b").last_src_sha).toBe("ccc");
    expect(getState(next, "a").last_src_sha).toBe("aaa");
    // el estado original queda intacto (inmutabilidad)
    expect(getState(state, "b").last_src_sha).toBe("bbb");
  });

  it("srcIdFor = basename de la ruta resuelta", () => {
    expect(srcIdFor("/x/y/mi-skeleton")).toBe("mi-skeleton");
    expect(srcIdFor("/x/y/mi-skeleton/")).toBe("mi-skeleton");
  });
});

describe("classify", () => {
  it("missing / same / pending", () => {
    expect(classify({ srcExists: false, dstExists: false, bytesEqual: false })).toBe("missing-in-src");
    expect(classify({ srcExists: true, dstExists: true, bytesEqual: true })).toBe("same");
    expect(classify({ srcExists: true, dstExists: false, bytesEqual: false })).toBe("pending");
    expect(classify({ srcExists: true, dstExists: true, bytesEqual: false })).toBe("pending");
  });
});

describe("expandEntries / planCopy / applyCopy", () => {
  let src: string;
  let dst: string;

  beforeEach(() => {
    src = tmpDir("sync-src-");
    dst = tmpDir("sync-dst-");
    fs.mkdirSync(path.join(src, "lib", "mod"), { recursive: true });
    fs.writeFileSync(path.join(src, "lib", "mod", "a.ts"), "A");
    fs.writeFileSync(path.join(src, "lib", "mod", "b.ts"), "B");
    fs.writeFileSync(path.join(src, "cfg.ts"), "CFG-v2");
    fs.writeFileSync(path.join(src, "only-src.ts"), "NEW");
  });

  it("expandEntries aplana dirs recursivos y marca missing", () => {
    const entries = ["lib/mod/", "no-existe/", "tampoco.ts"];
    const flat = expandEntries(entries, fs, src);
    expect(flat.map((f) => f.rel).sort()).toEqual(["lib/mod/a.ts", "lib/mod/b.ts", "no-existe/", "tampoco.ts"]);
    expect(flat.find((f) => f.rel === "no-existe/")?.missing).toBe(true);
    expect(flat.find((f) => f.rel === "lib/mod/a.ts")?.missing).toBe(false);
  });

  it("planCopy clasifica same/pending/missing sin tocar nada", () => {
    fs.writeFileSync(path.join(dst, "cfg.ts"), "CFG-v1"); // distinto → pending
    fs.mkdirSync(path.join(dst, "lib", "mod"), { recursive: true });
    fs.writeFileSync(path.join(dst, "lib", "mod", "a.ts"), "A"); // igual → same
    const results = planCopy(["cfg.ts", "lib/mod/", "no-existe.ts"], src, dst, fs);
    expect(results.find((r) => r.rel === "cfg.ts")?.action).toBe("pending");
    expect(results.find((r) => r.rel === "lib/mod/a.ts")?.action).toBe("same");
    expect(results.find((r) => r.rel === "lib/mod/b.ts")?.action).toBe("pending"); // no existe en dst
    expect(results.find((r) => r.rel === "no-existe.ts")?.action).toBe("missing-in-src");
    // dry-run: nada escrito
    expect(fs.readFileSync(path.join(dst, "cfg.ts"), "utf-8")).toBe("CFG-v1");
  });

  it("applyCopy copia solo pendientes, devuelve las rutas y no borra nada del dst", () => {
    fs.writeFileSync(path.join(dst, "cfg.ts"), "CFG-v1");
    fs.writeFileSync(path.join(dst, "dominio-wip.ts"), "WIP"); // ajeno al sync
    const results = planCopy(["cfg.ts", "lib/mod/", "only-src.ts"], src, dst, fs);
    const copied = applyCopy(results, src, dst, fs);
    expect(copied.sort()).toEqual(["cfg.ts", "lib/mod/a.ts", "lib/mod/b.ts", "only-src.ts"]);
    expect(fs.readFileSync(path.join(dst, "cfg.ts"), "utf-8")).toBe("CFG-v2");
    expect(fs.existsSync(path.join(dst, "dominio-wip.ts"))).toBe(true); // intacto
    expect(results.every((r) => r.action !== "pending")).toBe(true);
  });
});

describe("git real: resolveSrcSha / diffSince / countBehind / shaExistsIn", () => {
  let repo: string;
  let sha1: string;
  let sha2: string;

  beforeAll(() => {
    repo = tmpDir("sync-gitrepo-");
    execSync("git init -q", { cwd: repo });
    execSync("git config user.email t@t.t", { cwd: repo });
    execSync("git config user.name t", { cwd: repo });
    fs.writeFileSync(path.join(repo, "arch.ts"), "v1\n");
    execSync("git add . && git commit -q -m init", { cwd: repo });
    sha1 = resolveSrcSha(repo)!;
    fs.writeFileSync(path.join(repo, "arch.ts"), "v2\n");
    execSync("git add . && git commit -q -m cambio", { cwd: repo });
    sha2 = resolveSrcSha(repo)!;
  });

  it("resolveSrcSha devuelve HEAD", () => {
    expect(sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(sha2).not.toBe(sha1);
  });

  it("diffSince muestra el diff desde el SHA previo", () => {
    const diff = diffSince(repo, sha1, "arch.ts");
    expect(diff).toContain("-v1");
    expect(diff).toContain("+v2");
  });

  it("diffSince sin cambios → null; SHA inválido → null (guard anti-injection)", () => {
    expect(diffSince(repo, sha2, "arch.ts")).toBeNull();
    expect(diffSince(repo, "$(rm -rf /)", "arch.ts")).toBeNull();
    expect(diffSince(repo, "zzz-not-sha", "arch.ts")).toBeNull();
  });

  it("countBehind y shaExistsIn", () => {
    expect(countBehind(repo, sha1)).toBe(1);
    expect(countBehind(repo, "ffffffffffffffffffffffffffffffffffffffff")).toBeNull();
    expect(shaExistsIn(repo, sha1)).toBe(true);
    expect(shaExistsIn(repo, "ffffffffffffffffffffffffffffffffffffffff")).toBe(false);
    expect(shaExistsIn(repo, "¡no-sha!")).toBe(false);
  });

  it("resolveSrcSha en directorio sin git → null", () => {
    expect(resolveSrcSha(tmpDir("sync-nogit-"))).toBeNull();
  });

  it("planReview: firstSync sin estado, diff con estado, shaMissing con SHA ausente", () => {
    const dst = tmpDir("sync-dstd-");
    fs.writeFileSync(path.join(dst, "arch.ts"), "v1\n"); // existe en dst
    // sin estado → firstSync
    const first = planReview(["arch.ts"], { srcRoot: repo, dstRoot: dst, lastSha: null, fsImpl: fs });
    expect(first).toHaveLength(1);
    expect(first[0].firstSync).toBe(true);
    // con SHA válido → diff
    const withSha = planReview(["arch.ts"], { srcRoot: repo, dstRoot: dst, lastSha: sha1, fsImpl: fs });
    expect(withSha[0].changedInSrc).toBe(true);
    expect(withSha[0].diff).toContain("+v2");
    // con SHA inexistente en el repo → shaMissing
    const bad = planReview(["arch.ts"], {
      srcRoot: repo, dstRoot: dst, lastSha: "ffffffffffffffffffffffffffffffffffffffff", fsImpl: fs,
    });
    expect(bad[0].shaMissing).toBe(true);
    // archivo inexistente en SRC → omitido
    expect(planReview(["no.ts"], { srcRoot: repo, dstRoot: dst, lastSha: sha1, fsImpl: fs })).toEqual([]);
  });

  it("planReview detecta cambios en rutas con corchetes (regresión pathspec-glob)", () => {
    // Sin `:(literal)`, git interpreta `[...nextauth]` como glob → diff SIEMPRE vacío
    // y el REVIEW de app/api/auth/[...nextauth]/route.ts nunca se reportaba.
    const r2 = tmpDir("sync-bracket-");
    execSync("git init -q", { cwd: r2 });
    execSync("git config user.email t@t.t", { cwd: r2 });
    execSync("git config user.name t", { cwd: r2 });
    const rel = "app/api/auth/[...nextauth]/route.ts";
    fs.mkdirSync(path.dirname(path.join(r2, rel)), { recursive: true });
    fs.writeFileSync(path.join(r2, rel), "v1\n");
    execSync("git add . && git commit -q -m init", { cwd: r2 });
    const sha = resolveSrcSha(r2)!;
    fs.writeFileSync(path.join(r2, rel), "v2\n");
    execSync("git add . && git commit -q -m cambio", { cwd: r2 });
    const dst = tmpDir("sync-bracket-dst-");
    fs.mkdirSync(path.dirname(path.join(dst, rel)), { recursive: true });
    fs.writeFileSync(path.join(dst, rel), "v1\n");
    const res = planReview([rel], { srcRoot: r2, dstRoot: dst, lastSha: sha, fsImpl: fs });
    expect(res).toHaveLength(1);
    expect(res[0].changedInSrc).toBe(true);
    expect(res[0].diff).toContain("+v2");
  });
});

describe("parseDiffMap", () => {
  it("separa chunks por header `diff --git a/<p> b/<p>`", () => {
    const out = [
      "diff --git a/a.ts b/a.ts", "index abc..def 100644", "--- a/a.ts", "+++ b/a.ts",
      "@@ -1 +1 @@", "-old", "+new",
      "diff --git a/b.ts b/b.ts", "index 111..222 100644", "@@ -1 +1 @@", "-x", "+y",
    ].join("\n");
    const map = parseDiffMap(out);
    expect(map.size).toBe(2);
    expect(map.get("a.ts")).toContain("+new");
    expect(map.get("b.ts")).toContain("+y");
    expect(map.get("a.ts")).toContain("diff --git a/a.ts");
  });

  it("diff vacío → map vacío (null lo trata como vacío)", () => {
    expect(parseDiffMap("").size).toBe(0);
    expect(parseDiffMap(null as unknown as string).size).toBe(0);
  });
});

describe("buildReport", () => {
  const base = {
    src: "/x/plantilla",
    srcId: "plantilla",
    srcSha: "abc1234",
    lastSha: "abc1234",
    date: "2026-11-08T00:00:00.000Z",
  };

  it("contiene encabezado, tabla COPY y sección REVIEW", () => {
    const md = buildReport({
      ...base,
      copyResults: [{ rel: "a.ts", action: "copied" }, { rel: "b.ts", action: "same" }],
      reviewEntries: [{ rel: "AGENTS.md", diff: "-old\n+new", changedInSrc: true }],
    });
    expect(md).toContain("id: `plantilla`");
    expect(md).toContain("| `a.ts` | copied |");
    expect(md).toContain("## REVIEW (portar a mano)");
    expect(md).toContain("```diff\n-old\n+new\n```");
  });

  it("marca firstSync y shaMissing", () => {
    const md = buildReport({
      ...base,
      copyResults: [],
      reviewEntries: [
        { rel: "x.md", firstSync: true },
        { rel: "y.md", shaMissing: true, sinceSha: "deadbeef" },
      ],
    });
    expect(md).toContain("Primera sync");
    expect(md).toContain("no existe en la historia del SRC");
  });

  it("review vacío → 'Sin cambios nuevos'", () => {
    const md = buildReport({ ...base, copyResults: [], reviewEntries: [] });
    expect(md).toContain("Sin cambios nuevos en el proyecto fuente.");
  });
});

describe("checkStatus", () => {
  it("up-to-date / no-state / no-git → exit 0", () => {
    expect(checkStatus({ srcSha: "a", lastSha: "a", behind: 0 }).status).toBe("up-to-date");
    expect(checkStatus({ srcSha: "a", lastSha: null, behind: null }).status).toBe("no-state");
    expect(checkStatus({ srcSha: null, lastSha: null, behind: null }).status).toBe("no-git");
    expect(checkStatus({ srcSha: "a", lastSha: "a", behind: 0 }).exit).toBe(0);
  });

  it("behind → exit 1 con conteo", () => {
    const st = checkStatus({ srcSha: "b", lastSha: "a", behind: 3 });
    expect(st.status).toBe("behind");
    expect(st.exit).toBe(1);
    expect(st.message).toContain("3 commit");
  });

  it("SHA previo ausente → stale-unknown exit 1", () => {
    const st = checkStatus({ srcSha: "b", lastSha: "a", behind: null });
    expect(st.status).toBe("stale-unknown");
    expect(st.exit).toBe(1);
  });

  it("isSha acepta hex 7-40 y rechaza el resto", () => {
    expect(isSha("abc1234")).toBe(true);
    expect(isSha("a".repeat(40))).toBe(true);
    expect(isSha("a".repeat(41))).toBe(false);
    expect(isSha("abc; rm -rf /")).toBe(false);
  });
});
