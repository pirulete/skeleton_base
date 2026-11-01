/**
 * Tests puros de scripts/verify-migration-columns.js (Bloque 1, Fase O).
 * Journal/columnas fake: dedupe ± IF NOT EXISTS, clamp de --last N, ignorados
 * CREATE TABLE / ALTER TYPE ADD VALUE.
 */
import {
  parseAddColumns,
  selectMigrations,
  parseArgs,
} from "../../scripts/verify-migration-columns";

function makeJournal(count: number) {
  return {
    entries: Array.from({ length: count }, (_, i) => ({
      idx: i,
      version: "7",
      when: 0,
      tag: `000${i}_fake_migration`,
      breakpoints: true,
    })),
  };
}

describe("selectMigrations (clamp del journal)", () => {
  it("devuelve las últimas N entries", () => {
    const journal = makeJournal(10);
    const selected = selectMigrations(journal, 3);
    expect(selected.map((e) => e.tag)).toEqual([
      "0007_fake_migration",
      "0008_fake_migration",
      "0009_fake_migration",
    ]);
  });

  it("--last 9 sobre journal fake de 5 entries → las 5 sin fallar (clamp)", () => {
    const journal = makeJournal(5);
    const selected = selectMigrations(journal, 9);
    expect(selected).toHaveLength(5);
    expect(selected[0].tag).toBe("0000_fake_migration");
  });

  it("journal malformado o sin entries → []", () => {
    expect(selectMigrations({}, 5)).toEqual([]);
    expect(selectMigrations(null, 5)).toEqual([]);
    expect(selectMigrations("nope", 5)).toEqual([]);
  });

  it("n no numérico → default 5 (clamp al total)", () => {
    const journal = makeJournal(10);
    expect(selectMigrations(journal, Number.NaN)).toHaveLength(5);
    expect(selectMigrations(journal, -1)).toHaveLength(5);
  });
});

describe("parseAddColumns", () => {
  it("matchea ADD COLUMN simple", () => {
    const sql = `ALTER TABLE "users" ADD COLUMN "foo" text NOT NULL;`;
    expect(parseAddColumns(sql)).toEqual([{ table: "users", column: "foo" }]);
  });

  it("matchea ADD COLUMN IF NOT EXISTS y dedupea contra la variante simple", () => {
    const sql = `
      ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "foo" text;
      ALTER TABLE "users" ADD COLUMN "foo" text;
    `;
    expect(parseAddColumns(sql)).toEqual([{ table: "users", column: "foo" }]);
  });

  it("matchea ADD sin la palabra COLUMN", () => {
    const sql = `ALTER TABLE "sessions" ADD "last_activity_at" timestamp;`;
    expect(parseAddColumns(sql)).toEqual([{ table: "sessions", column: "last_activity_at" }]);
  });

  it("ignora CREATE TABLE y ALTER TYPE ... ADD VALUE", () => {
    const sql = `
      CREATE TABLE "domain_profiles" ("id" uuid PRIMARY KEY);
      ALTER TYPE "marketing_block_type" ADD VALUE 'profile_grid';
    `;
    expect(parseAddColumns(sql)).toEqual([]);
  });

  it("varias tablas/columnas en un solo archivo", () => {
    const sql = `
      ALTER TABLE "a" ADD COLUMN "x" int;
      ALTER TABLE "b" ADD COLUMN "y" int;
      ALTER TABLE "a" ADD COLUMN "z" int;
    `;
    expect(parseAddColumns(sql)).toEqual([
      { table: "a", column: "x" },
      { table: "b", column: "y" },
      { table: "a", column: "z" },
    ]);
  });
});

describe("parseArgs", () => {
  it("defaults: last=5 y databaseUrl desde env", () => {
    const opts = parseArgs([]);
    expect(opts.last).toBe(5);
    expect(opts.databaseUrl).toBe(process.env.DATABASE_URL);
  });

  it("--last y --database-url parsean", () => {
    const opts = parseArgs(["--last", "9", "--database-url", "postgres://fake"]);
    expect(opts.last).toBe(9);
    expect(opts.databaseUrl).toBe("postgres://fake");
  });

  it("--last inválido cae al default 5", () => {
    expect(parseArgs(["--last", "abc"]).last).toBe(5);
    expect(parseArgs(["--last", "-3"]).last).toBe(5);
  });
});
