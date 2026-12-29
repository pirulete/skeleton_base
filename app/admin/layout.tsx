import Link from "next/link"
import { BarChart3, Bell, Building2, FileText, Image as ImageIcon, Images, Languages, Layers, Mail, MonitorSmartphone, ScrollText, Users, ClipboardList, ClipboardCheck } from "lucide-react"
import { validateAdmin } from "@/lib/auth/admin-guard"
import { redirectIfTermsPending } from "@/lib/auth/terms-guard"
import { hasCapability } from "@/lib/auth/role-utils"
import { SignOutButton } from "@/components/auth/sign-out-button"
import { IdleTimeoutWrapper } from "@/components/auth/idle-timeout-wrapper"

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const session = await validateAdmin()
  // Fase N (D6/D7): el admin también acepta T&C, sin bypass.
  redirectIfTermsPending(session)

  return (
    <div className="min-h-screen">
      <IdleTimeoutWrapper />
      <header className="border-b border-border px-6 py-3">
        {/* Fix Fase 2.8: con 11+ links el nav desbordaba el viewport móvil
            (~1100px de links en 390px) — flex-wrap en ambos niveles para que
            los links pasen a varias filas en vez de recortarse/scroll horizontal. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm font-medium">Back-office</p>
          <nav aria-label="Back-office" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link
              href="/admin/marketing"
              className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Layers className="h-4 w-4" aria-hidden />
              Marketing
            </Link>
            <Link
              href="/admin/media"
              className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ImageIcon className="h-4 w-4" aria-hidden />
              Media
            </Link>
            <Link
              href="/admin/galleries"
              className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Images className="h-4 w-4" aria-hidden />
              Galerías
            </Link>
            <Link
              href="/admin/contacts"
              className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Mail className="h-4 w-4" aria-hidden />
              Contacts
            </Link>
            <Link
              href="/admin/translations"
              className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <Languages className="h-4 w-4" aria-hidden />
              Traducciones
            </Link>
            {/* D11: links condicionales por capability — sin vías muertas
                para ADMIN/EDITOR (esos roles serían redirigidos al dashboard). */}
            {hasCapability(session.user.role, "rubrics.manage") && (
              <Link
                href="/admin/rubrics"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ClipboardList className="h-4 w-4" aria-hidden />
                Rúbricas
              </Link>
            )}
            {hasCapability(session.user.role, "rubrics.manage") && (
              <Link
                href="/admin/evaluations"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden />
                Evaluaciones
              </Link>
            )}
            {hasCapability(session.user.role, "users.manage") && (
              <Link
                href="/admin/users"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <Users className="h-4 w-4" aria-hidden />
                Usuarios
              </Link>
            )}
            {hasCapability(session.user.role, "users.manage") && (
              <Link
                href="/admin/sessions"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <MonitorSmartphone className="h-4 w-4" aria-hidden />
                Sesiones
              </Link>
            )}
            {hasCapability(session.user.role, "marketing.settings") && (
              <Link
                href="/admin/config/terms"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <FileText className="h-4 w-4" aria-hidden />
                Términos
              </Link>
            )}
            {hasCapability(session.user.role, "notifications.manage") && (
              <Link
                href="/admin/notifications"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <Bell className="h-4 w-4" aria-hidden />
                Notificaciones
              </Link>
            )}
            {hasCapability(session.user.role, "audit.view") && (
              <Link
                href="/admin/reports"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <BarChart3 className="h-4 w-4" aria-hidden />
                Reportes
              </Link>
            )}
            {hasCapability(session.user.role, "platform.tenants.manage") && (
              <Link
                href="/admin/tenants"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <Building2 className="h-4 w-4" aria-hidden />
                Tenants
              </Link>
            )}
            {hasCapability(session.user.role, "audit.view") && (
              <Link
                href="/admin/audit"
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ScrollText className="h-4 w-4" aria-hidden />
                Auditoría
              </Link>
            )}
          </nav>
          {/* Fase L (O1): el header no tiene justify-between → ml-auto empuja
              el botón al extremo derecho sin reestructurar el nav. */}
          <SignOutButton className="ml-auto" />
        </div>
      </header>
      {children}
    </div>
  )
}
