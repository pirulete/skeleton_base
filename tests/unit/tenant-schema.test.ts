/**
 * Tests AC-6 + R3 (Fase P — change 2026-11-01-multitenancy): anti-drift del
 * template `app_template`. Cubre: paridad de columnas/índice entre
 * `contactMessages` pública y la factory `tenantSchema()`, exports top-level
 * para drizzle-kit, y el DDL real de la migración 0010 (CREATE SCHEMA como
 * primera statement — drizzle-kit NO lo emite —, tabla calificada, enum sin
 * calificar y `tenants` público). Lee el journal/sql reales (sin conexión DB).
 * @jest-environment node
 */
import fs from "fs";
import path from "path";
import { getTableConfig } from "drizzle-orm/pg-core";

import { contactMessages } from "@/lib/db/schema";
import { app_template, contactMessagesTemplate, tenantSchema } from "@/lib/db/tenant-schema";

const cfg = (t: unknown) => getTableConfig(t as never) as any;

/** Firma por columna: nombre, tipo de columna, notNull, tiene default. */
const colSig = (t: unknown) =>
  cfg(t).columns.map((c: any) => [c.name, c.columnType, c.notNull, c.hasDefault]);

const idxSig = (t: unknown) =>
  cfg(t).indexes.map((i: any) => [
    i.config.name,
    i.config.unique,
    i.config.columns.map((c: any) => c.name),
  ]);

describe("tenantSchema (factory + exports)", () => {
  it("app_template.contactMessages === contactMessagesTemplate (detección drizzle-kit)", () => {
    expect(app_template.contactMessages).toBe(contactMessagesTemplate);
  });

  it("la factory genera la tabla con el nombre contact_messages en el schema pedido", () => {
    const acme = tenantSchema("acme");
    expect(cfg(acme.contactMessages).name).toBe("contact_messages");
    expect(cfg(acme.contactMessages).columns).toHaveLength(8);
  });
});

describe("paridad template vs schema.ts (AC-6 anti-drift)", () => {
  it("mismas columnas: nombre, tipo, notNull y defaults", () => {
    expect(colSig(app_template.contactMessages)).toEqual(colSig(contactMessages));
  });

  it("mismo índice (contact_messages_status_created_idx sobre status, created_at) no único", () => {
    expect(idxSig(app_template.contactMessages)).toEqual(idxSig(contactMessages));
  });

  it("sin FK (visitantes anónimos) en ambos lados", () => {
    expect(cfg(app_template.contactMessages).foreignKeys).toHaveLength(0);
    expect(cfg(contactMessages).foreignKeys).toHaveLength(0);
  });
});

describe("migración 0010 (DDL template)", () => {
  const drizzleDir = path.join(process.cwd(), "drizzle");
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, "meta", "_journal.json"), "utf8")
  ) as { entries: Array<{ idx: number; when: number; tag: string }> };

  /** SQL de la primera migración que crea la tabla template. */
  const templateDdl = journal.entries
    .map((e) => fs.readFileSync(path.join(drizzleDir, `${e.tag}.sql`), "utf8"))
    .find((sql) => sql.includes(`CREATE TABLE "app_template"`)) ?? "";

  it("CREATE SCHEMA IF NOT EXISTS \"app_template\" es la PRIMERA statement (flujo custom SQL R3)", () => {
    const first = templateDdl.split("--> statement-breakpoint")[0]?.trim() ?? "";
    expect(first).toBe(`CREATE SCHEMA IF NOT EXISTS "app_template";`);
  });

  it("tabla template calificada + índice ON el schema template", () => {
    expect(templateDdl).toContain(`CREATE TABLE "app_template"."contact_messages"`);
    expect(templateDdl).toContain(
      `CREATE INDEX "contact_messages_status_created_idx" ON "app_template"."contact_messages"`
    );
  });

  it("enum contact_status SIN calificar (se resuelve por search_path slug, public)", () => {
    expect(templateDdl).toContain(`"status" "contact_status" DEFAULT 'new' NOT NULL`);
  });

  it("tenants creado en público (sin calificar), sin CREATE TYPE nuevo", () => {
    expect(templateDdl).toContain(`CREATE TABLE "tenants"`);
    expect(templateDdl).not.toContain(`CREATE TABLE "public"."tenants"`);
    expect(templateDdl).not.toContain(`CREATE TYPE`);
  });

  it("journal: 0010 en idx 10, secuencia contigua `when` creciente y snapshot presente", () => {
    // Anti-drift: 0010 ya NO es la última del journal (0011 media-forense le
    // sigue) — el invariant real es que 0010 esté en idx 10 y el orden sea cronológico.
    const entry10 = journal.entries.find((e: { idx: number }) => e.idx === 10);
    expect(entry10?.tag).toBe("0010_curly_namor");
    for (let i = 1; i < journal.entries.length; i++) {
      expect(journal.entries[i].when).toBeGreaterThanOrEqual(journal.entries[i - 1].when);
      expect(journal.entries[i].idx).toBe(journal.entries[i - 1].idx + 1);
    }
    expect(
      fs.existsSync(path.join(drizzleDir, "meta", "0010_snapshot.json"))
    ).toBe(true);
  });
});
