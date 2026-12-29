/**
 * Unit tests de la composición de protected-routes (Fase O, split D13).
 * Verifica que el sibling marketing + la base componen el mapa completo:
 * keys marketing presentes, keys de sesiones presentes, RouteKey íntegro
 * y cero colisiones (dominios disjuntos).
 * @jest-environment node
 */
import { routeProtection, type RouteKey } from "@/lib/auth/protected-routes";
import { marketingRouteProtection } from "@/lib/auth/protected-routes-marketing";

describe("protected-routes composition (D13)", () => {
  it("todas las keys marketing están en el compose", () => {
    const marketingKeys = Object.keys(marketingRouteProtection);
    expect(marketingKeys.length).toBeGreaterThan(30);
    const composeKeys = Object.keys(routeProtection);
    for (const key of marketingKeys) {
      expect(composeKeys).toContain(key); // array: evita que Jest parsee "[id]" como path
    }
  });

  it("las 5 keys de sesiones (Fase O E4) están en la base del compose", () => {
    const sessionKeys: RouteKey[] = [
      "GET /api/admin/sessions",
      "POST /api/admin/sessions/[id]/revoke",
      "POST /api/admin/sessions/user/[userId]/revoke",
      "GET /api/admin/session-settings",
      "PUT /api/admin/session-settings",
    ];
    const composeKeys = Object.keys(routeProtection);
    for (const key of sessionKeys) {
      expect(composeKeys).toContain(key);
    }
    // Capability users.manage en las 5 (solo SUPER_ADMIN).
    for (const key of sessionKeys) {
      expect(routeProtection[key]).toMatchObject({
        guard: "guardAdmin",
        capability: "users.manage",
        allowedStatuses: ["ACTIVE"],
      });
    }
  });

  it("RouteKey cubre claves de ambos archivos (marketing + base)", () => {
    const keys: RouteKey[] = Object.keys(routeProtection) as RouteKey[];
    const hasMarketing = keys.some((k) => k.includes("/api/admin/marketing/"));
    const hasBase = keys.includes("GET /api/user/profile");
    const hasSessions = keys.includes("GET /api/admin/sessions");
    expect(hasMarketing).toBe(true);
    expect(hasBase).toBe(true);
    expect(hasSessions).toBe(true);
  });

  it("el total de keys es la suma de marketing + base (sin colisiones)", () => {
    const marketingCount = Object.keys(marketingRouteProtection).length;
    const total = Object.keys(routeProtection).length;
    // Base: private(5: profile GET/PUT + avatar POST/DELETE + change-password)
    //       + users(5) + audit(1) + sessions(5)
    //       + notifications(5: settings GET/PUT + broadcast/recent/[id] — Fase 2.7)
    //       + step-up(1) + admin terms(5) + user terms(2) + public terms(1) = 30
    //       + rubrics/evaluations (Fase R: 11 admin + PDF + 2 user) = 44
    //       + tenants (Fase Q: 3 admin + 2 user resolve) = 49
    expect(total).toBe(marketingCount + 49);
  });
});
