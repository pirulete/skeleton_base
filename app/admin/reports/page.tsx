import { validateAdmin } from "@/lib/auth/admin-guard";
import { listAuditLogs } from "@/lib/db/queries/audit";
import { listUsers } from "@/lib/db/queries/users";
import {
  countByCategory,
  countUsersByStatus,
  groupAuditByDay,
  topActions,
} from "@/lib/admin/report-metrics";
import { Card } from "@/components/ui/card";
import { ReportBarChart } from "@/components/admin/reports/report-bar-chart";

/** Ventana de los 3 gráficos de auditoría (días calendario UTC). */
const WINDOW_DAYS = 30;
/** Tope de filas de auditoría cargadas: 10 páginas × 100 (max de listAuditLogs). */
const MAX_AUDIT_ROWS = 1000;
/** `listUsers` limita a 100 por página — el máximo. */
const MAX_USER_ROWS = 100;

type AuditWindow = { rows: Array<{ action: string; entityName: string; createdAt: Date }>; total: number };

/**
 * Carga paginada de la ventana de auditoría (más reciente primero). Si el
 * total supera el tope, la página lo muestra explícitamente en vez de
 * fingir que el gráfico es exhaustivo.
 */
async function loadAuditWindow(): Promise<AuditWindow> {
  try {
    const from = new Date(Date.now() - (WINDOW_DAYS - 1) * 86_400_000);
    const rows: AuditWindow["rows"] = [];
    let total = 0;

    for (let offset = 0; offset < MAX_AUDIT_ROWS; offset += 100) {
      const page = await listAuditLogs({ from, limit: 100, offset });
      total = page.total;
      rows.push(...page.logs);
      if (rows.length >= total || page.logs.length === 0) break;
    }

    return { rows, total };
  } catch {
    // Degradación graceful (patrón de getDashboardMetrics): DB caída o tabla
    // sin migrar → empty states honestos, nunca una page en blanco.
    return { rows: [], total: 0 };
  }
}

/**
 * /admin/reports — reportes del back-office (capability `audit.view`, solo
 * SUPER_ADMIN; la data de auditoría no se expone a ADMIN/EDITOR).
 *
 * RSC sin endpoints nuevos: las queries corren en el server y las series se
 * agregan con las funciones puras de `lib/admin/report-metrics.ts` antes de
 * pasarlas al único client component (el chart de recharts).
 */
export default async function AdminReportsPage() {
  await validateAdmin("audit.view");

  const [auditWindow, usersPage] = await Promise.all([
    loadAuditWindow(),
    listUsers({ limit: MAX_USER_ROWS }).catch(() => ({ users: [], total: 0 })),
  ]);

  const activity = groupAuditByDay(auditWindow.rows, WINDOW_DAYS);
  const categories = countByCategory(auditWindow.rows);
  const actions = topActions(auditWindow.rows, 10);
  const statuses = countUsersByStatus(usersPage.users);

  const auditTruncated = auditWindow.total > auditWindow.rows.length;
  const usersTruncated = usersPage.total > usersPage.users.length;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Reportes</h1>
        <p className="text-sm text-muted-foreground">
          Actividad de auditoría (últimos {WINDOW_DAYS} días) y composición de usuarios
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-6" data-testid="report-card-activity">
          <div>
            <h2 className="text-base font-semibold">Actividad por día</h2>
            <p className="text-sm text-muted-foreground">
              Eventos de auditoría por día — últimos {WINDOW_DAYS} días
            </p>
          </div>
          <ReportBarChart
            data={activity}
            ariaLabel={`Actividad de auditoría por día, últimos ${WINDOW_DAYS} días`}
            emptyMessage="Sin eventos de auditoría en los últimos días"
          />
          {auditTruncated && (
            <p className="text-xs text-muted-foreground">
              Mostrando los {auditWindow.rows.length} eventos más recientes de {auditWindow.total}
            </p>
          )}
        </Card>

        <Card className="space-y-4 p-6" data-testid="report-card-categories">
          <div>
            <h2 className="text-base font-semibold">Eventos por categoría</h2>
            <p className="text-sm text-muted-foreground">
              Taxonomía del visor de auditoría — últimos {WINDOW_DAYS} días
            </p>
          </div>
          <ReportBarChart
            data={categories}
            ariaLabel="Eventos de auditoría agrupados por categoría"
            emptyMessage="Sin eventos por categoría en los últimos días"
          />
        </Card>

        <Card className="space-y-4 p-6" data-testid="report-card-top-actions">
          <div>
            <h2 className="text-base font-semibold">Top 10 acciones</h2>
            <p className="text-sm text-muted-foreground">
              Action types más frecuentes — últimos {WINDOW_DAYS} días
            </p>
          </div>
          <ReportBarChart
            data={actions}
            ariaLabel="Top 10 de acciones de auditoría más frecuentes"
            emptyMessage="Sin acciones registradas en los últimos días"
          />
        </Card>

        <Card className="space-y-4 p-6" data-testid="report-card-users-status">
          <div>
            <h2 className="text-base font-semibold">Usuarios por estado</h2>
            <p className="text-sm text-muted-foreground">
              TEMPORARY / ACTIVE / LOCKED sobre el total de cuentas
            </p>
          </div>
          <ReportBarChart
            data={statuses.map(({ status, count }) => ({ label: status, count }))}
            ariaLabel="Usuarios agrupados por estado de cuenta"
            emptyMessage="Sin usuarios registrados"
          />
          {usersTruncated && (
            <p className="text-xs text-muted-foreground">
              Sobre los {usersPage.users.length} usuarios más recientes de {usersPage.total}
            </p>
          )}
        </Card>
      </div>
    </main>
  );
}
