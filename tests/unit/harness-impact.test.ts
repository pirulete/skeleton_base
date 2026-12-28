/**
 * Unit — Impact gates (Fase 3.2): clasificador puro paths → gates.
 * @jest-environment node
 */
import * as impactModule from "@/lib/modules/harness/impact";
import * as validateModule from "@/lib/modules/harness/validate";

const {
  computeImpactGates,
  unionWithImpact,
  formatImpactSummary,
  CORE_GATES,
  DOC_CHECKS,
} = impactModule as unknown as {
  computeImpactGates: (paths: string[]) => {
    gates: string[];
    checks: string[];
    reasons: string[];
    mode: string;
  };
  unionWithImpact: (
    gates: string[],
    checks: string[],
    impact: { gates: string[]; checks: string[] }
  ) => { gates: string[]; checks: string[] };
  formatImpactSummary: (impact: { gates: string[]; checks: string[]; reasons: string[]; mode: string }, source?: string) => string;
  CORE_GATES: string[];
  DOC_CHECKS: string[];
};

const { parseArgs, resolveImpactPaths } = validateModule as unknown as {
  parseArgs: (args: string[]) => { gates: string[]; checks: string[]; runAll: boolean; impact?: string };
  resolveImpactPaths: (arg: string, baseRef?: string) => {
    paths: string[];
    source: string;
    warning: string | null;
  };
};

describe("computeImpactGates — filas", () => {
  it("diff vacío → full conservador (nunca 0 gates)", () => {
    const r = computeImpactGates([]);
    expect(r.mode).toBe("full");
    expect(r.gates.length).toBeGreaterThan(0);
    expect(r.reasons[0]).toContain("diff vacío");
  });

  it("solo docs/tests → scoped con gates core", () => {
    const r = computeImpactGates(["FEATURES.md", "tests/unit/foo.test.ts", "production_artifacts/x/spec.md"]);
    expect(r.mode).toBe("scoped");
    expect([...r.gates].sort()).toEqual([...CORE_GATES].sort());
    expect(r.gates).not.toContain("api_tests");
    expect(r.gates).not.toContain("e2e_tests");
  });

  it("contrato API → scoped + api_tests", () => {
    const r = computeImpactGates(["app/api/admin/users/route.ts", "lib/validations/user.ts", "tests/api/x.spec.ts"]);
    expect(r.mode).toBe("scoped");
    expect(r.gates).toContain("api_tests");
    expect(r.gates).toContain("unit_tests");
    expect(r.gates).not.toContain("e2e_tests");
  });

  it("UI → scoped + e2e_tests + build", () => {
    // (ojo: components/layout/ es shared-dep por diseño — shell compartido)
    const r = computeImpactGates([
      "components/ui/button.tsx",
      "app/(app)/dashboard/page.tsx",
      "hooks/use-x.ts",
    ]);
    expect(r.mode).toBe("scoped");
    expect(r.gates).toContain("e2e_tests");
    expect(r.gates).toContain("build");
    expect(r.gates).toContain("typecheck");
    expect(r.gates).not.toContain("api_tests");
  });

  it("docs + API juntos → unión (nunca menos gates)", () => {
    const r = computeImpactGates(["FEATURES.md", "app/api/user/profile/route.ts"]);
    expect(r.mode).toBe("scoped");
    expect(r.gates).toContain("api_tests");
    expect(r.checks).toEqual([...DOC_CHECKS]);
  });

  it.each([
    ["auth.ts", "config Auth.js"],
    ["lib/auth/admin-guard.ts", "guards/roles"],
    ["lib/db/schema.ts", "schema/conn"],
    ["package.json", "dependencias"],
    ["pnpm-lock.yaml", "lockfile"],
    ["lib/modules/harness/gates.js", "gates del harness"],
    ["app/layout.tsx", "root layout"],
    ["proxy.ts", "proxy i18n"],
  ])("shared-dep %s → full", (path, reasonFragment) => {
    const r = computeImpactGates([path]);
    expect(r.mode).toBe("full");
    expect(r.reasons[0]).toContain(reasonFragment);
  });

  it("path de riesgo HIGH → full (precedencia sobre la fila API)", () => {
    // app/api/auth/reset-password/route.ts es HIGH en la red de risk-rules.
    const r = computeImpactGates(["app/api/auth/reset-password/route.ts"]);
    expect(r.mode).toBe("full");
    expect(r.reasons[0]).toContain("riesgo HIGH");
  });

  it("path sin regla (lib/ no cubierto) → full conservador", () => {
    const r = computeImpactGates(["lib/marketing/cache.ts"]);
    expect(r.mode).toBe("full");
    expect(r.reasons[0]).toContain("sin regla");
  });

  it("cualquier shared/HIGH/unknown en el diff fuerza full (el primero decide)", () => {
    const r = computeImpactGates([
      "FEATURES.md",
      "components/ui/button.tsx",
      "auth.ts", // shared → STOP
    ]);
    expect(r.mode).toBe("full");
    expect(r.reasons.join(" ")).toContain("shared-dep");
  });

  it("normaliza paths (backslashes y ./)", () => {
    const r = computeImpactGates([".\\components\\ui\\button.tsx"]);
    expect(r.mode).toBe("scoped");
    expect(r.gates).toContain("e2e_tests");
  });
});

