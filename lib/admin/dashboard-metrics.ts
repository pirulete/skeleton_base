import { countUsersByRole } from "@/lib/db/queries/users";
// M2: el index de queries NO exporta ./audit → import directo (patrón del visor).
import { listAuditLogs } from "@/lib/db/queries/audit";
import { countActiveSessions } from "@/lib/db/queries/admin-sessions";
import { getCurrentTermsVersion } from "@/lib/db/queries/terms";

/**
 * Métricas del dashboard admin (Fase O E7, D1: SIN endpoint — RSC page).
 * `getDashboardMetrics` es el async loader (Promise.all de 4 queries con
 * degradación a defaults si una falla); `buildDashboardMetrics` es el
 * view-model PURO (unit-testeable con data fake).
 */
export interface DashboardMetrics {
  users: { total: number; byRole: Record<string, number> };
  activeSessions: number;
  recentAudit: Array<{ id: string; action: string; entityName: string; createdAt: string }>;
  terms: { version: number; publishedAt: string | null } | null;
}

/** Input crudo del loader (shapes crudos de las queries). */
export interface DashboardMetricsRaw {
  byRole: Record<string, number>;
  recentAudit: Array<{ id: string; action: string; entityName: string; createdAt: Date | string }>;
  terms: { versionNumber: number; publishedAt: Date | string | null } | null | undefined;
  activeSessions: number;
}

/**
 * View-model puro: totals, defaults (terms null → card "sin versión",
 * audit vacío → empty-state) y fechas a ISO string para render estable.
 */
export function buildDashboardMetrics(raw: DashboardMetricsRaw): DashboardMetrics {
  const total = Object.values(raw.byRole).reduce((a, b) => a + b, 0);
  return {
    users: { total, byRole: raw.byRole },
    activeSessions: raw.activeSessions,
    recentAudit: raw.recentAudit.slice(0, 5).map((log) => ({
      id: log.id,
      action: log.action,
      entityName: log.entityName,
      createdAt:
        typeof log.createdAt === "string" ? log.createdAt : log.createdAt.toISOString(),
    })),
    terms: raw.terms
      ? {
          version: raw.terms.versionNumber,
          publishedAt: raw.terms.publishedAt
            ? typeof raw.terms.publishedAt === "string"
              ? raw.terms.publishedAt
              : raw.terms.publishedAt.toISOString()
            : null,
        }
      : null,
  };
}

/**
 * Loader del dashboard: 4 queries en paralelo. Degradación graceful —
 * si una query falla (tabla no migrada, DB caída) la métrica se renderea
 * con defaults (0 / "sin versión") sin romper la page.
 */
export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const [byRole, audit, terms, activeSessions] = await Promise.all([
    countUsersByRole().catch(() => ({ USER: 0, EDITOR: 0, ADMIN: 0, SUPER_ADMIN: 0 })),
    listAuditLogs({ limit: 5 }).catch(() => ({ logs: [], total: 0 })),
    getCurrentTermsVersion().catch(() => null),
    countActiveSessions().catch(() => 0),
  ]);

  return buildDashboardMetrics({
    byRole,
    recentAudit: audit.logs,
    terms,
    activeSessions,
  });
}
