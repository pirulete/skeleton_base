/**
 * Unit — obs-5 (design-review): las 13 ops R1 del módulo rúbricas deben
 * estar documentadas en `lib/api-docs/spec.ts` Y declaradas en su route
 * handler físico (spec ↔ rutas, sin gate automático --api-docs).
 * ND-12: 13 ops R1 + 1 op PDF (R2.2, ya agregada) = 14 ops del módulo.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";
import apiSpec from "@/lib/api-docs/spec";

type Op = { path: string; method: "get" | "post" | "patch"; file: string };

const OPS: Op[] = [
  { path: "/api/admin/rubrics", method: "get", file: "app/api/admin/rubrics/route.ts" },
  { path: "/api/admin/rubrics", method: "post", file: "app/api/admin/rubrics/route.ts" },
  { path: "/api/admin/rubrics/{id}", method: "get", file: "app/api/admin/rubrics/[id]/route.ts" },
  { path: "/api/admin/rubrics/{id}", method: "patch", file: "app/api/admin/rubrics/[id]/route.ts" },
  { path: "/api/admin/evaluations", method: "get", file: "app/api/admin/evaluations/route.ts" },
  { path: "/api/admin/evaluations", method: "post", file: "app/api/admin/evaluations/route.ts" },
  { path: "/api/admin/evaluations/{id}", method: "get", file: "app/api/admin/evaluations/[id]/route.ts" },
  { path: "/api/admin/evaluations/{id}", method: "patch", file: "app/api/admin/evaluations/[id]/route.ts" },
  { path: "/api/admin/evaluations/{id}/publish", method: "post", file: "app/api/admin/evaluations/[id]/publish/route.ts" },
  { path: "/api/admin/evaluations/series", method: "get", file: "app/api/admin/evaluations/series/route.ts" },
  { path: "/api/admin/evaluations/coverage", method: "get", file: "app/api/admin/evaluations/coverage/route.ts" },
  { path: "/api/admin/evaluations/{id}/pdf", method: "get", file: "app/api/admin/evaluations/[id]/pdf/route.ts" },
  { path: "/api/user/evaluations", method: "get", file: "app/api/user/evaluations/route.ts" },
  { path: "/api/user/evaluations/{id}", method: "get", file: "app/api/user/evaluations/[id]/route.ts" },
];

const paths = (apiSpec as { paths: Record<string, Record<string, unknown>> }).paths;

describe("api-docs ↔ rutas del módulo rúbricas (14 ops: 13 R1 + PDF R2)", () => {
  it("cuenta las 14 ops del roadmap (ND-12)", () => {
    expect(OPS).toHaveLength(14);
  });

  it.each(OPS)("$method $path documentado en spec.ts", ({ path: opPath, method }) => {
    const op = paths[opPath]?.[method];
    expect(op).toBeDefined();
    const opRecord = op as { tags?: string[]; summary?: string; responses?: Record<string, unknown> };
    expect(opRecord.tags?.length).toBeGreaterThan(0);
    expect(opRecord.summary).toBeTruthy();
    // Guards documentados: 401 (sin sesión) + 403 (sin capability/status).
    expect(opRecord.responses?.["401"]).toBeDefined();
    expect(opRecord.responses?.["403"]).toBeDefined();
  });

  it.each(OPS)("$method $path existe en su route handler físico", ({ path: opPath, method, file }) => {
    const full = path.join(process.cwd(), file);
    expect(fs.existsSync(full)).toBe(true);
    const source = fs.readFileSync(full, "utf-8");
    expect(source).toMatch(new RegExp(`export async function ${method.toUpperCase()}\\(`));
    expect(source).toContain('export const runtime = "nodejs"');
    // Guard correcto por alcance: admin → guardAdmin; user → guardUser.
    if (opPath.startsWith("/api/admin/")) {
      expect(source).toContain("guardAdmin");
    } else {
      expect(source).toContain("guardUser");
    }
  });

  it("los guards de las rutas user usan guardUser (no guardAdmin)", () => {
    for (const file of [
      "app/api/user/evaluations/route.ts",
      "app/api/user/evaluations/[id]/route.ts",
    ]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf-8");
      expect(source).toContain("guardUser(session)");
      expect(source).not.toContain("guardAdmin");
    }
  });

  it("0 referencias a padel/academy/course/student/teacher en el código del módulo", () => {
    const targets = [
      "lib/rubric",
      "app/api/admin/rubrics",
      "app/api/admin/evaluations",
      "app/api/user/evaluations",
    ];
    const forbidden = /padel|academy|course|student|teacher/i;
    const hits: string[] = [];
    for (const target of targets) {
      const dir = path.join(process.cwd(), target);
      const walk = (p: string) => {
        for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
          const full = path.join(p, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (/\.(ts|tsx)$/.test(entry.name)) {
            if (forbidden.test(fs.readFileSync(full, "utf-8"))) hits.push(full);
          }
        }
      };
      walk(dir);
    }
    expect(hits).toEqual([]);
  });
});
