import { validateAdmin } from "@/lib/auth/admin-guard";
import {
  listNotificationsAdmin,
  type AdminNotificationRow,
} from "@/lib/db/queries/notifications";
import { BroadcastForm } from "@/components/admin/notifications/broadcast-form";
import { RecentNotifications } from "@/components/admin/notifications/recent-list";

/**
 * /admin/notifications — envío y retracto de notificaciones (capability
 * `notifications.manage`). Fix Fase 2.7.
 * Server component: guard + fetch inicial con SQL real; el form y la lista son
 * client. Degradado: si la tabla no existe, la página NO 500 (banner).
 */
export default async function AdminNotificationsPage() {
  await validateAdmin("notifications.manage");

  let dbReady = true;
  let initial: { notifications: AdminNotificationRow[]; total: number } = {
    notifications: [],
    total: 0,
  };
  try {
    initial = await listNotificationsAdmin({ limit: 50, offset: 0 });
  } catch (error) {
    dbReady = false;
    console.error("[admin/notifications] DB no disponible:", error);
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Notificaciones</h1>
        <p className="text-sm text-muted-foreground">
          Envío manual (inbox + push), categorías y retracto de notificaciones enviadas
        </p>
      </div>

      {!dbReady && (
        <div
          role="status"
          className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground"
        >
          Base de datos no disponible — ejecutar pnpm run db:migrate si la tabla notifications
          está ausente.
        </div>
      )}

      <BroadcastForm />
      <RecentNotifications initial={initial.notifications} initialTotal={initial.total} />
    </div>
  );
}
