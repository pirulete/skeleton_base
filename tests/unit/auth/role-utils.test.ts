/**
 * Unit tests de la matriz de roles/capacidades (Fase B: roles extendidos).
 * Matriz completa 11 capabilities × 4 roles + reglas de gobierno
 * (último SUPER_ADMIN, auto-degradación).
 * @jest-environment node
 */
import {
  ADMIN_ROLES,
  USER_ROLES,
  ROLE_CAPABILITIES,
  hasCapability,
  isAdminRole,
  canAssignRole,
  wouldSelfDemote,
  wouldDemoteLastSuperAdmin,
  type Capability,
} from "@/lib/auth/role-utils";

describe("USER_ROLES / ADMIN_ROLES", () => {
  it("USER_ROLES contiene el enum completo de 4 roles", () => {
    expect([...USER_ROLES].sort()).toEqual(["ADMIN", "EDITOR", "SUPER_ADMIN", "USER"]);
  });
  it("ADMIN_ROLES contiene los 3 roles con acceso al panel", () => {
    expect([...ADMIN_ROLES].sort()).toEqual(["ADMIN", "EDITOR", "SUPER_ADMIN"]);
  });
  it("ADMIN_ROLES es subconjunto de USER_ROLES", () => {
    for (const role of ADMIN_ROLES) {
      expect(USER_ROLES).toContain(role);
    }
  });
});

describe("hasCapability — matriz completa 11 capabilities × 4 roles", () => {
  // [capability, SUPER_ADMIN, ADMIN, EDITOR, USER]
  const matrix: Array<[Capability, boolean, boolean, boolean, boolean]> = [
    ["admin.access", true, true, true, false],
    ["marketing.content", true, true, true, false],
    ["marketing.settings", true, true, false, false],
    ["notifications.manage", true, true, false, false],
    ["media.manage", true, true, false, false],
    ["contacts.view", true, true, false, false],
    ["galleries.manage", true, true, false, false],
    ["rubrics.manage", true, true, false, false],
    ["users.manage", true, false, false, false],
    ["audit.view", true, false, false, false],
    ["platform.tenants.manage", true, false, false, false],
  ];

  for (const [cap, sa, admin, editor, user] of matrix) {
    describe(cap, () => {
      const expectations: Record<string, boolean> = {
        SUPER_ADMIN: sa,
        ADMIN: admin,
        EDITOR: editor,
        USER: user,
      };
      for (const [role, expected] of Object.entries(expectations)) {
        it(`hasCapability(${role}, ${cap}) === ${expected}`, () => {
          expect(hasCapability(role, cap)).toBe(expected);
        });
      }
    });
  }

  it("rol desconocido nunca tiene capacidades", () => {
    for (const cap of Object.keys(ROLE_CAPABILITIES) as Capability[]) {
      expect(hasCapability("HACKER", cap)).toBe(false);
      expect(hasCapability("", cap)).toBe(false);
    }
  });

  it("ROLE_CAPABILITIES cubre exactamente las 11 capacidades", () => {
    expect(Object.keys(ROLE_CAPABILITIES).sort()).toEqual(
      [
        "admin.access",
        "audit.view",
        "contacts.view",
        "galleries.manage",
        "marketing.content",
        "marketing.settings",
        "media.manage",
        "notifications.manage",
        "platform.tenants.manage",
        "rubrics.manage",
        "users.manage",
      ].sort()
    );
  });

  it("toda capacidad solo lista roles del enum USER_ROLES", () => {
    for (const cap of Object.keys(ROLE_CAPABILITIES) as Capability[]) {
      for (const role of ROLE_CAPABILITIES[cap]) {
        expect(USER_ROLES).toContain(role);
      }
    }
  });
});

describe("helpers derivados", () => {
  it("isAdminRole equivale a admin.access", () => {
    for (const role of USER_ROLES) {
      expect(isAdminRole(role)).toBe(hasCapability(role, "admin.access"));
    }
    expect(isAdminRole("HACKER")).toBe(false);
  });
});

describe("canAssignRole", () => {
  it("solo SUPER_ADMIN (users.manage) puede asignar roles", () => {
    expect(canAssignRole("SUPER_ADMIN", "USER")).toBe(true);
    expect(canAssignRole("SUPER_ADMIN", "ADMIN")).toBe(true);
    expect(canAssignRole("SUPER_ADMIN", "SUPER_ADMIN")).toBe(true);
    expect(canAssignRole("SUPER_ADMIN", "EDITOR")).toBe(true);
    expect(canAssignRole("ADMIN", "USER")).toBe(false);
    expect(canAssignRole("EDITOR", "USER")).toBe(false);
    expect(canAssignRole("USER", "USER")).toBe(false);
  });

  it("rechaza roles fuera del enum", () => {
    expect(canAssignRole("SUPER_ADMIN", "ROOT")).toBe(false);
    expect(canAssignRole("SUPER_ADMIN", "")).toBe(false);
  });
});

describe("wouldSelfDemote — regla 409 auto-degradación", () => {
  it("actor cambiándose a sí mismo a un rol inferior → true", () => {
    expect(wouldSelfDemote("u1", "u1", "ADMIN")).toBe(true);
    expect(wouldSelfDemote("u1", "u1", "EDITOR")).toBe(true);
    expect(wouldSelfDemote("u1", "u1", "USER")).toBe(true);
  });
  it("actor que se mantiene SUPER_ADMIN → false", () => {
    expect(wouldSelfDemote("u1", "u1", "SUPER_ADMIN")).toBe(false);
  });
  it("cambiar a otro usuario → false", () => {
    expect(wouldSelfDemote("u1", "u2", "USER")).toBe(false);
  });
});

describe("wouldDemoteLastSuperAdmin — regla 409 último SUPER_ADMIN", () => {
  it("degradar al único SUPER_ADMIN → true", () => {
    expect(wouldDemoteLastSuperAdmin("SUPER_ADMIN", "ADMIN", 1)).toBe(true);
    expect(wouldDemoteLastSuperAdmin("SUPER_ADMIN", "USER", 1)).toBe(true);
  });
  it("0 SUPER_ADMINs (caso límite) → true (protección total)", () => {
    expect(wouldDemoteLastSuperAdmin("SUPER_ADMIN", "ADMIN", 0)).toBe(true);
  });
  it("queda ≥1 SUPER_ADMIN después → false", () => {
    expect(wouldDemoteLastSuperAdmin("SUPER_ADMIN", "ADMIN", 2)).toBe(false);
  });
  it("no es SUPER_ADMIN actual, o no cambia de rol → false", () => {
    expect(wouldDemoteLastSuperAdmin("ADMIN", "USER", 1)).toBe(false);
    expect(wouldDemoteLastSuperAdmin("SUPER_ADMIN", "SUPER_ADMIN", 1)).toBe(false);
  });
});
