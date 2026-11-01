import { validateAdmin } from "@/lib/auth/admin-guard";
import { listSessions } from "@/lib/db/queries/admin-sessions";
import { getSessionConfig } from "@/lib/db/queries/session-config";
import { SessionsTable } from "@/components/admin/sessions/sessions-table";
import { SessionSettingsForm } from "@/components/admin/sessions/session-settings-form";

/**
 * /admin/sessions — gestión de sesiones (capability `users.manage`, solo
 * SUPER_ADMIN; el page guard redirige al resto a /dashboard).
 * Server component: guard + fetch inicial con SQL real; la tabla es client.
 */
export default async function AdminSessionsPage() {
  const session = await validateAdmin("users.manage");
  const [{ sessions, total }, config] = await Promise.all([
    listSessions({ limit: 50, offset: 0, status: "active" }),
    getSessionConfig().catch(() => ({ accessTokenTtl: 15 })),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Sesiones</h1>
        <p className="text-sm text-muted-foreground">
          Sesiones activas de usuarios y TTL global de sesión
        </p>
      </div>
      <SessionsTable
        currentUserId={session.user.id}
        initialSessions={sessions}
        initialTotal={total}
      />
      <SessionSettingsForm initialTtl={config.accessTokenTtl} />
    </div>
  );
}
