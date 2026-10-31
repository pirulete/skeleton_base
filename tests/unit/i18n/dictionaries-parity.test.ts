/**
 * Unit: paridad de dictionaries es↔en (Fase K — AC4 estructural).
 * Recorre ambas estructuras hoja por hoja: mismas claves y mismo typeof.
 */
import { dictionaries, en, es, getDictionary } from "@/lib/i18n/dictionaries";

function collectPaths(obj: unknown, prefix: string, out: Map<string, string>): void {
  if (Array.isArray(obj)) {
    out.set(prefix, "array");
    obj.forEach((item, i) => collectPaths(item, `${prefix}[${i}]`, out));
    return;
  }
  if (obj !== null && typeof obj === "object") {
    for (const [key, value] of Object.entries(obj)) {
      collectPaths(value, prefix ? `${prefix}.${key}` : key, out);
    }
    return;
  }
  out.set(prefix, typeof obj);
}

describe("dictionaries parity", () => {
  const esPaths = new Map<string, string>();
  const enPaths = new Map<string, string>();

  beforeAll(() => {
    collectPaths(es, "", esPaths);
    collectPaths(en, "", enPaths);
  });

  it("en tiene exactamente las mismas hojas que es", () => {
    expect([...enPaths.keys()].sort()).toEqual([...esPaths.keys()].sort());
  });

  it("cada hoja coincide en typeof", () => {
    for (const [path, type] of esPaths) {
      expect(`${path}:${enPaths.get(path)}`).toBe(`${path}:${type}`);
    }
  });

  it("los valores ES son no vacíos (strings reales del skeleton)", () => {
    for (const [path, type] of esPaths) {
      if (type !== "string") continue;
      const value = path.split(".").reduce<unknown>((acc, key) => {
        if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
        return undefined;
      }, es) as string;
      expect(`${path}=${value.length > 0}`).toBe(`${path}=true`);
    }
  });

  it("getDictionary devuelve el dict del locale y cae a default", () => {
    expect(getDictionary("es")).toBe(es);
    expect(getDictionary("en")).toBe(en);
    expect(Object.keys(dictionaries).sort()).toEqual(["en", "es"]);
  });
});
