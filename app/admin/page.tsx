import Link from "next/link";
import { validateAdmin } from "@/lib/auth/admin-guard";
import { hasCapability } from "@/lib/auth/role-utils";
import { getDashboardMetrics } from "@/lib/admin/dashboard-metrics";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const ROLE_LABELS: Record<string, string> = {
  USER: "Users",
  EDITOR: "Editors",
  ADMIN: "Admins",
  SUPER_ADMIN: "Super admins",
};

/** Formato local manual (sin Intl) → sin riesgo de mismatch server/client. */
function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * /admin — dashboard del back-office (capability `admin.access`, EDITOR incluido).
 * Server component con métricas directas (D1: sin endpoint). Los links a
 * secciones `users.manage`/`audit.view` solo se renderizan si el rol las
 * tiene (M9: sin vías muertas para EDITOR/ADMIN).
 */
export default async function AdminPage() {
  const session = await validateAdmin();
  const metrics = await getDashboardMetrics();
  const canUsers = hasCapability(session.user.role, "users.manage");
  const canAudit = hasCapability(session.user.role, "audit.view");
  const canTerms = hasCapability(session.user.role, "marketing.settings");

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Administración</h1>
        <p className="text-sm text-muted-foreground">
          Métricas operativas del back-office
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Usuarios</p>
            <p className="text-3xl font-bold">{metrics.users.total}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(metrics.users.byRole).map(([role, count]) => (
              <Badge key={role} variant="secondary">
                {ROLE_LABELS[role] ?? role}: {count}
              </Badge>
            ))}
          </div>
          {canUsers && (
            <Link href="/admin/users" className="text-sm underline-offset-4 hover:underline">
              Gestionar usuarios →
            </Link>
          )}
        </Card>

        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Sesiones activas</p>
            <p className="text-3xl font-bold">{metrics.activeSessions}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            Sesiones no expiradas en este momento
          </p>
          {canUsers && (
            <Link href="/admin/sessions" className="text-sm underline-offset-4 hover:underline">
              Ver sesiones →
            </Link>
          )}
        </Card>

        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Términos</p>
            <p className="text-3xl font-bold">
              {metrics.terms ? `v${metrics.terms.version}` : "—"}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            {metrics.terms
              ? metrics.terms.publishedAt
                ? `Publicado ${formatDateTime(metrics.terms.publishedAt)}`
                : "Versión vigente sin publicar"
              : "Sin versión vigente"}
          </p>
          {canTerms && (
            <Link
              href="/admin/config/terms"
              className="text-sm underline-offset-4 hover:underline"
            >
              Gestionar términos →
            </Link>
          )}
        </Card>

        <Card className="space-y-3 p-6">
          <p className="text-sm text-muted-foreground">Últimos eventos de auditoría</p>
          {metrics.recentAudit.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin eventos registrados</p>
          ) : (
            <ul className="space-y-1.5">
              {metrics.recentAudit.map((log) => (
                <li key={log.id} className="text-sm">
                  <span className="font-medium">{log.action}</span>{" "}
                  <span className="text-muted-foreground">({log.entityName})</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatDateTime(log.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {canAudit && (
            <Link href="/admin/audit" className="text-sm underline-offset-4 hover:underline">
              Abrir visor de auditoría →
            </Link>
          )}
        </Card>
      </div>
    </main>
  );
}
