import { validateAdmin } from "@/lib/auth/admin-guard";
import { listAuditLogs, type AuditLogSafe } from "@/lib/db/queries/audit";
import { listUsers, type UserSafe } from "@/lib/db/queries/users";
import type { UserStatus } from "@/lib/db/schema";
import {
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_IDS,
} from "@/lib/audit/audit-categories";
import {
  countByCategory,
  countUsersByStatus,
  groupAuditByDay,
  parseDay,
  resolveWindow,
  shortDayLabel,
  topActions,
} from "@/lib/admin/report-metrics";
import { Card } from "@/components/ui/card";
import { ReportBarChart } from "@/components/admin/reports/report-bar-chart";
import { ReportFilters } from "@/components/admin/reports/report-filters";
import { ReportDetailDialog } from "@/components/admin/reports/report-detail-dialog";

/** Tope de filas de auditoría cargadas para el gráfico: 10 páginas × 100. */
const MAX_AUDIT_ROWS = 1000;
/** `listUsers` limita a 100 por página — el máximo. */
const MAX_USER_ROWS = 100;
/** Tope de filas del drill-down (mismo tope que la API). */
const DETAIL_LIMIT = 100;
/** Día calendario en ms (UTC). */
const DAY_MS = 86_400_000;

type AuditWindow = { rows: Array<{ action: string; entityName: string; createdAt: Date }>; total: number };

/** Formato fecha+hora local manual (sin Intl) — mismo criterio que audit-table. */
function formatDateTime(value: Date | string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()} ${hh}:${mi}`;
}

/**
 * Carga paginada de la ventana de auditoría (más reciente primero). Si el
 * total supera el tope, la página lo muestra explícitamente en vez de
 * fingir que el gráfico es exhaustivo.
 */
async function loadAuditWindow(from: Date, toEndOfDay: Date): Promise<AuditWindow> {
  try {
    const rows: AuditWindow["rows"] = [];
    let total = 0;

    for (let offset = 0; offset < MAX_AUDIT_ROWS; offset += 100) {
      const page = await listAuditLogs({ from, to: toEndOfDay, limit: 100, offset });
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

/** Fila del detalle de auditoría → celdas de la tabla del diálogo. */
function auditDetailRow(log: AuditLogSafe): string[] {
  return [
    formatDateTime(log.createdAt),
    log.actorEmail ?? log.actorId ?? "—",
    log.action,
    log.entityName,
  ];
}

type DetailData = {
  title: string;
  description: string;
  columns: string[];
  rows: string[][];
  truncated: boolean;
} | null;

/**
 * Resuelve `?detail=kind:value` contra la DB (Fase 4 — drill-down).
 * Cualquier entrada inválida o error de DB → null (el diálogo simplemente no
 * se renderiza; nunca un 500 por una querystring maliciosa).
 */
async function resolveDetail(
  detail: string | undefined,
  win: { from: Date; toEndOfDay: Date }
): Promise<DetailData> {
  if (!detail) return null;
  const sep = detail.indexOf(":");
  if (sep <= 0) return null;
  const kind = detail.slice(0, sep);
  const value = detail.slice(sep + 1);
  if (!value) return null;

  try {
    if (kind === "day") {
      const day = parseDay(value);
      if (!day) return null;
      const { logs, total } = await listAuditLogs({
        from: day,
        to: new Date(day.getTime() + DAY_MS - 1),
        limit: DETAIL_LIMIT,
      });
      return {
        title: `Eventos del ${shortDayLabel(day)}`,
        description: "Eventos de auditoría de ese día calendario (UTC).",
        columns: ["Fecha", "Actor", "Acción", "Entidad"],
        rows: logs.map(auditDetailRow),
        truncated: total > logs.length,
      };
    }

    if (kind === "category") {
      if (!(AUDIT_CATEGORY_IDS as readonly string[]).includes(value)) return null;
      const { logs, total } = await listAuditLogs({
        category: value as (typeof AUDIT_CATEGORY_IDS)[number],
        from: win.from,
        to: win.toEndOfDay,
        limit: DETAIL_LIMIT,
      });
      return {
        title: `Categoría: ${AUDIT_CATEGORIES[value as (typeof AUDIT_CATEGORY_IDS)[number]].label}`,
        description: "Eventos de la categoría en el rango seleccionado.",
        columns: ["Fecha", "Actor", "Acción", "Entidad"],
        rows: logs.map(auditDetailRow),
        truncated: total > logs.length,
      };
    }

    if (kind === "action") {
      const { logs, total } = await listAuditLogs({
        action: value,
        from: win.from,
        to: win.toEndOfDay,
        limit: DETAIL_LIMIT,
      });
      return {
        title: `Acción: ${value}`,
        description: "Eventos con este action_type en el rango seleccionado.",
        columns: ["Fecha", "Actor", "Acción", "Entidad"],
        rows: logs.map(auditDetailRow),
        truncated: total > logs.length,
      };
    }

    if (kind === "status") {
      const { users, total } = await listUsers({
        status: value as UserStatus,
        limit: DETAIL_LIMIT,
      });
      return {
        title: `Usuarios: ${value}`,
        description: "Cuentas con este estado.",
        columns: ["Email", "Nombre", "Rol", "Creado"],
        rows: users.map((u: UserSafe) => [
          u.email,
          `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "—",
          u.role,
          formatDateTime(u.createdAt),
        ]),
        truncated: total > users.length,
      };
    }

    return null;
  } catch {
    // DB caída / tabla sin migrar → sin diálogo (mismo degrade que la página).
    return null;
  }
}

