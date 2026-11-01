/**
 * Unit tests — schemas del back-office de usuarios (Fase M §4).
 * Cubre: enums de 4 roles, default USER, sin phone/status/failedAttempts en
 * create, status sin TEMPORARY, clamps de paginación.
 */
import {
  ROLES,
  adminCreateUserSchema,
  userRoleSchema,
  userStatusSchema,
  userListQuerySchema,
} from "@/lib/validations/user";

describe("adminCreateUserSchema", () => {
  const base = {
    email: "nuevo@test.local",
    firstName: "Nuevo",
    lastName: "Usuario",
  };

  it("acepta payload válido sin role (default USER)", () => {
    const parsed = adminCreateUserSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.role).toBe("USER");
  });

  it("acepta los 4 roles del enum", () => {
    for (const role of ROLES) {
      expect(adminCreateUserSchema.safeParse({ ...base, role }).success).toBe(true);
    }
  });

  it("rechaza rol fuera del enum (2 roles legacy)", () => {
    expect(adminCreateUserSchema.safeParse({ ...base, role: "SUPERUSER" }).success).toBe(false);
  });

  it("normaliza email a minúsculas (emailSchema)", () => {
    const parsed = adminCreateUserSchema.safeParse({ ...base, email: "UPPER@Test.Local" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.email).toBe("upper@test.local");
  });

  it("rechaza email inválido, nombre o apellido vacíos", () => {
    expect(adminCreateUserSchema.safeParse({ ...base, email: "no-email" }).success).toBe(false);
    expect(adminCreateUserSchema.safeParse({ ...base, firstName: "" }).success).toBe(false);
    expect(adminCreateUserSchema.safeParse({ ...base, lastName: "" }).success).toBe(false);
  });

  it("NO acepta phone/status/failedAttempts (schema reescrito, out-of-scope)", () => {
    // z.object por default no strip-silencioso falla? Zod stripa extras sin
    // fallar, pero el route jamás los persiste: assertuamos que no son
    // requeridos y que el parse no los devuelve.
    const parsed = adminCreateUserSchema.safeParse({
      ...base,
      phone: "12345678",
      status: "ACTIVE",
      failedAttempts: 3,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty("phone");
      expect(parsed.data).not.toHaveProperty("status");
      expect(parsed.data).not.toHaveProperty("failedAttempts");
    }
  });
});

describe("userRoleSchema", () => {
  it("acepta los 4 roles", () => {
    for (const role of ROLES) {
      expect(userRoleSchema.safeParse({ role }).success).toBe(true);
    }
  });

  it("rechaza rol desconocido o ausente", () => {
    expect(userRoleSchema.safeParse({ role: "ROOT" }).success).toBe(false);
    expect(userRoleSchema.safeParse({}).success).toBe(false);
  });
});

describe("userStatusSchema", () => {
  it("acepta ACTIVE y LOCKED", () => {
    expect(userStatusSchema.safeParse({ status: "ACTIVE" }).success).toBe(true);
    expect(userStatusSchema.safeParse({ status: "LOCKED" }).success).toBe(true);
  });

  it("RECHAZA TEMPORARY (el admin no re-verifica emails, §2.5)", () => {
    expect(userStatusSchema.safeParse({ status: "TEMPORARY" }).success).toBe(false);
  });
});

describe("userListQuerySchema", () => {
  it("aplica defaults limit=50 offset=0 (coerce desde strings de querystring)", () => {
    const parsed = userListQuerySchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.limit).toBe(50);
      expect(parsed.data.offset).toBe(0);
    }
  });

  it("coercea strings numéricos del querystring", () => {
    const parsed = userListQuerySchema.safeParse({ limit: "25", offset: "10" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.limit).toBe(25);
      expect(parsed.data.offset).toBe(10);
    }
  });

  it("clamp: limit>100 o <1 falla; offset negativo falla", () => {
    expect(userListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ offset: "-1" }).success).toBe(false);
  });

  it("valida role/status del querystring contra sus enums", () => {
    expect(userListQuerySchema.safeParse({ role: "EDITOR" }).success).toBe(true);
    expect(userListQuerySchema.safeParse({ role: "NOPE" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ status: "LOCKED" }).success).toBe(true);
    expect(userListQuerySchema.safeParse({ status: "DELETED" }).success).toBe(false);
  });

  it("search acepta strings 1..200 y rechaza vacío", () => {
    expect(userListQuerySchema.safeParse({ search: "abc" }).success).toBe(true);
    expect(userListQuerySchema.safeParse({ search: "" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ search: "x".repeat(201) }).success).toBe(false);
  });
});
