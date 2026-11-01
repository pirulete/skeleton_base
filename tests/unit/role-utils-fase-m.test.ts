/**
 * Unit tests — Fase M: helpers puros de las ramas 409 del back-office.
 * wouldSelfDemote / wouldDemoteLastSuperAdmin (lib/auth/role-utils.ts) —
 * consumidos por PATCH /api/admin/users/[id]/role y .../status (§2.4-2.5).
 */
import {
  wouldSelfDemote,
  wouldDemoteLastSuperAdmin,
} from "@/lib/auth/role-utils";

const ME = "actor-uuid";
const OTHER = "target-uuid";

describe("wouldSelfDemote (409 SELF_DEMOTE)", () => {
  it.each([
    ["USER", true],
    ["EDITOR", true],
    ["ADMIN", true],
    ["SUPER_ADMIN", false],
  ])("actor→s mismo a %s → %s", (newRole, expected) => {
    expect(wouldSelfDemote(ME, ME, newRole)).toBe(expected);
  });

  it("cambiar el rol de OTRO usuario nunca es self-demote", () => {
    expect(wouldSelfDemote(ME, OTHER, "USER")).toBe(false);
  });
});

describe("wouldDemoteLastSuperAdmin (409 LAST_SUPER_ADMIN)", () => {
  it.each([
    // [rolActual, rolNuevo, superAdminCount, esperado]
    ["SUPER_ADMIN", "ADMIN", 1, true],
    ["SUPER_ADMIN", "USER", 1, true],
    ["SUPER_ADMIN", "EDITOR", 0, true], // count 0 = raya rota: también bloquea
    ["SUPER_ADMIN", "ADMIN", 2, false],
    ["SUPER_ADMIN", "SUPER_ADMIN", 1, false], // no es degradación
    ["ADMIN", "USER", 1, false], // el target no era SUPER_ADMIN
  ])("%s→%s con %i super admins → %s", (from, to, count, expected) => {
    expect(wouldDemoteLastSuperAdmin(from, to, count)).toBe(expected);
  });
});
