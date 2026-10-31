/**
 * Unit tests del schema de content_translations (tabla polimórfica de i18n,
 * change 2026-10-31-i18n / migración 0009). Cubre: shape de columnas, UNIQUE 4,
 * índice de read path y ausencia de FK (polimórfica). Usa getTableConfig
 * (introspección pura de Drizzle, sin conexión a DB).
 * @jest-environment node
 */
import { getTableConfig } from "drizzle-orm/pg-core";
import { contentTranslations } from "@/lib/db/schema";

const config = getTableConfig(contentTranslations) as any;

describe("contentTranslations (schema)", () => {
  it("mapea la tabla public.content_translations", () => {
    expect(config.name).toBe("content_translations");
  });

  it("decla las 7 columnas en orden, todas notNull", () => {
    expect(config.columns.map((c: any) => c.name)).toEqual([
      "id",
      "entity_type",
      "entity_id",
      "field",
      "locale",
      "value",
      "updated_at",
    ]);
    expect(config.columns.every((c: any) => c.notNull)).toBe(true);
  });

  it("id es uuid con default random; updated_at timestamp con default now()", () => {
    const byName = Object.fromEntries(config.columns.map((c: any) => [c.name, c]));
    expect(byName.id.default).toBeDefined();
    expect(byName.updated_at.default).toBeDefined();
    expect(byName.entity_id.default).toBeUndefined(); // text polimórfico (uuid O settings.key)
    expect(byName.locale.default).toBeUndefined(); // 'en' lo garantiza Zod, no la DB
  });

  it("UNIQUE 4 (entity_type, entity_id, field, locale) como índice único", () => {
    const unique = config.indexes.find((i: any) => i.config.name === "content_translations_unique_idx");
    expect(unique).toBeDefined();
    expect(unique.config.unique).toBe(true);
    expect(unique.config.columns.map((c: any) => c.name)).toEqual([
      "entity_type",
      "entity_id",
      "field",
      "locale",
    ]);
  });

  it("índice de read path (entity_type, entity_id, locale) NO único", () => {
    const readIdx = config.indexes.find((i: any) => i.config.name === "content_translations_entity_idx");
    expect(readIdx).toBeDefined();
    expect(readIdx.config.unique).toBe(false);
    expect(readIdx.config.columns.map((c: any) => c.name)).toEqual([
      "entity_type",
      "entity_id",
      "locale",
    ]);
  });

  it("sin FK ni uniqueConstraints (tabla polimórfica — la unicidad vive en el índice)", () => {
    expect(config.foreignKeys).toHaveLength(0);
    expect(config.uniqueConstraints).toHaveLength(0);
    expect(config.checks).toHaveLength(0);
  });
});