describe("unionWithImpact", () => {
  it("mantiene los gates pedidos por flag y agrega los del impacto (sin duplicados)", () => {
    const impact = computeImpactGates(["app/api/x/route.ts"]);
    const u = unionWithImpact(["secrets"], ["evidence_check"], impact);
    expect(u.gates).toContain("secrets");
    expect(u.gates).toContain("api_tests");
    expect(new Set(u.gates).size).toBe(u.gates.length);
    expect(u.checks).toContain("evidence_check");
  });

  it("nunca quita gates (más gates nunca menos)", () => {
    const impact = computeImpactGates(["FEATURES.md"]);
    const u = unionWithImpact(["typecheck", "lint", "unit_tests"], [], impact);
    for (const g of CORE_GATES) expect(u.gates).toContain(g);
  });
});

describe("formatImpactSummary", () => {
  it("incluye modo, reasons y gates/checks", () => {
    const impact = computeImpactGates(["app/api/x/route.ts"]);
    const out = formatImpactSummary(impact, "auto base origin/main");
    expect(out).toContain("⚡ Impact gates (scoped)");
    expect(out).toContain("[auto base origin/main]");
    expect(out).toContain("contrato API");
    expect(out).toContain("Gates:");
    expect(out).toContain("Checks:");
  });
});

describe("parseArgs + resolveImpactPaths", () => {
  it("sin --impact → undefined (cero cambio de comportamiento)", () => {
    expect(parseArgs([]).impact).toBeUndefined();
    expect(parseArgs(["--api"]).impact).toBeUndefined();
  });

  it("--impact auto → 'auto'; --impact sin valor → ''", () => {
    expect(parseArgs(["--impact", "auto"]).impact).toBe("auto");
    expect(parseArgs(["--impact"]).impact).toBe("");
    expect(parseArgs(["--impact", "--resume"]).impact).toBe("");
  });

  it('resolveImpactPaths("") → warning + diff vacío (full)', () => {
    const r = resolveImpactPaths("");
    expect(r.warning).toContain("sin valor");
    expect(r.paths).toEqual([]);
  });

  it('resolveImpactPaths("auto") → paths del git (o warning si el diff está vacío)', () => {
    const r = resolveImpactPaths("auto");
    expect(r.source).toContain("auto base");
    // En este repo hay cambios sin commitear → paths; si no los hay → warning.
    if (r.paths.length === 0) expect(r.warning).toContain("diff vacío");
    else expect(r.warning).toBeNull();
  });

  it("change_id inexistente → fail-closed con warning (nunca 0 gates)", () => {
    const r = resolveImpactPaths("2026-01-01-change-que-no-existe");
    expect(r.paths).toEqual([]);
    expect(r.warning).toContain("change-map ilegible");
    expect(computeImpactGates(r.paths).mode).toBe("full");
  });

  it("change_id real → paths del change-map (parser de ownership)", () => {
    // Existe un change-map real en el repo (migración Zod v4).
    const r = resolveImpactPaths("2026-11-11-zod-v4-migration");
    expect(r.warning).toBeNull();
    expect(r.source).toBe("change 2026-11-11-zod-v4-migration");
    expect(r.paths.length).toBeGreaterThan(0);
    // Al menos un path real del repo entre los extraídos.
    expect(r.paths.some((p) => p.startsWith("app/") || p.startsWith("lib/"))).toBe(true);
  });
});
