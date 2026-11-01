/**
 * Unit tests del view-model puro del dashboard admin (Fase O E7, D1).
 * Cubre: populated (totals + fechas ISO), terms null → card "sin versión",
 * audit vacío → empty-state, slice de los últimos 5.
 * @jest-environment node
 */
// El loader importa queries que cargan el Pool en module-load — se mockea
// el módulo raíz para que el test solo ejercite el view-model puro.
jest.mock("@/lib/db", () => ({ db: {} }));

import { buildDashboardMetrics } from "@/lib/admin/dashboard-metrics";

describe("buildDashboardMetrics", () => {
  it("populated: total de usuarios, audit sliced a 5 y fechas ISO", () => {
    const logs = Array.from({ length: 7 }, (_, i) => ({
      id: `a${i}`,
      action: "CREATE",
      entityName: "user",
      createdAt: new Date("2026-11-01T12:00:00Z"),
    }));

    const result = buildDashboardMetrics({
      byRole: { USER: 5, EDITOR: 1, ADMIN: 2, SUPER_ADMIN: 1 },
      recentAudit: logs,
      terms: {
        versionNumber: 3,
        publishedAt: new Date("2026-10-30T09:00:00Z"),
      },
      activeSessions: 4,
    });

    expect(result.users.total).toBe(9);
    expect(result.users.byRole).toEqual({ USER: 5, EDITOR: 1, ADMIN: 2, SUPER_ADMIN: 1 });
    expect(result.activeSessions).toBe(4);
    expect(result.recentAudit).toHaveLength(5); // slice
    expect(result.recentAudit[0].createdAt).toBe("2026-11-01T12:00:00.000Z");
    expect(result.terms).toEqual({
      version: 3,
      publishedAt: "2026-10-30T09:00:00.000Z",
    });
  });

  it("terms null → null (card 'sin versión') y byRole vacío → total 0", () => {
    const result = buildDashboardMetrics({
      byRole: {},
      recentAudit: [],
      terms: null,
      activeSessions: 0,
    });

    expect(result.users.total).toBe(0);
    expect(result.terms).toBeNull();
    expect(result.recentAudit).toEqual([]);
    expect(result.activeSessions).toBe(0);
  });

  it("terms con publishedAt null → publishedAt null en el view-model", () => {
    const result = buildDashboardMetrics({
      byRole: { USER: 1 },
      recentAudit: [],
      terms: { versionNumber: 1, publishedAt: null },
      activeSessions: 0,
    });

    expect(result.terms).toEqual({ version: 1, publishedAt: null });
  });

  it("tolera createdAt como string (sin doble conversión)", () => {
    const result = buildDashboardMetrics({
      byRole: { USER: 1 },
      recentAudit: [
        { id: "a1", action: "LOGIN", entityName: "user", createdAt: "2026-11-01T10:00:00.000Z" },
      ],
      terms: null,
      activeSessions: 0,
    });

    expect(result.recentAudit[0].createdAt).toBe("2026-11-01T10:00:00.000Z");
  });
});
