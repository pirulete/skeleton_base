/**
 * Unit tests — lib/policy/risk-rules.js (matriz de riesgo del harness).
 * Escritos para la calibración de mutation testing 2026-11-09: el archivo
 * estaba en el scope de Stryker con **0% de score y cero tests** (42 mutantes
 * sobrevivían). Cubre getFileRisk (cada grupo de patrón HIGH/MEDIUM, LOW
 * default, normalización), getMaxRisk (agregación, orden, primer archivo del
 * nivel) y los invariantes de orden de las constantes.
 * @jest-environment node
 */
import { getFileRisk, getMaxRisk, RISK_LEVELS, RISK_RULES, normalizePath } from "@/lib/policy/risk-rules";

describe("RISK_LEVELS / RISK_RULES (invariantes de orden)", () => {
  it("RISK_LEVELS en orden ascendente LOW→MEDIUM→HIGH (getMaxRisk usa indexOf)", () => {
    expect(RISK_LEVELS).toEqual(["LOW", "MEDIUM", "HIGH"]);
  });

  it("las reglas están ordenadas HIGH primero (la primera coincidencia gana)", () => {
    expect(RISK_RULES[0].risk).toBe("HIGH");
    expect(RISK_RULES[1].risk).toBe("MEDIUM");
    expect(RISK_RULES).toHaveLength(2);
  });
});

describe("getFileRisk — HIGH", () => {
  it.each([
    ["lib/auth/role-utils.ts"],
    ["auth.ts"],
    ["app/api/auth/register/route.ts"],
    ["components/auth/login-form.tsx"],
    ["src/middleware/csrf.ts"],
    ["lib/session/store.ts"],
    ["lib/auth/password.ts"],
    ["lib/hashing.ts"],
    ["scripts/hash-bcrypt.ts"],
    ["app/api/auth/[...nextauth]/route.ts"],
  ])("%s → HIGH", (p) => {
    expect(getFileRisk(p)).toBe("HIGH");
  });

  it("patrones de DB/migraciones → HIGH", () => {
    expect(getFileRisk("drizzle/0001_x.sql")).toBe("HIGH");
    expect(getFileRisk("lib/db/schema.ts")).toBe("HIGH");
    expect(getFileRisk("drizzle/meta/_journal.json")).toBe("HIGH");
    expect(getFileRisk("scripts/seed.sql")).toBe("HIGH");
  });

  it("flujos de email/credenciales → HIGH", () => {
    expect(getFileRisk("app/api/auth/reset-password/route.ts")).toBe("HIGH");
    expect(getFileRisk("app/api/auth/verify-email/route.ts")).toBe("HIGH");
    expect(getFileRisk("app/api/auth/forgot-password/route.ts")).toBe("HIGH");
  });

  it("exportación CSV y procesos bulk → HIGH", () => {
    expect(getFileRisk("lib/admin/export-csv.ts")).toBe("HIGH");
    expect(getFileRisk("scripts/bulk-import-users.ts")).toBe("HIGH");
  });
});

describe("getFileRisk — MEDIUM", () => {
  it.each([
    ["app/api/admin/users/route.ts"],
    ["app/api/admin/marketing/pages/route.ts"],
    ["lib/db/queries/users.ts"],
    ["lib/db/queries/index.ts"],
    ["lib/db/queries/marketing/pages.ts"],
    ["lib/marketing/queries.ts"],
    ["lib/audit/helpers.ts"],
    ["lib/marketing/cache.ts"],
    ["lib/validations/user.ts"],
  ])("%s → MEDIUM", (p) => {
    expect(getFileRisk(p)).toBe("MEDIUM");
  });
});

describe("getFileRisk — LOW (default)", () => {
  it.each([
    ["components/ui/button.tsx"],
    ["app/(public)/page.tsx"],
    ["hooks/use-notifications.ts"],
    ["lib/date-utils.ts"],
    [""],
    [null],
    [undefined],
  ])("%s → LOW", (p) => {
    expect(getFileRisk(p as string)).toBe("LOW");
  });

  it("HIGH gana sobre MEDIUM cuando el path matchea ambos (orden de reglas)", () => {
    // lib/auth/... también contiene "lib/auth/" (MEDIUM por admin-guard no aplica,
    // pero lib/db/schema.ts HIGH y lib/auth/admin-guard.ts tiene ambos: auth→HIGH).
    expect(getFileRisk("lib/auth/admin-guard.ts")).toBe("HIGH");
  });
});

