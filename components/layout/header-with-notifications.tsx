"use client"

import Link from "next/link"

import { NotificationBadge } from "@/components/notifications/notification-badge"
import { SignOutButton } from "@/components/auth/sign-out-button"

/**
 * Header del área privada (client wrapper): título + links de cuenta + badge
 * de notificaciones. El layout (server) lo renderiza para poder montar el
 * badge client-side.
 */
export function HeaderWithNotifications() {
  return (
    <header className="border-b border-border px-6 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Área privada</p>
        <div className="flex items-center gap-3">
          <Link
            href="/settings"
            className="text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Configuración
          </Link>
          <NotificationBadge />
          <SignOutButton />
        </div>
      </div>
    </header>
  )
}