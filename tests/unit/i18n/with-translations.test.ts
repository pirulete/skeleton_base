/**
 * Unit: withTranslations / withSettingsTranslations (Fase K — AC4).
 * Merge por hoja con fallback es + anti prototype-pollution + settings '$'.
 */
import {
  setByPath,
  withSettingsTranslations,
  withTranslations,
  type TranslationRow,
} from "@/lib/i18n/with-translations";

describe("withTranslations", () => {
  const rows = [
    { id: "p1", title: "Hola", seoTitle: "SEO", config: { hero: { title: "Uno" } } },
    { id: "p2", title: "Adiós" },
  ];

  it("sin traducciones devuelve las filas originales (mismo ref)", () => {
    expect(withTranslations(rows, [])).toBe(rows);
  });

  it("merge por hoja: traduce solo la hoja indicada y el resto queda en es", () => {
    const translations: TranslationRow[] = [
      { entityId: "p1", field: "title", value: "Hello" },
      { entityId: "p1", field: "config.hero.title", value: "One" },
    ];
    const out = withTranslations(rows, translations);
    expect(out[0]).toEqual({
      id: "p1",
      title: "Hello",
      seoTitle: "SEO", // hoja sin traducir → fallback es
      config: { hero: { title: "One" } },
    });
    expect(out[1]).toBe(rows[1]); // sin traducciones → fila intacta
    expect(rows[0].title).toBe("Hola"); // inmutable: no muta el original
  });

  it("aplica índices de array (navLinks.0.label)", () => {
    const out = withTranslations(
      [{ id: "s1", navLinks: [{ label: "Blog", href: "/blog" }] }],
      [{ entityId: "s1", field: "navLinks.0.label", value: "News" }],
    );
    expect(out[0].navLinks[0].label).toBe("News");
    expect(out[0].navLinks[0].href).toBe("/blog");
  });

  it("anti prototype-pollution: __proto__/constructor/prototype → no-op", () => {
    const victim = { id: "x" };
    const out = withTranslations(
      [victim],
      [
        { entityId: "x", field: "__proto__.polluted", value: "yes" },
        { entityId: "x", field: "constructor.prototype.hacked", value: "yes" },
      ],
    );
    expect(out[0]).toEqual({ id: "x" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).hacked).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("polluted");
  });
});

describe("setByPath", () => {
  it("ruta vacía o con segmento vacío → target intacto", () => {
    const target = { a: 1 };
    expect(setByPath(target, "", 2)).toBe(target);
    expect(setByPath(target, "a..b", 2)).toBe(target);
    expect(setByPath(target, "__proto__", 2)).toBe(target);
  });
});

describe("withSettingsTranslations", () => {
  const map = {
    siteName: "Acme",
    navLinks: [{ label: "Blog", href: "/blog" }],
  };

  it("sin traducciones devuelve el map original", () => {
    expect(withSettingsTranslations(map, [])).toBe(map);
  });

  it("'$' reemplaza el escalar raíz de la key", () => {
    const out = withSettingsTranslations(map, [
      { entityId: "siteName", field: "$", value: "Acme Inc" },
    ]);
    expect(out.siteName).toBe("Acme Inc");
  });

  it("ruta dentro del value para arrays de links", () => {
    const out = withSettingsTranslations(map, [
      { entityId: "navLinks", field: "0.label", value: "News" },
    ]);
    expect(out.navLinks).toEqual([{ label: "News", href: "/blog" }]);
  });

  it("key huérfana es inerte: nunca crea claves", () => {
    const out = withSettingsTranslations(map, [
      { entityId: "noExiste", field: "$", value: "boom" },
      { entityId: "siteName", field: "__proto__", value: "boom" },
    ]);
    expect(Object.keys(out).sort()).toEqual(["navLinks", "siteName"]);
    expect(out.noExiste).toBeUndefined();
    expect(out.siteName).toBe("Acme");
  });
});
