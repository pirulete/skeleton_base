/**
 * Unit — Taxonomía de categorías de auditoría (Fase 4).
 * Reglas: sin categorías vacías (salvo `other`), actions declaradas que
 * EXISTEN realmente en lib/audit/ (anti-drift: un rename de action type no
 * puede dejar un chip filtrando cero filas en silencio) y cobertura del
 * union para la negación de `other`.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";

import {
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_IDS,
  GENERIC_ACTIONS,
  getAllCategoryConditions,
  getCategorySet,
  isGenericAction,
} from "@/lib/audit/audit-categories";

const ROOT = path.resolve(__dirname, "..", "..");
const AUDIT_DIR = path.join(ROOT, "lib", "audit");

/** Action types realmente emitidos por el código (createAuditLog('<ACTION>'). */
function collectEmittedActions(): Set<string> {
  const emitted = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|js)$/.test(entry.name)) {
        const src = fs.readFileSync(full, "utf8");
        for (const m of src.matchAll(/createAuditLog\(\s*'([A-Z_]+)'/g)) emitted.add(m[1]);
      }
    }
  };
  walk(AUDIT_DIR);
  return emitted;
}

describe("AUDIT_CATEGORIES — integridad", () => {
  it("las 7 categorías del enum existen en el registro", () => {
    for (const id of AUDIT_CATEGORY_IDS) {
      expect(AUDIT_CATEGORIES[id]).toBeDefined();
      expect(AUDIT_CATEGORIES[id].label.length).toBeGreaterThan(0);
    }
    expect(Object.keys(AUDIT_CATEGORIES).sort()).toEqual([...AUDIT_CATEGORY_IDS].sort());
  });

  it("ninguna categoría (salvo `other`) tiene actions y entities vacíos", () => {
    for (const id of AUDIT_CATEGORY_IDS) {
      if (id === "other") continue;
      const set = getCategorySet(id);
      expect(set.actions.length + set.entities.length).toBeGreaterThan(0);
    }
  });

  it("every action declarado existe realmente en lib/audit/ (anti-drift)", () => {
    const emitted = collectEmittedActions();
    const missing: string[] = [];
    for (const id of AUDIT_CATEGORY_IDS) {
      for (const action of getCategorySet(id).actions) {
        if (!emitted.has(action)) missing.push(`${id}:${action}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("los genéricos NO se declaran en categorías (se resuelven por entity)", () => {
    for (const id of AUDIT_CATEGORY_IDS) {
      for (const action of getCategorySet(id).actions) {
        expect(isGenericAction(action)).toBe(false);
      }
    }
    expect(isGenericAction("CREATE")).toBe(true);
    expect(GENERIC_ACTIONS).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it("getCategorySet devuelve copias (el caller no muta el registro)", () => {
    const a = getCategorySet("auth");
    a.actions.push("HACKED");
    expect(AUDIT_CATEGORIES.auth.actions).not.toContain("HACKED");
    expect(getCategorySet("auth").actions).not.toContain("HACKED");
  });
});

describe("getAllCategoryConditions — cobertura de la negación `other`", () => {
  it("incluye actions de todas las categorías (menos `other`)", () => {
    const union = getAllCategoryConditions();
    expect(union.actions).toContain("LOGIN"); // auth
    expect(union.actions).toContain("SESSIONS_REVOKED"); // security
    expect(union.actions).toContain("PUSH_DIRECT_SENT"); // notifications
    expect(union.actions).toContain("TERMS_VERSION_PUBLISHED"); // terms
    expect(union.actions).not.toContain("CREATE"); // genéricos no van en actions
  });

  it("incluye las entities genéricas de users/content/terms", () => {
    const union = getAllCategoryConditions();
    expect(union.entities).toContain("user");
    expect(union.entities).toContain("marketing_page");
    expect(union.entities.length).toBeGreaterThan(5);
  });

  it("sin duplicados (set → array)", () => {
    const union = getAllCategoryConditions();
    expect(new Set(union.actions).size).toBe(union.actions.length);
    expect(new Set(union.entities).size).toBe(union.entities.length);
  });
});
