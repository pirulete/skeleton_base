/**
 * Unit — Parser de change-map (Fase 4): paths owned para `--impact <change_id>`.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";

import {
  expandBraces,
  isFilePathRef,
  parseOwnedFiles,
  latestChangeId,
  KNOWN_EXT,
} from "@/lib/modules/harness/change-map";

describe("isFilePathRef", () => {
  it("acepta archivos con extensión conocida", () => {
    expect(isFilePathRef("app/(app)/settings/page.tsx")).toBe(true);
    expect(isFilePathRef("lib/utils.ts")).toBe(true);
    expect(isFilePathRef("harness-manifest.json")).toBe(true);
    expect(isFilePathRef(".gitignore")).toBe(true); // extensión final "gitignore"
  });

  it("acepta paths sin extensión con `/` y segmentos válidos", () => {
    expect(isFilePathRef(".husky/pre-commit")).toBe(true);
    expect(isFilePathRef("lib/modules/harness/")).toBe(false); // barra final → segmento vacío
  });

  it("rechaza prosa, globs, rutas absolutas y node_modules", () => {
    expect(isFilePathRef("pnpm run lint")).toBe(false);
    expect(isFilePathRef("tests/**/*.spec.ts")).toBe(false); // globs
    expect(isFilePathRef("/abs/path.ts")).toBe(false);
    expect(isFilePathRef("../fuera.ts")).toBe(false);
    expect(isFilePathRef("node_modules/x/index.js")).toBe(false);
    expect(isFilePathRef("una-palabra-sin-barra")).toBe(false);
    expect(isFilePathRef("x".repeat(121) + ".ts")).toBe(false); // >120 chars
    expect(isFilePathRef("multi\nlinea.ts")).toBe(false);
  });

  it("rechaza extensiones desconocidas (no son archivos del repo)", () => {
    expect(isFilePathRef("algo.exe")).toBe(false);
    expect(isFilePathRef("imagen.png.bak")).toBe(false);
    expect(KNOWN_EXT.has("ts")).toBe(true);
    expect(KNOWN_EXT.has("exe")).toBe(false);
  });
});

describe("expandBraces", () => {
  it("sin llaves → [ref]", () => {
    expect(expandBraces("lib/utils.ts")).toEqual(["lib/utils.ts"]);
  });

  it("expande un grupo simple", () => {
    expect(expandBraces("lib/db/{schema,queries/index}.ts")).toEqual([
      "lib/db/schema.ts",
      "lib/db/queries/index.ts",
    ]);
  });

  it("llaves mal formadas → conserva el token", () => {
    expect(expandBraces("lib/{sin-cierre.ts")).toEqual(["lib/{sin-cierre.ts"]);
    expect(expandBraces("lib/{a}.ts")).toEqual(["lib/{a}.ts"]); // 1 opción
  });
});

describe("parseOwnedFiles", () => {
  const fixture = `
# Change Map — Ejemplo

- **change_id:** \`2026-01-01-ejemplo\`

## Fase A

| Grupo | Archivos |
|---|---|
| Rutas | \`app/api/usuarios/route.ts\` y \`lib/db/queries/usuarios.ts\` |

Comando de verificación: \`pnpm run lint\` (prosa, no es path).

Con llaves: \`lib/audit/{helpers,events-notifications}.ts\`

Glob (no path): \`tests/**/*.spec.ts\`

Fenced block (se ignora por completo):
\`\`\`bash
grep -rn "algo" app/api/archivo-inventado/route.ts
\`\`\`

Extensión desconocida (no path): \`algo.exe\`

Sin extensión y sin \`/\` (prosa): \`palabrasuelta\`
`;

  it("extrae solo los tokens que parecen archivos (sin prosa ni globs)", () => {
    const owned = parseOwnedFiles(fixture);
    expect(owned).toContain("app/api/usuarios/route.ts");
    expect(owned).toContain("lib/db/queries/usuarios.ts");
    expect(owned).toContain("lib/audit/helpers.ts");
    expect(owned).toContain("lib/audit/events-notifications.ts");
    // prosa / globs / fenced / ext desconocida / sin-slash → fuera
    expect(owned).not.toContain("pnpm run lint");
    expect(owned.some((p) => p.includes("*"))).toBe(false);
    expect(owned).not.toContain("app/api/archivo-inventado/route.ts");
    expect(owned).not.toContain("algo.exe");
    expect(owned).not.toContain("palabrasuelta");
  });

  it("sin duplicados y orden estable", () => {
    const twice = "# x\n`a.ts` y `a.ts`\n`b.ts`";
    expect(parseOwnedFiles(twice)).toEqual(["a.ts", "b.ts"]);
  });

  it("entrada vacía/no-string → []", () => {
    expect(parseOwnedFiles("")).toEqual([]);
    expect(parseOwnedFiles(undefined as unknown as string)).toEqual([]);
  });

  it("un change-map REAL del repo produce paths no vacíos", () => {
    const file = path.join(
      process.cwd(),
      "production_artifacts",
      "2026-11-11-zod-v4-migration",
      "change-map.md"
    );
    // production_artifacts/ está en .gitignore (evidencia local): en un
    // checkout limpio (CI) no existe → el fixture inline de arriba es quien
    // cubre el parser; acá solo se valida con un change-map real si hay.
    if (!fs.existsSync(file)) return;
    const owned = parseOwnedFiles(fs.readFileSync(file, "utf8"));
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.some((p) => p.startsWith("app/") || p.startsWith("lib/"))).toBe(true);
  });
});

describe("latestChangeId", () => {
  it("devuelve el último dir fechado (o null sin artifacts)", () => {
    const id = latestChangeId();
    if (id !== null) expect(id).toMatch(/^\d{4}-\d{2}-\d{2}-/);
  });
});
