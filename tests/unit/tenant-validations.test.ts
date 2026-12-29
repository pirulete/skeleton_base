/**
 * Unit — schemas Zod de tenants (Fase Q): slug, create (reservado), update
 * (≥1 campo) y query paginada. Incluye el guard anti-drift del slug reservado
 * `app_template` contra scripts/provision-tenant.ts.
 * @jest-environment node
 */
import {
  TENANT_TEMPLATE_SLUG,
  tenantCreateSchema,
  tenantListQuerySchema,
  tenantResolveSchema,
  tenantUpdateSchema,
} from "@/lib/validations/tenant";
import { TENANT_TEMPLATE_SLUG as SCRIPT_TEMPLATE_SLUG } from "../../scripts/provision-tenant";

describe("anti-drift: slug reservado", () => {
  it("TENANT_TEMPLATE_SLUG coincide con el del script de provisión", () => {
    expect(TENANT_TEMPLATE_SLUG).toBe(SCRIPT_TEMPLATE_SLUG);
    expect(TENANT_TEMPLATE_SLUG).toBe("app_template");
  });
});

describe("tenantResolveSchema", () => {
  it("acepta slugs válidos", () => {
    expect(tenantResolveSchema.safeParse({ slug: "acme" }).success).toBe(true);
    expect(tenantResolveSchema.safeParse({ slug: "a_b2" }).success).toBe(true);
  });

  it("rechaza slugs no sanitizables y campos extra", () => {
    expect(tenantResolveSchema.safeParse({ slug: "Acme" }).success).toBe(false);
    expect(tenantResolveSchema.safeParse({ slug: "acme-1" }).success).toBe(false);
    expect(tenantResolveSchema.safeParse({ slug: "a" }).success).toBe(false);
    expect(tenantResolveSchema.safeParse({}).success).toBe(false);
  });
});

describe("tenantCreateSchema", () => {
  it("slug válido con name opcional", () => {
    expect(tenantCreateSchema.safeParse({ slug: "acme" }).success).toBe(true);
    expect(
      tenantCreateSchema.safeParse({ slug: "acme", name: "Acme Inc" }).success
    ).toBe(true);
  });

  it("rechaza app_template (reservado) aunque cumpla el regex", () => {
    const parsed = tenantCreateSchema.safeParse({ slug: "app_template" });
    expect(parsed.success).toBe(false);
  });

  it("rechaza name vacío y campos extra", () => {
    expect(tenantCreateSchema.safeParse({ slug: "acme", name: "   " }).success).toBe(false);
    expect(tenantCreateSchema.safeParse({ slug: "acme", status: "ACTIVE" }).success).toBe(false);
  });
});

describe("tenantUpdateSchema (≥1 campo, patrón contacts)", () => {
  it("acepta solo name, solo status o ambos", () => {
    expect(tenantUpdateSchema.safeParse({ name: "Nuevo" }).success).toBe(true);
    expect(tenantUpdateSchema.safeParse({ status: "SUSPENDED" }).success).toBe(true);
    expect(tenantUpdateSchema.safeParse({ status: "ACTIVE" }).success).toBe(true);
    expect(
      tenantUpdateSchema.safeParse({ name: null, status: "ACTIVE" }).success
    ).toBe(true);
  });

  it("rechaza body vacío y status fuera del enum", () => {
    expect(tenantUpdateSchema.safeParse({}).success).toBe(false);
    expect(tenantUpdateSchema.safeParse({ status: "LOCKED" }).success).toBe(false);
    expect(tenantUpdateSchema.safeParse({ name: "" }).success).toBe(false);
  });
});

describe("tenantListQuerySchema", () => {
  it("defaults limit=50 offset=0", () => {
    expect(tenantListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it("coercea strings y acota (limit 1..100, offset ≥0)", () => {
    expect(tenantListQuerySchema.parse({ limit: "10", offset: "5" })).toEqual({
      limit: 10,
      offset: 5,
    });
    expect(tenantListQuerySchema.safeParse({ limit: 999 }).success).toBe(false);
    expect(tenantListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(tenantListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
  });
});
