/**
 * Unit: schemas Zod de traducciones (Fase K — §2.2 contract first).
 * locale 'es' rechazado (400), fieldPath, rows 1..100, defaults.
 */
import {
  detailQuerySchema,
  entitiesQuerySchema,
  fieldPathSchema,
  localeSchema,
  rowQuerySchema,
  translationRowSchema,
  upsertBodySchema,
} from "@/lib/validations/translations";

const UUID = "11111111-2222-4333-8444-555555555555";

describe("localeSchema", () => {
  it("acepta solo locales objetivo: 'en'", () => {
    expect(localeSchema.safeParse("en").success).toBe(true);
  });

  it("rechaza 'es' (fuente de verdad, nunca se escribe)", () => {
    expect(localeSchema.safeParse("es").success).toBe(false);
  });

  it("rechaza locales desconocidos", () => {
    expect(localeSchema.safeParse("pt-BR").success).toBe(false);
  });
});

describe("fieldPathSchema", () => {
  it("acepta rutas dot, índices y '$'", () => {
    for (const path of [
      "title",
      "config.hero.title",
      "navLinks.0.label",
      "sections[0].config.title",
      "$",
    ]) {
      expect(fieldPathSchema.safeParse(path).success).toBe(true);
    }
  });

  it("rechaza rutas malformadas", () => {
    for (const path of ["", "a..b", "foo bar", "a.", ".a", "a b.c"]) {
      expect(fieldPathSchema.safeParse(path).success).toBe(false);
    }
  });
});

describe("upsertBodySchema", () => {
  const valid = {
    entityType: "page",
    entityId: UUID,
    locale: "en",
    rows: [{ field: "title", value: "Home" }],
  };

  it("acepta el cuerpo feliz", () => {
    expect(upsertBodySchema.safeParse(valid).success).toBe(true);
  });

  it("rows: mínimo 1, máximo 100", () => {
    expect(upsertBodySchema.safeParse({ ...valid, rows: [] }).success).toBe(false);
    const rows = Array.from({ length: 101 }, (_, i) => ({
      field: `f${i}`,
      value: "x",
    }));
    expect(upsertBodySchema.safeParse({ ...valid, rows }).success).toBe(false);
    expect(
      upsertBodySchema.safeParse({ ...valid, rows: rows.slice(0, 100) }).success,
    ).toBe(true);
  });

  it("rechaza entityType fuera del registry y locale 'es'", () => {
    expect(upsertBodySchema.safeParse({ ...valid, entityType: "team" }).success).toBe(
      false,
    );
    expect(upsertBodySchema.safeParse({ ...valid, locale: "es" }).success).toBe(false);
  });
});

describe("query schemas", () => {
  it("detailQuerySchema default locale 'en'", () => {
    const parsed = detailQuerySchema.safeParse({
      entityType: "settings",
      entityId: "navLinks",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.locale).toBe("en");
  });

  it("rowQuerySchema exige field y locale", () => {
    expect(
      rowQuerySchema.safeParse({
        entityType: "post",
        entityId: UUID,
        field: "title",
        locale: "en",
      }).success,
    ).toBe(true);
    expect(
      rowQuerySchema.safeParse({ entityType: "post", entityId: UUID, field: "title" })
        .success,
    ).toBe(false);
  });

  it("entitiesQuerySchema valida entityType", () => {
    expect(entitiesQuerySchema.safeParse({ entityType: "product" }).success).toBe(true);
    expect(entitiesQuerySchema.safeParse({ entityType: "nope" }).success).toBe(false);
  });

  it("translationRowSchema acepta value no-string (jsonb)", () => {
    expect(
      translationRowSchema.safeParse({ field: "config.x", value: { a: 1 } }).success,
    ).toBe(true);
  });
});
