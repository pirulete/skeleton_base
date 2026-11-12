/**
 * Anti-regresión — migración zod v3→v4 (change 2026-11-11-zod-v4-migration, AC4).
 *
 * El accessor de errores de ZodError eliminado en v4 (el que existía en v3)
 * deja de existir en el paquete 4.x: si reaparece en el repo, los route handlers
 * devolverían `details: undefined` silencioso en los 400 (perdiendo el detalle
 * estructurado). El accessor dual-compat es `error.issues` (existe en v3 y v4).
 *
 * NO son zod (permitidos; sus nombres no contienen el patrón prohibido):
 *   - `args.errors`      → tests/unit/smoke.test.ts (objeto propio del test)
 *   - `docsResult.errors` → lib/modules/harness/validate.js (objeto del harness)
 *
 * El patrón se ensambla por concatenación para que este archivo no se matchee
 * a sí mismo (el criterio AC2 es grep global → 0 resultados) y, además, las
 * líneas de comentario se filtran ANTES de matchear (mismo patrón que FL5 en
 * `tests/unit/harness-checks.test.ts`): un comentario legítimo que documente
 * el accessor v3 (ensamblado `error` + DOT + `errors`) no debe romper el guard.
 */
import fs from "fs";
import path from "path";

const ROOTS = ["app", "lib", "components", "tests"] as const;
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"]);
// \b evita matchear prefijos que terminen en `errors` (objeto del harness, no zod).
const DOT = String.fromCharCode(46); // "." — ensamblado para no auto-matchear el archivo
const FORBIDDEN = new RegExp("\\berror" + DOT + "errors\\b");

/** ¿Línea de comentario (//, /* o continuación `*`) → no cuenta como violación. */
function isCommentLine(line: string): boolean {
  const t = line.trimStart();
  return t.startsWith("//") || t.startsWith("/*") || t.startsWith("*");
}

/** ¿El archivo usa el accessor prohibido fuera de comentarios? */
function hasForbiddenAccessor(content: string): boolean {
  return content.split("\n").some(
    (line) => !isCommentLine(line) && FORBIDDEN.test(line)
  );
}

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

describe("zod v4 — guard anti-regresión del accessor eliminado (AC4)", () => {
  it("ningún archivo reintroduce el accessor v3 eliminado (usar error.issues)", () => {
    const violations: string[] = [];
    for (const root of ROOTS) {
      const abs = path.join(process.cwd(), root);
      if (!fs.existsSync(abs)) continue;
      for (const file of collectFiles(abs)) {
        const content = fs.readFileSync(file, "utf-8");
        if (hasForbiddenAccessor(content)) {
          violations.push(path.relative(process.cwd(), file));
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
