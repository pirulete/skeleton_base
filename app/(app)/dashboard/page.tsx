import Link from "next/link"
import { validateUser } from "@/lib/auth/admin-guard"
import { listAuditLogs } from "@/lib/db/queries/audit"
import { getUnreadCount } from "@/lib/db/queries/notifications"
import { getCurrentTermsVersion, hasUserAcceptedCurrentTerms } from "@/lib/db/queries/terms"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"

/** Formato fecha+hora local manual (sin Intl) → sin mismatch server/client. */
function formatDateTime(value: string | Date): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  const dd = String(date.getDate()).padStart(2, "0")
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const hh = String(date.getHours()).padStart(2, "0")
  const mi = String(date.getMinutes()).padStart(2, "0")
  return `${dd}/${mm}/${date.getFullYear()} ${hh}:${mi}`
}

/**
 * /dashboard — resumen de cuenta del usuario autenticado (área privada).
 * RSC sin endpoints nuevos (patrón de `app/admin/page.tsx`): 4 queries en
 * paralelo con degradación a defaults si una falla (DB caída / tabla sin
 * migrar → empty states honestos, nunca métricas inventadas).
 *
 * No es un dashboard de admin: solo datos propios del usuario (unread,
 * términos, sus últimos eventos de auditoría con `actorId = session.user.id`).
 * El guard vive en `app/(app)/layout` (`validateUser` + términos); acá solo
 * se relee la sesión para tener el id.
 */
export default async function DashboardPage() {
  const session = await validateUser()
  const userId = session.user.id

  const [unreadCount, currentTerms, accepted, recentAudit] = await Promise.all([
    getUnreadCount(userId).catch(() => 0),
    getCurrentTermsVersion().catch(() => null),
    hasUserAcceptedCurrentTerms(userId).catch(() => false),
    listAuditLogs({ actorId: userId, limit: 5 }).catch(() => ({ logs: [], total: 0 })),
  ])

  const termsLabel = !currentTerms
    ? "Sin versión vigente"
    : accepted
      ? `Aceptada (v${currentTerms.versionNumber})`
      : "Pendiente de aceptación"

  const name = `${session.user.firstName ?? ""} ${session.user.lastName ?? ""}`.trim()

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-6">
      <div>
        <h1 className="text-3xl font-bold">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          {name ? `Hola, ${name}. ` : ""}Resumen de tu cuenta.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Estado de cuenta</p>
            <p className="text-sm font-medium">{session.user.email}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary">{session.user.role}</Badge>
            <Badge variant={session.user.status === "ACTIVE" ? "default" : "outline"}>
              {session.user.status}
            </Badge>
          </div>
          <Link href="/settings" className="text-sm underline-offset-4 hover:underline">
            Editar perfil →
          </Link>
        </Card>

        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Notificaciones sin leer</p>
            <p className="text-3xl font-bold">{unreadCount}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            {unreadCount === 0 ? "Estás al día" : "Tienes notificaciones pendientes"}
          </p>
          <Link href="/notifications" className="text-sm underline-offset-4 hover:underline">
            Abrir notificaciones →
          </Link>
        </Card>

        <Card className="space-y-3 p-6">
          <div>
            <p className="text-sm text-muted-foreground">Términos y condiciones</p>
            <p className="text-3xl font-bold">
              {currentTerms ? `v${currentTerms.versionNumber}` : "—"}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">{termsLabel}</p>
        </Card>

        <Card className="space-y-3 p-6">
          <p className="text-sm text-muted-foreground">Acceso rápido</p>
          <ul className="space-y-1.5 text-sm">
            <li>
              <Link href="/settings" className="underline-offset-4 hover:underline">
                Configuración
              </Link>
            </li>
            <li>
              <Link href="/notifications" className="underline-offset-4 hover:underline">
                Notificaciones
              </Link>
            </li>
            <li>
              <Link href="/" className="underline-offset-4 hover:underline">
                Inicio
              </Link>
            </li>
          </ul>
        </Card>
      </div>

      <Card className="space-y-3 p-6">
        <p className="text-sm text-muted-foreground">Tus últimos eventos</p>
        {recentAudit.logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aún no hay eventos registrados en tu cuenta.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {recentAudit.logs.map((log) => (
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
      </Card>
    </main>
  )
}
