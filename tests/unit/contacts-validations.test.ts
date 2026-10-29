/**
 * Unit tests de validaciones de contactos (triage PATCH + query del listado).
 * @jest-environment node
 */
import { contactListQuerySchema, contactTriageSchema } from "@/lib/validations/contacts";

describe("contactTriageSchema — al menos un campo (D5)", () => {
  it("rechaza body vacío {}", () => {
    const result = contactTriageSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(
        "Debe indicar al menos un campo (status o notes)"
      );
    }
  });

  it("acepta solo status", () => {
    const result = contactTriageSchema.safeParse({ status: "contacted" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ status: "contacted" });
  });

  it("acepta solo notes", () => {
    const result = contactTriageSchema.safeParse({ notes: "  llamar  " });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.notes).toBe("llamar"); // trim
  });

  it("acepta ambos campos", () => {
    expect(contactTriageSchema.safeParse({ status: "closed", notes: null }).success).toBe(true);
  });
});

describe("contactTriageSchema — status", () => {
  it("acepta los 3 estados válidos", () => {
    for (const status of ["new", "contacted", "closed"]) {
      expect(contactTriageSchema.safeParse({ status }).success).toBe(true);
    }
  });

  it("rechaza enum inválido", () => {
    expect(contactTriageSchema.safeParse({ status: "pending" }).success).toBe(false);
    expect(contactTriageSchema.safeParse({ status: "NEW" }).success).toBe(false);
  });
});

describe("contactTriageSchema — notes", () => {
  it("acepta null (limpiar notas)", () => {
    const result = contactTriageSchema.safeParse({ notes: null });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.notes).toBeNull();
  });

  it("rechaza notes >2000", () => {
    expect(contactTriageSchema.safeParse({ notes: "x".repeat(2000) }).success).toBe(true);
    expect(contactTriageSchema.safeParse({ notes: "x".repeat(2001) }).success).toBe(false);
  });
});

describe("contactListQuerySchema", () => {
  it("aplica defaults y coerce de strings (query params)", () => {
    expect(contactListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });

    const coerced = contactListQuerySchema.parse({ limit: "25", offset: "10", status: "new" });
    expect(coerced).toEqual({ limit: 25, offset: 10, status: "new" });
  });

  it("clamp: limit 0 / 999 / 101 / offset -1 → error", () => {
    expect(contactListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(contactListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(contactListQuerySchema.safeParse({ limit: 999 }).success).toBe(false);
    expect(contactListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });

  it("status es opcional y rechaza valores fuera del enum", () => {
    expect(contactListQuerySchema.safeParse({}).success).toBe(true);
    expect(contactListQuerySchema.safeParse({ status: "closed" }).success).toBe(true);
    expect(contactListQuerySchema.safeParse({ status: "archived" }).success).toBe(false);
  });
});
