/**
 * Drift guard — docs del agent team.
 * Protege los invariantes de proceso añadidos con el tiering tipo ODD
 * (Task Size — Classify) y la declaración de madurez REST (RMM) en @architect:
 * 1. AGENTS.md y .agents/agents.md deben mantener paridad byte a byte.
 * 2. Ambas copias contienen las secciones Task Size y RMM.
 * 3. Ambos workflows de /ship-feature contienen el paso Classify y la regla RMM.
 * 4. ARCHITECTURE.md documenta la convención RMM.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";

const ROOT = process.cwd();

const read = (...segments: string[]): string =>
  fs.readFileSync(path.join(ROOT, ...segments), "utf8");

const AGENTS = read("AGENTS.md");
const AGENTS_MIRROR = read(".agents", "agents.md");
const WORKFLOW_SHORT = read(".agents", "workflows", "ship-feature.md");
const WORKFLOW_CMD = read(".opencode", "commands", "ship-feature.md");
const ARCHITECT_AGENT = read(".opencode", "agents", "architect.md");
const ARCHITECTURE = read("ARCHITECTURE.md");

describe("agent docs — paridad AGENTS.md ↔ .agents/agents.md", () => {
  it("es byte-idéntico", () => {
    expect(AGENTS_MIRROR).toBe(AGENTS);
  });

  it("contiene la sección Task Size — Classify", () => {
    expect(AGENTS).toContain("### Task Size — Classify");
    expect(AGENTS_MIRROR).toContain("### Task Size — Classify");
  });

  it("contiene la regla RMM en @architect", () => {
    expect(AGENTS).toContain("Richardson Maturity Model");
    expect(AGENTS).toContain("nivel 3 (HATEOAS/hipermedia) solo cuando el cliente necesite autodescubrimiento");
    expect(AGENTS_MIRROR).toContain("Richardson Maturity Model");
  });

  it("contiene el gate RMM en technical-design.md", () => {
    expect(AGENTS).toContain("nivel RMM declarado por grupo de API (default L2; L3 solo con autodescubrimiento)");
    expect(AGENTS_MIRROR).toContain("nivel RMM declarado por grupo de API (default L2; L3 solo con autodescubrimiento)");
  });
});

describe("workflows — paso Classify y RMM", () => {
  it("el workflow corto declara Classify XS/S/M", () => {
    expect(WORKFLOW_SHORT).toContain("## 0.5 Classify — Task Size");
    expect(WORKFLOW_SHORT).toContain("XS");
    expect(WORKFLOW_SHORT).toContain("Escalada automática a M/L");
  });

  it("el workflow largo declara Classify con override --size", () => {
    expect(WORKFLOW_CMD).toContain("## 0.6 Classify — Task Size");
    expect(WORKFLOW_CMD).toContain("--size xs|s|m");
    expect(WORKFLOW_CMD).toContain("📐 Task Size:");
    expect(WORKFLOW_CMD).toContain("Escalada automática");
  });

  it("ambos workflows exigen nivel RMM en el paso @architect", () => {
    expect(WORKFLOW_SHORT).toContain("nivel RMM por grupo de API");
    expect(WORKFLOW_SHORT).toContain("nivel RMM declarado");
    expect(WORKFLOW_CMD).toContain("Nivel RMM (Richardson Maturity Model) por grupo de API");
    expect(WORKFLOW_CMD).toContain("Nivel RMM declarado por grupo de API (default L2; L3 solo con autodescubrimiento)");
  });

  it("el agent file de @architect declara RMM y prohíbe L3 sin autodescubrimiento", () => {
    expect(ARCHITECT_AGENT).toContain("Richardson Maturity Model");
    expect(ARCHITECT_AGENT).toContain("implementar nivel 3 (HATEOAS) sin necesidad de autodescubrimiento declarada (YAGNI)");
  });
});

describe("ARCHITECTURE.md — convención RMM", () => {
  it("documenta la sección RMM con niveles y regla L2/L3", () => {
    expect(ARCHITECTURE).toContain("## Contratos API — Richardson Maturity Model (RMM)");
    expect(ARCHITECTURE).toContain("**L2** (default)");
    expect(ARCHITECTURE).toContain("L2 es el **mínimo obligatorio**");
  });
});
