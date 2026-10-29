/**
 * Drift guard — contrato de anclas template↔baseline para domain blocks.
 * Fuente única: blueprint/templates/domain-blocks/<name>/anchors.json,
 * consumida por init-project.mjs (ejecuta) y por este test (valida).
 * Si el baseline cambia una línea ancla, falla el gate `unit` de CI.
 *
 * Ajuste O1 (design-review): en un clon inyectado (marker .validation/injected)
 * el baseline ES el clon parcheado → las aserciones de "baseline limpio" se saltan.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";

import { BLOCK_TYPE_REGISTRY, parseBlockConfig } from "@/lib/marketing/schemas";
import { marketingBlockTypeEnum } from "@/lib/db/schema";
import { profileGridSchema } from "../../blueprint/templates/domain-blocks/profiles/registry-snippet";

const ROOT = process.cwd();
const TEMPLATE_DIR = path.join(ROOT, "blueprint", "templates", "domain-blocks", "profiles");
const INJECTED = fs.existsSync(path.join(ROOT, ".validation", "injected"));

const anchors = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, "anchors.json"), "utf8"));

const TEMPLATE_ARTIFACTS = [
  "anchors.json",
  "schema-snippet.ts",
  "registry-snippet.ts",
  "renderer-snippet.tsx",
  "section-block.tsx",
  "block-component.tsx",
  "query.ts",
  "form.tsx",
  "seed.ts",
  "README.md",
  "tests/unit/domain-blocks-profiles.test.ts",
  "tests/api/profile-grid-happy.spec.ts",
  "tests/e2e/profile-grid-block.spec.ts",
];

describe("domain blocks template — artefactos", () => {
  it.each(TEMPLATE_ARTIFACTS)("existe %s", (rel) => {
    expect(fs.existsSync(path.join(TEMPLATE_DIR, rel))).toBe(true);
  });

  it("anchors.json declara 18 ops replace/replaceAll + 1 append y 9 copies", () => {
    const replaceOps = anchors.ops.filter(
      (op: { type: string }) => op.type === "replace" || op.type === "replaceAll"
    );
    const appendOps = anchors.ops.filter((op: { type: string }) => op.type === "append");
    expect(replaceOps).toHaveLength(18);
    expect(appendOps).toHaveLength(1);
    expect(anchors.copies).toHaveLength(9);
  });
});

// En clon inyectado el baseline ya contiene los cambios → se saltan (O1).
const baselineDescribe = INJECTED ? describe.skip : describe;

baselineDescribe("anclas del template contra el baseline", () => {
  const replaceOps = anchors.ops.filter(
    (op: { type: string }) => op.type === "replace" || op.type === "replaceAll"
  );

  for (const op of replaceOps as { id: string; file: string; find: string; replace: string; expectCount?: number }[]) {
    it(`${op.id}: find ×${op.expectCount ?? 1} en ${op.file}, replace no pre-aplicado`, () => {
      const filePath = path.join(ROOT, op.file);
      expect(fs.existsSync(filePath)).toBe(true);
      const content = fs.readFileSync(filePath, "utf8");
      const count = content.split(op.find).length - 1;
      expect(count).toBe(op.expectCount ?? 1);
      expect(content.includes(op.replace)).toBe(false);
    });
  }

  it("baseline limpio: BLOCK_TYPE_REGISTRY tiene exactamente 10 keys", () => {
    expect(Object.keys(BLOCK_TYPE_REGISTRY)).toHaveLength(10);
  });

  it("baseline limpio: marketingBlockTypeEnum tiene exactamente 10 valores", () => {
    expect(marketingBlockTypeEnum.enumValues).toHaveLength(10);
  });
});

describe("tolerancia del renderer (siempre corre)", () => {
  it("parseBlockConfig de blockType desconocido → { ok: false }", () => {
    expect(parseBlockConfig("block_inexistente", {})).toMatchObject({ ok: false });
  });
});

describe("snippets TS del template", () => {
  const SNIPPETS = [
    "schema-snippet.ts",
    "registry-snippet.ts",
    "renderer-snippet.tsx",
    "section-block.tsx",
    "block-component.tsx",
    "query.ts",
    "form.tsx",
    "seed.ts",
  ];

  it.each(SNIPPETS)("%s transpila sin errores de sintaxis", (rel) => {
    const source = fs.readFileSync(path.join(TEMPLATE_DIR, rel), "utf8");
    const result = ts.transpileModule(source, {
      reportDiagnostics: true,
      fileName: rel,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
      },
    });
    const errors = (result.diagnostics ?? [])
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(errors).toEqual([]);
  });

  it("registry-snippet safeParse-able: defaults ok", () => {
    const parsed = profileGridSchema.safeParse({ limit: 6 });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.limit).toBe(6);
      expect(parsed.data.columns).toBe(3);
    }
  });

  it("registry-snippet safeParse-able: limit 99 falla", () => {
    expect(profileGridSchema.safeParse({ limit: 99 }).success).toBe(false);
    expect(profileGridSchema.safeParse({ limit: 0 }).success).toBe(false);
  });
});

describe("tsconfig", () => {
  it("excluye blueprint/templates (H6: sin esto el typecheck compila snippets inertes)", () => {
    const tsconfig = JSON.parse(fs.readFileSync(path.join(ROOT, "tsconfig.json"), "utf8"));
    expect(tsconfig.exclude).toContain("blueprint/templates");
  });
});