describe("getFileRisk — normalización de path", () => {
  it("backslashes de Windows → '/', sin romper el match", () => {
    expect(getFileRisk("lib\\auth\\role-utils.ts")).toBe("HIGH");
    expect(getFileRisk("lib\\db\\queries.ts")).toBe("MEDIUM");
  });

  it("mayúsculas → minúsculas", () => {
    expect(getFileRisk("LIB/AUTH/ROLE-UTILS.TS")).toBe("HIGH");
    expect(getFileRisk("Components/UI/Button.tsx")).toBe("LOW");
  });

  it("no lanza con valores no string", () => {
    expect(() => getFileRisk(123 as unknown as string)).not.toThrow();
    expect(getFileRisk(123 as unknown as string)).toBe("LOW");
  });
});

describe("getMaxRisk — agregación", () => {
  it("lista vacía → LOW con archivo nulo", () => {
    expect(getMaxRisk([])).toEqual({ risk: "LOW", most_sensitive_file: null });
  });

  it("no-array → LOW con archivo nulo", () => {
    expect(getMaxRisk(null as unknown as string[])).toEqual({ risk: "LOW", most_sensitive_file: null });
    expect(getMaxRisk("lib/auth/x.ts" as unknown as string[])).toEqual({ risk: "LOW", most_sensitive_file: null });
  });

  it("todos LOW → LOW con archivo nulo (no elige 'el menos malo')", () => {
    expect(getMaxRisk(["components/ui/button.tsx", "hooks/use-x.ts"])).toEqual({
      risk: "LOW",
      most_sensitive_file: null,
    });
  });

  it("MEDIUM solo → MEDIUM con el primer archivo MEDIUM", () => {
    expect(getMaxRisk(["components/ui/button.tsx", "lib/db/queries.ts"])).toEqual({
      risk: "MEDIUM",
      most_sensitive_file: "lib/db/queries.ts",
    });
  });

  it("HIGH presente → HIGH con el primer HIGH (aunque venga después de MEDIUM)", () => {
    expect(getMaxRisk(["lib/marketing/cache.ts", "lib/auth/password.ts"])).toEqual({
      risk: "HIGH",
      most_sensitive_file: "lib/auth/password.ts",
    });
  });

  it("HIGH primero se conserva (archivos posteriores MEDIUM no lo degradan)", () => {
    expect(getMaxRisk(["auth.ts", "lib/db/queries.ts"])).toEqual({
      risk: "HIGH",
      most_sensitive_file: "auth.ts",
    });
  });

  it("el primer archivo del nivel más alto gana (empates no sobrescriben)", () => {
    expect(getMaxRisk(["lib/auth/a.ts", "lib/auth/b.ts"])).toEqual({
      risk: "HIGH",
      most_sensitive_file: "lib/auth/a.ts",
    });
  });

  it("el resultado se usa en el gate risk_policy: HIGH exige evidencia", () => {
    // Contrato consumido por lib/modules/harness/validate.js
    const r = getMaxRisk(["app/api/admin/users/route.ts", "auth.ts"]);
    expect(r.risk).toBe("HIGH");
    expect(typeof r.most_sensitive_file).toBe("string");
  });
});

describe("normalizePath (exportado — comportamiento directo)", () => {
  it("valores falsos → cadena vacía (mutante del fallback `|| \"\"`)", () => {
    expect(normalizePath("")).toBe("");
    expect(normalizePath(null as unknown as string)).toBe("");
    expect(normalizePath(undefined as unknown as string)).toBe("");
    expect(normalizePath(0 as unknown as string)).toBe("");
  });

  it("backslashes → '/' y mayúsculas → minúsculas", () => {
    expect(normalizePath("Lib\\Auth\\Role-Utils.TS")).toBe("lib/auth/role-utils.ts");
  });
});

describe("anclas de regex de las reglas HIGH (mutantes sin $)", () => {
  it("directorio terminado en 'auth' sin barra final → HIGH (ancla $ de auth)", () => {
    // Mutante /(^|\/)auth(\/|\.)/ pierde el caso "…/auth" al final del path.
    expect(getFileRisk("lib/auth")).toBe("HIGH");
    expect(getFileRisk("scripts/auth")).toBe("HIGH");
  });

  it("'.sql' intermedio (no al final) → LOW (ancla $ de .sql$)", () => {
    // Mutante /\.sql/ sin ancla clasificaría estos archivos como HIGH.
    expect(getFileRisk("backup/data.sql.old")).toBe("LOW");
    expect(getFileRisk("docs/schema.sql.txt")).toBe("LOW");
  });
});
