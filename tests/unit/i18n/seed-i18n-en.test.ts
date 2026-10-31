/**
 * Tests del seed i18n EN (change 2026-10-31-i18n, Fase K, W6).
 * `buildRows` y `markerValue` son puros (sin DB): el seed genérico marca la
 * fuente ES con `[EN]` en lugar de traer copy propietario — aquí se valida
 * la mecánica completa para las 6 entity types del skeleton (D9).
 */
import {
  EN_MARKER,
  buildRows,
  markerValue,
  type BuildResult,
} from "../../../scripts/seed-i18n-en";
import { ENTITY_TYPES, type EntityType } from "@/lib/i18n/entity-fields";

describe("markerValue — copy neutro con marcador", () => {
  it("prefija la fuente con [EN]", () => {
    expect(markerValue("Página Pública")).toBe("[EN] Página Pública");
    expect(EN_MARKER).toBe("[EN]");
  });

  it("es puro y determinista", () => {
    expect(markerValue("hola")).toBe(markerValue("hola"));
  });
});

describe("buildRows — 6 entity types (D9)", () => {
  // Fuente/marcador por tipo: solo fields del registry de cada entity type.
  const fixture: Record<EntityType, { source: Record<string, string> }> = {
    page: { source: { title: "Inicio", seoTitle: "Acme — CMS", seoDescription: "Publica tu sitio" } },
    section: { source: { "config.title": "Hero", "config.ctas.0.label": "Empezar" } },
    post: { source: { title: "Nota de prensa", excerpt: "Resumen", content: "Cuerpo del post" } },
    product: { source: { name: "Plan Pro", description: "Todo incluido" } },
    category: { source: { name: "Infraestructura" } },
    settings: { source: { $: "Acme", "0.label": "Inicio" } },
  };

  it.each(ENTITY_TYPES)("construye filas locale='en' para %s", (entityType) => {
    const source = fixture[entityType].source;
    const enCopy = Object.fromEntries(
      Object.entries(source).map(([field, value]) => [field, markerValue(value)]),
    );

    const result = buildRows(entityType, "ent-1", enCopy, source);

    expect(result.rows).toHaveLength(Object.keys(source).length);
    for (const row of result.rows) {
      expect(row).toMatchObject({ entityType, entityId: "ent-1", locale: "en" });
      expect(row.value.startsWith(`${EN_MARKER} `)).toBe(true);
    }
    expect(result.noop).toBe(0);
    expect(result.missing).toBe(0);
  });

  it("omite no-ops (EN idéntico a ES) y cuenta noop", () => {
    const result: BuildResult = buildRows(
      "category",
      "c1",
      { name: "Infraestructura" },
      { name: "Infraestructura" },
    );
    expect(result.rows).toHaveLength(0);
    expect(result.noop).toBe(1);
  });

  it("omite campos sin fuente string (missing) y no genera fila", () => {
    const result = buildRows(
      "page",
      "p1",
      { title: `${EN_MARKER} Inicio`, seoDescription: `${EN_MARKER} x` },
      { title: "Inicio", seoDescription: 42 as unknown as string },
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].field).toBe("title");
    expect(result.missing).toBe(1);
  });

  it("falla fuerte con field no traducible (fuera del registry)", () => {
    expect(() => buildRows("page", "p1", { status: `${EN_MARKER} x` }, {})).toThrow(
      /field no traducible: page.status/,
    );
    expect(() => buildRows("product", "p1", { price: `${EN_MARKER} x` }, {})).toThrow(
      /field no traducible: product.price/,
    );
  });

  it("falla fuerte con rutas prohibidas (anti prototype-pollution)", () => {
    // Object.fromEntries crea la key own `__proto__` (el literal la convertiría en prototype).
    const polluted = Object.fromEntries([["__proto__", `${EN_MARKER} x`]]);
    expect(() => buildRows("page", "p1", polluted, {})).toThrow(/field no traducible/);
  });

  it("settings acepta '$' y rutas de índice, rechaza hrefs", () => {
    expect(() =>
      buildRows("settings", "navLinks", { "0.label": `${EN_MARKER} Inicio` }, {}),
    ).not.toThrow();
    expect(() => buildRows("settings", "navLinks", { "0.href": `${EN_MARKER} /` }, {})).toThrow(
      /field no traducible/,
    );
  });

  it("es puro: dos ejecuciones con la misma entrada dan el mismo resultado", () => {
    const source = fixture.page.source;
    const enCopy = Object.fromEntries(
      Object.entries(source).map(([field, value]) => [field, markerValue(value)]),
    );
    expect(buildRows("page", "p1", enCopy, source)).toEqual(
      buildRows("page", "p1", enCopy, source),
    );
  });
});