type SearchParams = Promise<{ from?: string; to?: string; detail?: string }>;

/**
 * /admin/reports — reportes del back-office (capability `audit.view`, solo
 * SUPER_ADMIN; la data de auditoría no se expone a ADMIN/EDITOR).
 *
 * RSC sin endpoints nuevos: las queries corren en el server y las series se
 * agregan con las funciones puras de `lib/admin/report-metrics.ts` antes de
 * pasarlas al único client component (el chart de recharts).
 *
 * Fase 4: filtros de fecha (`?from=&to=`, presets como links GET) y
 * drill-down (`?detail=kind:value` → diálogo con las filas).
 */
export default async function AdminReportsPage({ searchParams }: { searchParams: SearchParams }) {
  await validateAdmin("audit.view");

  const params = await searchParams;
  const win = resolveWindow(params.from, params.to);

  const [auditWindow, usersPage, detail] = await Promise.all([
    loadAuditWindow(win.from, win.toEndOfDay),
    listUsers({ limit: MAX_USER_ROWS }).catch(() => ({ users: [], total: 0 })),
    resolveDetail(params.detail, win),
  ]);

  const activity = groupAuditByDay(auditWindow.rows, win.days, win.to).map((datum) => ({
    ...datum,
    detailValue: datum.day,
  }));
  const categories = countByCategory(auditWindow.rows).map((datum) => ({
    ...datum,
    detailValue: datum.id,
  }));
  const actions = topActions(auditWindow.rows, 10).map((datum) => ({
    ...datum,
    detailValue: datum.label,
  }));
  const statuses = countUsersByStatus(usersPage.users).map((datum) => ({
    label: datum.status,
    count: datum.count,
    detailValue: datum.status,
  }));

  const auditTruncated = auditWindow.total > auditWindow.rows.length;
  const usersTruncated = usersPage.total > usersPage.users.length;
  const detailQuery: Record<string, string> = {
    ...(params.from ? { from: params.from } : {}),
    ...(params.to ? { to: params.to } : {}),
  };
  const rangeLabel = `${win.days} día${win.days === 1 ? "" : "s"}`;

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Reportes</h1>
        <p className="text-sm text-muted-foreground">
          Actividad de auditoría y composición de usuarios — ventana de {rangeLabel}
        </p>
      </div>

      <ReportFilters from={params.from ?? null} to={params.to ?? null} />
      {win.invalid && (
        <p className="text-sm text-destructive" role="alert">
          Rango de fechas inválido (formato YYYY-MM-DD y desde ≤ hasta) — se muestran los últimos 30 días.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-6" data-testid="report-card-activity">
          <div>
            <h2 className="text-base font-semibold">Actividad por día</h2>
            <p className="text-sm text-muted-foreground">
              Eventos de auditoría por día — {rangeLabel}
            </p>
          </div>
          <ReportBarChart
            data={activity}
            ariaLabel={`Actividad de auditoría por día, ${rangeLabel}`}
            emptyMessage="Sin eventos de auditoría en el rango seleccionado"
            detailKind="day"
            detailQuery={detailQuery}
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
              Taxonomía del visor de auditoría — {rangeLabel}
            </p>
          </div>
          <ReportBarChart
            data={categories}
            ariaLabel="Eventos de auditoría agrupados por categoría"
            emptyMessage="Sin eventos por categoría en el rango seleccionado"
            detailKind="category"
            detailQuery={detailQuery}
          />
        </Card>

        <Card className="space-y-4 p-6" data-testid="report-card-top-actions">
          <div>
            <h2 className="text-base font-semibold">Top 10 acciones</h2>
            <p className="text-sm text-muted-foreground">
              Action types más frecuentes — {rangeLabel}
            </p>
          </div>
          <ReportBarChart
            data={actions}
            ariaLabel="Top 10 de acciones de auditoría más frecuentes"
            emptyMessage="Sin acciones registradas en el rango seleccionado"
            detailKind="action"
            detailQuery={detailQuery}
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
            data={statuses}
            ariaLabel="Usuarios agrupados por estado de cuenta"
            emptyMessage="Sin usuarios registrados"
            detailKind="status"
            detailQuery={detailQuery}
          />
          {usersTruncated && (
            <p className="text-xs text-muted-foreground">
              Sobre los {usersPage.users.length} usuarios más recientes de {usersPage.total}
            </p>
          )}
        </Card>
      </div>

      {detail && (
        <ReportDetailDialog
          title={detail.title}
          description={detail.description}
          columns={detail.columns}
          rows={detail.rows}
          from={params.from ?? null}
          to={params.to ?? null}
          truncated={detail.truncated}
        />
      )}
    </main>
  );
}
