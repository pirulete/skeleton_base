/**
 * Tests puros de scripts/provision-tenant.ts (Fase P — AC-4, technical-design §3).
 * Cubre: validación de slug (rechazos), split por breakpoint, descubrimiento
 * anti-drift por journal (orden idx + archivo faltante), filtro `"app_template"`
 * (excluye DDL público + warn de mixto) y replace al slug del tenant.
 * @jest-environment node
 */
import {
  validateTenantSlug,
  splitStatements,
  readTemplateFiles,
  selectTemplateStatements,
  transformTemplateStatement,
  parseCli,
} from "../../scripts/provision-tenant";

const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

afterEach(() => {
  warnSpy.mockClear();
});

describe("validateTenantSlug (rechazos)", () => {
  it("acepta slugs válidos", () => {
    expect(validateTenantSlug("acme")).toBe("acme");
    expect(validateTenantSlug("a_b2")).toBe("a_b2");
    expect(validateTenantSlug("a".repeat(100))).toHaveLength(100);
  });

  it("rechaza app_template, malformados y undefined", () => {
    expect(validateTenantSlug("app_template")).toBeNull(); // reservado
    expect(validateTenantSlug("Acme")).toBeNull(); // mayúsculas
    expect(validateTenantSlug("a")).toBeNull(); // < 2 chars
    expect(validateTenantSlug("a".repeat(101))).toBeNull(); // > 100
    expect(validateTenantSlug("acme-1")).toBeNull(); // guion no permitido
    expect(validateTenantSlug('acme"; DROP TABLE users;')).toBeNull(); // inyección
    expect(validateTenantSlug("")).toBeNull();
    expect(validateTenantSlug(undefined)).toBeNull();
    expect(validateTenantSlug(null)).toBeNull();
  });
});

describe("splitStatements", () => {
  it("parte por statement-breakpoint, trima y filtra vacíos", () => {
    const sql = "SELECT 1;--> statement-breakpoint\n\n  SELECT 2;\n--> statement-breakpoint";
    expect(splitStatements(sql)).toEqual(["SELECT 1;", "SELECT 2;"]);
  });
});

describe("readTemplateFiles (descubrimiento por journal)", () => {
  const journal = {
    entries: [
      { idx: 1, tag: "0001_b" },
      { idx: 0, tag: "0000_a" },
    ],
  };

  it("itera EN ORDEN idx aunque el journal venga desordenado", () => {
    const files = readTemplateFiles(journal, (tag) => `SQL de ${tag}`);
    expect(files.map((f) => f.tag)).toEqual(["0000_a", "0001_b"]);
    expect(files[0].sql).toBe("SQL de 0000_a");
  });

  it("journal malformado o sin entries → []", () => {
    expect(readTemplateFiles(null, () => "x")).toEqual([]);
    expect(readTemplateFiles({}, () => "x")).toEqual([]);
    expect(readTemplateFiles({ entries: "nope" }, () => "x")).toEqual([]);
    expect(readTemplateFiles({ entries: [{ tag: 1 }] }, () => "x")).toEqual([]);
  });

  it("archivo faltante → error accionable (journal incompleto)", () => {
    expect(() =>
      readTemplateFiles(journal, (tag) => (tag === "0000_a" ? "x" : null))
    ).toThrow("falta drizzle/0001_b.sql");
  });
});

describe("selectTemplateStatements (filtro app_template)", () => {
  const SQL = [
    `CREATE SCHEMA IF NOT EXISTS "app_template";`,
    `CREATE TABLE "tenants" (\n\t"id" uuid PRIMARY KEY\n);`,
    `CREATE TABLE "app_template"."contact_messages" (\n\t"id" uuid PRIMARY KEY\n);`,
    `CREATE INDEX "contact_messages_status_created_idx" ON "app_template"."contact_messages" USING btree ("status","created_at");`,
  ].join("--> statement-breakpoint");

  it("selecciona solo el DDL del template y excluye el DDL público", () => {
    const out = selectTemplateStatements([{ tag: "0010_curly_namor", sql: SQL }]);
    expect(out).toHaveLength(3);
    expect(out[0]).toContain(`CREATE SCHEMA IF NOT EXISTS "app_template"`);
    expect(out[1]).toContain(`"app_template"."contact_messages"`);
    expect(out[2]).toContain(`ON "app_template"."contact_messages"`);
    expect(out.join(" ")).not.toContain(`CREATE TABLE "tenants"`);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("omite con warn un statement mixto público+template", () => {
    const mixed = `CREATE TABLE "legado" (id uuid); -- toca "app_template"`;
    const out = selectTemplateStatements([{ tag: "0011_x", sql: mixed }]);
    expect(out).toEqual([]);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("sin statements de template → [] (aborta con 'template vacío')", () => {
    expect(selectTemplateStatements([])).toEqual([]);
    expect(selectTemplateStatements([{ tag: "0000_a", sql: `CREATE TABLE "users" (id uuid);` }])).toEqual([]);
  });
});

describe("transformTemplateStatement (replace al slug)", () => {
  it("reemplaza TODAS las ocurrencias de \"app_template\"", () => {
    const stmt = `CREATE SCHEMA IF NOT EXISTS "app_template";--> statement-breakpointCREATE TABLE "app_template"."contact_messages" ("id" uuid);`;
    const out = transformTemplateStatement(stmt, "acme");
    expect(out).not.toContain("app_template");
    expect(out).toContain(`CREATE SCHEMA IF NOT EXISTS "acme"`);
    expect(out).toContain(`"acme"."contact_messages"`);
  });
});

describe("parseCli", () => {
  it("lee slug posicional y --dry-run", () => {
    expect(parseCli(["acme", "--dry-run"])).toEqual({ slug: "acme", dryRun: true });
    expect(parseCli(["acme"])).toEqual({ slug: "acme", dryRun: false });
    expect(parseCli([])).toEqual({ slug: null, dryRun: false });
    expect(parseCli(["--dry-run"])).toEqual({ slug: null, dryRun: true });
  });
});
