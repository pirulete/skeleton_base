/**
 * Unit: contrato de `ZodError.issues` con zod v4 (2026-11-11-zod-v4-migration, AC5).
 *
 * Los 400 de la app serializan `issues` tal cual en `details[]`
 * (`{ error: string, details: issues }`). Este test fija el **shape** estable
 * que el diseño (§2/§8, D4) garantiza:
 *   - cada issue tiene `code: string`, `path: array`, `message: string`
 *   - `unionErrors` (v3) ya no existe · `input` nunca aparece (0 fuga de datos)
 *   - los `code` renombrados en v4 (`invalid_string`, `invalid_literal`,
 *     `invalid_enum_value`) no se emiten
 *   - las issues son JSON-serializables (viajan en el 400 tal cual)
 *
 * NO se fixea el golden de claves por issue: varían por `code` (`origin`,
 * `format`, `pattern`, `minimum`, `values`, `expected`, `errors`) y `pattern`
 * contiene el regex serializado → rompería en cada patch de zod sin detectar
 * deriva real de contrato (enmienda C3 del design-review). Tampoco se assertea
 * el texto de `message` ni el valor de `code` (D4).
 *
 * Medido en zod 4.6.7: `received` **sobrevive solo en `invalid_type`** y como
 * descripción de tipo (`"string"`, `"NaN"`), nunca como valor del input.
 */
import { z } from "zod";
import { loginSchema, registerSchema } from "@/lib/auth/schemas";
import { galleryCreateSchema } from "@/lib/validations/galleries";
import { rubricIdParamsSchema } from "@/lib/validations/rubric";
import { translationRowSchema } from "@/lib/validations/translations";
import { userListQuerySchema } from "@/lib/validations/user";

/** Códigos de v3 que v4 eliminó (`invalid_format`/`invalid_value` los reemplazan). */
const V3_ONLY_CODES = ["invalid_string", "invalid_literal", "invalid_enum_value"];

const CASES: Array<{ label: string; schema: z.ZodType; input: unknown }> = [
  { label: "loginSchema", schema: loginSchema, input: { email: "no-es-email", password: "" } },
  {
    label: "registerSchema",
    schema: registerSchema,
    input: {
      email: "no-es-email",
      firstName: "",
      lastName: "",
      password: "corta",
      confirmPassword: "otra",
    },
  },
  { label: "userListQuerySchema", schema: userListQuerySchema, input: { limit: "abc" } },
  { label: "rubricIdParamsSchema", schema: rubricIdParamsSchema, input: { id: "no-uuid" } },
  { label: "translationRowSchema", schema: translationRowSchema, input: { field: "a b" } },
  { label: "galleryCreateSchema", schema: galleryCreateSchema, input: { key: "Mal Key!", name: "" } },
];

function issuesOf(schema: z.ZodType, input: unknown) {
  const parsed = schema.safeParse(input);
  expect(parsed.success).toBe(false);
  if (parsed.success) throw new Error("unreachable");
  expect(parsed.error.issues.length).toBeGreaterThan(0);
  return parsed.error.issues;
}

describe.each(CASES)("contrato de issues — $label (AC5)", ({ schema, input }) => {
  it("cada issue trae code/path/message con los tipos del contrato", () => {
    for (const issue of issuesOf(schema, input)) {
      expect(typeof issue.code).toBe("string");
      expect(Array.isArray(issue.path)).toBe(true);
      expect(typeof issue.message).toBe("string");
      expect(issue.path.length).toBeGreaterThan(0);
    }
  });

  it("no filtra el input ni arrastra claves de v3", () => {
    for (const issue of issuesOf(schema, input)) {
      if ("received" in issue) expect(typeof issue.received).toBe("string");
      expect(issue).not.toHaveProperty("unionErrors");
      expect(issue).not.toHaveProperty("input");
    }
  });

  it("no emite códigos eliminados en v4", () => {
    for (const issue of issuesOf(schema, input)) {
      expect(V3_ONLY_CODES).not.toContain(issue.code);
    }
  });

  it("es serializable sin pérdida (viaja en el 400 tal cual)", () => {
    const issues = issuesOf(schema, input);
    expect(JSON.parse(JSON.stringify(issues))).toEqual(issues);
  });
});

describe("camino feliz", () => {
  it("loginSchema válido → success y sin error", () => {
    const parsed = loginSchema.safeParse({ email: "user@example.com", password: "secreto" });
    expect(parsed.success).toBe(true);
    expect(parsed.error).toBeUndefined();
  });
});
