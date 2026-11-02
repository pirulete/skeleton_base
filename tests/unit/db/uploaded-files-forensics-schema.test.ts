/**
 * Unit tests del schema forense de uploaded_files (Fase Q — media-forense,
 * change 2026-11-01-media-forense, migración 0011). Cubre: 5 columnas nuevas
 * (tipos/defaults/notNull), índice parcial único sha256 y la migración 0011
 * generada (ADD COLUMN provenance con DEFAULT 'UNVERIFIED' NOT NULL).
 * Usa getTableConfig (introspección pura de Drizzle, sin conexión a DB).
 * @jest-environment node
 */
import fs from "node:fs";
import path from "node:path";
import { getTableConfig } from "drizzle-orm/pg-core";
import { uploadedFiles } from "@/lib/db/schema";

const config = getTableConfig(uploadedFiles) as any;
const byName = Object.fromEntries(config.columns.map((c: any) => [c.name, c]));

describe("uploadedFiles forense (schema Fase Q)", () => {
  it("las 5 columnas forenses existen con los tipos exactos del diseño", () => {
    expect(byName.sha256.getSQLType()).toBe("varchar(64)");
    expect(byName.exif_lat.getSQLType()).toBe("double precision");
    expect(byName.exif_lng.getSQLType()).toBe("double precision");
    expect(byName.exif_taken_at.getSQLType()).toBe("timestamp");
    expect(byName.provenance.getSQLType()).toBe("varchar(20)");
  });

  it("sha256/exif_* son nullable (filas pre-existentes); provenance NOT NULL default UNVERIFIED", () => {
    expect(byName.sha256.notNull).toBe(false);
    expect(byName.exif_lat.notNull).toBe(false);
    expect(byName.exif_lng.notNull).toBe(false);
    expect(byName.exif_taken_at.notNull).toBe(false);
    expect(byName.provenance.notNull).toBe(true);
    expect(byName.provenance.default).toBe("UNVERIFIED");
  });

  it("índice parcial único sobre sha256 (WHERE sha256 IS NOT NULL)", () => {
    const idx = config.indexes.find(
      (i: any) => i.config.name === "uploaded_files_sha256_unique"
    );
    expect(idx).toBeDefined();
    expect(idx.config.unique).toBe(true);
    expect(idx.config.columns.map((c: any) => c.name)).toEqual(["sha256"]);
    expect(idx.config.where).toBeDefined(); // parcial: NULLs no rompen el índice
  });
});

describe("migración 0011_lyrical_firestar (generada, sin apply)", () => {
  const sqlPath = path.join(process.cwd(), "drizzle", "0011_lyrical_firestar.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");

  it("O3: ADD COLUMN provenance sale NOT NULL DEFAULT 'UNVERIFIED' (backfill de filas viejas)", () => {
    expect(sql).toMatch(
      /ADD COLUMN "provenance" varchar\(20\) DEFAULT 'UNVERIFIED' NOT NULL/
    );
  });

  it("emite las 5 ADD COLUMN + el índice parcial único", () => {
    for (const col of ["sha256", "exif_lat", "exif_lng", "exif_taken_at", "provenance"]) {
      expect(sql).toContain(`ADD COLUMN "${col}"`);
    }
    expect(sql).toContain('CREATE UNIQUE INDEX "uploaded_files_sha256_unique"');
    expect(sql).toMatch(/WHERE "uploaded_files"\."sha256" is not null/);
  });

  it("journal cronológico: 0011 idx 11 inmediatamente después de 0010", () => {
    const journal = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "drizzle", "meta", "_journal.json"), "utf8")
    );
    const entries = journal.entries;
    // Localizado por tag (no por posición final): desde Fase R el journal
    // tiene 0012+ detrás y la aserción de "última entrada" quedaba stale.
    const i = entries.findIndex((e: { tag: string }) => e.tag === "0011_lyrical_firestar");
    expect(i).toBeGreaterThan(0);
    expect(entries[i].idx).toBe(11);
    expect(entries[i - 1].tag).toBe("0010_curly_namor");
    expect(entries[i - 1].idx).toBe(10);
  });
});
