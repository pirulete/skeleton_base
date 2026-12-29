/**
 * Unit — capability `platform.tenants.manage` (Fase Q, solo SUPER_ADMIN).
 * Diferencial: ADMIN/EDITOR/USER no la tienen; la matriz no pierde capacidades
 * preexistentes al agregar la 11ª.
 * @jest-environment node
 */
import {
  ROLE_CAPABILITIES,
  hasCapability,
  isAdminRole,
} from "@/lib/auth/role-utils";

describe("platform.tenants.manage (Fase Q)", () => {
  it("SUPER_ADMIN la tiene", () => {
    expect(hasCapability("SUPER_ADMIN", "platform.tenants.manage")).toBe(true);
  });

  it("ADMIN/EDITOR/USER no la tienen", () => {
    expect(hasCapability("ADMIN", "platform.tenants.manage")).toBe(false);
    expect(hasCapability("EDITOR", "platform.tenants.manage")).toBe(false);
    expect(hasCapability("USER", "platform.tenants.manage")).toBe(false);
  });

  it("rol desconocido no la tiene", () => {
    expect(hasCapability("HACKER", "platform.tenants.manage")).toBe(false);
    expect(hasCapability("", "platform.tenants.manage")).toBe(false);
  });

  it("es de SUPER_ADMIN únicamente (idéntico a users.manage/audit.view)", () => {
    expect(ROLE_CAPABILITIES["platform.tenants.manage"]).toEqual(["SUPER_ADMIN"]);
    expect(ROLE_CAPABILITIES["platform.tenants.manage"]).toEqual(
      ROLE_CAPABILITIES["users.manage"]
    );
  });

  it("la capability no da acceso al panel por sí sola (sigue requeriendo admin.access)", () => {
    // Un rol sin admin.access nunca accede a /admin aunque tuviera la capability.
    expect(isAdminRole("USER")).toBe(false);
    expect(hasCapability("USER", "admin.access")).toBe(false);
  });

  it("la matriz tiene ahora 11 capabilities y las 3 de solo-SUPER_ADMIN siguen intactas", () => {
    expect(Object.keys(ROLE_CAPABILITIES)).toHaveLength(11);
    expect(ROLE_CAPABILITIES["users.manage"]).toEqual(["SUPER_ADMIN"]);
    expect(ROLE_CAPABILITIES["audit.view"]).toEqual(["SUPER_ADMIN"]);
  });
});
